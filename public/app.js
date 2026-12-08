const authScreen = document.getElementById('auth-screen');
const authForm = document.getElementById('auth-form');
const authError = document.getElementById('auth-error');
const authTabs = document.getElementById('auth-tabs') || document.querySelector('.auth-tabs');
const authModeInput = document.getElementById('auth-mode');
const authTitle = document.getElementById('auth-title');
const authSubtitle = document.getElementById('auth-subtitle');
const authSubmit = document.getElementById('auth-submit');
const authSwitch = document.getElementById('auth-switch');
const registerExtra = document.getElementById('register-extra');
const authTabHint = document.getElementById('auth-tab-hint');
const usernameInput = document.getElementById('username-input');
const passwordInput = document.getElementById('password-input');
const displayNameInput = document.getElementById('display-name-input');

const appScreen = document.getElementById('app-screen');
const currentUserEl = document.getElementById('current-user');
const userStatusEl = document.getElementById('user-status');
const myAvatarImg = document.getElementById('my-avatar-img');
const myAvatar = document.getElementById('my-avatar');
const avatarWrap = document.getElementById('avatar-wrap') || document.querySelector('.avatar-wrap');
const avatarUploadBtn = document.getElementById('avatar-upload-btn');
const avatarFileInput = document.getElementById('avatar-file-input');
const profileHeader = document.getElementById('profile-header');
const pushStatus = document.getElementById('push-status');
const pushDot = document.getElementById('push-dot');
const pushText = document.getElementById('push-text');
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
const attachBtn = document.getElementById('attach-btn');
const fileInput = document.getElementById('file-input');
const messageMenu = document.getElementById('message-menu');
const menuCopy = document.getElementById('menu-copy');
const menuEdit = document.getElementById('menu-edit');
const menuDelete = document.getElementById('menu-delete');
const photoModal = document.getElementById('photo-modal');
const photoModalClose = document.getElementById('photo-modal-close');
const photoModalImg = document.getElementById('photo-modal-img');

const navItems = document.querySelectorAll('.nav-item');

const state = {
  token: localStorage.getItem('messenger.token') || '',
  user: null,
  activeChat: null,
  onlineUsers: [],
  allUsers: [],
  groups: [],
  conversations: new Map(),
  typing: new Map(),
  unreadCounts: new Map(),
  selectedMessageId: null,
  vapidPublicKey: null,
  pushEnabled: false,
  userProfiles: new Map(),
};

let socket = null;
let typingTimer = null;
let typingTarget = null;
let selectedMessageElement = null;
let allMessages = [];
let swRegistration = null;

function readStoredUser() {
  try {
    return JSON.parse(localStorage.getItem('messenger.user') || 'null');
  } catch {
    return null;
  }
}

function storeAuth(token, user) {
  try {
    localStorage.setItem('messenger.token', token);
    localStorage.setItem('messenger.user', JSON.stringify(user));
  } catch {
    // Storage unavailable; session only.
  }
}

function clearAuth() {
  try {
    localStorage.removeItem('messenger.token');
    localStorage.removeItem('messenger.user');
  } catch {
    // ignore
  }
}

function showError(el, message) {
  el.textContent = message;
}

function clearError() {
  appError.textContent = '';
}

function send(payload) {
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(payload));
  return true;
}

function conversationKey(type, id) {
  return `${type}:${id}`;
}

function getConversation(type, id) {
  const key = conversationKey(type, id);
  if (!state.conversations.has(key)) state.conversations.set(key, []);
  return state.conversations.get(key);
}

function sorted(values) {
  return [...values].sort((a, b) => a.localeCompare(b));
}

function byTimestamp(a, b) {
  return a.timestamp - b.timestamp;
}

function initials(name) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function makeAvatar(name, color) {
  const avatar = document.createElement('div');
  avatar.className = 'avatar';
  avatar.setAttribute('aria-hidden', 'true');
  avatar.textContent = initials(name);
  if (color) avatar.style.background = color;
  return avatar;
}

function formatTime(timestamp) {
  return new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' }).format(new Date(timestamp));
}

