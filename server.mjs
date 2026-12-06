// Whiteboard WebSocket server. Project #92.
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { WebSocketServer } from "ws";
import { BoardStore, normalizeName, normalizeRoom } from "./lib/board.mjs";

const PUBLIC_DIR = fileURLToPath(new URL("./public/", import.meta.url));
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml"
};

async function serveStatic(req, res) {
  let pathname = new URL(req.url, "http://localhost").pathname;
  if (pathname === "/") pathname = "/index.html";
  const safe = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  const file = join(PUBLIC_DIR, safe);
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" }).end("Not found");
  }
}

export async function createWhiteboardServer({ port = 0, host = "127.0.0.1" } = {}) {
  const store = new BoardStore();
  let nextPeer = 1;

  const httpServer = http.createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, rooms: store.rooms.size }));
      return;
    }
    serveStatic(req, res);
  });

  const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

  function send(ws, message) {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
  }

  function broadcast(room, message, except = null) {
    for (const client of wss.clients) {
      if (client.room === room && client !== except) send(client, message);
    }
  }

  function presence(room) {
    const snap = store.snapshot(room);
    broadcast(room, { type: "presence", count: snap.peers.length, peers: snap.peers, hostId: snap.hostId });
  }

  wss.on("connection", (ws) => {
    const peer = { id: "u" + nextPeer++, room: null, name: "Guest" };

    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        send(ws, { type: "error", error: "invalid json" });
        return;
      }
      if (!msg || typeof msg.type !== "string") {
        send(ws, { type: "error", error: "missing type" });
        return;
      }

      if (msg.type === "join") {
        if (peer.room) {
          send(ws, { type: "error", error: "already joined" });
          return;
        }
        const room = normalizeRoom(msg.room);
        if (!room) {
          send(ws, { type: "error", error: "room must be 3-32 letters, numbers or dashes" });
          return;
        }
        peer.room = room;
        peer.name = normalizeName(msg.name) || "Guest";
        ws.room = room;
        ws.peerId = peer.id;
        const joined = store.join(room, peer);
        send(ws, {
          type: "joined",
          peerId: peer.id,
          room,
          name: peer.name,
          hostId: joined.hostId,
          isHost: joined.isHost,
          strokes: joined.strokes,
          peers: joined.peers
        });
        broadcast(room, { type: "peer-joined", peer: { id: peer.id, name: peer.name } }, ws);
        presence(room);
        return;
      }

      if (!peer.room) {
        send(ws, { type: "error", error: "join a room first" });
        return;
      }

      if (msg.type === "stroke") {
        const result = store.addStroke(peer.room, peer.id, msg.stroke);
        if (result.error) send(ws, { type: "error", error: result.error });
        else broadcast(peer.room, { type: "stroke", stroke: result.stroke });
        return;
      }

      if (msg.type === "undo") {
        const result = store.undo(peer.room, peer.id, msg.strokeId);
        if (result.error) send(ws, { type: "error", error: result.error });
        else broadcast(peer.room, { type: "undo", strokeId: result.removed });
        return;
      }

      if (msg.type === "clear") {
        const result = store.clear(peer.room, peer.id);
        if (result.error) send(ws, { type: "error", error: result.error });
        else broadcast(peer.room, { type: "clear", cleared: result.cleared });
        return;
      }

      if (msg.type === "leave") {
        detach();
        return;
      }

      send(ws, { type: "error", error: "unknown type" });
    });

    function detach() {
      if (!peer.room) return;
      const room = peer.room;
      store.leave(room, peer.id);
      broadcast(room, { type: "peer-left", peerId: peer.id });
      presence(room);
      peer.room = null;
      ws.room = null;
    }

    ws.on("close", detach);
  });

  await new Promise((resolve) => httpServer.listen(port, host, resolve));

  return {
    httpServer,
    wss,
    store,
    port: httpServer.address().port,
    url: "http://" + host + ":" + httpServer.address().port,
    async close() {
      for (const client of wss.clients) client.terminate();
      await new Promise((resolve) => wss.close(resolve));
      await new Promise((resolve) => httpServer.close(resolve));
    }
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const server = await createWhiteboardServer({ port: Number(process.env.PORT) || 3000, host: "0.0.0.0" });
  console.log("Collaborative Whiteboard on http://localhost:" + server.port);
}