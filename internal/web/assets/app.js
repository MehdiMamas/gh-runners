'use strict';

// gh-runners dashboard. Plain DOM, no build step. Every string from the
// server goes in through textContent (h() below), never innerHTML.

const S = {
  state: null,
  repos: null, reposErr: '', reposLoading: false,
  remote: {},
  tab: 'repos',
  filter: { q: '', owner: '', show: 'private' },
  picked: new Set(),
  tasks: [], seenDone: new Set(), firstTasks: true,
  offline: false,
  ghRunners: {}, // owner/repo -> runners GitHub has for it
  found: [], foundHidden: false, // runners set up by hand on this computer
  pending: new Set(), // repos whose add request is on its way
  fleet: null, // GET /api/machines: the main host's view of its machines
  mgh: {}, // machine id -> runner id -> state GitHub reports, for that machine's runners
  mwatch: new Set(), // "machine:task" pairs being followed
  ci: null, // GET /api/ci: Local CI settings and recent runs
};

// ---------- helpers ----------
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === undefined || kid === null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const $ = (id) => document.getElementById(id);
function mount(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter(Boolean)); }

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: Object.assign({ 'X-GHR': '1' }, body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch (e) {
    setOffline(true);
    throw new Error('gh-runners is not answering');
  }
  setOffline(false);
  if (res.status === 401 && path === '/api/state') { location.reload(); }
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) throw Object.assign(new Error((data && data.error) || res.statusText), { status: res.status, data });
  return data;
}

function toast(msg, bad) {
  const t = h('div', { class: 'toast' + (bad ? ' bad' : '') }, msg);
  $('toasts').append(t);
  setTimeout(() => t.remove(), bad ? 9000 : 4500);
}
async function guard(fn) {
  try { return await fn(); } catch (e) { toast(e.message, true); }
}

function ago(iso) {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 0) return 'just now';
  const units = [[60, 'second'], [60, 'minute'], [24, 'hour'], [30, 'day'], [12, 'month'], [Infinity, 'year']];
  let v = s;
  for (const [n, name] of units) {
    if (v < n) { v = Math.floor(v); return v <= 1 && name === 'second' ? 'just now' : `${v} ${name}${v === 1 ? '' : 's'} ago`; }
    v /= n;
  }
  return '';
}
function dur(d) { // Go duration string -> short text
  if (!d) return '';
  return d.replace(/0s$/, '').replace(/0m$/, '').replace(/^(\d+h)0m$/, '$1') || d;
}
function osName(os) { return { darwin: 'macOS', linux: 'Linux', windows: 'Windows' }[os] || os; }
function list(v) { return (v || []).join(', '); }
function split(v) { return v.split(',').map((x) => x.trim()).filter(Boolean); }

// copy puts text on the clipboard. When that is refused, it selects el (if
// given) so Ctrl+C works.
async function copy(text, el) {
  try { await navigator.clipboard.writeText(text); toast('Copied'); } catch {
    if (el) { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); }
    toast('Copy failed: select the text and copy it', true);
  }
}

function stateClass(s) {
  if (!s) return '';
  if (s === 'running' || s === 'online' || s === 'jit-busy') return 'ok';
  if (s === 'busy') return 'info';
  if (s.startsWith('restarting') || s === 'starting' || s === 'stopping' || s === 'jit-idle' || s === 'paused' || s === 'held') return 'warn';
  if (s === 'not registered' || s === 'error' || s === 'missing' || s === 'no daemon') return 'bad';
  return '';
}
function stateText(s) {
  return { running: 'Running', stopped: 'Stopped', starting: 'Starting', stopping: 'Stopping', online: 'Online on GitHub', offline: 'Offline on GitHub', busy: 'Running a job', missing: 'Not on GitHub', error: 'GitHub unreachable', 'not registered': 'Not registered', 'jit-idle': 'Waiting for its job', 'jit-busy': 'Running a job', held: 'Waiting: host job limit' }[s] || (s.charAt(0).toUpperCase() + s.slice(1));
}
function pill(s, extra) { return h('span', { class: 'pill ' + stateClass(s) + (extra ? ' ' + extra : '') }, stateText(s)); }

