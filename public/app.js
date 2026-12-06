// Canvas client. Project #92 - Manzi's 100 GitHub Projects Roadmap.
const $ = (id) => document.getElementById(id);
const lobby = $("lobby");
const studio = $("studio");
const canvas = $("board");
const ctx = canvas.getContext("2d");
const empty = $("empty");

let socket = null;
let selfId = null;
let room = null;
let name = null;
let isHost = false;
let hostId = null;
let strokes = [];
let drawing = null;
let color = "#6ea8fe";
let width = 4;

const palette = ["#6ea8fe", "#f9c74f", "#90be6d", "#f9844a", "#f94144", "#c77dff", "#ffffff"];

function send(message) {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function setupPalette() {
  const box = $("colors");
  for (const hex of palette) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "swatch" + (hex === color ? " active" : "");
    button.style.background = hex;
    button.title = hex;
    button.addEventListener("click", () => {
      color = hex;
      $("color").value = hex;
      document.querySelectorAll(".swatch").forEach((el) => el.classList.remove("active"));
      button.classList.add("active");
    });
    box.appendChild(button);
  }
}

function resize() {
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  canvas.style.width = rect.width + "px";
  canvas.style.height = rect.height + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  render();
}

function drawStroke(stroke) {
  if (stroke.points.length < 2) return;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.strokeStyle = stroke.color;
  ctx.lineWidth = stroke.width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
  for (let i = 1; i < stroke.points.length; i += 1) {
    ctx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
  }
  ctx.stroke();
}

function render() {
  ctx.clearRect(0, 0, canvas.clientWidth, canvas.clientHeight);
  for (const stroke of strokes) drawStroke(stroke);
  if (drawing) drawStroke(drawing);
  empty.classList.toggle("hidden", strokes.length > 0 || Boolean(drawing));
}

function point(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)),
    y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
  };
}

canvas.addEventListener("pointerdown", (event) => {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  canvas.setPointerCapture(event.pointerId);
  drawing = { color, width, points: [point(event)] };
  render();
});

canvas.addEventListener("pointermove", (event) => {
  if (!drawing) return;
  const next = point(event);
  const last = drawing.points[drawing.points.length - 1];
  if (Math.hypot(next.x - last.x, next.y - last.y) < 0.0015) return;
  drawing.points.push(next);
  render();
});

function finishStroke() {
  if (!drawing) return;
  const stroke = drawing;
  drawing = null;
  if (stroke.points.length < 2) {
    render();
    return;
  }
  send({ type: "stroke", stroke });
}

canvas.addEventListener("pointerup", finishStroke);
canvas.addEventListener("pointercancel", () => {
  drawing = null;
  render();
});
canvas.addEventListener("pointerleave", finishStroke);

$("width").addEventListener("input", (event) => {
  width = Number(event.target.value);
  $("width-label").textContent = String(width);
});

$("color").addEventListener("input", (event) => {
  color = event.target.value;
  document.querySelectorAll(".swatch").forEach((el) => el.classList.remove("active"));
});

$("undo").addEventListener("click", () => send({ type: "undo" }));
$("clear").addEventListener("click", () => {
  if (isHost && confirm("Clear the board for everyone?")) send({ type: "clear" });
});

function renderPeers(peers) {
  const list = $("peers");
  list.innerHTML = "";
  for (const peer of peers) {
    const li = document.createElement("li");
    li.textContent = peer.name + (peer.id === selfId ? " (you)" : "") + (peer.id === hostId ? " - host" : "");
    if (peer.id === selfId) li.className = "me";
    list.appendChild(li);
  }
  $("presence").textContent = peers.length + (peers.length === 1 ? " online" : " online");
}

function setHost(value) {
  isHost = value;
  $("clear").disabled = !isHost;
}

function connect() {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  socket = new WebSocket(proto + "//" + location.host + "/ws");

  socket.addEventListener("open", () => send({ type: "join", room, name }));

  socket.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === "joined") {
      selfId = msg.peerId;
      hostId = msg.hostId;
      strokes = msg.strokes;
      setHost(msg.isHost);
      renderPeers(msg.peers);
      lobby.classList.add("hidden");
      studio.classList.remove("hidden");
      requestAnimationFrame(resize);
      $("status").textContent = "Connected to " + room;
    } else if (msg.type === "stroke") {
      strokes.push(msg.stroke);
      render();
    } else if (msg.type === "undo") {
      strokes = strokes.filter((s) => s.id !== msg.strokeId);
      render();
    } else if (msg.type === "clear") {
      strokes = [];
      render();
    } else if (msg.type === "presence") {
      hostId = msg.hostId;
      setHost(hostId === selfId);
      renderPeers(msg.peers);
    } else if (msg.type === "peer-left") {
      render();
    } else if (msg.type === "error") {
      $("status").textContent = msg.error;
    }
  });

  socket.addEventListener("close", () => {
    $("status").textContent = "Disconnected.";
  });
}

$("join-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  name = $("name").value.trim() || "Guest";
  room = ($("room").value.trim() || "main-board").toLowerCase();
  if (!/^[a-z0-9-]{3,32}$/.test(room)) {
    alert("Room codes use 3-32 letters, numbers or dashes.");
    return;
  }
  history.replaceState(null, "", "?room=" + encodeURIComponent(room));
  connect();
});

$("copy").addEventListener("click", async () => {
  const link = location.origin + "/?room=" + encodeURIComponent(room);
  try {
    await navigator.clipboard.writeText(link);
    $("status").textContent = "Link copied: " + link;
  } catch {
    $("status").textContent = "Copy this link: " + link;
  }
});

$("leave").addEventListener("click", () => {
  send({ type: "leave" });
  socket?.close();
  location.href = "/";
});

window.addEventListener("resize", resize);
setupPalette();
const initial = new URLSearchParams(location.search).get("room");
if (initial) $("room").value = initial;
$("name").focus();