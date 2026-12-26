# Frame — Watch Party

A real-time web app for watching videos together with friends.

## Short project description

Frame is a real-time watch-party web app where users create rooms and watch videos together with synchronized playback. It includes chat, reactions, playlists, group polls, host transfer, and optional camera, voice, and screen sharing through WebRTC.

## Features

- Create or join a room using a six-character invite code.
- Synchronize host-controlled video play, pause, and seek actions.
- Use room chat, emoji reactions, a shared playlist, and group polls.
- Transfer host controls and reconnect to a room.
- Join the live lounge with camera, microphone, voice-only mode, or screen sharing.
- Play supported public direct media, HLS, YouTube, Vimeo, and some public pages that expose browser-playable HTML5 media.

## Technical tools

- **Frontend:** HTML, CSS, vanilla JavaScript
- **Backend:** Python 3.12+, aiohttp
- **Real-time communication:** WebSockets
- **Live camera, voice, and screen sharing:** WebRTC
- **Deployment packaging:** Docker

## Run locally with Python

**Prerequisite:** Python 3.12 or newer.

```bash
python -m pip install -r frame-watch-party/requirements.txt
python frame-watch-party/server_v5.py
```

Open http://localhost:8000. Create a room in one browser, then join it from another browser or device with the six-character room code.

## Run with Docker

**Prerequisite:** Docker with the Compose plugin.

```bash
docker compose up --build
```

Open http://localhost:8000. Stop the app with `Ctrl+C`; run `docker compose down` to remove the container. Local camera, microphone, and screen-sharing features work on localhost.

## Deploy to Render

The root `render.yaml` defines a single Docker web service using the Dockerfile in `frame-watch-party/`.

1. In the Render dashboard, choose **New → Blueprint**.
2. Connect the `PRINCE-0101/Watch_Party` repository and deploy the Blueprint.
3. Open the HTTPS URL Render assigns to the service.

The backend reads Render's `PORT` setting and exposes `/health` for health checks. HTTPS is required for camera, microphone, and screen sharing on a hosted site. Keep the service to one instance because room state is stored in memory.

## Tests

The repository includes a WebSocket integration test and playback synchronization helper tests:

```bash
python frame-watch-party/tests/integration.py
node --test frame-watch-party/tests/sync.test.js
```

## Current scope and limitations

Room state is held in memory, so rooms, playlists, and chat are cleared when the backend restarts. The WebRTC lounge uses a peer-to-peer mesh intended for small groups; some networks may require a TURN server.

The app cannot bypass DRM, login requirements, or a provider's disabled-embedding restrictions. Browser autoplay rules can also require a participant to enable remote audio.

The complete source is in [`frame-watch-party/`](frame-watch-party/), with a [downloadable ZIP](frame-watch-party.zip). For architecture and deeper media-source notes, see the [detailed project README](frame-watch-party/README.md).

## Student details

- **Name:** Prince Tripathi
- **Registration No.:** 26BCE2659
