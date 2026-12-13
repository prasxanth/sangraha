import { checklistUpdate, readAgenda } from './agenda.js';

const $ = id => document.getElementById(id);
const scope = 'https://www.googleapis.com/auth/drive.file';
const storageKey = 'sangraha.familyAgenda.google.v1';
const selectionKey = 'sangraha.familyAgenda.selection.v1';
const filePattern = /^[A-Za-z0-9_-]+$/;
const configPatterns = {
  client: /^[\w.-]+\.apps\.googleusercontent\.com$/,
  key: filePattern,
  project: /^\d+$/
};
const configFields = Object.keys(configPatterns);
const idleLimit = 5 * 60 * 1000;
const lockedMessage = 'Locked. Connect Google to view your agenda.';
const deployment = document.querySelector('meta[name="family-agenda-origin"]');
const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const trustedOrigin = isSecureContext && (loopback ||
  (location.protocol === 'https:' && location.origin === deployment.content &&
    ['/', '/index.html'].includes(location.pathname)));

const defaults = Object.fromEntries(configFields.flatMap(field => {
  const value = deployment.dataset[field];
  return trustedOrigin && value && configPatterns[field].test(value) ? [[field, value]] : [];
}));
const managed = configFields.every(field => defaults[field]);
let config = { ...defaults };
if (trustedOrigin) {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    // Keep settings from this project when the deployment begins supplying its own defaults.
    const compatible = stored && ['client', 'project'].every(field =>
      !defaults[field] || stored[field] === defaults[field]);
    if (compatible) {
      for (const field of configFields) {
        if (!defaults[field] && typeof stored[field] === 'string' && configPatterns[field].test(stored[field])) {
          config[field] = stored[field];
        }
      }
    }
  } catch {
    // Configuration can still be used for this page if browser storage is unavailable.
  }
}
for (const field of configFields) {
  $(field).value = config[field] || '';
  $(field + '-setting').hidden = Boolean(defaults[field]);
}
$('settings').open = !configFields.every(key => config[key]);
$('open-live').hidden = trustedOrigin;
$('install').hidden = !trustedOrigin ||
  matchMedia('(display-mode: standalone)').matches || Boolean(navigator.standalone);

let session;
let authorizing = false;
let authAttempt = 0;
let libraries;
let picker;
let timer;
let tab = 'today';

function message(text) {
  $('message').textContent = text;
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = String(text);
  if (className) element.className = className;
  return element;
}

function saveConfiguration() {
  if (managed) return true;
  const next = Object.fromEntries(configFields.map(field => [field, defaults[field] || $(field).value.trim()]));
  const invalidField = configFields.find(field => !configPatterns[field].test(next[field]));
  if (invalidField) {
    $('settings').open = true;
    message('Enter your Google Cloud configuration below, then tap Connect Google.');
    $(invalidField).focus();
    return false;
  }
  config = next;
  try {
    localStorage.setItem(storageKey, JSON.stringify(config));
  } catch {
    message('Browser storage is unavailable. Configuration is available for this page only.');
    return true;
  }
  message('Configuration saved on this device.');
  return true;
}

function savedFile() {
  if (!trustedOrigin || !config.client) return undefined;
  try {
    const saved = JSON.parse(localStorage.getItem(selectionKey));
    if (saved?.client === config.client && typeof saved.file === 'string' && filePattern.test(saved.file)) {
      return saved.file;
    }
  } catch {
    // The Google Picker remains available when device storage is unavailable.
  }
}

function controls() {
  const hasData = Boolean(session?.agenda);
  const blocked = Boolean(session?.busy || picker);
  $('dashboard').hidden = !hasData;
  $('setup').hidden = hasData;
  $('lock').hidden = !session && !authorizing;
  $('configuration').hidden = !trustedOrigin || managed || Boolean(session) || authorizing;
  $('connect').hidden = !trustedOrigin || Boolean(session);
  $('connect').disabled = !trustedOrigin || authorizing;
  $('pick').hidden = !session;
  $('pick').disabled = !session || blocked;
  $('change').disabled = blocked;
  $('refresh').disabled = blocked;
  $('retry').hidden = !session?.file || hasData;
  $('retry').disabled = blocked;
  $('forget-agenda').hidden = Boolean(session) || authorizing || !savedFile();
}

