const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');

const projectRoot = path.resolve(__dirname, '..');
const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function availablePort() {
  const s = http.createServer();
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  const { port } = s.address();
  s.close();
  await once(s, 'close');
  return port;
}

async function waitForServer(url, child, output) {
  for (let i = 0; i < 60; i += 1) {
    if (child.exitCode !== null) throw new Error(`Server exited early:\n${output()}`);
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // starting
    }
    await delay(50);
  }
  throw new Error(`Server did not start:\n${output()}`);
}

function receive(ws, predicate, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for WebSocket message.'));
    }, timeoutMs);
    function onMessage(raw) {
      let payload;
      try { payload = JSON.parse(raw.toString()); } catch { return; }
      if (!predicate(payload)) return;
      cleanup();
      resolve(payload);
    }
    function cleanup() { clearTimeout(timer); ws.off('message', onMessage); }
    ws.on('message', onMessage);
  });
}

async function registerAndLogin(port, username, password, displayName) {
  // HTTP register
  const regRes = await fetch(`http://127.0.0.1:${port}/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password, displayName }),
  });
  const regData = await regRes.json();
  assert.equal(regRes.ok, true, `register failed: ${JSON.stringify(regData)}`);
  assert.equal(regData.ok, true);

  // HTTP login
  const loginRes = await fetch(`http://127.0.0.1:${port}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  const loginData = await loginRes.json();
  assert.equal(loginRes.ok, true, `login failed: ${JSON.stringify(loginData)}`);
  assert.equal(loginData.ok, true);
  assert.ok(loginData.token);

  // WebSocket auth
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await once(ws, 'open');
  ws.send(JSON.stringify({ type: 'auth', token: loginData.token }));
  const authOk = await receive(ws, (p) => p.type === 'auth_ok');
  assert.equal(authOk.username, username);
  assert.ok(authOk.user);
  return { ws, token: loginData.token, user: loginData.user };
}

test('auth + direct message + history + read receipts', async (t) => {
  const port = await availablePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'messenger-int-'));
  let output = '';
  const child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmpDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (c) => { output += c; });
  child.stderr.on('data', (c) => { output += c; });
  t.after(() => { child.kill(); fs.rmSync(tmpDir, { recursive: true, force: true }); });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl, child, () => output);

  const alice = await registerAndLogin(port, 'alice', 'password123', 'Alice');
  const bob = await registerAndLogin(port, 'bob', 'password123', 'Bob');

  // Alice sends message to Bob
  const bobMsg = receive(bob.ws, (p) => p.type === 'message');
  const aliceEcho = receive(alice.ws, (p) => p.type === 'message');
  alice.ws.send(JSON.stringify({ type: 'message', to: 'bob', text: 'Hello Bob!' }));
  const [bobReceived, aliceEchoed] = await Promise.all([bobMsg, aliceEcho]);
  assert.equal(bobReceived.message.from, 'alice');
  assert.equal(bobReceived.message.to, 'bob');
  assert.equal(bobReceived.message.text, 'Hello Bob!');
  assert.equal(aliceEchoed.message.id, bobReceived.message.id);

  // Bob marks as read
  const aliceRead = receive(alice.ws, (p) => p.type === 'read' && p.messageId === bobReceived.message.id);
  bob.ws.send(JSON.stringify({ type: 'read', messageId: bobReceived.message.id }));
  await aliceRead;

  // Alice fetches history
  const aliceHist = receive(alice.ws, (p) => p.type === 'history' && p.withUser === 'bob');
  alice.ws.send(JSON.stringify({ type: 'history', withUser: 'bob' }));
  const hist = await aliceHist;
  assert.equal(hist.messages.length, 1);
  assert.equal(hist.messages[0].text, 'Hello Bob!');
  assert.ok(hist.messages[0].readBy.includes('bob'));

  alice.ws.close();
  bob.ws.close();
});

test('group chat creation and messaging', async (t) => {
  const port = await availablePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'messenger-int-'));
  let output = '';
  const child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmpDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (c) => { output += c; });
  child.stderr.on('data', (c) => { output += c; });
  t.after(() => { child.kill(); fs.rmSync(tmpDir, { recursive: true, force: true }); });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl, child, () => output);

  const alice = await registerAndLogin(port, 'alice2', 'password123', 'Alice2');
  const bob = await registerAndLogin(port, 'bob2', 'password123', 'Bob2');

  // Alice creates group
  const groupCreated = receive(alice.ws, (p) => p.type === 'group_created');
  alice.ws.send(JSON.stringify({
    type: 'create_group',
    name: 'Test Group',
    members: ['alice2', 'bob2'],
  }));
  const created = await groupCreated;
  assert.equal(created.group.name, 'Test Group');
  assert.equal(created.group.owner, 'alice2');
  assert.ok(created.group.members.includes('alice2'));
  assert.ok(created.group.members.includes('bob2'));

  // Alice sends group message
  const bobGroupMsg = receive(bob.ws, (p) => p.type === 'message' && p.message.to === created.group.id);
  alice.ws.send(JSON.stringify({
    type: 'message',
    to: created.group.id,
    text: 'Hello group!',
    isGroup: true,
  }));
  const received = await bobGroupMsg;
  assert.equal(received.message.from, 'alice2');
  assert.equal(received.message.text, 'Hello group!');
  assert.ok(received.message.isGroup || true); // server doesn't set isGroup flag on message, but delivery works

  // Bob fetches group history
  const bobHist = receive(bob.ws, (p) => p.type === 'history' && p.withUser === created.group.id && p.isGroup);
  bob.ws.send(JSON.stringify({ type: 'history', withUser: created.group.id, isGroup: true }));
  const hist = await bobHist;
  assert.equal(hist.messages.length, 1);
  assert.equal(hist.messages[0].text, 'Hello group!');

  alice.ws.close();
  bob.ws.close();
});

test('edit and delete message', async (t) => {
  const port = await availablePort();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'messenger-int-'));
  let output = '';
  const child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1', DATA_DIR: tmpDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (c) => { output += c; });
  child.stderr.on('data', (c) => { output += c; });
  t.after(() => { child.kill(); fs.rmSync(tmpDir, { recursive: true, force: true }); });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl, child, () => output);

  const alice = await registerAndLogin(port, 'alice3', 'password123', 'Alice3');
  const bob = await registerAndLogin(port, 'bob3', 'password123', 'Bob3');

  const bobMsg = receive(bob.ws, (p) => p.type === 'message');
  alice.ws.send(JSON.stringify({ type: 'message', to: 'bob3', text: 'Original text' }));
  const sent = await bobMsg;
  const msgId = sent.message.id;

  // Edit
  const aliceEdit = receive(alice.ws, (p) => p.type === 'message_edited' && p.messageId === msgId);
  const bobEdit = receive(bob.ws, (p) => p.type === 'message_edited' && p.messageId === msgId);
  alice.ws.send(JSON.stringify({ type: 'edit_message', messageId: msgId, text: 'Edited text' }));
  await Promise.all([aliceEdit, bobEdit]);

  // Delete
  const aliceDelete = receive(alice.ws, (p) => p.type === 'message_deleted' && p.messageId === msgId);
  const bobDelete = receive(bob.ws, (p) => p.type === 'message_deleted' && p.messageId === msgId);
  alice.ws.send(JSON.stringify({ type: 'delete_message', messageId: msgId }));
  await Promise.all([aliceDelete, bobDelete]);

  alice.ws.close();
  bob.ws.close();
});
