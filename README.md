# Messenger

A minimal real-time, WhatsApp-style web messenger built with Node.js, [ws](https://github.com/websockets/ws), and plain browser JavaScript. It has no frontend build step.

## Features

- Username-based login
- Online/offline presence
- Contacts and conversation search
- One-to-one real-time messaging
- Message history persisted to `data/messages.json`
- Timestamps
- Typing indicators
- Start chats with known or offline usernames
- Sending with `Enter`; `Shift + Enter` adds a new line

## Requirements

- Node.js 18 or newer
- npm

## Run

```sh
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). Open it in two browser windows or share `http://YOUR_COMPUTER_IP:3000` with someone on the same trusted network, choosing a different username in each session.

Optional environment variables:

- `PORT` — listening port (default `3000`)
- `HOST` — listening host (default `0.0.0.0`)
- `DATA_FILE` — message-history file (default `data/messages.json`)

```sh
PORT=3001 npm start
```

## Test

```sh
npm test
```

The smoke test starts a temporary server, connects two real WebSocket clients, verifies real-time delivery to both participants, and checks saved history.

## Current scope

This starter does **not** include authentication, end-to-end encryption, groups, photos/files, voice/video calls, read receipts, statuses, backups, mobile apps, or offline delivery. A username is not a verified identity, and messages are stored as plain JSON on the server. Anyone who can choose a username can access conversations involving that username. Do not use it for sensitive or production conversations.

## Possible next steps

- Accounts with passwords or phone verification
- Group chats
- Photos, files, voice messages, and reactions
- Read receipts and delivered/seen states
- Offline delivery
- End-to-end encryption
- Search within conversations
- Mobile apps
- PostgreSQL or another shared database
