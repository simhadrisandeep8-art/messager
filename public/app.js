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
const avatarFileInput = document.getElementById('avatar-file-input');
const profileBtn = document.getElementById('profile-btn');
const profileMenu = document.getElementById('profile-menu');
const profileMenuName = document.getElementById('profile-menu-name');
const profileMenuUsername = document.getElementById('profile-menu-username');
const profileMenuAvatarImg = document.getElementById('profile-menu-avatar-img');
const profileMenuAvatarFallback = document.getElementById('profile-menu-avatar-fallback');
const profileChangePhotoBtn = document.getElementById('profile-change-photo');
const profileMenuAvatarBtn = document.getElementById('profile-menu-avatar-btn');
const profileEnablePushBtn = document.getElementById('profile-enable-push');
const profileDeleteAccountBtn = document.getElementById('profile-delete-account');
const profileMenuCloseBtn = document.getElementById('profile-menu-close');
const profileLogoutBtn = document.getElementById('profile-logout');
const deleteAccountPanel = document.getElementById('delete-account-panel');
const deleteAccountPassword = document.getElementById('delete-account-password');
const deleteAccountCancelBtn = document.getElementById('delete-account-cancel');
const deleteAccountConfirmBtn = document.getElementById('delete-account-confirm');
const deleteAccountError = document.getElementById('delete-account-error');
// Settings / account edit
const profileEditNameBtn = document.getElementById('profile-edit-name');
const editNamePanel = document.getElementById('edit-name-panel');
const editNameInput = document.getElementById('edit-name-input');
const editNameCancelBtn = document.getElementById('edit-name-cancel');
const editNameSaveBtn = document.getElementById('edit-name-save');
const editNameError = document.getElementById('edit-name-error');
const profileChangePasswordBtn = document.getElementById('profile-change-password');
const changePasswordPanel = document.getElementById('change-password-panel');
const cpOldPassword = document.getElementById('cp-old-password');
const cpNewPassword = document.getElementById('cp-new-password');
const cpCancelBtn = document.getElementById('cp-cancel');
const cpSaveBtn = document.getElementById('cp-save');
const cpError = document.getElementById('cp-error');
const pushStatus = document.getElementById('push-status');
const pushDot = document.getElementById('push-dot');
const pushText = document.getElementById('push-text');
const contactsElement = document.getElementById('contacts');
const contactSearch = document.getElementById('contact-search');
const newChatForm = document.getElementById('new-chat-form');
const newChatInput = document.getElementById('new-chat-input');
const chatHeader = document.getElementById('chat-header');
const appError = document.getElementById('app-error');
const newChatBtn = document.getElementById('new-chat-btn');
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
  knownChats: new Set(),
  deletedLocal: new Set(),
};

let socket = null;
let typingTimer = null;
let typingTarget = null;
let selectedMessageElement = null;
let allMessages = [];
let swRegistration = null;
let reconnectTimer = null;
let reconnectAttempts = 0;
let manualClose = false;
let pendingMessages = [];
let hasConnectedOnce = false;
let connectInFlight = false;
let heartbeatTimer = null;
let connectionStable = false;

// ---------- Call (WebRTC) state ----------
let callState = null; // null | 'incoming' | 'active' | 'outgoing'
let currentCallId = null;
let currentCallType = 'audio'; // 'audio' | 'video'
let currentCallPeer = null;
let peerConnection = null;
let localStream = null;
let remoteStream = null;
let callAudioEl = null;
let callVideoEl = null;
let isMicMuted = false;
let isVideoOff = false;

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

function setConnectionStatus(text, color) {
  if (userStatusEl) {
    userStatusEl.textContent = text;
    userStatusEl.style.color = color || '';
  }
}

function conversationKey(type, id) {
  return `${type}:${id}`;
}

