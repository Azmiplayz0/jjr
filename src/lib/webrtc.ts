import { patch, S, notify } from "@/lib/store";

/* WebRTC secure voice line. Signaling is relayed by /api/rtc; audio flows peer-to-peer. */

const peerId = Math.random().toString(36).slice(2, 10);
let room = "";
let pc: RTCPeerConnection | null = null;
let local: MediaStream | null = null;
let poll: ReturnType<typeof setInterval> | null = null;
let remoteAudio: HTMLAudioElement | null = null;
let pendingOffer: RTCSessionDescriptionInit | null = null;
let iceQueue: RTCIceCandidateInit[] = [];
let isCaller = false;

const setCall = (c: Partial<ReturnType<typeof S>["call"]>) => patch({ call: { ...S().call, ...c } });

async function send(type: string, payload?: unknown) {
  await fetch("/api/rtc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ room, peer: peerId, action: "send", type, payload }),
  }).catch(() => {});
}

function makePc() {
  pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });
  pc.onicecandidate = (e) => {
    if (e.candidate) void send("ice", e.candidate.toJSON());
  };
  pc.ontrack = (e) => {
    if (!remoteAudio) {
      remoteAudio = new Audio();
      remoteAudio.autoplay = true;
    }
    remoteAudio.srcObject = e.streams[0];
    void remoteAudio.play().catch(() => {});
  };
  pc.onconnectionstatechange = () => {
    const st = pc?.connectionState;
    if (st === "connected") setCall({ status: "connected", detail: "Peer-to-peer audio connected.", startedAt: Date.now() });
    else if (st === "failed") {
      setCall({ status: "failed", detail: "Connection failed (network/NAT traversal). A TURN server may be required." });
      cleanup(false);
    } else if (st === "disconnected") setCall({ detail: "Connection interrupted…" });
  };
  return pc;
}

async function getMic() {
  try {
    local = await navigator.mediaDevices.getUserMedia({ audio: true });
    return local;
  } catch (e) {
    throw new Error(`Microphone access failed: ${(e as DOMException).name}`);
  }
}

async function onMessage(m: { from: string; type: string; payload: unknown }) {
  switch (m.type) {
    case "joined":
      if (S().call.status === "waiting") setCall({ detail: "A peer has joined the room. Awaiting their call…" });
      break;
    case "offer":
      pendingOffer = m.payload as RTCSessionDescriptionInit;
      setCall({ status: "incoming", detail: "Incoming secure-line call.", peer: `Room ${room}` });
      notify("Incoming secure-line call", "alert");
      break;
    case "answer":
      if (pc) {
        await pc.setRemoteDescription(m.payload as RTCSessionDescriptionInit);
        for (const c of iceQueue) await pc.addIceCandidate(c).catch(() => {});
        iceQueue = [];
        setCall({ status: "connecting", detail: "Answer received. Negotiating media…" });
      }
      break;
    case "ice":
      if (pc && pc.remoteDescription) await pc.addIceCandidate(m.payload as RTCIceCandidateInit).catch(() => {});
      else iceQueue.push(m.payload as RTCIceCandidateInit);
      break;
    case "reject":
      setCall({ status: "ended", detail: "The peer declined the call." });
      cleanup(false);
      break;
    case "hangup":
    case "left":
      if (S().call.status !== "idle" && S().call.status !== "ended") {
        setCall({ status: "ended", detail: "The peer ended the call." });
        cleanup(false);
      }
      break;
  }
}

function startPolling() {
  if (poll) clearInterval(poll);
  poll = setInterval(async () => {
    try {
      const r = await fetch(`/api/rtc?room=${room}&peer=${peerId}`, { cache: "no-store" });
      if (!r.ok) return;
      const j = (await r.json()) as { messages: { from: string; type: string; payload: unknown }[] };
      for (const m of j.messages) await onMessage(m);
    } catch {
      /* transient */
    }
  }, 900);
}

export async function openSecureLine(code: string): Promise<{ ok: boolean; message: string }> {
  if (!navigator.mediaDevices || typeof RTCPeerConnection === "undefined") {
    return { ok: false, message: "WebRTC or microphone access is unsupported in this browser." };
  }
  if (S().call.status !== "idle" && S().call.status !== "ended" && S().call.status !== "failed") {
    return { ok: false, message: "A call is already in progress." };
  }
  room = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
  if (room.length < 4) return { ok: false, message: "Room code must be at least 4 characters." };
  const r = await fetch("/api/rtc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ room, peer: peerId, action: "join" }),
  });
  const j = (await r.json()) as { ok?: boolean; others?: string[]; error?: string };
  if (!r.ok) return { ok: false, message: j.error || "Could not join the room." };
  startPolling();
  if (j.others && j.others.length) {
    // joiner places the call (the click on CALL is the explicit confirmation)
    isCaller = true;
    try {
      const mic = await getMic();
      const p = makePc();
      mic.getTracks().forEach((t) => p.addTrack(t, mic));
      const offer = await p.createOffer();
      await p.setLocalDescription(offer);
      await send("offer", offer);
      setCall({ status: "calling", via: "webrtc", peer: `Room ${room}`, detail: "Ringing the peer… awaiting answer.", room });
      return { ok: true, message: "Calling the peer in the room." };
    } catch (e) {
      await endSecureLine();
      return { ok: false, message: String(e instanceof Error ? e.message : e) };
    }
  }
  isCaller = false;
  setCall({ status: "waiting", via: "webrtc", peer: `Room ${room}`, detail: "Waiting for a peer to join this room code.", room });
  return { ok: true, message: `Secure line open on room ${room}. Share the code; waiting for the other party.` };
}

export async function acceptIncoming(): Promise<{ ok: boolean; message: string }> {
  if (!pendingOffer) return { ok: false, message: "No incoming call." };
  try {
    const mic = await getMic();
    const p = makePc();
    mic.getTracks().forEach((t) => p.addTrack(t, mic));
    await p.setRemoteDescription(pendingOffer);
    for (const c of iceQueue) await p.addIceCandidate(c).catch(() => {});
    iceQueue = [];
    const ans = await p.createAnswer();
    await p.setLocalDescription(ans);
    await send("answer", ans);
    pendingOffer = null;
    setCall({ status: "connecting", detail: "Call accepted. Negotiating media…" });
    return { ok: true, message: "Call accepted." };
  } catch (e) {
    return { ok: false, message: String(e instanceof Error ? e.message : e) };
  }
}

export async function rejectIncoming() {
  await send("reject");
  pendingOffer = null;
  setCall({ status: "waiting", detail: "Call rejected. Still waiting in the room." });
}

function cleanup(leave: boolean) {
  pc?.close();
  pc = null;
  local?.getTracks().forEach((t) => t.stop());
  local = null;
  if (remoteAudio) remoteAudio.srcObject = null;
  pendingOffer = null;
  iceQueue = [];
  if (poll) clearInterval(poll);
  poll = null;
  if (leave && room) {
    void fetch("/api/rtc", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ room, peer: peerId, action: "leave" }),
    }).catch(() => {});
  }
}

export async function endSecureLine() {
  if (S().call.status === "connected" || S().call.status === "calling" || S().call.status === "connecting") await send("hangup");
  cleanup(true);
  setCall({ status: "ended", detail: "Call ended." });
}

export const isCallerRole = () => isCaller;