function sw(checked, onchange, label) {
  return h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked, onchange: (e) => onchange(e.target.checked) }), h('span', { class: 'track' }), label);
}

// ---------- dialog ----------
const dlg = $('dialog');
dlg.tabIndex = -1;
// dlgDone is the onclose of the dialog last opened, not run yet. The close
// event comes a task after dlg.close(): when a dialog closes and the next
// opens right away (repo picker, then labels), the event arrives while the
// next one is open and must not count as closing it.
let dlgDone = null;
function dialogClosed() { const f = dlgDone; dlgDone = null; if (f) f(); }
dlg.onclose = () => { if (!dlg.open) dialogClosed(); };
function openDialog({ title, body, foot, wide, onclose }) {
  if (!dlg.open) dialogClosed(); // the one closed just before, if its event is still on the way
  dlg.className = wide ? 'wide' : '';
  mount(dlg,
    h('div', { class: 'dlg-head' }, h('h2', {}, title), h('button', { class: 'btn ghost small', onclick: () => dlg.close(), 'aria-label': 'Close' }, '✕')),
    h('div', { class: 'dlg-body' }, body),
    foot ? h('div', { class: 'dlg-foot' }, foot) : null);
  dlgDone = onclose || null;
  if (!dlg.open) dlg.showModal();
  dlg.focus(); // not the close button, which would show a focus ring on open
}
function closeDialog() { if (dlg.open) dlg.close(); }

function confirmDialog(title, text, okLabel, danger) {
  return new Promise((resolve) => {
    let answered = false;
    const done = (v) => { answered = true; closeDialog(); resolve(v); };
    openDialog({
      title,
      body: [].concat(text).map((t) => (t instanceof Node ? t : h('p', {}, t))),
      foot: [h('button', { class: 'btn', onclick: () => done(false) }, 'Cancel'),
        h('button', { class: 'btn ' + (danger ? 'danger solid' : 'primary'), onclick: () => done(true) }, okLabel)],
      onclose: () => { if (!answered) resolve(false); },
    });
  });
}

// confirmBusy warns that runners are running a job and asks to go on
// anyway. gerund is "Stopping", "Restarting", "Removing", "Updating" or "Pausing".
const BUSY_VERBS = { Stopping: 'Stop', Restarting: 'Restart', Removing: 'Remove', Updating: 'Update', Pausing: 'Pause' };
function confirmBusy(names, gerund) {
  const one = names.length === 1;
  return confirmDialog(gerund + ' will cancel a job',
    [h('p', {}, h('b', {}, names.join(', ')), (one ? ' is' : ' are') + ' running a job now. ' + gerund + ' will cancel that job.')], BUSY_VERBS[gerund] + ' anyway', true);
}

// confirmedPost posts to a machine's dashboard. When that machine says a
// runner is running a job (409 with confirm), it asks and, on yes, sends
// the same request again with confirm_busy=1. It resolves to null when the
// answer is no.
async function confirmedPost(path, gerund) {
  try { return await api('POST', path); } catch (e) {
    if (!(e.data && e.data.confirm)) throw e;
    const busy = e.data.busy || [];
    const ok = busy.length ? await confirmBusy(busy, gerund)
      : await confirmDialog('Could not check for running jobs', [h('p', {}, e.message), h('p', {}, gerund + ' may cancel a job that is running.')], BUSY_VERBS[gerund] + ' anyway', true);
    if (!ok) return null;
    return api('POST', path + (path.includes('?') ? '&' : '?') + 'confirm_busy=1');
  }
}

// ---------- state polling ----------
function setOffline(v) {
  if (v === S.offline) return;
  S.offline = v;
  $('offline').classList.toggle('hidden', !v);
}