function clearDashboard() {
  $('view').replaceChildren();
  $('metrics').replaceChildren();
  $('stamp').textContent = '';
  $('note').textContent = '';
  $('week').textContent = 'Private weekly dashboard';
}

function closePicker() {
  const active = picker;
  picker = undefined;
  active?.setVisible(false);
  active?.dispose?.();
}

function lock(text = lockedMessage) {
  authAttempt++;
  authorizing = false;
  clearTimeout(timer);
  session?.abort.abort();
  session = undefined;
  closePicker();
  tab = 'today';
  clearDashboard();
  controls();
  message(text);
}

function activeSession() {
  if (session && Date.now() >= Math.min(session.expiresAt, session.idleAt)) {
    lock('Session locked. Connect Google again.');
  }
  return session;
}

function extendIdle() {
  if (!activeSession()) return;
  session.idleAt = Date.now() + idleLimit;
  clearTimeout(timer);
  timer = setTimeout(activeSession, Math.min(session.expiresAt, session.idleAt) - Date.now());
}

function loadScript(url) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(failed, 15000);
    function failed() {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('Google services are unavailable. Check your connection and try again.'));
    }
    script.src = url;
    script.onload = () => { clearTimeout(timeout); resolve(); };
    script.onerror = failed;
    document.head.append(script);
  });
}

function loadGoogle() {
  libraries ??= Promise.all([
    window.google?.accounts?.oauth2 || loadScript('https://accounts.google.com/gsi/client'),
    window.google?.picker || (window.gapi ? Promise.resolve() : loadScript('https://apis.google.com/js/api.js'))
      .then(() => new Promise((resolve, reject) => {
        const failure = () => reject(new Error('Google Picker is unavailable. Try again.'));
        gapi.load('picker', { callback: resolve, onerror: failure, timeout: 15000, ontimeout: failure });
      }))
  ]).catch(error => { libraries = undefined; throw error; });
  return libraries;
}

function connect() {
  if (!trustedOrigin || session || authorizing || !saveConfiguration()) return;
  if (!window.google?.accounts?.oauth2 || !window.google?.picker) {
    message('Loading Google services…');
    loadGoogle().then(() => message('Google is ready. Tap Connect Google.'), error => message(error.message));
    return;
  }

  authorizing = true;
  const attempt = ++authAttempt;
  controls();
  message('Waiting for Google authorization…');
  function failed(text) {
    if (attempt === authAttempt) lock(text);
  }

  try {
    const oauth = google.accounts.oauth2;
    oauth.initTokenClient({
      client_id: config.client,
      scope,
      include_granted_scopes: false,
      error_callback: () => failed('Google authorization did not complete. Try connecting again.'),
      callback: response => {
        if (attempt !== authAttempt) return;
        const granted = response.scope?.trim().split(/\s+/);
        const lifetime = Number(response.expires_in);
        if (response.error || !response.access_token || granted?.length !== 1 ||
            granted[0] !== scope || !Number.isFinite(lifetime) || lifetime <= 0) {
          failed('Google authorization failed or did not grant per-file access.');
          return;
        }
        authorizing = false;
        session = {
          token: response.access_token,
          file: savedFile(),
          expiresAt: Date.now() + Math.min(lifetime, 3600) * 1000,
          idleAt: Date.now() + idleLimit,
          abort: new AbortController()
        };
        extendIdle();
        controls();
        if (session.file) refresh();
        else message('Authorized. Select your private agenda document.');
      }
    }).requestAccessToken({ prompt: 'select_account' });
  } catch {
    failed('Could not open Google authorization. Try opening Family Agenda in Safari.');
  }
}