function isImage(mimeType) {
  return mimeType.startsWith('image/');
}

function receiptsHtml(message) {
  if (message.from === state.user.username) {
    const count = (message.readBy || []).filter((u) => u !== state.user.username).length;
    if (count > 0) return `<span class="receipts">✓✓</span>`;
    return `<span class="receipts">✓</span>`;
  }
  return '';
}

function fileHtml(message) {
  if (!message.file) return '';
  const { mimeType, name, dataUrl } = message.file;
  if (isImage(mimeType)) {
    return `<img src="${escapeHtml(dataUrl)}" alt="${escapeHtml(name)}" onclick="openPhoto('${escapeHtml(dataUrl)}')">`;
  }
  if (mimeType.startsWith('video/') || mimeType.startsWith('audio/')) {
    return `<div style="margin-top:6px"><${mimeType.startsWith('video/') ? 'video' : 'audio'} src="${escapeHtml(dataUrl)}" controls style="max-width:200px;max-height:200px;border-radius:8px"></${mimeType.startsWith('video/') ? 'video' : 'audio'}><div style="font-size:11px;color:var(--muted);margin-top:4px">${escapeHtml(name)}</div></div>`;
  }
  return `<div style="margin-top:6px;font-size:11px;color:var(--muted);word-break:break-all">${escapeHtml(name)}</div>`;
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function openPhoto(dataUrl) {
  photoModalImg.src = dataUrl;
  photoModal.classList.remove('hidden');
  photoModal.setAttribute('aria-hidden', 'false');
}

function closePhoto() {
  photoModal.classList.add('hidden');
  photoModal.setAttribute('aria-hidden', 'true');
  photoModalImg.src = '';
}

photoModalClose?.addEventListener('click', closePhoto);
photoModal?.addEventListener('click', (e) => {
  if (e.target === photoModal) closePhoto();
});

function updatePushUI(enabled) {
  state.pushEnabled = enabled;
  if (enabled) {
    pushDot.classList.add('enabled');
    pushText.textContent = 'Push: on';
  } else {
    pushDot.classList.remove('enabled');
    pushText.textContent = 'Push: off';
  }
}

async function initPushNotifications() {
  if (!('PushManager' in window)) {
    updatePushUI(false);
    return;
  }

  try {
    swRegistration = await navigator.serviceWorker.register('/sw.js');
    console.log('Service worker registered');
  } catch (error) {
    console.error('Service worker registration failed:', error);
    updatePushUI(false);
    return;
  }

  const subscription = await swRegistration.pushManager.getSubscription();
  if (subscription) {
    state.pushSubscription = subscription;
    await sendPushSubscriptionToServer(subscription);
    updatePushUI(true);
    return;
  }

  if (state.vapidPublicKey) {
    pushStatus.style.display = 'flex';
    pushStatus?.addEventListener('click', enablePushNotifications, { once: true });
  }
}

async function enablePushNotifications() {
  if (!swRegistration || !state.vapidPublicKey) return;

  try {
    const subscription = await swRegistration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(state.vapidPublicKey),
    });
    state.pushSubscription = subscription;
    await sendPushSubscriptionToServer(subscription);
    updatePushUI(true);
    showError(appError, 'Push notifications enabled.');
    setTimeout(clearError, 3000);
  } catch (error) {
    console.error('Push subscription failed:', error);
    showError(appError, 'Failed to enable push notifications.');
  }
}

async function sendPushSubscriptionToServer(subscription) {
  if (!state.user) return;
  try {
    await fetch('/subscribe-push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: state.user.username,
        subscription,
      }),
    });
  } catch (error) {
    console.error('Failed to send push subscription:', error);
  }
}

async function fetchUserProfiles() {
  try {
    const res = await fetch('/users');
    const list = await res.json();
    state.userProfiles = new Map(list.map((u) => [u.username, u]));
    renderContacts();
  } catch (error) {
    console.error('Failed to fetch user profiles:', error);
  }
}