// Background refreshes (every few seconds) never redraw a tab while someone
// is typing in it or has unsaved changes there: a redraw replaces every input
// and throws away what was typed. A card with unsaved edits carries
// data-dirty="1" until its Save clears it.
function editing(tab) {
  const el = $('tab-' + tab);
  if (!el) return false;
  if (el.querySelector('[data-dirty="1"]')) return true;
  const a = document.activeElement;
  return !!a && el.contains(a) && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' ||
    (a.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|range)$/.test(a.type)));
}

// redraw redraws tab if it is open and nobody is editing it.
function redraw(tab) {
  if (S.tab === tab && !editing(tab)) ({ repos: renderRepos, machine: renderMachine, machines: renderMachines, automation: renderAutomation, settings: renderSettings })[tab]();
}

async function refreshState() {
  try {
    S.state = await api('GET', '/api/state');
  } catch { return; }
  render();
}

async function loadRepos(force) {
  if (!S.state || !S.state.auth.signed_in) return;
  S.reposLoading = true;
  redraw('repos');
  try {
    const r = await api('GET', '/api/repos' + (force ? '?refresh=1' : ''));
    S.repos = r; S.reposErr = '';
  } catch (e) { S.reposErr = e.message; }
  S.reposLoading = false;
  if (!editing('repos')) renderRepos();
  loadGhRunners(force);
  loadCI();
}

async function loadCI() {
  try { S.ci = await api('GET', '/api/ci'); } catch { return; }
  redraw('repos');
}

async function loadRemote() {
  if (!S.state || !S.state.auth.signed_in || !S.state.runners.length) return;
  try { S.remote = await api('GET', '/api/github-runners'); } catch { /* shown as unknown */ }
  redraw('machine');
  redraw('machines');
}

async function loadTasks() {
  try {
    const list = await api('GET', '/api/tasks');
    for (const t of list) {
      const finished = t.state === 'done' || t.state === 'failed';
      if (finished && !S.seenDone.has(t.id)) {
        S.seenDone.add(t.id);
        if (!S.firstTasks) {
          if (t.state === 'done') toast(t.title + ': done');
          else toast(t.title + ': ' + (t.error || 'failed'), true);
          refreshState();
          if (S.repos) loadRepos(false);
          loadFound(false);
        }
      }
    }
    S.firstTasks = false;
    const before = busySig();
    S.tasks = list;
    if (busySig() !== before) redraw('repos');
  } catch { return; }
  renderDock();
  if (S.tab === 'activity') renderActivity(false);
}

function render() {
  if (!S.state) return;
  renderHeader();
  renderBanner();
  const n = S.state.runners.length;
  $('count-runners').textContent = n ? String(n) : '';
  redraw('repos');
  redraw('machine');
  redraw('machines');
  redraw('automation');
  redraw('settings');
}

function renderHeader() {
  const st = S.state;
  mount($('machine'),
    h('span', { class: 'host' }, st.hostname),
    h('span', { class: 'pill plain' }, osName(st.os) + ' · ' + st.arch),
    st.service.installed ? h('span', { class: 'pill ok', title: st.service.where }, 'Starts at login') : h('span', { class: 'pill warn' }, 'Not started at login'),
    st.paused ? h('span', { class: 'pill warn' }, 'Paused') : null,
    h('button', { class: 'btn small pause-btn' + (st.paused ? ' primary' : ''), title: st.paused ? 'Start the runners again' : 'Stop every runner and all background work on this computer until you resume', onclick: () => setPaused(null, !st.paused) }, st.paused ? 'Resume' : 'Pause this machine'));
  const a = st.auth;
  const fb = h('button', { class: 'btn small', title: 'Report a problem or an idea, with logs, as a GitHub issue', onclick: feedbackDialog }, 'Feedback');
  if (a.signed_in) {
    mount($('account'), fb,
      a.avatar ? h('img', { class: 'avatar', src: a.avatar + (a.avatar.includes('?') ? '&' : '?') + 's=52', alt: '' }) : null,
      h('span', { class: 'login' }, a.login));
  } else {
    mount($('account'), fb, h('button', { class: 'btn primary', onclick: signIn }, 'Sign in to GitHub'));
  }
}

