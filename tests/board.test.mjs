import test from "node:test";
import assert from "node:assert/strict";
import { WebSocket } from "ws";
import { createWhiteboardServer } from "../server.mjs";
import { BoardStore, validateStroke, normalizeRoom } from "../lib/board.mjs";

const valid = { color: "#6ea8fe", width: 4, points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }] };

function openClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.inbox = [];
    ws.on("message", (raw) => ws.inbox.push(JSON.parse(String(raw))));
    ws.on("open", () => resolve(ws));
    ws.on("error", reject);
  });
}

function waitFor(ws, type, timeout = 2000) {
  const existing = ws.inbox.find((m) => m.type === type);
  if (existing) return Promise.resolve(existing);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timeout " + type)), timeout);
    const handler = (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === type) {
        clearTimeout(timer);
        ws.off("message", handler);
        resolve(msg);
      }
    };
    ws.on("message", handler);
  });
}

test("stroke validation accepts valid and rejects invalid input", () => {
  const ok = validateStroke(valid);
  assert.ok(ok.stroke);
  assert.equal(ok.stroke.width, 4);
  assert.equal(ok.stroke.color, "#6ea8fe");
  assert.match(validateStroke({ ...valid, color: "red" }).error, /hex/);
  assert.match(validateStroke({ ...valid, width: 99 }).error, /width/);
  assert.match(validateStroke({ ...valid, points: [{ x: 2, y: 0 }] }).error, /points/);
  assert.match(validateStroke({ ...valid, points: [{ x: 0.1, y: 0.1 }] }).error, /2-/);
  assert.match(validateStroke(null).error, /object/);
});

test("room state, host promotion and snapshot", () => {
  const store = new BoardStore();
  const a = store.join("room-a", { id: "u1", name: "A" });
  assert.equal(a.isHost, true);
  const b = store.join("room-a", { id: "u2", name: "B" });
  assert.equal(b.isHost, false);

  const added = store.addStroke("room-a", "u2", valid);
  assert.ok(added.stroke.id);
  assert.equal(store.snapshot("room-a").strokes.length, 1);

  assert.match(store.clear("room-a", "u2").error, /host/);
  assert.deepEqual(store.clear("room-a", "u1"), { cleared: 1 });

  const left = store.leave("room-a", "u1");
  assert.equal(left.newHost, "u2");
  assert.equal(store.isHost("room-a", "u2"), true);
  store.leave("room-a", "u2");
  assert.equal(store.snapshot("room-a").strokes.length, 0);
});

test("undo removes own last stroke and host can remove any", () => {
  const store = new BoardStore();
  store.join("r", { id: "host", name: "H" });
  store.join("r", { id: "guest", name: "G" });
  const one = store.addStroke("r", "guest", valid).stroke;
  const two = store.addStroke("r", "host", valid).stroke;
  assert.equal(store.undo("r", "guest").removed, one.id);
  assert.match(store.undo("r", "guest", two.id).error, /host/);
  assert.equal(store.undo("r", "host", two.id).removed, two.id);
});

test("room normalization", () => {
  assert.equal(normalizeRoom("Team-A"), "team-a");
  assert.equal(normalizeRoom("x"), null);
  assert.equal(normalizeRoom("no spaces"), null);
});

test("websocket stroke broadcast and late-joiner snapshot replay", async (t) => {
  const server = await createWhiteboardServer({ port: 0 });
  t.after(async () => server.close());
  const url = server.url.replace("http://", "ws://") + "/ws";

  const a = await openClient(url);
  a.send(JSON.stringify({ type: "join", room: "demo", name: "Alice" }));
  const aJoined = await waitFor(a, "joined");
  assert.equal(aJoined.isHost, true);

  a.send(JSON.stringify({ type: "stroke", stroke: valid }));
  const broadcast = await waitFor(a, "stroke");
  assert.equal(broadcast.stroke.author, aJoined.peerId);

  a.send(JSON.stringify({ type: "stroke", stroke: { ...valid, width: 999 } }));
  const error = await waitFor(a, "error");
  assert.match(error.error, /width/);

  const b = await openClient(url);
  b.send(JSON.stringify({ type: "join", room: "demo", name: "Bob" }));
  const bJoined = await waitFor(b, "joined");
  assert.equal(bJoined.strokes.length, 1);
  assert.equal(bJoined.strokes[0].points[0].x, 0.1);
  assert.equal(bJoined.isHost, false);

  b.send(JSON.stringify({ type: "clear" }));
  const denied = await waitFor(b, "error");
  assert.match(denied.error, /host/);

  a.send(JSON.stringify({ type: "clear" }));
  const cleared = await waitFor(b, "clear");
  assert.equal(cleared.cleared, 1);

  a.close();
  b.close();
});