async function disablePushNotifications() {
  if (state.pushSubscription) {
    try {
      await state.pushSubscription.unsubscribe();
    } catch {
      // ignore
    }
    state.pushSubscription = null;
  }
  if (state.user) {
    try {
      await fetch('/unsubscribe-push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: state.user.username }),
      });
    } catch {
      // ignore
    }
  }
  updatePushUI(false);
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - base64String.length % 4) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  return new Uint8Array([...rawData].map((c) => c.charCodeAt(0)));
}

function renderContacts() {
  const query = contactSearch.value.trim().toLowerCase();
  const section = document.querySelector('.nav-item.active').dataset.section;

  contactsElement.replaceChildren();

  let items = [];
  if (section === 'groups') {
    items = state.groups.filter((g) => g.name.toLowerCase().includes(query));
  } else {
    items = state.allUsers
      .filter((u) => u !== state.user.username && u.toLowerCase().includes(query));
  }

  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'contacts-empty';
    empty.textContent = query ? 'No matches.' : section === 'groups' ? 'No groups yet.' : 'No contacts yet.';
    contactsElement.append(empty);
    return;
  }

  for (const item of items) {
    const isGroup = section === 'groups';
    const id = isGroup ? item.id : item;
    const name = isGroup ? item.name : item;
    const userObj = isGroup ? null : state.userProfiles.get(item);
    const online = !isGroup && state.onlineUsers.includes(item);
    const key = conversationKey(isGroup ? 'group' : 'direct', id);
    const conversation = getConversation(isGroup ? 'group' : 'direct', id);
    const last = conversation[conversation.length - 1];
    const unread = state.unreadCounts.get(key) || 0;
    const avatarUrl = userObj?.avatarUrl || null;
    const color = userObj?.avatarColor || null;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = `contact${state.activeChat && state.activeChat.id === id && state.activeChat.type === (isGroup ? 'group' : 'direct') ? ' active' : ''}`;
    if (unread > 0) button.classList.add('unread');
    button.addEventListener('click', () => selectChat(isGroup ? 'group' : 'direct', id, name));

    if (avatarUrl) {
      const img = document.createElement('img');
      img.className = 'avatar';
      img.src = avatarUrl + '?t=' + Date.now();
      img.alt = '';
      button.append(img);
    } else {
      button.append(makeAvatar(name, color));
    }

    const body = document.createElement('span');
    body.className = 'contact-body';

    const top = document.createElement('span');
    top.className = 'contact-top';
    const contactName = document.createElement('strong');
    contactName.textContent = name;
    top.append(contactName);

    if (last) {
      const time = document.createElement('time');
      time.dateTime = new Date(last.timestamp).toISOString();
      time.textContent = formatTime(last.timestamp);
      top.append(time);
    }

    const preview = document.createElement('span');
    preview.className = 'contact-preview';
    if (last) {
      const prefix = last.from === state.user.username ? 'You: ' : '';
      preview.textContent = `${prefix}${last.file ? '[📷 Media]' : oneLine(last.text)}`;
    } else {
      preview.textContent = isGroup ? 'Group chat' : 'Start a conversation';
    }
    if (unread > 0) preview.textContent += ` (${unread})`;

    body.append(top, preview);
    button.append(body);

    if (!isGroup) {
      const presence = document.createElement('span');
      presence.className = `presence${online ? ' online' : ''}`;
      presence.setAttribute('aria-label', online ? 'Online' : 'Offline');
      button.append(presence);
    }

    contactsElement.append(button);
  }
}

function renderHeader() {
  chatHeader.replaceChildren();

  const active = state.activeChat;
  const copy = document.createElement('div');
  copy.className = 'chat-header-copy';
  const name = document.createElement('strong');
  const status = document.createElement('span');

  if (!active) {
    name.textContent = 'Messenger';
    status.textContent = 'Real-time private conversations';
    copy.append(name, status);
    chatHeader.append(copy);
    return;
  }

  name.textContent = active.name;
  if (active.type === 'direct') {
    status.textContent = state.onlineUsers.includes(active.id) ? 'Online' : state.typing.get(active.id) ? 'typing…' : 'Offline';
  } else {
    const group = state.groups.find((g) => g.id === active.id);
    const memberCount = group ? group.members.length : 0;
    status.textContent = state.typing.get(active.id) ? 'typing…' : `${memberCount} members`;
  }
  copy.append(name, status);
  chatHeader.append(makeAvatar(active.name, active.color), copy);
}

