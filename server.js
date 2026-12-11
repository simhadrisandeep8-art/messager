const http = require('http');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const webpush = require('web-push');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const JWT_SECRET = process.env.JWT_SECRET || 'change-me-in-production';
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(__dirname, 'public', 'uploads');
const AVATAR_DIR = path.join(UPLOAD_DIR, 'avatars');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const GROUPS_FILE = path.join(DATA_DIR, 'groups.json');
const MESSAGES_FILE = path.join(DATA_DIR, 'messages.json');
const PUSH_SUBS_FILE = path.join(DATA_DIR, 'push-subscriptions.json');

// Active WebRTC call signaling state (in-memory)
const calls = new Map(); // callId -> { caller, callee, callerSocketId, calleeSocketId }
const socketToUser = new Map(); // ws -> username (reverse lookup helper)
const MAX_MESSAGE_LENGTH = 4000;
const MAX_USERNAME_LENGTH = 32;
const MAX_BASE64_CHARS = 2 * 1024 * 1024; // ~2MB base64
const MAX_STORED_MESSAGES = 5000;
const AUTH_TIMEOUT_MS = 10000;

const MIME_TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
};

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(AVATAR_DIR, { recursive: true });
}

function loadJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code !== 'ENOENT') console.error(`Unable to load ${file}:`, error.message);
    return fallback;
  }
}

function saveJSON(file, data) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error(`Unable to save ${file}:`, error.message);
  }
}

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

function validPassword(password) {
  return typeof password === 'string' && password.length >= 6 && password.length <= 128;
}

function hashPassword(password) {
  return bcrypt.hashSync(password, 10);
}

function verifyPassword(password, hash) {
  return bcrypt.compareSync(password, hash);
}

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
}

function verifyToken(token) {
  return jwt.verify(token, JWT_SECRET);
}

// ---------- VAPID keys for push notifications ----------
let vapidPublicKeyForClient = null;
const vapidPublicKeyEnv = process.env.VAPID_PUBLIC_KEY;
const vapidPrivateKeyEnv = process.env.VAPID_PRIVATE_KEY;

if (vapidPublicKeyEnv && vapidPrivateKeyEnv) {
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || 'mailto:admin@messenger.local',
    vapidPublicKeyEnv,
    vapidPrivateKeyEnv
  );
  vapidPublicKeyForClient = vapidPublicKeyEnv;
  console.log('Using provided VAPID keys.');
} else {
  const generated = webpush.generateVAPIDKeys();
  webpush.setVapidDetails(
    'mailto:admin@messenger.local',
    generated.publicKey,
    generated.privateKey
  );
  vapidPublicKeyForClient = generated.publicKey;
  console.log('Generated temporary VAPID keys. Set VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY for production.');
  console.log('VAPID_PUBLIC_KEY=', generated.publicKey);
  console.log('VAPID_PRIVATE_KEY=', generated.privateKey);
}

const users = loadJSON(USERS_FILE, {});
const groups = loadJSON(GROUPS_FILE, {});
let messages = loadJSON(MESSAGES_FILE, []);
const pushSubscriptions = loadJSON(PUSH_SUBS_FILE, {}); // username -> PushSubscription

function persist() {
  saveJSON(USERS_FILE, users);
  saveJSON(GROUPS_FILE, groups);
  saveJSON(MESSAGES_FILE, messages);
  saveJSON(PUSH_SUBS_FILE, pushSubscriptions);
}

const wsClients = new Map(); // username -> WebSocket