function knownChatsStorageKey() {
  return `messenger.knownChats.${state.user?.username || 'anon'}`;
}
function loadKnownChats() {
  try {
    const raw = JSON.parse(localStorage.getItem(knownChatsStorageKey()) || '[]');
    state.knownChats = new Set(Array.isArray(raw) ? raw : []);
  } catch {
    state.knownChats = new Set();
  }
}
function saveKnownChats() {
  try { localStorage.setItem(knownChatsStorageKey(), JSON.stringify([...state.knownChats])); } catch {}
}
function deletedLocalStorageKey() {
  return `messenger.deletedLocal.${state.user?.username || 'anon'}`;
}
function loadDeletedLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(deletedLocalStorageKey()) || '[]');
    state.deletedLocal = new Set(Array.isArray(raw) ? raw : []);
  } catch {
    state.deletedLocal = new Set();
  }
}
function saveDeletedLocal() {
  try { localStorage.setItem(deletedLocalStorageKey(), JSON.stringify([...state.deletedLocal])); } catch {}
}
function markDeletedLocal(messageId) {
  if (!messageId) return;
  state.deletedLocal.add(messageId);
  saveDeletedLocal();
}
function markKnownChat(type, id) {
  if (!type || !id) return;
  state.knownChats.add(conversationKey(type, id));
  saveKnownChats();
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
  const ta = Number(a?.timestamp || 0);
  const tb = Number(b?.timestamp || 0);
  if (ta !== tb) return ta - tb;
  return String(a?.id || '').localeCompare(String(b?.id || ''));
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

function lastMessageFor(type, id) {
  const convo = getConversation(type, id).filter((m) => m && !m.deletedAt && !isLocallyDeleted(m.id));
  return convo.length ? convo[convo.length - 1] : null;
}

function renderContacts() {
  const query = (contactSearch?.value || '').trim().toLowerCase();
  const activeNav = document.querySelector('.nav-item.active');
  const section = activeNav?.dataset.section || 'chats';

  contactsElement.replaceChildren();

  let items = [];
  if (section === 'groups') {
    items = state.groups
      .filter((g) => g.name.toLowerCase().includes(query))
      .sort((a, b) => {
        const la = lastMessageFor('group', a.id)?.timestamp || 0;
        const lb = lastMessageFor('group', b.id)?.timestamp || 0;
        return lb - la || a.name.localeCompare(b.name);
      });
  } else {
    const myName = state.user?.username;
    const all = (state.allUsers || []).filter((u) => u && u !== myName);
    const chatted = [];
    const others = [];
    for (const u of all) {
      const key = conversationKey('direct', u);
      const convo = getConversation('direct', u);
      const hasChat = convo.length > 0 || (state.unreadCounts.get(key) || 0) > 0 || state.knownChats.has(key) || (state.activeChat?.type === 'direct' && state.activeChat.id === u);
      const matches = !query || u.toLowerCase().includes(query);
      if (!matches) continue;
      if (hasChat) chatted.push(u);
      else if (query) others.push(u); // show only when searched
    }
    chatted.sort((a, b) => {
      const ua = state.unreadCounts.get(conversationKey('direct', a)) || 0;
      const ub = state.unreadCounts.get(conversationKey('direct', b)) || 0;
      if (ub !== ua) return ub - ua;
      const la = lastMessageFor('direct', a)?.timestamp || 0;
      const lb = lastMessageFor('direct', b)?.timestamp || 0;
      return lb - la || a.localeCompare(b);
    });
    others.sort((a, b) => a.localeCompare(b));
    items = [...chatted, ...others];
  }

  if (!items.length) {
    const empty = document.createElement('p');
    empty.className = 'contacts-empty';
    if (query) {
      empty.textContent = 'No matches found.';
    } else if (section === 'groups') {
      empty.textContent = 'No groups yet.';
    } else {
      empty.textContent = 'No chats yet. Search a username to start a new chat.';
    }
    contactsElement.append(empty);
    return;
  }

  if (section !== 'groups' && query) {
    const chattedCount = items.filter((u) => {
      const convo = getConversation('direct', u);
      return convo.length > 0 || (state.unreadCounts.get(conversationKey('direct', u)) || 0) > 0;
    }).length;
    if (chattedCount > 0 && chattedCount < items.length) {
      // subtle divider is handled by render order; no extra UI needed
    }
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
      img.src = avatarUrl;
      img.alt = '';
      img.loading = 'lazy';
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
    name.textContent = 'Heyye';
    status.textContent = 'Simple, real-time conversations';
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

  // Call buttons (direct 1:1 only)
  if (active && active.type === 'direct') {
    const callWrap = document.createElement('div');
    callWrap.className = 'chat-header-actions';
    callWrap.style.display = 'flex';
    callWrap.style.gap = '6px';
    callWrap.style.marginLeft = 'auto';

    const audioBtn = document.createElement('button');
    audioBtn.type = 'button';
    audioBtn.className = 'icon-button';
    audioBtn.title = 'Audio call';
    audioBtn.setAttribute('aria-label', 'Audio call');
    audioBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M17 17.5V14c0-2.5-1.5-4.5-4-4.922V7.5c3.51.495 6 2.129 6 4.5s-2.49 4.005-6 4.5zm-4-9.5c2.661 0 4 1.339 4 3s-1.339 3-4 3-4-1.339-4-3 1.339-3 4-3zM9.5 13c-.966 0-2-.275-2-.876S8.534 11 9.5 11s2 .275 2 .876-.966.876-2 .876z"/></svg>';
    audioBtn.addEventListener('click', (e) => { e.stopPropagation(); startCall('audio'); });

    const videoBtn = document.createElement('button');
    videoBtn.type = 'button';
    videoBtn.className = 'icon-button';
    videoBtn.title = 'Video call';
    videoBtn.setAttribute('aria-label', 'Video call');
    videoBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="2" y="7" width="20" height="14" rx="2" ry="2"/><path d="M16 5v14l5-.5V4.5L16 5z"/></svg>';
    videoBtn.addEventListener('click', (e) => { e.stopPropagation(); startCall('video'); });

    chatHeader.append(audioBtn, videoBtn);
  }
}

function createMessageRow(message) {
  const mine = !!state.user && message.from === state.user.username;
  const row = document.createElement('div');
  row.className = `message-row${mine ? ' mine' : ''}${message.deletedAt ? ' deleted' : ''}`;
  row.dataset.messageId = message.id;

  const bubble = document.createElement('div');
  bubble.className = 'message-bubble';

  if (!message.deletedAt) {
    const actions = document.createElement('div');
    actions.className = 'message-actions';
    actions.innerHTML = `
      ${mine ? '<button type="button" class="msg-btn msg-edit" title="Edit" aria-label="Edit message">✎</button>' : ''}
      <button type="button" class="msg-btn msg-delete" title="Delete for me" aria-label="Delete for me">🗑</button>
    `;
    const editBtn = actions.querySelector('.msg-edit');
    const deleteBtn = actions.querySelector('.msg-delete');
    editBtn?.addEventListener('click', (e) => { e.stopPropagation(); window.editMessage(message.id); });
    deleteBtn?.addEventListener('click', (e) => { e.stopPropagation(); window.deleteMessage(message.id); });
    bubble.append(actions);
  }

  if (message.text) {
    const p = document.createElement('p');
    p.textContent = message.text;
    bubble.append(p);
  }
  if (message.file) {
    const wrap = document.createElement('div');
    wrap.innerHTML = fileHtml(message);
    while (wrap.firstChild) bubble.append(wrap.firstChild);
  }
  if (message.replyTo) {
    const replied = allMessages.find((m) => m.id === message.replyTo);
    if (replied) {
      const reply = document.createElement('div');
      reply.style.fontSize = '11px';
      reply.style.color = 'var(--muted)';
      reply.style.marginBottom = '4px';
      reply.style.borderLeft = '3px solid var(--teal)';
      reply.style.paddingLeft = '6px';
      reply.textContent = `Replying to ${replied.from}: ${replied.text || '[media]'}`;
      bubble.append(reply);
    }
  }
  const meta = document.createElement('div');
  meta.className = 'message-meta';
  const time = document.createElement('time');
  time.className = 'message-time';
  time.textContent = formatTime(message.timestamp);
  meta.append(time);
  if (state.user && message.from === state.user.username) {
    const receipts = document.createElement('span');
    receipts.className = 'receipts';
    const count = (message.readBy || []).filter((u) => u !== state.user.username).length;
    receipts.textContent = count > 0 ? '✓✓' : '✓';
    if (count > 0) receipts.classList.add('read');
    meta.append(receipts);
  }
  bubble.append(meta);

  row.append(bubble);

  row.addEventListener('click', (e) => {
    if (e.target.closest('.message-actions') || e.target.closest('img,video,audio,button')) return;
    selectMessage(message.id, row);
  });
  row.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    selectMessage(message.id, row);
  });
  return row;
}

