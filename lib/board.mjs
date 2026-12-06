// Whiteboard room state and stroke validation. Project #92.
const ROOM_RE = /^[a-z0-9-]{3,32}$/i;
const HEX_RE = /^#[0-9a-f]{6}$/i;
const MAX_STROKES = 5000;
const MAX_POINTS = 400;
const MAX_WIDTH = 40;

export function normalizeRoom(value) {
  const room = String(value || "").trim().toLowerCase();
  return ROOM_RE.test(room) ? room : null;
}

export function normalizeName(value) {
  const name = String(value || "").trim().replace(/\s+/g, " ");
  return name ? name.slice(0, 40) : null;
}

export function validateStroke(input) {
  if (!input || typeof input !== "object") return { error: "stroke must be an object" };
  const color = String(input.color || "").toLowerCase();
  if (!HEX_RE.test(color)) return { error: "color must be a #rrggbb hex value" };
  const width = Number(input.width);
  if (!Number.isFinite(width) || width < 1 || width > MAX_WIDTH) {
    return { error: "width must be between 1 and " + MAX_WIDTH };
  }
  if (!Array.isArray(input.points) || input.points.length < 2 || input.points.length > MAX_POINTS) {
    return { error: "stroke needs 2-" + MAX_POINTS + " points" };
  }
  const points = [];
  for (const point of input.points) {
    const x = Number(point?.x);
    const y = Number(point?.y);
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
      return { error: "points must be normalized numbers between 0 and 1" };
    }
    points.push({ x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 });
  }
  return { stroke: { color, width: Math.round(width), points } };
}

export class BoardStore {
  constructor() {
    this.rooms = new Map();
  }

  ensure(room) {
    if (!this.rooms.has(room)) {
      this.rooms.set(room, { strokes: [], peers: new Map(), hostId: null, nextStroke: 1 });
    }
    return this.rooms.get(room);
  }

  join(room, peer) {
    const state = this.ensure(room);
    state.peers.set(peer.id, { id: peer.id, name: peer.name });
    if (!state.hostId) state.hostId = peer.id;
    return {
      hostId: state.hostId,
      isHost: state.hostId === peer.id,
      strokes: state.strokes.map((s) => ({ ...s })),
      peers: [...state.peers.values()]
    };
  }

  leave(room, peerId) {
    const state = this.rooms.get(room);
    if (!state) return null;
    state.peers.delete(peerId);
    let newHost = null;
    if (state.hostId === peerId) {
      const next = state.peers.values().next();
      state.hostId = next.done ? null : next.value.id;
      newHost = state.hostId;
    }
    if (state.peers.size === 0) this.rooms.delete(room);
    return { newHost, empty: !this.rooms.has(room) };
  }

  isHost(room, peerId) {
    return this.rooms.get(room)?.hostId === peerId;
  }

  addStroke(room, peerId, input) {
    const state = this.rooms.get(room);
    if (!state || !state.peers.has(peerId)) return { error: "join a room first" };
    if (state.strokes.length >= MAX_STROKES) return { error: "board is full" };
    const result = validateStroke(input);
    if (result.error) return result;
    const stroke = { id: "s" + state.nextStroke++, author: peerId, ...result.stroke };
    state.strokes.push(stroke);
    return { stroke };
  }

  undo(room, peerId, strokeId) {
    const state = this.rooms.get(room);
    if (!state || !state.peers.has(peerId)) return { error: "join a room first" };
    if (!strokeId) {
      for (let i = state.strokes.length - 1; i >= 0; i -= 1) {
        if (state.strokes[i].author === peerId) {
          const [removed] = state.strokes.splice(i, 1);
          return { removed: removed.id };
        }
      }
      return { error: "nothing to undo" };
    }
    if (!this.isHost(room, peerId)) return { error: "only the host can undo other strokes" };
    const index = state.strokes.findIndex((s) => s.id === strokeId);
    if (index === -1) return { error: "stroke not found" };
    state.strokes.splice(index, 1);
    return { removed: strokeId };
  }

  clear(room, peerId) {
    const state = this.rooms.get(room);
    if (!state) return { error: "room not found" };
    if (state.hostId !== peerId) return { error: "only the host can clear the board" };
    const count = state.strokes.length;
    state.strokes = [];
    return { cleared: count };
  }

  snapshot(room) {
    const state = this.rooms.get(room);
    if (!state) return { strokes: [], hostId: null, peers: [] };
    return {
      strokes: state.strokes.map((s) => ({ ...s })),
      hostId: state.hostId,
      peers: [...state.peers.values()]
    };
  }
}