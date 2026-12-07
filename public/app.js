const loginScreen = document.getElementById('login-screen');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const usernameInput = document.getElementById('username-input');
const appScreen = document.getElementById('app-screen');
const currentUser = document.getElementById('current-user');
const contactsElement = document.getElementById('contacts');
const contactSearch = document.getElementById('contact-search');
const newChatForm = document.getElementById('new-chat-form');
const newChatInput = document.getElementById('new-chat-input');
const chatHeader = document.getElementById('chat-header');
const appError = document.getElementById('app-error');
const emptyChat = document.getElementById('empty-chat');
const messagesElement = document.getElementById('messages');
const messageForm = document.getElementById('message-form');
const messageInput = document.getElementById('message-input');
const typingIndicator = document.getElementById('typing-indicator');

const state = {
  username: '',
  activeUser: null,
  onlineUsers: [],
  knownUsers: [],
  extraContacts: new Set(),
  conversations: new Map(),
  typing: new Map(),
};

let socket = null;
let typingTimer = null;
let typingTarget = null;

function readStoredUsername() {
  try {
    return localStorage.getItem('messenger.username') || '';
  } catch {
    return '';
  }
}

function storeUsername(username) {
  try {
    localStorage.setItem('messenger.username', username);
  } catch {
    // The app works without browser storage.
  }
}

function isLoggedIn() {
  return !appScreen.classList.contains('hidden');
}

function showLoginError(message) {
  loginError.textContent = message;
}

function showAppError(message) {
  appError.textContent = message;
}

function clearError() {
  appError.textContent = '';
}

function send(payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(payload));
  return true;
}

function conversationFor(username) {
  if (!state.conversations.has(username)) state.conversations.set(username, []);
  return state.conversations.get(username);
}

function byTimestamp(a, b) {
  return a.timestamp - b.timestamp;
}

function contactNames() {
  const names = new Set([...state.knownUsers, ...state.extraContacts, ...state.conversations.keys()]);
  names.delete(state.username);
  return sorted(names);
}