function isLocallyDeleted(messageId) {
  return !!state.deletedLocal?.has(messageId);
}

function renderMessages() {
  const active = state.activeChat;
  const hasConversation = Boolean(active);

  emptyChat?.classList.toggle('hidden', hasConversation);
  messagesElement?.classList.toggle('hidden', !hasConversation);
  messageForm?.classList.toggle('hidden', !hasConversation);
  if (messageInput) messageInput.disabled = !hasConversation;

  if (!active || !messagesElement) {
    clearSelection();
    return;
  }

  const shouldStick = (messagesElement.scrollHeight - messagesElement.scrollTop - messagesElement.clientHeight) < 120;
  messagesElement.replaceChildren();
  const conversation = [...getConversation(active.type, active.id)].sort(byTimestamp);

  for (const message of conversation) {
    if (!message) continue;
    if (isLocallyDeleted(message.id)) continue;
    if (message.deletedAt) continue; // never show deleted message/timestamp
    const row = createMessageRow(message);
    if (row) messagesElement.append(row);
  }

  markConversationRead();
  scrollToBottom(shouldStick);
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

function scrollToBottom(force = false) {
  if (!messagesElement) return;
  const nearBottom = (messagesElement.scrollHeight - messagesElement.scrollTop - messagesElement.clientHeight) < 120;
  if (force || nearBottom) {
    requestAnimationFrame(() => {
      messagesElement.scrollTop = messagesElement.scrollHeight;
    });
  }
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
  messageMenu?.classList.remove('hidden');
}

function clearSelection() {
  state.selectedMessageId = null;
  if (selectedMessageElement) selectedMessageElement.classList.remove('selected');
  selectedMessageElement = null;
  messageMenu?.classList.add('hidden');
}

function updateMenuPosition(element) {
  if (!messageMenu) return;
  const rect = element.getBoundingClientRect();
  const menuWidth = 160;
  const left = Math.min(window.innerWidth - menuWidth - 8, Math.max(8, rect.right - menuWidth));
  const top = Math.min(window.innerHeight - 140, Math.max(8, rect.top - 8));
  messageMenu.style.left = `${left}px`;
  messageMenu.style.top = `${top}px`;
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
  const message = allMessages.find((m) => m.id === id) || (getConversation(state.activeChat?.type, state.activeChat?.id) || []).find((m) => m.id === id);
  if (!message) return;
  // "Delete for me" = local-only delete
  markDeletedLocal(id);
  for (const [key, convo] of state.conversations.entries()) {
    const next = convo.filter((m) => m.id !== id);
    if (next.length !== convo.length) state.conversations.set(key, next);
  }
  allMessages = allMessages.filter((m) => m.id !== id);
  renderMessages();
  renderContacts();
};

menuCopy?.addEventListener('click', async () => {
  if (!state.selectedMessageId) return;
  const message = allMessages.find((m) => m.id === state.selectedMessageId);
  if (!message) return;
  try { await navigator.clipboard.writeText(message.text || ''); } catch {}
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
  if (messageMenu && !messageMenu.contains(e.target) && !e.target.closest('.message-row')) clearSelection();
});

function selectChat(type, id, name) {
  stopTyping();
  state.activeChat = { type, id, name, color: null };
  markKnownChat(type, id);
  clearSelection();
  messageInput.value = '';
  clearError();
  renderChat();
  send({ type: 'history', withUser: id, isGroup: type === 'group' });
  messageInput?.focus();

  // Mobile: show chat pane
  if (window.innerWidth <= 767) {
    document.getElementById('app-screen')?.classList.add('chat-open');
  }
}

function upsertMessage(message) {
  if (!message || !message.id) return { ctype: null, cid: null, isNew: false };
  const isGroup = !!state.groups?.some((g) => g.id === message.to);
  let ctype;
  let cid;
  if (isGroup) {
    ctype = 'group';
    cid = message.to;
  } else {
    ctype = 'direct';
    cid = message.from === state.user?.username ? message.to : message.from;
  }

  const conversation = getConversation(ctype, cid);

  // Replace optimistic local message when server echoes back with real id
  if (message.clientId) {
    const optimisticIdx = conversation.findIndex((m) => m.id === message.clientId || m.clientId === message.clientId);
    if (optimisticIdx >= 0) {
      conversation[optimisticIdx] = { ...conversation[optimisticIdx], ...message, pending: false };
    }
    const allIdxOpt = allMessages.findIndex((m) => m.id === message.clientId || (m.clientId && m.clientId === message.clientId));
    if (allIdxOpt >= 0) {
      allMessages[allIdxOpt] = { ...allMessages[allIdxOpt], ...message, pending: false };
    }
  }

  const existingIdx = allMessages.findIndex((m) => m.id === message.id);
  if (existingIdx >= 0) allMessages[existingIdx] = { ...allMessages[existingIdx], ...message, pending: false };
  else if (!allMessages.some((m) => m.clientId && message.clientId && m.clientId === message.clientId && m.id === message.id)) {
    // avoid duplicates when optimistic was already replaced
    if (!allMessages.some((m) => m.id === message.id)) allMessages.push({ ...message, pending: false });
  }

  const idx = conversation.findIndex((m) => m.id === message.id);
  const isNew = idx < 0 && !conversation.some((m) => m.clientId && message.clientId && m.clientId === message.clientId);
  if (idx >= 0) {
    conversation[idx] = { ...conversation[idx], ...message, pending: false };
  } else if (!conversation.some((m) => m.clientId && message.clientId && m.clientId === message.clientId)) {
    conversation.push({ ...message, pending: false });
  }
  conversation.sort(byTimestamp);
  return { ctype, cid, isNew };
}

function addMessage(message) {
  const { ctype, cid, isNew } = upsertMessage(message);
  if (!ctype || !cid) return;
  markKnownChat(ctype, cid);

  const active = state.activeChat && state.activeChat.id === cid && state.activeChat.type === ctype;
  if (active) {
    if (isNew) {
      renderMessages();
      renderContacts();
    } else {
      renderMessages();
      renderContacts();
    }
  } else {
    if (isNew && message.from !== state.user?.username) {
      const key = conversationKey(ctype, cid);
      state.unreadCounts.set(key, (state.unreadCounts.get(key) || 0) + 1);
    }
    renderContacts();
  }
}

function appendMessageToUI(message) {
  // Keep rendering deterministic (sorted) to avoid out-of-order bubbles.
  renderMessages();
}

function mergeHistory(type, id, incomingMessages) {
  const key = conversationKey(type, id);
  const merged = new Map();
  for (const m of (incomingMessages || [])) {
    if (m && m.id) merged.set(m.id, m);
  }
  const arr = [...merged.values()].sort(byTimestamp);
  state.conversations.set(key, arr);
  if (arr.length > 0) markKnownChat(type, id);
  // keep allMessages in sync for this conversation
  for (const m of (incomingMessages || [])) {
    if (!m || !m.id) continue;
    const idx = allMessages.findIndex((x) => x.id === m.id);
    if (idx >= 0) allMessages[idx] = { ...allMessages[idx], ...m };
    else allMessages.push(m);
  }
  if (state.activeChat && state.activeChat.type === type && state.activeChat.id === id) {
    renderMessages();
  }
  renderContacts();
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

async function resizeImageFile(file, maxSize = 512, quality = 0.82) {
  const dataUrl = await readFileAsDataURL(file);
  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load image'));
    image.src = dataUrl;
  });

  let { width, height } = img;
  if (width > maxSize || height > maxSize) {
    const scale = Math.min(maxSize / width, maxSize / height);
    width = Math.round(width * scale);
    height = Math.round(height * scale);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality);
}