function pickFile() {
  const current = activeSession();
  if (!current || current.busy || picker) return;
  const api = google.picker;
  try {
    picker = new api.PickerBuilder()
      .addView(new api.DocsView(api.ViewId.DOCUMENTS)
        .setMimeTypes('application/vnd.google-apps.document').setMode(api.DocsViewMode.LIST))
      .setOAuthToken(current.token)
      .setDeveloperKey(config.key)
      .setAppId(config.project)
      .setOrigin(location.origin)
      .setCallback(result => {
        if (activeSession() !== current || !picker) return;
        const action = result[api.Response.ACTION];
        if (!action || action === api.Action.LOADED) return;
        closePicker();
        controls();
        if (action === api.Action.ERROR || action === 'error') {
          message('Google Picker failed. Check the browser key restrictions and try again.');
        }
        const selected = result[api.Response.DOCUMENTS]?.[0];
        const id = selected?.[api.Document.ID];
        if (action === api.Action.PICKED && typeof id === 'string' && filePattern.test(id)) {
          current.file = id;
          current.rememberSelection = true;
          current.agenda = undefined;
          tab = 'today';
          clearDashboard();
          refresh();
        }
      })
      .build();
    picker.setVisible(true);
    controls();
  } catch {
    closePicker();
    controls();
    message('Could not open Google Picker. Check your Google Cloud configuration.');
  }
}

async function docs(current, updating) {
  const url = new URL(encodeURIComponent(current.file), 'https://docs.googleapis.com/v1/documents/');
  if (updating) url.pathname += ':batchUpdate';
  else url.searchParams.set('fields', 'body(content),revisionId');
  const headers = { Authorization: 'Bearer ' + current.token };
  if (updating) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(url, {
      method: updating ? 'POST' : 'GET',
      body: updating ? JSON.stringify(updating) : undefined,
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: current.abort.signal,
      headers
    });
  } catch {
    throw new Error('Could not reach Google Docs. Check your connection and refresh.');
  }
  if (response.status === 401 && session === current) lock('Google authorization expired. Connect again.');
  if (!response.ok) {
    if (updating && [400, 409, 412].includes(response.status)) {
      throw new Error('Google rejected the checklist edit. Review the refreshed agenda before trying again.');
    }
    if (response.status === 403 || response.status === 404) {
      const error = new Error('Google Docs access is unavailable. Check permissions and select the agenda again.');
      error.status = response.status;
      throw error;
    }
    throw new Error('Google Docs returned an error. Try refreshing.');
  }
  return response.json();
}

async function refresh() {
  const current = activeSession();
  if (!current?.file || current.busy || picker) return;
  current.busy = true;
  controls();
  render();
  message('Loading private agenda…');
  try {
    const result = readAgenda(await docs(current));
    if (activeSession() !== current) return;
    current.agenda = result;
    message('Loaded private agenda.');
    if (current.rememberSelection) {
      current.rememberSelection = false;
      try {
        localStorage.setItem(selectionKey, JSON.stringify({ client: config.client, file: current.file }));
      } catch {
        message('Loaded private agenda. This browser could not remember your selection.');
      }
    }
  } catch (error) {
    if (session !== current) return;
    current.agenda = undefined;
    if (error.status === 403 || error.status === 404) {
      current.file = undefined;
      current.rememberSelection = false;
    }
    clearDashboard();
    message(error.message);
  } finally {
    if (session === current) {
      current.busy = false;
      controls();
      render();
    }
  }
}

