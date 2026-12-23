# J.A.R.V.I.S. — Mark 85

A browser-based personal AI operating system: holographic 3D workspace (Three.js, GLB/GLTF), real-time two-hand
gesture control (MediaPipe), voice (Web Speech), AI brain with tool calling, contacts & calling, assistant tools and
real diagnostics.

## Configuration (server-side environment variables)

The AI key never reaches the browser; `/api/chat` is a server-side proxy to an OpenAI-compatible
`/chat/completions` endpoint.

| Variable | Purpose |
| --- | --- |
| `ARENA_API_KEY` | API key (secret) |
| `ARENA_API_BASE_URL` | Base URL of the Arena-compatible API, e.g. `https://…/v1` |
| `ARENA_MODEL` | Model id (use a vision-capable model for image/model analysis) |

Without these, JARVIS reports the missing configuration and falls back to a deterministic local command
interpreter (it still executes real actions, but cannot converse).

## Using it

1. Open the app in **Chrome or Edge** (speech recognition + MediaPipe GPU) over `localhost` or HTTPS.
2. Click **Initialize**. Systems report ONLINE only after real initialisation succeeds.
3. **Hands:** enable ✋ HANDS, show an open palm (hold 0.5 s) to arm. Pinch = grab, wrist roll = rotate, two-hand pinch =
   scale, point (hold) = select, two fingers = MOVE/ROTATE, open-hand swipe = change panel, fist (hold) = pause.
4. **Voice:** press ◉ VOICE (wake phrase “Hey JARVIS”) or TALK.
5. **Models:** WORKSHOP → UPLOAD (or drag & drop) a `.glb` / self-contained `.gltf`.
6. **Calls:** `tel:` hand-off to your device dialer after explicit confirmation, plus a WebRTC secure line between two browsers.