async function uploadAvatar(file) {
  if (!state.user) {
    showError(appError, 'Please log in again.');
    return;
  }
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    showError(appError, 'Please select an image file.');
    return;
  }

  showError(appError, 'Uploading profile picture...');
  try {
    const avatarDataUrl = await resizeImageFile(file);
    const res = await fetch('/upload-avatar', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + (state.token || ''),
      },
      body: JSON.stringify({ username: state.user.username, avatarDataUrl }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      showError(appError, data.error || ('Avatar upload failed (' + res.status + ')'));
      return;
    }
    const base = data.avatarUrl || '';
    state.user.avatarUrl = base + (base.includes('?') ? '&' : '?') + 'v=' + Date.now();
    storeAuth(state.token, state.user);
    updateMyAvatar();
    const me = state.userProfiles.get(state.user.username) || { username: state.user.username };
    me.avatarUrl = state.user.avatarUrl;
    me.displayName = state.user.displayName;
    me.avatarColor = state.user.avatarColor;
    state.userProfiles.set(state.user.username, me);
    renderContacts();
    renderChat();
    showError(appError, 'Profile picture updated.');
    setTimeout(clearError, 2500);
  } catch (error) {
    console.error('Avatar upload failed:', error);
    showError(appError, 'Avatar upload failed. Check connection and try again.');
  }
}

function updateMyAvatar() {
  if (!state.user) return;
  if (state.user.avatarUrl) {
    myAvatarImg.onload = () => { avatarWrap?.classList.add('has-image'); };
    myAvatarImg.onerror = () => { avatarWrap?.classList.remove('has-image'); };
    myAvatarImg.src = state.user.avatarUrl + (state.user.avatarUrl.includes('?') ? '&' : '?') + 't=' + Date.now();
    avatarWrap?.classList.add('has-image');
  } else {
    myAvatarImg.removeAttribute('src');
    avatarWrap?.classList.remove('has-image');
    myAvatar.textContent = initials(state.user.displayName || state.user.username);
    myAvatar.style.background = state.user.avatarColor || '#128c7e';
  }
}

function sendMessage() {
  if (!state.activeChat || !state.user) return;
  const to = state.activeChat.id;
  const text = messageInput.value.trim();
  if (!text) return;

  stopTyping();
  const clientId = 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  const payload = {
    type: 'message',
    to,
    text,
    isGroup: state.activeChat.type === 'group',
    clientId,
  };

  const optimistic = {
    id: clientId,
    clientId,
    from: state.user.username,
    to,
    text,
    file: null,
    replyTo: null,
    timestamp: Date.now(),
    readBy: [state.user.username],
    editedAt: null,
    deletedAt: null,
    pending: true,
  };
  addMessage(optimistic);
  messageInput.value = '';
  clearError();
  scrollToBottom(true);

  const sent = send(payload);
  if (!sent) {
    pendingMessages.push(payload);
    showError(appError, 'Connection lost. Message will send when reconnected.');
    connect();
  }
}