function sorted(values) {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function oneLine(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

function initials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function makeAvatar(name) {
  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = initials(name);
  return avatar;
}

function formatTime(timestamp) {
  return new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
}

function renderContacts() {
  const query = contactSearch.value.trim().toLowerCase();
  const names = contactNames().filter((name) => name.toLowerCase().includes(query));
  contactsElement.replaceChildren();

  if (!names.length) {
    const empty = document.createElement('p');
    empty.className = 'contacts-empty';
    empty.textContent = query ? 'No contacts match your search.' : 'No contacts yet. Start a new chat.';
    contactsElement.append(empty);
    return;
  }

  for (const name of names) {
    const conversation = conversationFor(name);
    const lastMessage = conversation[conversation.length - 1];
    const online = state.onlineUsers.includes(name);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `contact${state.activeUser === name ? ' active' : ''}`;
    button.addEventListener('click', () => selectContact(name));

    button.append(makeAvatar(name));

    const body = document.createElement('span');
    body.className = 'contact-body';

    const top = document.createElement('span');
    top.className = 'contact-top';
    const contactName = document.createElement('strong');
    contactName.textContent = name;
    top.append(contactName);

    if (lastMessage) {
      const time = document.createElement('time');
      time.dateTime = new Date(lastMessage.timestamp).toISOString();
      time.textContent = formatTime(lastMessage.timestamp);
      top.append(time);
    }

    const preview = document.createElement('span');
    preview.className = 'contact-preview';
    preview.textContent = lastMessage
      ? `${lastMessage.from === state.username ? 'You: ' : ''}${oneLine(lastMessage.text)}`
      : 'Start a conversation';

    body.append(top, preview);
    button.append(body);

    const presence = document.createElement('span');
    presence.className = `presence${online ? ' online' : ''}`;
    presence.setAttribute('aria-label', online ? 'Online' : 'Offline');
    button.append(presence);

    contactsElement.append(button);
  }
}

function renderHeader() {
  chatHeader.replaceChildren();

  if (!state.activeUser) {
    const title = document.createElement('strong');
    title.textContent = 'Messenger';
    const subtitle = document.createElement('span');
    subtitle.textContent = 'Real-time private conversations';
    const copy = document.createElement('div');
    copy.className = 'chat-header-copy';
    copy.append(title, subtitle);
    chatHeader.append(copy);
    return;
  }

  const active = state.activeUser;
  const copy = document.createElement('div');
  copy.className = 'chat-header-copy';
  const name = document.createElement('strong');
  name.textContent = active;
  const status = document.createElement('span');
  if (state.typing.get(active)) status.textContent = 'typing…';
  else status.textContent = state.onlineUsers.includes(active) ? 'Online' : 'Offline';
  copy.append(name, status);
  chatHeader.append(makeAvatar(active), copy);
}

function renderMessages() {
  const active = state.activeUser;
  const hasConversation = Boolean(active);

  emptyChat.classList.toggle('hidden', hasConversation);
  messagesElement.classList.toggle('hidden', !hasConversation);
  messageForm.classList.toggle('hidden', !hasConversation);
  messageInput.disabled = !hasConversation;

  if (!active) return;

  messagesElement.replaceChildren();
  const conversation = [...conversationFor(active)].sort(byTimestamp);

  for (const message of conversation) {
    const mine = message.from === state.username;
    const row = document.createElement('div');
    row.className = `message-row${mine ? ' mine' : ''}`;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    const text = document.createElement('p');
    text.textContent = message.text;

    const time = document.createElement('time');
    time.className = 'message-time';
    time.dateTime = new Date(message.timestamp).toISOString();
    time.textContent = formatTime(message.timestamp);

    bubble.append(text, time);
    row.append(bubble);
    messagesElement.append(row);
  }

  scrollToBottom();
}

function renderTyping() {
  if (!state.activeUser || !state.typing.get(state.activeUser)) typingIndicator.textContent = '';
  else typingIndicator.textContent = `${state.activeUser} is typing…`;
  renderHeader();
}

function renderChat() {
  renderHeader();
  renderContacts();
  renderMessages();
  renderTyping();
}

function scrollToBottom() {
  messagesElement.scrollTop = messagesElement.scrollHeight;
}

function selectContact(username) {
  if (!username || username === state.username) return;
  stopTyping();
  state.activeUser = username;
  conversationFor(username);
  messageInput.value = '';
  clearError();
  renderChat();
  send({ type: 'history', withUser: username });
  messageInput.focus();
}

function addMessage(message) {
  if (!message || typeof message.id !== 'string') return;
  const otherUsername = message.from === state.username ? message.to : message.from;
  if (!otherUsername) return;

  const conversation = conversationFor(otherUsername);
  if (!conversation.some((existing) => existing.id === message.id)) conversation.push(message);
  conversation.sort(byTimestamp);
  renderChat();
}

function mergeHistory(withUser, incomingMessages) {
  const incoming = Array.isArray(incomingMessages) ? incomingMessages : [];
  const current = conversationFor(withUser);
  const merged = new Map();
  for (const message of [...incoming, ...current]) {
    if (message && typeof message.id === 'string') merged.set(message.id, message);
  }
  state.conversations.set(withUser, [...merged.values()].sort(byTimestamp));
  renderChat();
}

function setTyping(to, isTyping) {
  send({ type: 'typing', to, isTyping });
}

function stopTyping() {
  if (typingTimer) clearTimeout(typingTimer);
  typingTimer = null;
  if (typingTarget) {
    setTyping(typingTarget, false);
    typingTarget = null;
  }
}

function handleComposerInput() {
  if (!state.activeUser || !socket || socket.readyState !== WebSocket.OPEN) return;
  const target = state.activeUser;
  if (typingTarget && typingTarget !== target) setTyping(typingTarget, false);
  typingTarget = target;
  setTyping(target, true);
  if (typingTimer) clearTimeout(typingTimer);
  typingTimer = setTimeout(() => {
    if (typingTarget) setTyping(typingTarget, false);
    typingTarget = null;
    typingTimer = null;
  }, 1200);
}

function sendMessage() {
  if (!state.activeUser) return;
  const to = state.activeUser;
  const text = messageInput.value.trim();
  if (!text) return;

  stopTyping();
  const sent = send({ type: 'message', to, text });
  if (!sent) {
    showAppError('Not connected. Check your connection and try again.');
    return;
  }
  messageInput.value = '';
  clearError();
}

function connect(username) {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${protocol}//${window.location.host}`);

  socket.addEventListener('open', () => {
    send({ type: 'login', username });
  });

  socket.addEventListener('message', (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      showAppError('Received an invalid message from the server.');
      return;
    }
    handleServerMessage(payload);
  });

  socket.addEventListener('close', () => {
    if (isLoggedIn()) showAppError('Connection lost. Refresh to reconnect.');
  });

  socket.addEventListener('error', () => {
    if (isLoggedIn()) showAppError('Connection error. Check that the server is running.');
    else showLoginError('Could not connect to the messenger server.');
  });
}

function handleServerMessage(payload) {
  if (!payload || typeof payload.type !== 'string') return;

  switch (payload.type) {
    case 'login_ok': {
      state.username = payload.username;
      currentUser.textContent = payload.username;
      showLoginError('');
      clearError();
      loginScreen.classList.add('hidden');
      appScreen.classList.remove('hidden');
      renderChat();
      break;
    }
    case 'users': {
      state.onlineUsers = Array.isArray(payload.online) ? payload.online : [];
      state.knownUsers = Array.isArray(payload.known) ? payload.known : [];
      renderChat();
      break;
    }
    case 'history': {
      mergeHistory(payload.withUser, payload.messages);
      break;
    }
    case 'message': {
      addMessage(payload.message);
      break;
    }
    case 'typing': {
      if (payload.from) state.typing.set(payload.from, payload.isTyping === true);
      renderTyping();
      break;
    }
    case 'error': {
      const message = payload.message || 'Something went wrong.';
      if (isLoggedIn()) showAppError(message);
      else showLoginError(message);
      break;
    }
    default:
      break;
  }
}

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  showLoginError('');
  const username = usernameInput.value.trim();
  if (!username) {
    showLoginError('Choose a username.');
    return;
  }
  if (username.length > 32) {
    showLoginError('Usernames can contain at most 32 characters.');
    return;
  }
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;

  storeUsername(username);
  connect(username);
});

newChatForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const username = newChatInput.value.trim();
  if (!username) return;
  if (username === state.username) {
    showAppError('You cannot chat with yourself.');
    return;
  }
  if (username.length > 32) {
    showAppError('Usernames can contain at most 32 characters.');
    return;
  }

  state.extraContacts.add(username);
  newChatInput.value = '';
  selectContact(username);
});

contactSearch.addEventListener('input', renderContacts);
messageInput.addEventListener('input', handleComposerInput);
messageInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    messageForm.requestSubmit();
  }
});
messageForm.addEventListener('submit', (event) => {
  event.preventDefault();
  sendMessage();
});

usernameInput.value = readStoredUsername();
renderChat();
