/**
 * @supabase/realtime-js unconditionally resolves a WebSocket constructor the
 * moment ANY Supabase client is constructed — including client.server.ts's
 * supabaseAdmin — even though nothing in this app uses realtime channels
 * (confirmed: no `.channel(` call anywhere in src/). If the Node process has
 * no global `WebSocket` (Node < 22, or a runtime whose SSR step forks a
 * plain Node worker even when the app is launched with `bun run dev`), that
 * resolution throws "Node.js detected but native WebSocket not found"
 * instead of just failing to connect to realtime — which crashes the very
 * first server-side Supabase call, surfacing as an opaque error in whatever
 * feature happened to be the first to touch supabaseAdmin (the AI chat
 * backend, here).
 *
 * Side-effect import this file before the first supabaseAdmin access (see
 * ai-chat.server.ts / ai-chat.functions.ts) to polyfill globalThis.WebSocket
 * with the `ws` package when native support is missing, so client
 * construction never crashes regardless of which Node version actually ends
 * up running the server.
 */
import { WebSocket as NodeWebSocket } from "ws";

if (typeof globalThis.WebSocket === "undefined") {
  (globalThis as unknown as { WebSocket: typeof WebSocket }).WebSocket = NodeWebSocket as unknown as typeof WebSocket;
}