function startHeartbeat() {
  stopHeartbeat();
  heartbeatTimer = setInterval(() => {
    if (socket && socket.readyState === WebSocket.OPEN) {
      try { socket.ping(); } catch {}
    }
  }, 25000);
}

function stopHeartbeat() {
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
}

function connect() {
  if (!state.token) return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) {
    return;
  }
  if (connectInFlight) return;
  connectInFlight = true;

  const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
  if (!hasConnectedOnce) setConnectionStatus('Connecting…', '#ffe08a');
  const ws = new WebSocket(`${protocol}//${window.location.host}`);
  socket = ws;

  ws.addEventListener('open', () => {
    if (socket !== ws) return;
    connectInFlight = false;
    reconnectAttempts = 0;
    connectionStable = true;
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    startHeartbeat();
    clearError();
    setConnectionStatus('Online', '#d9fdd3');
    send({ type: 'auth', token: state.token });
  });

  ws.addEventListener('message', (event) => {
    if (socket !== ws) return;
    let payload;
    try {
      payload = JSON.parse(event.data);
    } catch {
      console.warn('Invalid WS message');
      return;
    }
    handleServerMessage(payload);
  });

  ws.addEventListener('close', () => {
    if (socket === ws) {
      socket = null;
      connectInFlight = false;
    }
    stopHeartbeat();
    if (manualClose) return;
    const onAuthScreen = document.getElementById('auth-screen') && !document.getElementById('auth-screen').classList.contains('hidden');
    if (onAuthScreen) return;
    if (!state.token) return;
    if (connectionStable) setConnectionStatus('Reconnecting…', '#ffe08a');
    if (reconnectAttempts >= 1) showError(appError, 'Connection lost. Reconnecting…');
    scheduleReconnect();
  });

  ws.addEventListener('error', () => {
    if (socket !== ws) return;
    connectInFlight = false;
    stopHeartbeat();
    // close handler will schedule reconnect
  });
}

function scheduleReconnect() {
  if (reconnectTimer || manualClose || !state.token) return;
  connectionStable = false;
  const delay = Math.min(1000 * Math.pow(2, reconnectAttempts), 8000);
  reconnectAttempts += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (manualClose || !state.token) return;
    if (!navigator.onLine) {
      scheduleReconnect();
      return;
    }
    connect();
  }, delay);
}

window.addEventListener('online', () => {
  if (state.token && (!socket || socket.readyState !== WebSocket.OPEN)) {
    connect();
  }
});
window.addEventListener('offline', () => {
  if (!document.getElementById('app-screen')?.classList.contains('hidden')) {
    setConnectionStatus('Offline', '#ffd1d1');
    showError(appError, 'You are offline. Waiting for connection…');
  }
});
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.token && state.user) {
    if (!socket || socket.readyState === WebSocket.CLOSED) connect();
  }
});

