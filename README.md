# Collaborative Whiteboard

> Project #92 - [Manzi's 100 GitHub Projects Roadmap](https://github.com/Manzi-ol)

A shared canvas for quick sketches and diagrams. Open a room link, draw, and
every stroke appears for everyone in the room in real time. State lives in
memory on the server, so a late joiner gets a full snapshot of existing strokes.

## Features

- Rooms with a shareable link (`?room=design-review`)
- Smooth freehand strokes broadcast over WebSockets
- Color picker and adjustable brush width
- Undo for your last stroke
- Clear board and undo for the host
- Late-joiner snapshot replay
- Live presence count and peer list
- Host promotion when the host leaves
- No database: rooms exist while at least one person is connected

## How it works

The browser sends normalized stroke coordinates (0..1 on both axes) so the same
drawing looks right on any screen size. The server validates every stroke
(room membership, numeric points, allowed colors, width range) and assigns an
id before broadcasting it. Each room keeps an ordered stroke list; on `join`
the server returns that list as a snapshot, which is exactly what a late joiner
needs to render the current board. The first peer in a room is the host and
owns `clear` and global `undo`; when the host disconnects the next peer is
promoted.

## Install and run

```bash
npm install
npm start
```

Open http://localhost:3000, pick a name, create or join a room, and share the
link.

## Test

```bash
npm test
```

Tests cover stroke validation, room state and host rules, and snapshot replay
over a real WebSocket server on an ephemeral port. Servers are closed in
teardown.

## Layout

| File | Purpose |
|------|---------|
| `server.mjs` | Static server and WebSocket room handling |
| `lib/board.mjs` | Stroke validation, room state, host logic |
| `public/index.html` | Canvas and toolbar |
| `public/app.js` | Drawing and socket client |
| `public/style.css` | Dark responsive layout |
| `tests/board.test.mjs` | Unit and integration tests |

## Configuration

| Variable | Default | Purpose |
|----------|---------|---------|
| `PORT` | `3000` | HTTP and WebSocket port |

## Roadmap

Project #92 of [Manzi's 100 Projects](https://github.com/Manzi-ol) - Phase 5: Flagship.

## Deploy

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Manzi-ol/collaborative-whiteboard)

The repo ships a `render.yaml` blueprint, a `Procfile`, and a `Dockerfile`, so it can run on any container host:

```bash
docker build -t collaborative-whiteboard .
docker run -p 3000:3000 -e PORT=3000 collaborative-whiteboard
```