function renderMessages() {
  const active = state.activeChat;
  const hasConversation = Boolean(active);

  emptyChat.classList.toggle('hidden', hasConversation);
  messagesElement.classList.toggle('hidden', !hasConversation);
  messageForm.classList.toggle('hidden', !hasConversation);
  messageInput.disabled = !hasConversation;

  if (!active) {
    clearSelection();
    return;
  }

  messagesElement.replaceChildren();
  const conversation = [...getConversation(active.type, active.id)].sort(byTimestamp);

  for (const message of conversation) {
    if (message.deletedAt && message.from === state.user.username) continue;

    const mine = message.from === state.user.username;
    const row = document.createElement('div');
    row.className = `message-row${mine ? ' mine' : ''}`;
    row.dataset.messageId = message.id;

    const bubble = document.createElement('div');
    bubble.className = 'message-bubble';

    const actions = document.createElement('div');
    actions.className = 'message-actions';
    actions.innerHTML = `
      <button class="msg-btn" title="Edit" onclick="event.stopPropagation(); window.editMessage('${message.id}')">✎</button>
      <button class="msg-btn" title="Delete" onclick="event.stopPropagation(); window.deleteMessage('${message.id}')">🗑</button>
    `;

    let html = '';
    if (message.text) html += `<p>${escapeHtml(message.text)}</p>`;
    if (message.file) html += fileHtml(message);
    if (message.replyTo) {
      const replied = allMessages.find((m) => m.id === message.replyTo);
      if (replied) {
        html += `<div style="font-size:11px;color:var(--muted);margin-bottom:4px;border-left:3px solid var(--teal);padding-left:6px">Replying to ${escapeHtml(replied.from)}: ${escapeHtml(replied.text || '[media]')}</div>`;
      }
    }
    html += `<time>${formatTime(message.timestamp)}</time>${receiptsHtml(message)}`;

    bubble.innerHTML = html;
    bubble.prepend(actions);
    row.append(bubble);
    messagesElement.append(row);

    row.addEventListener('click', (e) => {
      if (e.target.closest('.message-actions')) return;
      selectMessage(message.id, row);
    });
    row.addEventListener('dblclick', () => {
      if (!mine) return;
      window.editMessage(message.id);
    });
  }

  markConversationRead();
  scrollToBottom();
  renderHeader();
}

function markConversationRead() {
  if (!state.activeChat) return;
  const key = conversationKey(state.activeChat.type, state.activeChat.id);
  const conversation = getConversation(state.activeChat.type, state.activeChat.id);
  for (const message of conversation) {
    if (message.from === state.user.username) continue;
    if (!(message.readBy || []).includes(state.user.username)) {
      send({ type: 'read', messageId: message.id });
    }
  }
  state.unreadCounts.set(key, 0);
}

function renderTyping() {
  const active = state.activeChat;
  if (!active || !state.typing.get(active.id)) {
    typingIndicator.textContent = '';
  } else {
    typingIndicator.textContent = state.typing.get(active.id);
  }
  renderHeader();
}

function renderChat() {
  renderHeader();
  renderContacts();
  renderMessages();
  renderTyping();
}

function scrollToBottom() {
  messagesElement.scrollTop = -messagesElement.scrollHeight;
}