function handleServerMessage(payload) {
  if (!payload || typeof payload.type !== 'string') return;

  try {
    switch (payload.type) {
    case 'auth_ok': {
      state.user = payload.user;
      state.vapidPublicKey = payload.vapidPublicKey;
      hasConnectedOnce = true;
      loadKnownChats();
      loadDeletedLocal();
      currentUserEl.textContent = state.user.displayName || state.user.username;
      setConnectionStatus('Online', '#d9fdd3');
      updateMyAvatar();
      storeAuth(payload.token || state.token, state.user);
      authScreen.classList.add('hidden');
      appScreen.classList.remove('hidden');
      if (window.innerWidth <= 767 && state.activeChat) appScreen.classList.add('chat-open');
      else if (window.innerWidth <= 767) appScreen.classList.remove('chat-open');
      initPushNotifications();
      fetchUserProfiles();
      clearError();
      renderChat();
      // re-sync active chat after reconnect
      if (state.activeChat) {
        send({ type: 'history', withUser: state.activeChat.id, isGroup: state.activeChat.type === 'group' });
      }
      // flush pending messages queued while disconnected
      if (pendingMessages.length) {
        const toSend = [...pendingMessages];
        pendingMessages = [];
        for (const msg of toSend) send(msg);
      }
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
      // also update in conversations
      for (const convo of state.conversations.values()) {
        const m = convo.find((x) => x.id === payload.messageId);
        if (m) { m.text = payload.text; m.editedAt = payload.editedAt; }
      }
      renderMessages();
      break;
    }
    case 'message_deleted': {
      const msg = allMessages.find((m) => m.id === payload.messageId);
      if (msg) msg.deletedAt = Date.now();
      for (const convo of state.conversations.values()) {
        const m = convo.find((x) => x.id === payload.messageId);
        if (m) m.deletedAt = Date.now();
      }
      renderMessages();
      renderContacts();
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
    case 'call_invite': {
      if (payload.from === state.user?.username) break;
      currentCallId = payload.callId;
      currentCallPeer = payload.from;
      currentCallType = payload.callType || 'audio';
      // Store offer SDP so acceptCall can set remote description
      window.__pendingCallOffer = payload.offer || null;
      callState = 'incoming';
      showCallOverlay();
      break;
    }
    case 'call_answer': {
      if (payload.callId !== currentCallId) break;
      window.__pendingCallAnswer = payload.answer || null;
      callState = 'active';
      // Set remote description from answer SDP
      if (peerConnection && window.__pendingCallAnswer) {
        peerConnection.setRemoteDescription(new RTCSessionDescription(window.__pendingCallAnswer)).catch(console.warn);
        window.__pendingCallAnswer = null;
      }
      updateCallUI();
      break;
    }
    case 'call_ice_candidate': {
      if (!peerConnection || payload.callId !== currentCallId) break;
      if (payload.candidate) {
        peerConnection.addIceCandidate(new RTCIceCandidate(payload.candidate)).catch(console.warn);
      }
      break;
    }
    case 'call_end': {
      if (payload.callId && payload.callId !== currentCallId) break;
      endCallUI();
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
  } catch (error) {
    console.error('Failed to handle server message:', error, payload);
    showError(appError, 'Something went wrong while updating chat. Please retry.');
  }
}

// ---------- Auth flow ----------

function setAuthMode(mode) {
  if (authModeInput) authModeInput.value = mode;
  const isRegister = mode === 'register';
  if (authTitle) authTitle.textContent = isRegister ? 'Create account' : 'Heyye';
  if (authSubtitle) authSubtitle.textContent = isRegister ? 'Create your Heyye account' : 'Welcome back to Heyye';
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
      document.getElementById('app-screen')?.classList.remove('chat-open');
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
    showError(appError, 'User not found. Ask them to register first.');
    return;
  }
  newChatInput.value = '';
  selectChat('direct', username, username);
});

newChatBtn?.addEventListener('click', () => {
  contactSearch?.focus();
  contactSearch?.scrollIntoView({ block: 'center', behavior: 'smooth' });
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

// ---------- Profile menu / avatar / account ----------

function openProfileMenu() {
  if (!profileMenu || !state.user) return;
  if (profileMenuName) profileMenuName.textContent = state.user.displayName || state.user.username;
  if (profileMenuUsername) profileMenuUsername.textContent = '@' + state.user.username;
  if (profileMenuAvatarImg && profileMenuAvatarFallback) {
    if (state.user.avatarUrl) {
      profileMenuAvatarImg.src = state.user.avatarUrl + '?t=' + Date.now();
      profileMenuAvatarImg.style.display = 'block';
      profileMenuAvatarFallback.style.display = 'none';
    } else {
      profileMenuAvatarImg.style.display = 'none';
      profileMenuAvatarFallback.style.display = 'grid';
      profileMenuAvatarFallback.textContent = initials(state.user.displayName || state.user.username);
      profileMenuAvatarFallback.style.background = state.user.avatarColor || '#128c7e';
    }
  }
  if (profileEnablePushBtn) profileEnablePushBtn.textContent = state.pushEnabled ? 'Notifications enabled' : 'Enable notifications';
  profileMenu.classList.remove('hidden');
}

function closeProfileMenu() {
  profileMenu?.classList.add('hidden');
  closeAllSettingsPanels();
  if (deleteAccountPassword) deleteAccountPassword.value = '';
  if (deleteAccountError) deleteAccountError.textContent = '';
}

function closeAllSettingsPanels() {
  deleteAccountPanel?.classList.add('hidden');
  editNamePanel?.classList.add('hidden');
  changePasswordPanel?.classList.add('hidden');
  if (editNameError) editNameError.textContent = '';
  if (cpError) cpError.textContent = '';
  if (editNameInput) editNameInput.value = '';
  if (cpOldPassword) cpOldPassword.value = '';
  if (cpNewPassword) cpNewPassword.value = '';
}

profileBtn?.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  if (!profileMenu) return;
  if (profileMenu.classList.contains('hidden')) openProfileMenu();
  else closeProfileMenu();
});

profileMenuCloseBtn?.addEventListener('click', closeProfileMenu);
profileMenu?.addEventListener('click', (e) => {
  if (e.target === profileMenu) closeProfileMenu();
});

function openAvatarPicker() {
  closeProfileMenu();
  // Must run from a direct user gesture
  setTimeout(() => {
    try { avatarFileInput?.click(); } catch (e) { console.error(e); showError(appError, 'Could not open photo picker.'); }
  }, 80);
}
profileChangePhotoBtn?.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openAvatarPicker(); });
profileMenuAvatarBtn?.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openAvatarPicker(); });

profileEnablePushBtn?.addEventListener('click', async () => {
  closeProfileMenu();
  await enablePushNotifications();
});

profileDeleteAccountBtn?.addEventListener('click', () => {
  deleteAccountPanel?.classList.toggle('hidden');
  if (deleteAccountError) deleteAccountError.textContent = '';
  deleteAccountPassword?.focus();
});
deleteAccountCancelBtn?.addEventListener('click', () => {
  deleteAccountPanel?.classList.add('hidden');
  if (deleteAccountPassword) deleteAccountPassword.value = '';
  if (deleteAccountError) deleteAccountError.textContent = '';
});
deleteAccountConfirmBtn?.addEventListener('click', async () => {
  await deleteAccount();
});

avatarFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files && e.target.files[0];
  e.target.value = '';
  if (!file) return;
  closeProfileMenu();
  await uploadAvatar(file);
});

// ---------- Settings: Edit display name ----------

profileEditNameBtn?.addEventListener('click', () => {
  closeAllSettingsPanels();
  if (editNameInput) editNameInput.value = state.user?.displayName || state.user?.username || '';
  editNamePanel?.classList.remove('hidden');
  editNameInput?.focus();
});

editNameCancelBtn?.addEventListener('click', () => {
  editNamePanel?.classList.add('hidden');
  if (editNameError) editNameError.textContent = '';
});

