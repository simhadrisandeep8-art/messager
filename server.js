const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, 'public');
const PUBLIC_ROOT = path.resolve(PUBLIC_DIR);
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'messages.json');
const MAX_MESSAGE_LENGTH = 4000;
const MAX_USERNAME_LENGTH = 32;
const MAX_STORED_MESSAGES = 5000;

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

const users = new Map();
const knownUsers = new Set();
let messages = [];

function normalizeUsername(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function validUsername(username) {
  return (
    username.length >= 1 &&
    username.length <= MAX_USERNAME_LENGTH &&
    !/[\u0000-\u001f\u007f]/.test(username)
  );
}

function safeSend(ws, payload) {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch (error) {
    console.error('Unable to send WebSocket message:', error.message);
  }
}

function sorted(values) {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function sendUserList() {
  const payload = {
    type: 'users',
    online: sorted(users.keys()),
    known: sorted(knownUsers),
  };

  for (const ws of users.values()) safeSend(ws, payload);
}

function conversationMessages(username, otherUsername) {
  return messages
    .filter(
      (message) =>
        (message.from === username && message.to === otherUsername) ||
        (message.from === otherUsername && message.to === username),
    )
    .sort((a, b) => a.timestamp - b.timestamp);
}

function rebuildKnownUsers() {
  for (const message of messages) {
    if (typeof message.from === 'string') knownUsers.add(message.from);
    if (typeof message.to === 'string') knownUsers.add(message.to);
  }
}

function loadMessages() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    if (Array.isArray(parsed)) messages = parsed;
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Unable to load message history:', error.message);
  }
  rebuildKnownUsers();
}

function saveMessages() {
  try {
    fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
    fs.writeFileSync(DATA_FILE, JSON.stringify(messages, null, 2));
  } catch (error) {
    console.error('Unable to save message history:', error.message);
  }
}

function sendError(ws, message) {
  safeSend(ws, { type: 'error', message });
}

function handleLogin(ws, requestedUsername) {
  if (ws.username) {
    sendError(ws, 'You are already logged in.');
    return;
  }

  const username = normalizeUsername(requestedUsername);
  if (!validUsername(username)) {
    sendError(ws, `Choose a username between 1 and ${MAX_USERNAME_LENGTH} characters.`);
    return;
  }

  const existing = users.get(username);
  if (existing && existing !== ws) {
    users.delete(username);
    existing.close(4001, 'This username was opened in another session.');
  }

  ws.username = username;
  users.set(username, ws);
  knownUsers.add(username);
  safeSend(ws, { type: 'login_ok', username });
  sendUserList();
}

function handleHistory(ws, requestedUsername) {
  const otherUsername = normalizeUsername(requestedUsername);
  if (!validUsername(otherUsername)) {
    sendError(ws, 'Choose a valid contact.');
    return;
  }

  safeSend(ws, {
    type: 'history',
    withUser: otherUsername,
    messages: conversationMessages(ws.username, otherUsername),
  });
}

function handleMessage(ws, payload) {
  const to = normalizeUsername(payload.to);
  const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, MAX_MESSAGE_LENGTH) : '';

  if (!validUsername(to)) {
    sendError(ws, 'Choose a valid recipient.');
    return;
  }
  if (to === ws.username) {
    sendError(ws, 'You cannot send a message to yourself.');
    return;
  }
  if (!text) {
    sendError(ws, 'Enter a message.');
    return;
  }

  const message = {
    id: randomUUID(),
    from: ws.username,
    to,
    text,
    timestamp: Date.now(),
  };

  messages.push(message);
  if (messages.length > MAX_STORED_MESSAGES) messages = messages.slice(-MAX_STORED_MESSAGES);
  knownUsers.add(to);
  knownUsers.add(ws.username);
  saveMessages();

  safeSend(ws, { type: 'message', message });
  const recipient = users.get(to);
  if (recipient && recipient !== ws) safeSend(recipient, { type: 'message', message });
  sendUserList();
}

function handleTyping(ws, payload) {
  const to = normalizeUsername(payload.to);
  const recipient = users.get(to);
  if (!recipient) return;
  safeSend(recipient, {
    type: 'typing',
    from: ws.username,
    isTyping: payload.isTyping === true,
  });
}

function handlePayload(ws, payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.type !== 'string') {
    sendError(ws, 'Invalid message.');
    return;
  }

  if (payload.type === 'login') {
    handleLogin(ws, payload.username);
    return;
  }

  if (!ws.username) {
    sendError(ws, 'Please log in first.');
    return;
  }

  switch (payload.type) {
    case 'history':
      handleHistory(ws, payload.withUser);
      break;
    case 'message':
      handleMessage(ws, payload);
      break;
    case 'typing':
      handleTyping(ws, payload);
      break;
    default:
      sendError(ws, 'Unknown message type.');
  }
}

function serveStatic(request, response) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end('Bad request');
    return;
  }

  if (pathname === '/') pathname = '/index.html';
  const requestedPath = pathname.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_ROOT, requestedPath);

  if (filePath !== PUBLIC_ROOT && !filePath.startsWith(PUBLIC_ROOT + path.sep)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, contents) => {
    if (error) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream' });
    response.end(contents);
  });
}

const server = http.createServer(serveStatic);
const wss = new WebSocketServer({ server, maxPayload: 64 * 1024 });

wss.on('connection', (ws) => {
  ws.on('message', (raw, isBinary) => {
    if (isBinary) {
      sendError(ws, 'Binary messages are not supported.');
      return;
    }

    let payload;
    try {
      payload = JSON.parse(raw.toString());
    } catch {
      sendError(ws, 'Invalid JSON.');
      return;
    }
    handlePayload(ws, payload);
  });

  ws.on('close', () => {
    if (ws.username && users.get(ws.username) === ws) {
      users.delete(ws.username);
      sendUserList();
    }
  });
});

loadMessages();

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Messenger listening on http://localhost:${PORT}`);
    console.log('No authentication or end-to-end encryption; run only in a trusted environment.');
  });
}

module.exports = { server, wss, messages, users, knownUsers };
