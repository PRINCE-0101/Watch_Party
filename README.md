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

## Run locally

**Prerequisite:** Python 3.12 or newer.

```bash
python -m pip install -r frame-watch-party/requirements.txt
python frame-watch-party/server_v5.py
```

Open http://localhost:8000. Create a room in one browser, then join it from another browser or device with the six-character room code. Camera, microphone, and screen-sharing access works on localhost; an internet deployment needs HTTPS for these browser features.

## Tests

The repository includes a WebSocket integration test and playback synchronization helper tests:

```bash
python frame-watch-party/tests/integration.py
node --test frame-watch-party/tests/sync.test.js
```

## Current scope and limitations

Room state is held in memory, so rooms, playlists, and chat are cleared when the backend restarts. Run a single backend instance for a demo. The WebRTC lounge uses a peer-to-peer mesh intended for small groups; some networks may require a TURN server.

The app cannot bypass DRM, login requirements, or a provider's disabled-embedding restrictions. Browser autoplay rules can also require a participant to enable remote audio.

For more setup, architecture, media-source notes, and deployment details, see the [detailed project README](frame-watch-party/README.md).

## Student details

- **Name:** Prince Tripathi
- **Registration No.:** 26BCE2659