function oneLine(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

function selectMessage(id, element) {
  clearSelection();
  state.selectedMessageId = id;
  selectedMessageElement = element;
  element.classList.add('selected');
  updateMenuPosition(element);
  messageMenu.classList.remove('hidden');
}

function clearSelection() {
  state.selectedMessageId = null;
  if (selectedMessageElement) selectedMessageElement.classList.remove('selected');
  selectedMessageElement = null;
  messageMenu.classList.add('hidden');
}

function updateMenuPosition(element) {
  const rect = element.getBoundingClientRect();
  messageMenu.style.left = `${rect.right + 8}px`;
  messageMenu.style.top = `${rect.top}px`;
}

window.editMessage = (id) => {
  clearSelection();
  const message = allMessages.find((m) => m.id === id);
  if (!message || message.from !== state.user.username) return;
  const text = prompt('Edit message:', message.text);
  if (text === null) return;
  if (!text.trim()) return;
  send({ type: 'edit_message', messageId: id, text: text.trim() });
};

window.deleteMessage = (id) => {
  clearSelection();
  if (!confirm('Delete this message?')) return;
  send({ type: 'delete_message', messageId: id });
};

menuCopy?.addEventListener('click', () => {
  if (!state.selectedMessageId) return;
  const message = allMessages.find((m) => m.id === state.selectedMessageId);
  if (!message) return;
  navigator.clipboard.writeText(message.text || '');
  clearSelection();
});

menuEdit?.addEventListener('click', () => {
  if (!state.selectedMessageId) return;
  window.editMessage(state.selectedMessageId);
});

menuDelete?.addEventListener('click', () => {
  if (!state.selectedMessageId) return;
  window.deleteMessage(state.selectedMessageId);
});

document.addEventListener('click', (e) => {
  if (!messageMenu.contains(e.target)) clearSelection();
});

function selectChat(type, id, name) {
  stopTyping();
  state.activeChat = { type, id, name, color: null };
  clearSelection();
  messageInput.value = '';
  clearError();
  renderChat();
  send({ type: 'history', withUser: id, isGroup: type === 'group' });
  messageInput.focus();

  // Mobile: show chat pane with back button
  if (window.innerWidth <= 767) {
    const sidebar = document.querySelector('.sidebar');
    const chatPane = document.querySelector('.chat-pane');
    const backBtn = document.getElementById('chat-back');
    if (sidebar) sidebar.style.transform = 'translateX(-100%)';
    if (chatPane) chatPane.style.transform = 'translateX(0)';
    if (backBtn) backBtn.style.display = 'grid';
  }
}

function addMessage(message) {
  if (!message || !message.id) return;
  allMessages.push(message);
  const key = conversationKey(message.to.includes(':') ? 'group' : 'direct', message.to);
  const [ctype, cid] = message.to.split(':');
  const conversation = getConversation(ctype, cid);
  if (!conversation.some((m) => m.id === message.id)) {
    conversation.push(message);
    conversation.sort(byTimestamp);
  }
  if (state.activeChat && state.activeChat.id === cid && state.activeChat.type === ctype) {
    renderMessages();
  } else {
    const unread = state.unreadCounts.get(key) || 0;
    state.unreadCounts.set(key, unread + 1);
    renderContacts();
  }
}

function mergeHistory(type, id, incomingMessages) {
  const conversation = getConversation(type, id);
  const merged = new Map();
  for (const m of [...incomingMessages, ...conversation]) {
    if (m && m.id) merged.set(m.id, m);
  }
  state.conversations.set(conversationKey(type, id), [...merged.values()].sort(byTimestamp));
  renderChat();
}

function setTyping(to, isTyping, isGroup) {
  send({ type: 'typing', to, isTyping, isGroup: isGroup === true });
}

function stopTyping() {
  if (typingTimer) clearTimeout(typingTimer);
  typingTimer = null;
  if (typingTarget) {
    setTyping(typingTarget, false, state.activeChat?.type === 'group');
    typingTarget = null;
  }
}

function handleComposerInput() {
  if (!state.activeChat) return;
  const target = state.activeChat.id;
  const isGroup = state.activeChat.type === 'group';
  if (typingTarget && typingTarget !== target) setTyping(typingTarget, false, isGroup);
  typingTarget = target;
  setTyping(target, true, isGroup);
  if (typingTimer) clearTimeout(typingTimer);
  typingTimer = setTimeout(() => {
    if (typingTarget) setTyping(typingTarget, false, isGroup);
    typingTarget = null;
    typingTimer = null;
  }, 1200);
}

async function handleFiles(files) {
  if (!state.activeChat) return;
  for (const file of Array.from(files)) {
    const dataUrl = await readFileAsDataURL(file);
    send({
      type: 'message',
      to: state.activeChat.id,
      isGroup: state.activeChat.type === 'group',
      text: '',
      file: {
        name: file.name,
        mimeType: file.type,
        dataUrl,
      },
    });
  }
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function uploadAvatar(file) {
  const dataUrl = await readFileAsDataURL(file);
  try {
    const res = await fetch('/upload-avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: state.user.username, avatarDataUrl: dataUrl }),
    });
    const data = await res.json();
    if (!res.ok) {
      showError(appError, data.error || 'Avatar upload failed.');
      return;
    }
    state.user.avatarUrl = data.avatarUrl;
    storeAuth(state.token, state.user);
    updateMyAvatar();
    showError(appError, 'Profile picture updated.');
    setTimeout(clearError, 3000);
  } catch (error) {
    console.error('Avatar upload failed:', error);
    showError(appError, 'Avatar upload failed.');
  }
}

function updateMyAvatar() {
  if (!state.user) return;
  if (state.user.avatarUrl) {
    myAvatarImg.src = state.user.avatarUrl + '?t=' + Date.now();
    avatarWrap.classList.add('has-image');
    myAvatar.style.display = 'none';
    myAvatarImg.style.display = 'grid';
  } else {
    myAvatarImg.src = '';
    avatarWrap.classList.remove('has-image');
    myAvatar.style.display = 'grid';
    myAvatarImg.style.display = 'none';
    myAvatar.textContent = initials(state.user.displayName || state.user.username);
    myAvatar.style.background = state.user.avatarColor || '#128c7e';
  }
}

function sendMessage() {
  if (!state.activeChat) return;
  const to = state.activeChat.id;
  const text = messageInput.value.trim();
  if (!text) return;

  stopTyping();
  const sent = send({
    type: 'message',
    to,
    text,
    isGroup: state.activeChat.type === 'group',
  });
  if (!sent) {
    showError(appError, 'Not connected. Check your connection and try again.');
    return;
  }
  messageInput.value = '';
  clearError();
}

function connect() {
  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  socket = new WebSocket(`${protocol}//${window.location.host}`);

  socket.addEventListener('open', () => {
    send({ type: 'auth', token: state.token });
  });

  socket.addEventListener('message', (event) => {
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      showError(appError, 'Received an invalid message from the server.');
      return;
    }
    handleServerMessage(payload);
  });

  socket.addEventListener('close', () => {
    if (document.getElementById('app-screen').classList.contains('hidden')) return;
    showError(appError, 'Connection lost. Refresh to reconnect.');
  });

  socket.addEventListener('error', () => {
    if (!document.getElementById('app-screen').classList.contains('hidden')) {
      showError(appError, 'Connection error. Check that the server is running.');
    }
  });
}