editNameSaveBtn?.addEventListener('click', async () => {
  const name = editNameInput?.value?.trim() || '';
  if (!name) {
    if (editNameError) editNameError.textContent = 'Enter a display name.';
    return;
  }
  if (name.length > 50) {
    if (editNameError) editNameError.textContent = 'Display name too long.';
    return;
  }
  editNameSaveBtn.disabled = true;
  try {
    const res = await fetch('/account', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + state.token,
      },
      body: JSON.stringify({
        action: 'update_profile',
        username: state.user.username,
        displayName: name,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (editNameError) editNameError.textContent = data.error || 'Failed to update display name.';
      return;
    }
    if (state.user) {
      state.user.displayName = name;
      storeAuth(state.token, state.user);
    }
    if (currentUserEl) currentUserEl.textContent = name;
    if (profileMenuName) profileMenuName.textContent = name;
    if (myAvatar) {
      myAvatar.textContent = initials(name);
      myAvatar.style.background = state.user.avatarColor || '#128c7e';
    }
    renderContacts();
    renderChat();
    closeAllSettingsPanels();
    showError(appError, 'Display name updated.');
    setTimeout(clearError, 2500);
  } catch (error) {
    if (editNameError) editNameError.textContent = 'Failed to update display name.';
  } finally {
    editNameSaveBtn.disabled = false;
  }
});

// ---------- Settings: Change password ----------

profileChangePasswordBtn?.addEventListener('click', () => {
  closeAllSettingsPanels();
  changePasswordPanel?.classList.remove('hidden');
  cpOldPassword?.focus();
});

cpCancelBtn?.addEventListener('click', () => {
  changePasswordPanel?.classList.add('hidden');
  if (cpError) cpError.textContent = '';
});

cpSaveBtn?.addEventListener('click', async () => {
  const oldPwd = cpOldPassword?.value || '';
  const newPwd = cpNewPassword?.value || '';
  if (!oldPwd || !newPwd) {
    if (cpError) cpError.textContent = 'Fill in both password fields.';
    return;
  }
  if (newPwd.length < 6) {
    if (cpError) cpError.textContent = 'New password must be at least 6 characters.';
    return;
  }
  cpSaveBtn.disabled = true;
  try {
    const res = await fetch('/account', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + state.token,
      },
      body: JSON.stringify({ action: 'change_password', oldPassword: oldPwd, newPassword: newPwd }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (cpError) cpError.textContent = data.error || 'Failed to change password.';
      return;
    }
    changePasswordPanel?.classList.add('hidden');
    if (cpError) cpError.textContent = '';
    cpOldPassword.value = '';
    cpNewPassword.value = '';
    showError(appError, 'Password changed.');
    setTimeout(clearError, 2500);
  } catch (error) {
    if (cpError) cpError.textContent = 'Network error.';
  } finally {
    cpSaveBtn.disabled = false;
  }
});

// ---------- Settings: Logout ----------

profileLogoutBtn?.addEventListener('click', async () => {
  manualClose = true;
  stopHeartbeat();
  try { socket?.close(); } catch {}
  clearAuth();
  location.reload();
});

// ---------- Calls ----------

function showCallOverlay() {
  const overlay = document.getElementById('call-overlay');
  const status = document.getElementById('call-status');
  const remoteName = document.getElementById('call-remote-name');
  const incoming = document.getElementById('call-incoming-actions');
  const controls = overlay.querySelector('.call-controls:not(.hidden)') || overlay.querySelector('.call-controls');
  const micBtn = document.getElementById('call-toggle-mic');
  const videoBtn = document.getElementById('call-toggle-video');
  const endBtn = document.getElementById('call-end-btn');
  const acceptBtn = document.getElementById('call-accept-btn');
  const declineBtn = document.getElementById('call-decline-btn');

  overlay?.classList.remove('hidden');
  if (status) status.textContent = callState === 'incoming' ? 'Incoming call…' : 'Calling…';
  if (remoteName && currentCallPeer) remoteName.textContent = currentCallPeer;

  // Toggle visibility of action groups
  if (incoming && controls) {
    if (callState === 'incoming') {
      incoming.classList.remove('hidden');
      controls.classList.add('hidden');
    } else {
      incoming.classList.add('hidden');
      controls.classList.remove('hidden');
    }
  }

  // Rebind buttons each time to avoid stale closures
  [micBtn, videoBtn, endBtn, acceptBtn, declineBtn].forEach((b) => {
    if (b) b.replaceWith(b.cloneNode(true));
  });
  const newMic = document.getElementById('call-toggle-mic');
  const newVideo = document.getElementById('call-toggle-video');
  const newEnd = document.getElementById('call-end-btn');
  const newAccept = document.getElementById('call-accept-btn');
  const newDecline = document.getElementById('call-decline-btn');

  newMic?.addEventListener('click', toggleMic);
  newVideo?.addEventListener('click', toggleVideo);
  newEnd?.addEventListener('click', endCall);
  newAccept?.addEventListener('click', acceptCall);
  newDecline?.addEventListener('click', declineCall);

  updateMicVideoLabels();
}

function updateCallUI() {
  const status = document.getElementById('call-status');
  const incoming = document.getElementById('call-incoming-actions');
  const controls = document.getElementById('call-overlay')?.querySelector('.call-controls');
  if (status) status.textContent = callState === 'active' ? 'On call' : 'Connecting…';
  if (incoming) incoming.classList.add('hidden');
  if (controls) controls.classList.remove('hidden');
}

function endCallUI() {
  callState = null;
  currentCallId = null;
  currentCallPeer = null;
  currentCallType = 'audio';
  stopLocalStream();
  closePeerConnection();
  document.getElementById('call-overlay')?.classList.add('hidden');
  showError(appError, 'Call ended.');
  setTimeout(clearError, 2500);
}

function startCall(type) {
  const active = state.activeChat;
  if (!active || active.type !== 'direct') return;
  currentCallId = 'call_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  currentCallPeer = active.id;
  currentCallType = type;
  callState = 'outgoing';
  showCallOverlay();

  // Try to get local media first
  initLocalMedia(type).then(() => {
    createPeerConnection(true);
    peerConnection.createOffer().then((offer) => {
      return peerConnection.setLocalDescription(offer);
    }).then(() => {
      send({ type: 'call_invite', callId: currentCallId, to: currentCallPeer, type: currentCallType, offer: peerConnection.localDescription });
    }).catch((err) => {
      console.error('Call start error:', err);
      showError(appError, 'Failed to start call.');
      endCallUI();
    });
  }).catch((err) => {
    console.error('Media access error:', err);
    showError(appError, 'Camera/microphone access denied.');
    endCallUI();
  });
}

async function initLocalMedia(type) {
  const constraints = { audio: true, video: type === 'video' };
  try {
    localStream = await navigator.mediaDevices.getUserMedia(constraints);
    const localVideo = document.getElementById('call-local-video');
    if (localVideo && localStream) localVideo.srcObject = localStream;
  } catch (err) {
    if (type === 'video') {
      // Fallback to audio-only if video denied
      currentCallType = 'audio';
      localStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const localVideo = document.getElementById('call-local-video');
      if (localVideo && localStream) localVideo.srcObject = localStream;
    } else {
      throw err;
    }
  }
}

function stopLocalStream() {
  if (localStream) {
    localStream.getTracks().forEach((t) => t.stop());
    localStream = null;
  }
  const localVideo = document.getElementById('call-local-video');
  if (localVideo) localVideo.srcObject = null;
}

function closePeerConnection() {
  if (peerConnection) {
    try { peerConnection.close(); } catch {}
    peerConnection = null;
  }
  remoteStream = null;
  const remoteVideo = document.getElementById('call-remote-video');
  if (remoteVideo) remoteVideo.srcObject = null;
}

function createPeerConnection(isCaller) {
  closePeerConnection();
  const config = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
  peerConnection = new RTCPeerConnection(config);

  if (localStream) {
    localStream.getTracks().forEach((t) => peerConnection.addTrack(t, localStream));
  }

  peerConnection.onicecandidate = (e) => {
    if (e.candidate && currentCallId) {
      send({ type: 'call_ice_candidate', callId: currentCallId, to: currentCallPeer, candidate: e.candidate });
    }
  };

  peerConnection.ontrack = (e) => {
    remoteStream = e.streams[0];
    const remoteVideo = document.getElementById('call-remote-video');
    if (remoteVideo) remoteVideo.srcObject = remoteStream;
    updateCallUI();
  };

  peerConnection.onconnectionstatechange = () => {
    if (peerConnection && peerConnection.connectionState === 'connected') {
      updateCallUI();
    }
  };

  if (!isCaller) {
    peerConnection.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: peerConnection.remoteDescription ? peerConnection.remoteDescription.sdp : '' })).catch(console.warn);
  }
}

