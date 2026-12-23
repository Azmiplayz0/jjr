// Minimal WebRTC signaling relay (in-memory). Peers join a room code; messages are
// queued per-recipient and polled. Media flows peer-to-peer, not through this server.
export const dynamic = "force-dynamic";

type Msg = { from: string; type: string; payload: unknown; ts: number };
type Room = { peers: Map<string, { queue: Msg[]; seen: number }>; created: number };

const g = globalThis as typeof globalThis & { __jarvisRooms?: Map<string, Room> };
const rooms = (g.__jarvisRooms ??= new Map<string, Room>());

function sweep() {
  const now = Date.now();
  for (const [code, room] of rooms) {
    for (const [pid, p] of room.peers) if (now - p.seen > 30000) room.peers.delete(pid);
    if (!room.peers.size || now - room.created > 3600_000) rooms.delete(code);
  }
}

export async function POST(req: Request) {
  sweep();
  const body = (await req.json()) as { room?: string; peer?: string; action?: string; type?: string; payload?: unknown };
  const code = (body.room || "").toUpperCase().slice(0, 12);
  const peer = body.peer || "";
  if (!code || !peer) return Response.json({ error: "room and peer required" }, { status: 400 });

  if (body.action === "join") {
    const room = rooms.get(code) ?? { peers: new Map(), created: Date.now() };
    rooms.set(code, room);
    if (!room.peers.has(peer) && room.peers.size >= 2) return Response.json({ error: "Room is full" }, { status: 409 });
    const others = [...room.peers.keys()].filter((p) => p !== peer);
    room.peers.set(peer, { queue: [], seen: Date.now() });
    for (const o of others) room.peers.get(o)!.queue.push({ from: peer, type: "joined", payload: null, ts: Date.now() });
    return Response.json({ ok: true, others });
  }
  const room = rooms.get(code);
  if (!room || !room.peers.has(peer)) return Response.json({ error: "Not in room" }, { status: 404 });
  if (body.action === "send") {
    for (const [pid, p] of room.peers) {
      if (pid !== peer) p.queue.push({ from: peer, type: body.type || "msg", payload: body.payload, ts: Date.now() });
    }
    return Response.json({ ok: true });
  }
  if (body.action === "leave") {
    room.peers.delete(peer);
    for (const p of room.peers.values()) p.queue.push({ from: peer, type: "left", payload: null, ts: Date.now() });
    return Response.json({ ok: true });
  }
  return Response.json({ error: "unknown action" }, { status: 400 });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const code = (u.searchParams.get("room") || "").toUpperCase();
  const peer = u.searchParams.get("peer") || "";
  const room = rooms.get(code);
  const me = room?.peers.get(peer);
  if (!room || !me) return Response.json({ error: "Not in room", messages: [] }, { status: 404 });
  me.seen = Date.now();
  const messages = me.queue.splice(0);
  return Response.json({ messages, peers: room.peers.size });
}