function handleServerMessage(payload) {
  if (!payload || typeof payload.type !== 'string') return;

  switch (payload.type) {
    case 'auth_ok': {
      state.user = payload.user;
      state.vapidPublicKey = payload.vapidPublicKey;
      currentUserEl.textContent = state.user.displayName || state.user.username;
      userStatusEl.textContent = 'Online';
      updateMyAvatar();
      storeAuth(payload.token, state.user);
      authScreen.classList.add('hidden');
      appScreen.classList.remove('hidden');
      initPushNotifications();
      fetchUserProfiles();
      renderChat();
      break;
    }
    case 'users': {
      state.onlineUsers = Array.isArray(payload.online) ? payload.online : [];
      state.allUsers = Array.isArray(payload.all) ? payload.all : [];
      renderContacts();
      break;
    }
    case 'groups': {
      state.groups = Array.isArray(payload.groups) ? payload.groups : [];
      renderContacts();
      break;
    }
    case 'group_created': {
      state.groups.push(payload.group);
      renderContacts();
      break;
    }
    case 'avatar_updated': {
      if (payload.avatarUrl) {
        state.user.avatarUrl = payload.avatarUrl;
        storeAuth(state.token, state.user);
        updateMyAvatar();
      }
      break;
    }
    case 'history': {
      mergeHistory(payload.isGroup ? 'group' : 'direct', payload.withUser, payload.messages);
      state.unreadCounts.set(conversationKey(payload.isGroup ? 'group' : 'direct', payload.withUser), 0);
      break;
    }
    case 'message': {
      addMessage(payload.message);
      break;
    }
    case 'message_edited': {
      const msg = allMessages.find((m) => m.id === payload.messageId);
      if (msg) {
        msg.text = payload.text;
        msg.editedAt = payload.editedAt;
      }
      if (state.activeChat && state.activeChat.id === payload.messageId.split(':')[0]) renderMessages();
      break;
    }
    case 'message_deleted': {
      const msg = allMessages.find((m) => m.id === payload.messageId);
      if (msg) msg.deletedAt = Date.now();
      renderMessages();
      break;
    }
    case 'read': {
      const msg = allMessages.find((m) => m.id === payload.messageId);
      if (msg) {
        if (!msg.readBy) msg.readBy = [];
        if (!msg.readBy.includes(payload.by)) msg.readBy.push(payload.by);
      }
      if (state.activeChat) renderMessages();
      break;
    }
    case 'typing': {
      if (payload.isGroup) {
        state.typing.set(payload.to, `${payload.from} is typing…`);
      } else {
        state.typing.set(payload.from, payload.isTyping ? `${payload.from} is typing…` : null);
      }
      renderTyping();
      break;
    }
    case 'error': {
      const message = payload.message || 'Something went wrong.';
      if (document.getElementById('app-screen').classList.contains('hidden')) {
        showError(authError, message);
      } else {
        showError(appError, message);
      }
      break;
    }
    default:
      break;
  }
}