async function acceptCall() {
  if (!currentCallId) return;
  await initLocalMedia(currentCallType);
  createPeerConnection(false);
  const offer = window.__pendingCallOffer;
  window.__pendingCallOffer = null;
  if (offer) {
    await peerConnection.setRemoteDescription(new RTCSessionDescription(offer));
    const answer = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(answer);
    send({ type: 'call_answer', callId: currentCallId, answer: peerConnection.localDescription });
  }
  showError(appError, 'Joining call…');
  setTimeout(updateCallUI, 800);
}

function declineCall() {
  if (!currentCallId) return;
  send({ type: 'call_end', callId: currentCallId });
  endCallUI();
}

function endCall() {
  if (!currentCallId) return;
  send({ type: 'call_end', callId: currentCallId });
  endCallUI();
}

function toggleMic() {
  isMicMuted = !isMicMuted;
  if (localStream) {
    localStream.getAudioTracks().forEach((t) => { t.enabled = !isMicMuted; });
  }
  updateMicVideoLabels();
}

function toggleVideo() {
  if (currentCallType !== 'video') return;
  isVideoOff = !isVideoOff;
  if (localStream) {
    localStream.getVideoTracks().forEach((t) => { t.enabled = !isVideoOff; });
  }
  updateMicVideoLabels();
}

function updateMicVideoLabels() {
  const micBtn = document.getElementById('call-toggle-mic');
  const videoBtn = document.getElementById('call-toggle-video');
  const micLabel = document.getElementById('call-mic-label');
  const videoLabel = document.getElementById('call-video-label');
  if (micBtn && micLabel) {
    micBtn.classList.toggle('active', isMicMuted);
    micLabel.textContent = isMicMuted ? 'Mic muted' : 'Mic';
  }
  if (videoBtn && videoLabel) {
    videoBtn.classList.toggle('active', isVideoOff);
    videoLabel.textContent = isVideoOff ? 'Video off' : 'Video';
  }
}

// ---------- Mobile back button ----------

const chatBackBtn = document.getElementById('chat-back');
if (chatBackBtn) {
  chatBackBtn.addEventListener('click', () => {
    document.getElementById('app-screen')?.classList.remove('chat-open');
  });
}

window.addEventListener('resize', () => {
  if (window.innerWidth > 767) {
    document.getElementById('app-screen')?.classList.remove('chat-open');
  }
});

// ---------- Delete account ----------

async function deleteAccount() {
  if (!state.user) return;
  const password = deleteAccountPassword?.value || '';
  if (!password) {
    if (deleteAccountError) deleteAccountError.textContent = 'Enter your password to confirm deletion.';
    return;
  }
  if (deleteAccountConfirmBtn) {
    deleteAccountConfirmBtn.disabled = true;
    deleteAccountConfirmBtn.textContent = 'Deleting…';
  }

  try {
    const res = await fetch('/account', {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + state.token,
      },
      body: JSON.stringify({ username: state.user.username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (deleteAccountError) deleteAccountError.textContent = data.error || 'Failed to delete account.';
      return;
    }
    manualClose = true;
    stopHeartbeat();
    try { socket?.close(); } catch {}
    clearAuth();
    location.reload();
  } catch (error) {
    console.error(error);
    if (deleteAccountError) deleteAccountError.textContent = 'Network error.';
  } finally {
    if (deleteAccountConfirmBtn) {
      deleteAccountConfirmBtn.disabled = false;
      deleteAccountConfirmBtn.textContent = 'Delete';
    }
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