async function setTask(taskIndex, completed) {
  const current = activeSession();
  if (!current?.agenda?.revision || current.busy || picker) return;
  current.busy = true;
  const taskId = current.agenda.data.tasks[taskIndex]?.id;
  controls();
  render();
  message('Saving checklist change…');
  let result;
  try {
    await docs(current, checklistUpdate(current.agenda, taskIndex, completed));
  } catch (error) {
    result = error.message;
  }

  if (activeSession() !== current) return;
  current.busy = false;
  await refresh();
  if (session !== current) return;
  if (result) {
    message(current.agenda
      ? 'Checklist save could not be confirmed. Check the refreshed task before retrying. ' + result
      : 'Checklist save could not be confirmed. Refresh to check the task.');
  } else if (current.agenda) {
    const matches = current.agenda.data.tasks.filter(task => task.id === taskId);
    message(matches.length === 1 && matches[0].completed === completed
      ? 'Checklist saved and verified in Google Docs.'
      : 'Google accepted the change, but the refreshed checklist differs. Review it before editing again.');
  } else {
    message('Google accepted the checklist change. Refresh to reload the dashboard.');
  }
}

const dateOptions = { timeZone: 'America/Los_Angeles' };
const displayDate = new Intl.DateTimeFormat('en-US', {
  ...dateOptions, weekday: 'short', month: 'short', day: 'numeric'
});

function today() {
  const parts = new Intl.DateTimeFormat('en-US', {
    ...dateOptions, year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  return ['year', 'month', 'day'].map(key => parts.find(part => part.type === key).value).join('-');
}

function formatDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'Date unconfirmed';
  const value = new Date(date + 'T12:00:00Z');
  return Number.isNaN(value.getTime()) ? 'Date unconfirmed' : displayDate.format(value);
}

function metric(count, label) {
  const item = node('div', undefined, 'metric');
  item.append(node('strong', count), node('small', label));
  return item;
}

const labels = ['confirmed', 'tentative', 'unverified', 'conflicting', 'cancelled'];

function eventCard(event) {
  const item = node('article', undefined, 'event');
  const status = labels.includes(event.status) ? event.status : 'unverified';
  item.append(
    node('div', [event.organization, status].filter(Boolean).join(' · '), 'tag ' + status),
    node('strong', event.title || 'Untitled'),
    node('p', [event.time, event.detail].filter(Boolean).join(' · '), 'muted')
  );
  try {
    const url = new URL(event.source);
    if (url.protocol === 'https:' && !url.username && !url.password) {
      const link = node('a', 'Original source');
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      item.append(link);
    }
  } catch {
    // A source link is optional.
  }
  return item;
}

function renderEvents(items, view) {
  if (!items.length) {
    view.append(node('p', 'No items recorded for this view.', 'muted'));
    return;
  }
  const sorted = [...items].sort((a, b) =>
    String(a.date || '9999').localeCompare(String(b.date || '9999')) ||
    String(a.time || '').localeCompare(String(b.time || '')));
  const groups = new Map();
  for (const event of sorted) {
    const date = event.date || '';
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(event);
  }
  for (const [date, events] of groups) {
    const group = node('div', undefined, 'card');
    group.append(...events.map(eventCard));
    view.append(node('h2', formatDate(date)), group);
  }
}

function renderTasks(tasks, view, filter = () => true) {
  const items = tasks.map((task, index) => ({ task, index })).filter(({ task }) => filter(task));
  if (!items.length) {
    view.append(node('p', 'No actions recorded.', 'muted'));
    return;
  }
  const list = node('div', undefined, 'card');
  items.sort((a, b) => String(a.task.due || '9999').localeCompare(String(b.task.due || '9999')));
  for (const { task, index } of items) {
    const row = node('label', undefined, 'task' + (task.completed ? ' done' : ''));
    const checkbox = node('input');
    checkbox.type = 'checkbox';
    checkbox.checked = Boolean(task.completed);
    checkbox.disabled = session.busy || Boolean(picker) || !session.agenda.revision;
    checkbox.onchange = () => setTask(index, checkbox.checked);
    const description = node('div');
    description.append(
      node('div', task.title || 'Untitled task', 'tasktitle'),
      node('small', [task.organization, formatDate(task.due)].filter(Boolean).join(' · '))
    );
    row.append(checkbox, description);
    list.append(row);
  }
  view.append(list);
}

function render() {
  const data = session?.agenda?.data;
  if (!data) return;
  const date = today();
  $('week').textContent = formatDate(data.weekStart) + ' – ' + formatDate(data.weekEnd);
  $('stamp').textContent = 'Source updated: ' + (data.updatedAt || 'unknown');
  $('note').textContent = [
    data.note, date > data.weekEnd ? 'This agenda is past its coverage period.' : null
  ].filter(Boolean).join(' ');
  const confirmed = data.events.filter(event => event.status === 'confirmed').length;
  $('metrics').replaceChildren(
    metric(confirmed, 'Confirmed'),
    metric(data.events.length - confirmed, 'Needs review'),
    metric(data.tasks.filter(task => !task.completed).length, 'Open actions')
  );
  for (const button of $('tabs').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.tab === tab));
  }
  const view = $('view');
  view.replaceChildren();
  if (tab === 'today') {
    view.append(node('h2', 'Due today or overdue'));
    renderTasks(data.tasks, view, task => !task.completed && task.due && task.due <= date);
    view.append(node('h2', 'Today’s schedule'));
    renderEvents(data.events.filter(event => event.date === date), view);
  } else if (tab === 'week' || tab === 'upcoming') {
    renderEvents(tab === 'week' ? data.events : data.upcoming, view);
  } else if (tab === 'tasks') {
    view.append(node('h2', 'Preparation and deadlines'));
    renderTasks(data.tasks, view);
  } else {
    view.append(node('h2', tab === 'changes' ? 'Changes and notes' : 'Source verification'));
    if (!data[tab].length) {
      view.append(node('p', 'No items recorded for this view.', 'muted'));
      return;
    }
    const group = node('div', undefined, 'card');
    for (const entry of data[tab]) {
      const item = node('article', undefined, 'event');
      if (typeof entry === 'string') item.append(node('p', entry));
      else item.append(node('strong', entry.name || entry.title || ''), node('p', entry.status || entry.detail || '', 'muted'));
      group.append(item);
    }
    view.append(group);
  }
}