function sorted(values) {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function safeSend(ws, payload) {
  if (ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch (error) {
    console.error('Unable to send WebSocket message:', error.message);
  }
}

function broadcastUserList() {
  const online = sorted(wsClients.keys());
  const allUsers = sorted(Object.keys(users));
  const payload = { type: 'users', online, all: allUsers };
  for (const ws of wsClients.values()) safeSend(ws, payload);
}

function conversationMessages(username, otherUsername, isGroup = false) {
  return messages
    .filter((message) => {
      if (isGroup) {
        return message.to === otherUsername && message.type !== 'system';
      }
      return (
        (message.from === username && message.to === otherUsername) ||
        (message.from === otherUsername && message.to === username)
      );
    })
    .sort((a, b) => a.timestamp - b.timestamp);
}

function sendError(ws, message) {
  safeSend(ws, { type: 'error', message });
}

function requireAuth(ws) {
  if (!ws.user) {
    sendError(ws, 'Not authenticated.');
    return false;
  }
  return true;
}

async function sendPushNotification(username, payload) {
  const sub = pushSubscriptions[username];
  if (!sub) return;
  if (!vapidPublicKeyForClient) return;
  try {
    await webpush.sendNotification(
      sub,
      JSON.stringify(payload),
      {
        vapidDetails: {
          subject: process.env.VAPID_SUBJECT || 'mailto:admin@messenger.local',
          publicKey: vapidPublicKeyEnv || webpush.generateVAPIDKeys().publicKey,
          privateKey: vapidPrivateKeyEnv || webpush.generateVAPIDKeys().privateKey,
        },
        TTL: 86400,
      }
    );
  } catch (error) {
    if (error.statusCode === 410 || error.statusCode === 404) {
      // Subscription expired, remove it
      delete pushSubscriptions[username];
      persist();
    }
    console.error(`Push notification failed for ${username}:`, error.message);
  }
}

function handleLogin(ws, { username, password }) {
  if (ws.user) {
    sendError(ws, 'Already authenticated.');
    return;
  }

  const user = users[username];
  if (!user || !verifyPassword(password, user.passwordHash)) {
    sendError(ws, 'Invalid username or password.');
    return;
  }

  const existing = wsClients.get(username);
  if (existing && existing !== ws) {
    existing.close(4001, 'Logged in from another session.');
  }

  ws.user = username;
  wsClients.set(username, ws);
  users[username].lastSeen = Date.now();
  persist();

  safeSend(ws, {
    type: 'auth_ok',
    username,
    token: signToken({ username }),
    user: users[username],
    vapidPublicKey: vapidPublicKeyForClient,
  });
  broadcastUserList();
}

function handleRegister(ws, { username, password, displayName }) {
  if (ws.user) {
    sendError(ws, 'Already authenticated.');
    return;
  }

  const user = normalizeUsername(username);
  if (!validUsername(user)) {
    sendError(ws, `Choose a username between 1 and ${MAX_USERNAME_LENGTH} characters.`);
    return;
  }
  if (!validPassword(password)) {
    sendError(ws, 'Password must be between 6 and 128 characters.');
    return;
  }
  if (users[user]) {
    sendError(ws, 'Username already taken.');
    return;
  }

  users[user] = {
    username: user,
    passwordHash: hashPassword(password),
    displayName: displayName || user,
    avatarColor: `hsl(${Math.floor(Math.random() * 360)}, 70%, 65%)`,
    avatarUrl: null,
    createdAt: Date.now(),
    lastSeen: Date.now(),
  };
  persist();

  ws.user = user;
  wsClients.set(user, ws);
  safeSend(ws, {
    type: 'auth_ok',
    username: user,
    token: signToken({ username: user }),
    user: users[user],
    vapidPublicKey: vapidPublicKeyForClient,
  });
  broadcastUserList();
}

function handleHistory(ws, { withUser, isGroup }) {
  if (!requireAuth(ws)) return;

  if (!withUser) {
    sendError(ws, 'Choose a contact or group.');
    return;
  }

  if (isGroup) {
    const group = groups[withUser];
    if (!group || !group.members.includes(ws.user)) {
      sendError(ws, 'You are not a member of this group.');
      return;
    }
  }

  safeSend(ws, {
    type: 'history',
    withUser,
    isGroup: !!isGroup,
    messages: conversationMessages(ws.user, withUser, isGroup),
  });
}

function handleMessage(ws, payload) {
  if (!requireAuth(ws)) return;

  const to = payload.to;
  const text = typeof payload.text === 'string' ? payload.text.trim().slice(0, MAX_MESSAGE_LENGTH) : '';
  const isGroup = payload.isGroup === true;
  const file = payload.file;
  const replyTo = payload.replyTo;
  const clientId = typeof payload.clientId === 'string' ? payload.clientId.slice(0, 100) : null;

  if (!to) {
    sendError(ws, 'Choose a recipient.');
    return;
  }
  if (!text && !file) {
    sendError(ws, 'Enter a message.');
    return;
  }
  if (text && text.length > MAX_MESSAGE_LENGTH) {
    sendError(ws, 'Message too long.');
    return;
  }
  if (isGroup) {
    const group = groups[to];
    if (!group || !group.members.includes(ws.user)) {
      sendError(ws, 'You are not a member of this group.');
      return;
    }
  } else {
    if (!users[to]) {
      sendError(ws, 'User not found.');
      return;
    }
    if (to === ws.user) {
      sendError(ws, 'You cannot message yourself.');
      return;
    }
  }

  if (file) {
    if (!file.name || !file.dataUrl || !file.mimeType) {
      sendError(ws, 'Invalid file.');
      return;
    }
    if (file.dataUrl.length > MAX_BASE64_CHARS) {
      sendError(ws, 'File too large.');
      return;
    }
  }

  const message = {
    id: randomUUID(),
    clientId,
    from: ws.user,
    to,
    text,
    file: file || null,
    replyTo: replyTo || null,
    timestamp: Date.now(),
    readBy: [ws.user],
    editedAt: null,
    deletedAt: null,
  };

  messages.push(message);
  if (messages.length > MAX_STORED_MESSAGES) messages = messages.slice(-MAX_STORED_MESSAGES);
  persist();

  const out = { type: 'message', message };
  safeSend(ws, out);

  if (isGroup) {
    for (const member of groups[to].members) {
      if (member !== ws.user) {
        const recipient = wsClients.get(member);
        if (recipient) safeSend(recipient, out);
        else sendPushNotification(member, {
          type: 'push_message',
          group: to,
          from: ws.user,
          text: text || '[Media]',
          messageId: message.id,
        });
      }
    }
  } else {
    const recipient = wsClients.get(to);
    if (recipient) safeSend(recipient, out);
    else sendPushNotification(to, {
      type: 'push_message',
      from: ws.user,
      text: text || '[Media]',
      messageId: message.id,
    });
  }

  broadcastUserList();
}

function handleRead(ws, { messageId }) {
  if (!requireAuth(ws)) return;
  const message = messages.find((m) => m.id === messageId);
  if (!message) return;
  if (!message.readBy.includes(ws.user)) message.readBy.push(ws.user);
  persist();
  safeSend(ws, { type: 'read', messageId, by: ws.user });

  if (message.from !== ws.user) {
    const sender = wsClients.get(message.from);
    if (sender) safeSend(sender, { type: 'read', messageId, by: ws.user });
  }
}

function handleTyping(ws, { to, isTyping, isGroup }) {
  if (!requireAuth(ws)) return;
  if (isGroup) {
    const group = groups[to];
    if (!group || !group.members.includes(ws.user)) return;
    for (const member of group.members) {
      if (member !== ws.user) {
        const recipient = wsClients.get(member);
        if (recipient)
          safeSend(recipient, {
            type: 'typing',
            from: ws.user,
            to,
            isTyping: isTyping === true,
            isGroup: true,
          });
      }
    }
  } else {
    const recipient = wsClients.get(to);
    if (recipient)
      safeSend(recipient, {
        type: 'typing',
        from: ws.user,
        to,
        isTyping: isTyping === true,
        isGroup: false,
      });
  }
}

function handleCreateGroup(ws, { name, members }) {
  if (!requireAuth(ws)) return;
  if (!name || name.trim().length < 1 || name.trim().length > 50) {
    sendError(ws, 'Group name must be 1-50 characters.');
    return;
  }
  const memberList = Array.isArray(members) ? members : [];
  if (!memberList.includes(ws.user)) memberList.push(ws.user);
  for (const m of memberList) {
    if (!users[m]) {
      sendError(ws, `User ${m} not found.`);
      return;
    }
  }

  const id = randomUUID();
  groups[id] = {
    id,
    name: name.trim(),
    owner: ws.user,
    members: memberList,
    createdAt: Date.now(),
  };
  persist();
  safeSend(ws, { type: 'group_created', group: groups[id] });
  broadcastUserList();
}

function handleGetGroups(ws) {
  if (!requireAuth(ws)) return;
  const myGroups = Object.values(groups).filter((g) => g.members.includes(ws.user));
  safeSend(ws, { type: 'groups', groups: myGroups });
}

function handleEditMessage(ws, { messageId, text }) {
  if (!requireAuth(ws)) return;
  const message = messages.find((m) => m.id === messageId);
  if (!message) {
    sendError(ws, 'Message not found.');
    return;
  }
  if (message.from !== ws.user) {
    sendError(ws, 'You can only edit your own messages.');
    return;
  }
  if (message.deletedAt) {
    sendError(ws, 'Cannot edit a deleted message.');
    return;
  }
  if (!text || text.length > MAX_MESSAGE_LENGTH) {
    sendError(ws, 'Invalid message text.');
    return;
  }
  message.text = text.trim();
  message.editedAt = Date.now();
  persist();
  safeSend(ws, { type: 'message_edited', messageId, text: message.text, editedAt: message.editedAt });
  const recipient = wsClients.get(message.to);
  if (recipient) safeSend(recipient, { type: 'message_edited', messageId, text: message.text, editedAt: message.editedAt });
}

function handleDeleteMessage(ws, { messageId }) {
  if (!requireAuth(ws)) return;
  const message = messages.find((m) => m.id === messageId);
  if (!message) {
    sendError(ws, 'Message not found.');
    return;
  }
  if (message.from !== ws.user) {
    sendError(ws, 'You can only delete your own messages.');
    return;
  }
  message.deletedAt = Date.now();
  message.text = '';
  persist();
  safeSend(ws, { type: 'message_deleted', messageId });
  const recipient = wsClients.get(message.to);
  if (recipient) safeSend(recipient, { type: 'message_deleted', messageId });
}

function handleUploadAvatar(ws, { username, avatarDataUrl }) {
  if (!requireAuth(ws)) return;
  if (username !== ws.user) {
    sendError(ws, 'Cannot upload avatar for another user.');
    return;
  }
  if (!avatarDataUrl || !avatarDataUrl.startsWith('data:')) {
    sendError(ws, 'Invalid avatar image.');
    return;
  }

  const match = avatarDataUrl.match(/^data:([^;]+);base64,(.*)$/);
  if (!match) {
    sendError(ws, 'Invalid avatar image format.');
    return;
  }
  const mimeType = match[1];
  const base64 = match[2];
  if (!mimeType.startsWith('image/')) {
    sendError(ws, 'Avatar must be an image.');
    return;
  }
  if (base64.length > MAX_BASE64_CHARS) {
    sendError(ws, 'Avatar too large.');
    return;
  }

  const buffer = Buffer.from(base64, 'base64');
  const ext = mimeType.split('/')[1] || 'png';
  const fileName = `${username}.${ext}`;
  const filePath = path.join(AVATAR_DIR, fileName);

  try {
    fs.writeFileSync(filePath, buffer);
    users[ws.user].avatarUrl = `/uploads/avatars/${fileName}`;
    persist();
    safeSend(ws, {
      type: 'avatar_updated',
      avatarUrl: users[ws.user].avatarUrl,
    });
    broadcastUserList();
  } catch (error) {
    console.error('Avatar upload failed:', error.message);
    sendError(ws, 'Failed to save avatar.');
  }
}

function handleDeleteAccount(ws, { username, password }) {
  if (!requireAuth(ws)) return;
  if (username !== ws.user) {
    sendError(ws, 'Cannot delete another user\'s account.');
    return;
  }
  if (!users[username] || !verifyPassword(password, users[username].passwordHash)) {
    sendError(ws, 'Invalid password.');
    return;
  }

  delete users[username];
  delete pushSubscriptions[username];

  for (const [gid, g] of Object.entries(groups)) {
    g.members = g.members.filter((m) => m !== username);
    if (g.owner === username) g.owner = g.members[0] || null;
    if (g.members.length === 0) delete groups[gid];
  }

  for (const m of messages) {
    if (m.from === username) {
      m.deletedAt = Date.now();
      m.text = '[Account deleted]';
    }
  }

  persist();

  if (wsClients.get(username) === ws) {
    wsClients.delete(username);
    ws.close(4010, 'Account deleted.');
  }

  broadcastUserList();
  safeSend(ws, { type: 'account_deleted' });
}

// ---------- WebRTC call signaling ----------

function getPeerSocket(username) {
  const peerWs = wsClients.get(username);
  return peerWs || null;
}

function handleCallInvite(ws, { callId, to, type, offer }) {
  if (!requireAuth(ws)) return;
  const caller = ws.user;
  if (!callId || !to || !type) {
    sendError(ws, 'Invalid call invite.');
    return;
  }
  if (to === caller) {
    sendError(ws, 'Cannot call yourself.');
    return;
  }
  if (!users[to]) {
    sendError(ws, 'User not found.');
    return;
  }
  // Reject if callee is already on a call
  for (const [, c] of calls) {
    if (c.callee === to || c.caller === to) {
      safeSend(ws, { type: 'call_busy', callId, to });
      return;
    }
  }
  // Track the call
  calls.set(callId, {
    caller,
    callee: to,
    type: type === 'video' ? 'video' : 'audio',
    callerWs: ws,
    calleeWs: null,
  });
  const peer = getPeerSocket(to);
  if (peer) {
    safeSend(peer, {
      type: 'call_invite',
      callId,
      from: caller,
      callType: type === 'video' ? 'video' : 'audio',
      offer: offer || null,
    });
  } else {
    safeSend(ws, { type: 'call_busy', callId, to, reason: 'User offline' });
    calls.delete(callId);
  }
}

function handleCallAnswer(ws, { callId, answer }) {
  if (!requireAuth(ws)) return;
  const call = calls.get(callId);
  if (!call) {
    sendError(ws, 'Call not found.');
    return;
  }
  if (ws.user !== call.callee) {
    sendError(ws, 'Not a participant in this call.');
    return;
  }
  call.calleeWs = ws;
  const peer = getPeerSocket(call.caller);
  if (peer) {
    safeSend(peer, { type: 'call_answer', callId, answer });
  }
}

function handleCallICECandidate(ws, { callId, candidate, to }) {
  if (!requireAuth(ws)) return;
  const call = calls.get(callId);
  if (!call) {
    sendError(ws, 'Call not found.');
    return;
  }
  if (ws.user !== call.caller && ws.user !== call.callee) {
    sendError(ws, 'Not a participant in this call.');
    return;
  }
  const target = to === call.caller ? call.callee : call.caller;
  const peer = getPeerSocket(target);
  if (peer) {
    safeSend(peer, { type: 'call_ice_candidate', callId, candidate, from: ws.user });
  }
}

function handleCallEnd(ws, { callId }) {
  if (!requireAuth(ws)) return;
  const call = calls.get(callId);
  if (!call) return;
  if (ws.user !== call.caller && ws.user !== call.callee) return;
  const peerUsername = ws.user === call.caller ? call.callee : call.caller;
  const peer = getPeerSocket(peerUsername);
  if (peer) {
    safeSend(peer, { type: 'call_end', callId, endedBy: ws.user });
  }
  calls.delete(callId);
}

function handlePayload(ws, payload) {
  if (!payload || typeof payload !== 'object' || typeof payload.type !== 'string') {
    sendError(ws, 'Invalid message.');
    return;
  }

  const unauthenticatedTypes = ['login', 'register', 'auth'];
  if (!unauthenticatedTypes.includes(payload.type)) {
    if (!ws.user) {
      sendError(ws, 'Please authenticate first.');
      return;
    }
  }

  switch (payload.type) {
    case 'auth':
      handleWebSocketAuth(ws, payload);
      break;
    case 'login':
      handleLogin(ws, payload);
      break;
    case 'register':
      handleRegister(ws, payload);
      break;
    case 'history':
      handleHistory(ws, payload);
      break;
    case 'message':
      handleMessage(ws, payload);
      break;
    case 'read':
      handleRead(ws, payload);
      break;
    case 'typing':
      handleTyping(ws, payload);
      break;
    case 'create_group':
      handleCreateGroup(ws, payload);
      break;
    case 'get_groups':
      handleGetGroups(ws);
      break;
    case 'edit_message':
      handleEditMessage(ws, payload);
      break;
    case 'delete_message':
      handleDeleteMessage(ws, payload);
      break;
    case 'upload_avatar':
      handleUploadAvatar(ws, payload);
      break;
    case 'delete_account':
      handleDeleteAccount(ws, payload);
      break;
    case 'call_invite':
      handleCallInvite(ws, payload);
      break;
    case 'call_answer':
      handleCallAnswer(ws, payload);
      break;
    case 'call_ice_candidate':
      handleCallICECandidate(ws, payload);
      break;
    case 'call_end':
      handleCallEnd(ws, payload);
      break;
    default:
      sendError(ws, 'Unknown message type.');
  }
}

function handleWebSocketAuth(ws, { token }) {
  if (ws.user) {
    sendError(ws, 'Already authenticated.');
    return;
  }
  try {
    const decoded = verifyToken(token);
    const user = users[decoded.username];
    if (!user) {
      sendError(ws, 'Invalid token.');
      return;
    }
    const existing = wsClients.get(decoded.username);
    if (existing && existing !== ws) {
      existing.close(4001, 'Logged in from another session.');
    }
    ws.user = decoded.username;
    wsClients.set(decoded.username, ws);
    users[decoded.username].lastSeen = Date.now();
    persist();
    safeSend(ws, {
      type: 'auth_ok',
      username: decoded.username,
      token: signToken({ username: decoded.username }),
      user: users[decoded.username],
      vapidPublicKey: vapidPublicKeyForClient,
    });
    broadcastUserList();
  } catch {
    sendError(ws, 'Invalid or expired token.');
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
  const filePath = path.resolve(__dirname, 'public', requestedPath);

  if (filePath !== path.resolve(__dirname, 'public') && !filePath.startsWith(path.resolve(__dirname, 'public') + path.sep)) {
    response.writeHead(403).end('Forbidden');
    return;
  }

  fs.readFile(filePath, (error, contents) => {
    if (error) {
      response.writeHead(404).end('Not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
    if (ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json') {
      headers['Cache-Control'] = 'no-store, no-cache, must-revalidate, proxy-revalidate';
      headers['Pragma'] = 'no-cache';
      headers['Expires'] = '0';
    }
    response.writeHead(200, headers);
    response.end(contents);
  });
}

function sendJSON(response, status, object) {
  response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(object));
}

const server = http.createServer((req, res) => {
  const url = req.url;

  if (req.method === 'GET' && url === '/__version') {
    return sendJSON(res, 200, { ok: true, version: 'avatar-fix-v16' });
  }

  // ---- Auth API ----
  if (req.method === 'POST' && url === '/register') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const user = normalizeUsername(payload.username);
        if (!validUsername(user)) {
          return sendJSON(res, 400, { error: 'Invalid username.' });
        }
        if (!validPassword(payload.password)) {
          return sendJSON(res, 400, { error: 'Invalid password.' });
        }
        if (users[user]) {
          return sendJSON(res, 409, { error: 'Username taken.' });
        }
        users[user] = {
          username: user,
          passwordHash: hashPassword(payload.password),
          displayName: payload.displayName || user,
          avatarColor: `hsl(${Math.floor(Math.random() * 360)}, 70%, 65%)`,
          avatarUrl: null,
          createdAt: Date.now(),
          lastSeen: Date.now(),
        };
        persist();
        return sendJSON(res, 200, { ok: true, token: signToken({ username: user }), user: users[user] });
      } catch {
        return sendJSON(res, 400, { error: 'Invalid JSON.' });
      }
    });
    return;
  }

  if (req.method === 'POST' && url === '/login') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const user = users[payload.username];
        if (!user || !verifyPassword(payload.password, user.passwordHash)) {
          return sendJSON(res, 401, { error: 'Invalid credentials.' });
        }
        user.lastSeen = Date.now();
        persist();
        return sendJSON(res, 200, { ok: true, token: signToken({ username: payload.username }), user });
      } catch {
        return sendJSON(res, 400, { error: 'Invalid JSON.' });
      }
    });
    return;
  }

  if (req.method === 'GET' && url === '/me') {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) {
      return sendJSON(res, 401, { error: 'Unauthorized' });
    }
    try {
      const decoded = verifyToken(token);
      const user = users[decoded.username];
      if (!user) {
        return sendJSON(res, 401, { error: 'Unauthorized' });
      }
      return sendJSON(res, 200, user);
    } catch {
      return sendJSON(res, 401, { error: 'Unauthorized' });
    }
  }

  // ---- Users API (public profiles, no passwords) ----
  if (req.method === 'GET' && url === '/users') {
    const list = Object.values(users).map((u) => ({
      username: u.username,
      displayName: u.displayName,
      avatarUrl: u.avatarUrl || null,
      avatarColor: u.avatarColor,
    }));
    return sendJSON(res, 200, list);
  }

  // ---- Conversation summaries for logged-in user ----
  if (req.method === 'GET' && url === '/conversations') {
    const auth = req.headers.authorization || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
    if (!token) return sendJSON(res, 401, { error: 'Unauthorized' });
    try {
      const decoded = verifyToken(token);
      const username = decoded.username;
      if (!users[username]) return sendJSON(res, 401, { error: 'Unauthorized' });

      const directMap = new Map();
      const groupMap = new Map();

      for (const m of messages) {
        if (!m || m.deletedAt) continue;
        const isGroup = !!groups[m.to];
        if (isGroup) {
          const g = groups[m.to];
          if (!g || !g.members.includes(username)) continue;
          const prev = groupMap.get(m.to);
          if (!prev || m.timestamp >= prev.timestamp) {
            groupMap.set(m.to, {
              id: m.to,
              name: g.name,
              lastText: m.file ? '[Media]' : (m.text || ''),
              timestamp: m.timestamp,
              from: m.from,
            });
          }
        } else {
          if (m.from !== username && m.to !== username) continue;
          const other = m.from === username ? m.to : m.from;
          if (!users[other]) continue;
          const prev = directMap.get(other);
          if (!prev || m.timestamp >= prev.timestamp) {
            directMap.set(other, {
              username: other,
              lastText: m.file ? '[Media]' : (m.text || ''),
              timestamp: m.timestamp,
              from: m.from,
            });
          }
        }
      }

      return sendJSON(res, 200, {
        direct: [...directMap.values()].sort((a,b) => b.timestamp - a.timestamp),
        groups: [...groupMap.values()].sort((a,b) => b.timestamp - a.timestamp),
      });
    } catch {
      return sendJSON(res, 401, { error: 'Unauthorized' });
    }
  }

  // ---- Push subscription API ----
  if (req.method === 'GET' && url === '/vapid-public-key') {
    return sendJSON(res, 200, { publicKey: vapidPublicKeyForClient });
  }

  if (req.method === 'POST' && url === '/subscribe-push') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const username = payload.username;
        const subscription = payload.subscription;
        if (!username || !subscription) {
          return sendJSON(res, 400, { error: 'Missing username or subscription.' });
        }
        const user = users[username];
        if (!user) {
          return sendJSON(res, 404, { error: 'User not found.' });
        }
        pushSubscriptions[username] = subscription;
        persist();
        return sendJSON(res, 200, { ok: true });
      } catch {
        return sendJSON(res, 400, { error: 'Invalid JSON.' });
      }
    });
    return;
  }

  if (req.method === 'POST' && url === '/unsubscribe-push') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const username = payload.username;
        if (username && pushSubscriptions[username]) {
          delete pushSubscriptions[username];
          persist();
        }
        return sendJSON(res, 200, { ok: true });
      } catch {
        return sendJSON(res, 400, { error: 'Invalid JSON.' });
      }
    });
    return;
  }

  // ---- Avatar upload API ----
  if (req.method === 'POST' && url === '/upload-avatar') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; if (body.length > 4 * 1024 * 1024) req.destroy(); });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body || '{}');
        const username = normalizeUsername(payload.username);
        const avatarDataUrl = payload.avatarDataUrl;
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
        if (!token) return sendJSON(res, 401, { error: 'Unauthorized. Please log in again.' });
        let decoded;
        try { decoded = verifyToken(token); } catch { return sendJSON(res, 401, { error: 'Invalid session. Please log in again.' }); }
        if (!username || !avatarDataUrl) {
          return sendJSON(res, 400, { error: 'Missing username or avatar.' });
        }
        if (decoded.username !== username) {
          return sendJSON(res, 403, { error: 'Cannot change another user avatar.' });
        }
        const user = users[username];
        if (!user) {
          return sendJSON(res, 404, { error: 'User not found.' });
        }
        const match = String(avatarDataUrl).match(/^data:([^;]+);base64,(.*)$/);
        if (!match) {
          return sendJSON(res, 400, { error: 'Invalid avatar format.' });
        }
        const mimeType = match[1];
        const base64 = match[2];
        if (!mimeType.startsWith('image/')) {
          return sendJSON(res, 400, { error: 'Avatar must be an image.' });
        }
        if (base64.length > MAX_BASE64_CHARS) {
          return sendJSON(res, 400, { error: 'Avatar too large. Try a smaller photo.' });
        }
        const buffer = Buffer.from(base64, 'base64');
        const ext = (mimeType.split('/')[1] || 'png').replace(/[^a-z0-9]/gi,'').toLowerCase() || 'png';
        const fileName = `${username}.${ext}`;
        const filePath = path.join(AVATAR_DIR, fileName);
        fs.writeFileSync(filePath, buffer);
        user.avatarUrl = `/uploads/avatars/${fileName}?v=${Date.now()}`;
        persist();
        broadcastUserList();
        return sendJSON(res, 200, { ok: true, avatarUrl: user.avatarUrl });
      } catch (error) {
        console.error('Avatar upload failed:', error.message);
        return sendJSON(res, 500, { error: 'Failed to save avatar.' });
      }
    });
    return;
  }

  // ---- Account settings API (change password, update profile) ----
  if (req.method === 'POST' && url === '/account') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
        if (!token) return sendJSON(res, 401, { error: 'Unauthorized' });
        try {
          const decoded = verifyToken(token);
          if (decoded.username !== payload.username) {
            return sendJSON(res, 403, { error: 'Cannot modify another account.' });
          }
          const user = users[payload.username];
          if (!user) return sendJSON(res, 404, { error: 'User not found.' });

          if (payload.action === 'change_password') {
            const oldPwd = payload.oldPassword || '';
            const newPwd = payload.newPassword || '';
            if (!oldPwd || !newPwd) {
              return sendJSON(res, 400, { error: 'Missing password fields.' });
            }
            if (newPwd.length < 6 || newPwd.length > 128) {
              return sendJSON(res, 400, { error: 'New password must be 6-128 characters.' });
            }
            if (!verifyPassword(oldPwd, user.passwordHash)) {
              return sendJSON(res, 401, { error: 'Current password is incorrect.' });
            }
            user.passwordHash = hashPassword(newPwd);
            persist();
            return sendJSON(res, 200, { ok: true });
          }

          if (payload.action === 'update_profile') {
            const displayName = payload.displayName || '';
            if (displayName.length > 50) {
              return sendJSON(res, 400, { error: 'Display name too long.' });
            }
            if (displayName) {
              user.displayName = displayName;
              persist();
            }
            return sendJSON(res, 200, { ok: true, user });
          }

          return sendJSON(res, 400, { error: 'Unknown action.' });
        } catch {
          return sendJSON(res, 401, { error: 'Invalid token.' });
        }
      } catch {
        return sendJSON(res, 400, { error: 'Invalid JSON.' });
      }
    });
    return;
  }

  // ---- Delete account API ----
  if (req.method === 'DELETE' && url === '/account') {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      try {
        const payload = JSON.parse(body);
        const auth = req.headers.authorization || '';
        const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
        if (!token) return sendJSON(res, 401, { error: 'Unauthorized' });
        try {
          const decoded = verifyToken(token);
          if (decoded.username !== payload.username) {
            return sendJSON(res, 403, { error: 'Cannot delete another account.' });
          }
          if (!users[payload.username] || !verifyPassword(payload.password, users[payload.username].passwordHash)) {
            return sendJSON(res, 401, { error: 'Invalid password.' });
          }
          delete users[payload.username];
          delete pushSubscriptions[payload.username];
          for (const [gid, g] of Object.entries(groups)) {
            g.members = g.members.filter((m) => m !== payload.username);
            if (g.owner === payload.username) g.owner = g.members[0] || null;
            if (g.members.length === 0) delete groups[gid];
          }
          for (const m of messages) {
            if (m.from === payload.username) {
              m.deletedAt = Date.now();
              m.text = '[Account deleted]';
            }
          }
          persist();
          return sendJSON(res, 200, { ok: true });
        } catch {
          return sendJSON(res, 401, { error: 'Invalid token.' });
        }
      } catch {
        return sendJSON(res, 400, { error: 'Invalid JSON.' });
      }
    });
    return;
  }

  serveStatic(req, res);
});

