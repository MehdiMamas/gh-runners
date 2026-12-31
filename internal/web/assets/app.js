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
  arg: '', // what the open page is about, from the address: #/add/<this>
  cols: null, // ids of the other computers in the Repositories table
  onlyMachine: '', // on a phone, the one computer the list is about
  linkControl: false, // the tick on the card that asks about linking
  add: null, // what the Add page adds: { names, another, machine }
  ready: null, // what the checklist follows: { name, machine, had, task }
  ciPick: '', // the repository picked on the Local CI page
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
  if (S.tab === tab && !editing(tab)) PAGES[tab].draw();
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
  redraw('ci');
}

async function loadRemote() {
  if (!S.state || !S.state.auth.signed_in || !S.state.runners.length) return;
  try { S.remote = await api('GET', '/api/github-runners'); } catch { /* shown as unknown */ }
  redraw('repos');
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
  if (S.tab === 'repos') drawPageHead(); // its title depends on the sign-in
  const jobs = (S.state.ci_active || []).length;
  $('count-ci').textContent = jobs ? String(jobs) : '';
  redraw('repos');
  redraw('ci');
  redraw('machine');
  redraw('machines');
  redraw('automation');
  redraw('settings');
}

function renderBanner() {
  const st = S.state;
  const items = [];
  if (st.auth.error && st.auth.saved && !st.auth.waiting) {
    items.push(h('div', { class: 'notice bad' }, h('div', { class: 'grow' }, st.auth.error), h('button', { class: 'btn', onclick: signIn }, 'Sign in again')));
  }
  if (!st.service.installed && st.runners.length && S.tab !== 'ready') { // the checklist has its own line for it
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
  // One list, newest first: what was done from here, and the Local CI runs.
  // A run that is still a task here shows once, as the task.
  const tasks = S.tasks.map((t) => ({ at: t.created, el: h('details', { class: 'task', 'data-id': String(t.id), open: open.has(String(t.id)) || t.state === 'running' },
    h('summary', {}, t.state === 'running' || t.state === 'queued' ? h('div', { class: 'spinner' }) : h('span', { class: 'pill ' + (t.state === 'done' ? 'ok' : 'bad') }, t.state === 'done' ? 'Done' : 'Failed'),
      h('b', { class: 'grow' }, t.title), h('span', { class: 'muted small' }, ago(t.created))),
    t.error ? h('p', { class: 'err' }, t.error) : null,
    h('pre', { class: 'log' }, t.log || '...')) }));
  const runs = ((S.ci && S.ci.runs) || []).slice(0, 40).filter((r) => !S.tasks.some((t) => t.title.startsWith('Local CI: ' + r.repo + ' #' + r.pr) && Math.abs(new Date(t.created) - new Date(r.started)) < 120000))
    .map((r) => ({ at: r.started, el: h('div', { class: 'task run' }, ciRunPill(r), h('b', { class: 'grow' }, 'Local CI: ' + r.repo + ' #' + r.pr + (r.dry_run ? ' (dry run)' : '')),
      h('span', { class: 'muted small' }, ago(r.ended || r.started)), h('button', { class: 'btn small', onclick: () => ciRunDetails(r, null) }, 'Details')) }));
  const all = tasks.concat(runs).sort((a, b) => new Date(b.at) - new Date(a.at)).map((x) => x.el);
  mount(el,
    h('div', { class: 'card' }, h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Latest first')), h('button', { class: 'btn', onclick: () => showLog(null) }, 'Background service log')),
      all.length ? all : h('p', { class: 'muted' }, 'Nothing yet. Adding and removing runners and Local CI runs show up here.')));
  if (full) loadTasks();
}

function renderDock() {
  const active = S.tasks.filter((t) => t.state === 'running' || t.state === 'queued');
  $('count-tasks').textContent = active.length ? String(active.length) : '';
  mount($('tasks-dock'), active.slice(0, 3).map((t) => h('div', { class: 'dock-item', onclick: () => selectTab('activity') },
    h('div', { class: 'spinner' }),
    h('div', { class: 't' }, h('div', {}, h('b', {}, t.title)), h('div', { class: 'muted small mono' }, (t.log || 'waiting ...').trim().split('\n').pop())))));
}

document.addEventListener('DOMContentLoaded', async () => {
  startShell();
  await refreshState();
  await loadTasks();
  await loadFleet();
  S.started = true;
  showPage(...(pageFromHash() || [lastPage()]));
  loadFound(false);
  setInterval(() => { if (!document.hidden) refreshState(); }, 3000);
  setInterval(() => { if (!document.hidden || S.tasks.some((t) => t.state === 'running')) loadTasks(); }, 1500);
  setInterval(() => { if (!document.hidden && (S.tab === 'machine' || S.tab === 'repos')) loadRemote(); }, 15000);
  setInterval(() => { if (!document.hidden && ['machines', 'machine', 'settings', 'repos'].includes(S.tab)) loadFleet(); }, 10000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshState(); loadTasks(); if (['machines', 'machine', 'settings', 'repos'].includes(S.tab)) loadFleet(); } });
});