// ---------- Auth flow ----------

function setAuthMode(mode) {
  if (authModeInput) authModeInput.value = mode;
  const isRegister = mode === 'register';
  if (authTitle) authTitle.textContent = isRegister ? 'Create account' : 'Messenger';
  if (authSubtitle) authSubtitle.textContent = isRegister ? 'Join Messenger' : 'Welcome back';
  if (authSubmit) authSubmit.textContent = isRegister ? 'Create account' : 'Log in';
  if (registerExtra) registerExtra.classList.toggle('hidden', !isRegister);
  const switchText = isRegister ? 'Already have an account?' : "Don't have an account?";
  const linkText = isRegister ? 'Log in' : 'Create one';
  const linkMode = isRegister ? 'login' : 'register';
  if (authSwitch) {
    authSwitch.innerHTML = `${switchText} <button type="button" class="link" data-mode="${linkMode}">${linkText}</button>`;
  }
  if (authTabs) {
    authTabs.querySelectorAll('.auth-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.mode === mode);
    });
  }
  if (authError) authError.textContent = '';
  if (authTabHint) authTabHint.textContent = isRegister ? 'Passwords are hashed on the server.' : 'Enter your existing credentials.';
}

// Auth tab switching (delegated so it works even if elements load/order differs)
document.addEventListener('click', (e) => {
  const tabBtn = e.target.closest('.auth-tab[data-mode]');
  if (tabBtn) {
    e.preventDefault();
    setAuthMode(tabBtn.dataset.mode);
    return;
  }
  const switchBtn = e.target.closest('#auth-switch .link[data-mode], .auth-switch .link[data-mode]');
  if (switchBtn) {
    e.preventDefault();
    setAuthMode(switchBtn.dataset.mode);
  }
});

async function submitAuth(mode) {
  showError(authError, '');
  const username = usernameInput?.value.trim() || '';
  const password = passwordInput?.value || '';
  const displayName = displayNameInput?.value.trim() || username;

  if (!username || !password) {
    showError(authError, 'Fill in all fields.');
    return;
  }
  if (mode === 'register') {
    if (password.length < 6) {
      showError(authError, 'Password must be at least 6 characters.');
      return;
    }
  }

  const endpoint = mode === 'register' ? '/register' : '/login';
  const body = mode === 'register'
    ? { username, password, displayName }
    : { username, password };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) {
      showError(authError, data.error || 'Authentication failed.');
      return;
    }
    state.token = data.token;
    state.user = data.user;
    storeAuth(data.token, data.user);
    connect();
  } catch (error) {
    showError(authError, 'Network error. Is the server running?');
    console.error(error);
  }
}

authForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  submitAuth(authModeInput?.value || 'login');
});

usernameInput.value = '';
passwordInput.value = '';
displayNameInput.value = '';
setAuthMode(readStoredUser() ? 'login' : 'login');

// ---------- Sidebar nav ----------

navItems.forEach((item) => {
  item.addEventListener('click', () => {
    navItems.forEach((i) => i.classList.remove('active'));
    item.classList.add('active');
    state.activeChat = null;
    clearSelection();
    renderChat();

    // Mobile: switch back to sidebar
    if (window.innerWidth <= 767) {
      const sidebar = document.querySelector('.sidebar');
      const chatPane = document.querySelector('.chat-pane');
      const backBtn = document.getElementById('chat-back');
      if (sidebar) sidebar.style.transform = 'translateX(0)';
      if (chatPane) chatPane.style.transform = 'translateX(100%)';
      if (backBtn) backBtn.style.display = 'none';
    }
  });
});

// ---------- New chat ----------

newChatForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  const username = newChatInput?.value.trim() || '';
  if (!username) return;
  if (username === state.user?.username) {
    showError(appError, "You can't chat with yourself.");
    return;
  }
  if (!state.allUsers.includes(username)) {
    showError(appError, 'User not found.');
    return;
  }
  newChatInput.value = '';
  selectChat('direct', username, username);
});

// ---------- Composer ----------

contactSearch?.addEventListener('input', renderContacts);
messageInput?.addEventListener('input', handleComposerInput);
messageInput?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    messageForm?.requestSubmit();
  }
});
messageForm?.addEventListener('submit', (e) => {
  e.preventDefault();
  sendMessage();
});

attachBtn?.addEventListener('click', () => fileInput?.click());
fileInput?.addEventListener('change', (e) => {
  handleFiles(e.target.files);
  e.target.value = '';
});

// ---------- Avatar upload ----------

profileHeader?.addEventListener('click', () => {
  const choice = prompt('Profile options:\n1. Change profile picture\n2. Delete account\n\nType "delete" to delete your account, or press Cancel to change picture:');
  if (choice && choice.toLowerCase() === 'delete') {
    deleteAccount();
  } else {
    avatarFileInput?.click();
  }
});

avatarUploadBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  avatarFileInput?.click();
});

avatarFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showError(appError, 'Please select an image file.');
    return;
  }
  await uploadAvatar(file);
  e.target.value = '';
});

// ---------- Mobile back button ----------

const chatBackBtn = document.getElementById('chat-back');
if (chatBackBtn) {
  chatBackBtn.addEventListener('click', () => {
    const sidebar = document.querySelector('.sidebar');
    const chatPane = document.querySelector('.chat-pane');
    if (sidebar) sidebar.style.transform = 'translateX(0)';
    if (chatPane) chatPane.style.transform = 'translateX(100%)';
    chatBackBtn.style.display = 'none';
  });
}

// ---------- Delete account ----------

async function deleteAccount() {
  if (!state.user) return;
  const password = prompt('To delete your account, enter your password:');
  if (!password) return;
  if (!confirm('This will permanently delete your account and all your messages. Continue?')) return;

  try {
    const res = await fetch('/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + state.token,
      },
      body: JSON.stringify({ username: state.user.username, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      showError(appError, data.error || 'Failed to delete account.');
      return;
    }
    clearAuth();
    location.reload();
  } catch (error) {
    console.error(error);
    showError(appError, 'Network error.');
  }
}

// ---------- Bootstrap ----------

function bootstrap() {
  const storedToken = localStorage.getItem('messenger.token') || '';
  const storedUser = readStoredUser();
  if (storedToken && storedUser) {
    state.token = storedToken;
    state.user = storedUser;
    connect();
  } else {
    authScreen.classList.remove('hidden');
  }
}

bootstrap();