const wss = new WebSocketServer({ server, maxPayload: 4 * 1024 * 1024 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
  let authenticated = false;
  const authTimer = setTimeout(() => {
    if (!authenticated) {
      ws.close(4003, 'Authentication required.');
    }
  }, AUTH_TIMEOUT_MS);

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

    if (payload.type === 'login' || payload.type === 'register' || payload.type === 'auth') {
      clearTimeout(authTimer);
      authenticated = true;
      handlePayload(ws, payload);
      return;
    }

    if (!ws.user) {
      sendError(ws, 'Please authenticate first.');
      return;
    }

    authenticated = true;
    clearTimeout(authTimer);
    handlePayload(ws, payload);
  });

  ws.on('close', () => {
    if (ws.user && wsClients.get(ws.user) === ws) {
      users[ws.user].lastSeen = Date.now();
      persist();
      wsClients.delete(ws.user);
      broadcastUserList();
    }
  });
});

ensureDirs();

const wsInterval = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (ws.isAlive === false) return ws.terminate();
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  });
}, 45000);
wss.on('close', () => clearInterval(wsInterval));

if (require.main === module) {
  server.listen(PORT, HOST, () => {
    console.log(`Messenger listening on http://${HOST}:${PORT}`);
    console.log('Auth + groups + media + push notifications + avatars enabled.');
    console.log('Set JWT_SECRET and VAPID_PUBLIC_KEY/VAPID_PRIVATE_KEY in production.');
  });
}

module.exports = { server, wss, users, groups, messages, wsClients, pushSubscriptions };
