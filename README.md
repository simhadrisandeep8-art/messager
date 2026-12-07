# Messenger

A real-time WhatsApp-style web messenger built with Node.js, [ws](https://github.com/websockets/ws), and plain browser JavaScript. No frontend build step required.

## Features

- **Authentication** — Username/password login and registration (bcrypt password hashing, JWT sessions)
- **One-to-one messaging** — Real-time chat via WebSockets
- **Group chats** — Create groups, add members, group messaging
- **Message history** — Persisted to disk (`data/`)
- **Online/offline presence** — See who's online
- **Typing indicators** — See when someone is typing
- **Read receipts** — ✓ delivered, ✓✓ read
- **Photo/media sharing** — Send images, video, and audio (base64, ~2MB limit)
- **Edit / delete messages** — Edit or delete your own messages
- **Avatar upload** — Upload a profile picture (stored in `public/uploads/avatars/`)
- **Account deletion** — Delete your account and all your messages (requires password confirmation)
- **Push notifications** — Web Push API via service worker (VAPID keys). Receive notifications even when the tab is closed
- **PWA** — Installable as a standalone app (`manifest.json` + `sw.js`)
- **Message replies** — Reply to specific messages
- **REST API** — `/register`, `/login`, `/me`, `/users`, `/subscribe-push`, `/unsubscribe-push`, `/upload-avatar`, `/vapid-public-key`

## Requirements

- Node.js 18 or newer
- npm

## Run locally

```sh
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000). Open two browser tabs with different usernames to test real-time chat.

## Environment variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | `3000` | Server port |
| `HOST` | `0.0.0.0` | Server host |
| `DATA_DIR` | `./data` | Directory for message/user data |
| `JWT_SECRET` | `change-me-in-production` | **Change this in production!** |
| `VAPID_PUBLIC_KEY` | (generated) | Public VAPID key for push notifications |
| `VAPID_PRIVATE_KEY` | (generated) | Private VAPID key for push notifications |
| `VAPID_SUBJECT` | `mailto:admin@messenger.local` | Contact email for VAPID |

Generate VAPID keys for production push notifications:

```sh
node -e "const {generateVAPIDKeys}=require('web-push');console.log(generateVAPIDKeys())"
```

## Test

```sh
npm test
```

Runs 3 integration tests covering auth, direct messages, groups, read receipts, edit, and delete.

## Deploy to Railway

1. Push code to GitHub
2. Create a new Railway project from the GitHub repo
3. Add environment variables: `PORT`, `HOST`, `DATA_DIR`, `JWT_SECRET`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`
4. Add a persistent disk mounted at your `DATA_DIR` (so chat history survives redeploys)
5. Deploy — Railway gives you a public HTTPS URL

## Current limitations

- No end-to-end encryption (messages are stored as plain text on the server)
- No read receipts for group messages (only direct)
- File attachments limited to ~2MB (base64 encoded)
- Push notifications require HTTPS in production (browsers block push on non-secure origins)
- Anyone who can guess a username can access messages sent to that username

Do not use for sensitive conversations until you add E2E encryption and stronger authentication.

## Possible next steps

- End-to-end encryption (Signal-style)
- Phone number verification
- Last seen / online status timestamps
- Message search within conversations
- Reactions (emoji)
- Voice/video calls (WebRTC)
- Native Android APK (Capacitor wrapper)
