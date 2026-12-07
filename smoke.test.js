const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const WebSocket = require('ws');

const projectRoot = path.resolve(__dirname, '..');
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function availablePort() {
  const server = http.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  server.close();
  await once(server, 'close');
  return port;
}

async function waitForServer(url, child, output) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`Server exited early:\n${output()}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // The server is still starting.
    }
    await delay(50);
  }
  throw new Error(`Server did not start:\n${output()}`);
}

function receive(socket, predicate, timeoutMilliseconds = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error('Timed out waiting for a WebSocket message.'));
    }, timeoutMilliseconds);

    function onMessage(raw) {
      let payload;
      try {
        payload = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (!predicate(payload)) return;
      cleanup();
      resolve(payload);
    }

    function cleanup() {
      clearTimeout(timer);
      socket.off('message', onMessage);
    }

    socket.on('message', onMessage);
  });
}

test('real-time one-to-one messages are delivered and saved in history', async (t) => {
  const port = await availablePort();
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'messenger-test-'));
  let serverOutput = '';
  const child = spawn(process.execPath, ['server.js'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DATA_FILE: path.join(temporaryDirectory, 'messages.json'),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (chunk) => { serverOutput += chunk; });
  child.stderr.on('data', (chunk) => { serverOutput += chunk; });
  t.after(() => {
    child.kill();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  });

  const baseUrl = `http://127.0.0.1:${port}`;
  await waitForServer(baseUrl, child, () => serverOutput);

  const sockets = [];
  t.after(() => { for (const socket of sockets) socket.close(); });

  async function login(username) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`);
    sockets.push(socket);
    await once(socket, 'open');
    const loggedIn = receive(socket, (payload) => payload.type === 'login_ok');
    socket.send(JSON.stringify({ type: 'login', username }));
    await loggedIn;
    return socket;
  }

  const alice = await login('Alice');
  const bob = await login('Bob');
  const messageText = 'Hello Bob!';

  const messageForBob = receive(bob, (payload) => payload.type === 'message');
  const echoForAlice = receive(alice, (payload) => payload.type === 'message');
  alice.send(JSON.stringify({ type: 'message', to: 'Bob', text: messageText }));

  const [forBob, forAlice] = await Promise.all([messageForBob, echoForAlice]);
  assert.equal(forBob.message.from, 'Alice');
  assert.equal(forBob.message.to, 'Bob');
  assert.equal(forBob.message.text, messageText);
  assert.equal(forAlice.message.id, forBob.message.id);

  const history = receive(alice, (payload) => payload.type === 'history' && payload.withUser === 'Bob');
  alice.send(JSON.stringify({ type: 'history', withUser: 'Bob' }));
  const saved = await history;
  assert.equal(saved.messages.length, 1);
  assert.equal(saved.messages[0].id, forBob.message.id);
  assert.equal(saved.messages[0].text, messageText);
});