// feedbackDialog: tell what happened, pick what to attach, read the exact
// scrubbed text, then send it as an issue under the user's own GitHub sign-in.
async function feedbackDialog() {
  if (!S.ci) await loadCI();
  const runs = ((S.ci && S.ci.runs) || []).slice(0, 15);
  const text = h('textarea', { rows: 4, placeholder: 'What happened? What did you expect?', 'aria-label': 'What happened' });
  const run = h('select', { 'aria-label': 'Local CI run to attach' }, h('option', { value: '' }, 'No Local CI run'),
    runs.map((r) => h('option', { value: r.id }, r.repo + (r.pr ? ' #' + r.pr : '') + (r.title ? ' · ' + r.title : '') + (r.passed ? '' : ' (failed)'))));
  const doctor = h('input', { type: 'checkbox', checked: true });
  const daemon = h('input', { type: 'checkbox' });
  const out = h('div', { class: 'fb-out' });
  const note = h('p', { class: 'hint' }, 'Nothing is sent until you press Send. Tokens, e-mail addresses and your home folder are removed first, and you read the exact text below.');
  let body = '';
  const send = h('button', { class: 'btn primary', disabled: true }, 'Send as GitHub issue');
  const payload = () => ({ text: text.value, run_id: run.value, doctor: doctor.checked, daemon_log: daemon.checked });
  const preview = h('button', { class: 'btn' }, 'Preview');
  preview.onclick = () => guard(async () => {
    if (!text.value.trim()) { toast('Write what happened first', true); return; }
    preview.disabled = true;
    try {
      const v = await api('POST', '/api/feedback/preview', payload());
      if (!v.signed_in) {
        body = '';
        send.disabled = true;
        mount(out, h('p', { class: 'fb-warn' }, v.message || 'Sign in to GitHub first.'),
          h('button', { class: 'btn', onclick: () => { closeDialog(); signIn(); } }, 'Sign in to GitHub'));
        return;
      }
      body = v.body;
      send.disabled = false;
      mount(out, h('p', { class: 'hint' }, 'Will be filed as ' + v.login + ' in MehdiMamas/gh-runners:'), h('pre', { class: 'log' }, v.body));
    } finally { preview.disabled = false; }
  });
  text.oninput = () => { send.disabled = true; body = ''; };
  send.onclick = () => guard(async () => {
    send.disabled = true;
    const v = await api('POST', '/api/feedback', Object.assign(payload(), { body }));
    mount(out, h('p', {}, 'Sent. ', h('a', { href: v.url, target: '_blank', rel: 'noopener' }, 'Issue #' + v.number)));
    toast('Feedback sent');
  });
  openDialog({
    title: 'Send feedback',
    wide: true,
    body: [text,
      h('label', { class: 'field' }, 'Attach a Local CI run (its logs)', run),
      h('label', { class: 'fb-check' }, doctor, ' Health check output'),
      h('label', { class: 'fb-check' }, daemon, ' End of the background log'),
      note, out],
    foot: [h('button', { class: 'btn', onclick: closeDialog }, 'Close'), preview, send],
  });
}

function renderBanner() {
  const st = S.state;
  const items = [];
  if (st.auth.error && st.auth.saved) {
    items.push(h('div', { class: 'notice bad' }, h('div', { class: 'grow' }, st.auth.error), h('button', { class: 'btn', onclick: signIn }, 'Sign in again')));
  }
  if (!st.service.installed && st.runners.length) {
    items.push(h('div', { class: 'notice' },
      h('div', { class: 'grow' }, h('b', {}, 'Runners stop when you restart this computer. '), 'Turn on "Start at login" to keep them running.'),
      h('button', { class: 'btn primary', onclick: () => serviceAction('install') }, 'Start at login')));
  }
  if (st.paused) {
    items.unshift(h('div', { class: 'notice' },
      h('div', { class: 'grow' }, h('b', {}, 'This machine is paused. '), 'No runner, on-demand runner, sync or update runs' + (st.paused_since ? ' (since ' + ago(st.paused_since) + ')' : '') + '. It stays paused after a restart until you resume.'),
      h('button', { class: 'btn primary', onclick: () => setPaused(null, false) }, 'Resume')));
  }
  mount($('banner'), items);
}