$('configuration').onsubmit = event => {
  event.preventDefault();
  if (trustedOrigin && !session && !authorizing && saveConfiguration()) loadGoogle().catch(() => {});
};
$('forget').onclick = () => {
  if (!trustedOrigin) return;
  lock();
  config = { ...defaults };
  for (const field of configFields) $(field).value = config[field] || '';
  $('settings').open = true;
  try {
    localStorage.removeItem(storageKey);
    localStorage.removeItem(selectionKey);
    message('Configuration forgotten.');
  } catch {
    message('This browser could not remove all saved settings.');
  } finally {
    controls();
  }
};
$('forget-agenda').onclick = () => {
  if (!trustedOrigin || session || authorizing) return;
  try {
    localStorage.removeItem(selectionKey);
    controls();
    message('Saved agenda forgotten. Connect Google and select your document.');
  } catch {
    message('This browser could not remove the saved agenda.');
  }
};
$('lock').onclick = () => lock();
$('connect').onclick = connect;
$('pick').onclick = pickFile;
$('change').onclick = pickFile;
$('refresh').onclick = refresh;
$('retry').onclick = refresh;
$('open').onclick = () => {
  const current = activeSession();
  if (current?.file) {
    window.open('https://docs.google.com/document/d/' + encodeURIComponent(current.file) + '/edit',
      '_blank', 'noopener,noreferrer');
  }
};
$('tabs').onclick = event => {
  const button = event.target.closest('button[data-tab]');
  if (button && activeSession()) {
    tab = button.dataset.tab;
    render();
  }
};
document.addEventListener('pointerdown', extendIdle);
document.addEventListener('keydown', extendIdle);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && activeSession()) refresh();
});
window.addEventListener('pagehide', () => lock());

controls();
if (trustedOrigin) {
  message(lockedMessage);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  if (configFields.every(key => config[key])) loadGoogle().catch(() => {});
} else {
  message('Open Family Agenda on its dedicated site to connect to Google.');
}