// ---------- activity ----------
function renderActivity(full) {
  const el = $('tab-activity');
  const open = new Set([...el.querySelectorAll('details[open]')].map((d) => d.dataset.id));
  const tasks = S.tasks.map((t) => h('details', { class: 'task', 'data-id': String(t.id), open: open.has(String(t.id)) || t.state === 'running' },
    h('summary', {}, t.state === 'running' || t.state === 'queued' ? h('div', { class: 'spinner' }) : h('span', { class: 'pill ' + (t.state === 'done' ? 'ok' : 'bad') }, t.state === 'done' ? 'Done' : 'Failed'),
      h('b', { class: 'grow' }, t.title), h('span', { class: 'muted small' }, ago(t.created))),
    t.error ? h('p', { class: 'err' }, t.error) : null,
    h('pre', { class: 'log' }, t.log || '...')));
  mount(el,
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'What gh-runners did from this dashboard')), h('button', { class: 'btn', onclick: () => showLog(null) }, 'Background service log')),
      tasks.length ? tasks : h('p', { class: 'muted' }, 'Nothing yet. Adding and removing runners shows up here.')));
  if (full) loadTasks();
}

function renderDock() {
  const active = S.tasks.filter((t) => t.state === 'running' || t.state === 'queued');
  $('count-tasks').textContent = active.length ? String(active.length) : '';
  mount($('tasks-dock'), active.slice(0, 3).map((t) => h('div', { class: 'dock-item', onclick: () => selectTab('activity') },
    h('div', { class: 'spinner' }),
    h('div', { class: 't' }, h('div', {}, h('b', {}, t.title)), h('div', { class: 'muted small mono' }, (t.log || 'waiting ...').trim().split('\n').pop())))));
}

// ---------- tabs ----------
function selectTab(tab) {
  S.tab = tab;
  for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('active', b.dataset.tab === tab);
  for (const s of document.querySelectorAll('.tab')) s.classList.toggle('active', s.id === 'tab-' + tab);
  try { localStorage.setItem('ghr-tab', tab); } catch { /* private window */ }
  if (tab === 'repos') renderRepos();
  if (tab === 'machine') { renderMachine(); loadRemote(); }
  if (tab === 'machines') { renderMachines(); loadFleet(); loadRemote(); }
  if (tab === 'automation') renderAutomation();
  if (tab === 'activity') renderActivity(true);
  if (tab === 'settings') { renderSettings(); loadFleet(); }
  if (tab === 'health') renderHealth();
}

document.addEventListener('DOMContentLoaded', async () => {
  for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => selectTab(b.dataset.tab));
  let tab = 'repos';
  try { tab = localStorage.getItem('ghr-tab') || 'repos'; } catch { /* ignore */ }
  await refreshState();
  await loadTasks();
  await loadFleet();
  selectTab(tab);
  loadFound(false);
  setInterval(() => { if (!document.hidden) refreshState(); }, 3000);
  setInterval(() => { if (!document.hidden || S.tasks.some((t) => t.state === 'running')) loadTasks(); }, 1500);
  setInterval(() => { if (!document.hidden && S.tab === 'machine') loadRemote(); }, 15000);
  setInterval(() => { if (!document.hidden && (S.tab === 'machines' || S.tab === 'settings')) loadFleet(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshState(); loadTasks(); if (S.tab === 'machines' || S.tab === 'settings') loadFleet(); } });
});
