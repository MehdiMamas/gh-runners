'use strict';
// The page around the pages: which page is open, its title, the sidebar, the
// top bar, the theme and the phone's More page. Loaded before app.js; it only
// declares things, which use app.js globals.

// PAGES is every page: how to draw it, its title and line under it, and for a
// page that is not in the sidebar the one it belongs to.
const PAGES = {
  repos: { draw: () => renderRepos(), title: 'Repositories', sub: 'Choose where each workflow can run.' },
  machines: { draw: () => renderMachines(), title: 'Machines', sub: 'Your computers and the runners on them.', open: () => { loadFleet(); loadRemote(); } },
  machine: { draw: () => renderMachine(), title: () => 'Runners on ' + (S.state ? S.state.hostname : 'this computer'), parent: 'machines', open: () => loadRemote() },
  ci: { draw: () => renderCI(), title: 'Local CI', sub: 'Test pull requests on your own computers, without adding a runner.', open: () => loadCI() },
  activity: { draw: () => renderActivity(false), title: 'Activity', sub: 'What gh-runners did from this dashboard.', open: () => loadTasks() },
  automation: { draw: () => renderAutomation(), title: 'Automation', sub: 'Let gh-runners add runners for you.' },
  settings: { draw: () => renderSettings(), title: 'Settings', sub: 'How gh-runners works on this computer.', open: () => loadFleet() },
  health: { draw: () => renderHealth(), title: 'Diagnostics', sub: 'What gh-runners checked on this computer.' },
  more: { draw: () => renderMore(), title: 'More' },
};
// On a phone these open from More, not from the bar at the bottom.
const IN_MORE = ['automation', 'settings', 'health'];
const phone = matchMedia('(max-width: 820px)');

function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(NS, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.append(use);
  return svg;
}

// The open page is in the address (#/machines), so Back and a reload work.
function pageFromHash() {
  const p = location.hash.replace(/^#\/?/, '');
  return PAGES[p] ? p : '';
}
function lastPage() {
  try { const p = localStorage.getItem('ghr-tab'); return PAGES[p] ? p : 'repos'; } catch { return 'repos'; }
}

// selectTab goes to a page.
function selectTab(tab) {
  if (location.hash !== '#/' + tab) history.pushState(null, '', '#/' + tab);
  showPage(tab);
  scrollTo(0, 0);
}

function showPage(tab) {
  if (tab === 'more' && !phone.matches) tab = 'repos';
  S.tab = tab;
  for (const s of document.querySelectorAll('.tab')) s.classList.toggle('active', s.id === 'tab-' + tab);
  try { localStorage.setItem('ghr-tab', tab); } catch { /* private window */ }
  drawPageHead();
  PAGES[tab].draw();
  if (PAGES[tab].open) PAGES[tab].open();
}

function drawPageHead() {
  const p = PAGES[S.tab];
  const small = phone.matches;
  const parent = p.parent || (small && IN_MORE.includes(S.tab) ? 'more' : '');
  const current = parent || S.tab;
  for (const b of document.querySelectorAll('#tabs button')) {
    if (b.dataset.tab === current) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  const title = typeof p.title === 'function' ? p.title() : p.title;
  document.title = title + ' · gh-runners';
  mount($('page-head'),
    parent ? h('button', { class: 'back', onclick: () => selectTab(parent) }, icon('back'), PAGES[parent].title) : null,
    h('h1', {}, title),
    p.sub ? h('p', {}, p.sub) : null);
}

function startShell() {
  for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => selectTab(b.dataset.tab));
  addEventListener('popstate', () => { if (pageFromHash()) showPage(pageFromHash()); });
  phone.addEventListener('change', () => { if (S.tab === 'more') showPage('more'); else drawPageHead(); });
}

// ---------- top bar and account ----------
const THEME_NAMES = { system: 'System', light: 'Light', dark: 'Dark' };
const THEME_ICONS = { system: 'system', light: 'sun', dark: 'moon' };
function nextTheme() {
  setTheme(THEMES[(THEMES.indexOf(theme()) + 1) % THEMES.length]);
  renderHeader();
}

function renderHeader() {
  const st = S.state;
  mount($('machine'),
    h('div', { class: 'host' }, st.hostname),
    h('div', { class: 'where' }, osName(st.os) + ' · ' + st.arch + (st.paused ? ' · Paused' : '') + (st.service.installed ? '' : ' · Not started at login')));
  const t = theme();
  const say = 'Theme: ' + THEME_NAMES[t] + '. Click to change';
  mount($('top-actions'),
    h('button', { class: 'btn pause-btn' + (st.paused ? ' primary' : ''), title: st.paused ? 'Start the runners again' : 'Stop every runner and all background work on this computer until you resume', onclick: () => setPaused(null, !st.paused) }, st.paused ? 'Resume' : 'Pause'),
    h('button', { class: 'btn feedback-btn', title: 'Report a problem or an idea, with logs, as a GitHub issue', onclick: feedbackDialog }, 'Feedback'),
    h('button', { class: 'icon-btn', title: say, 'aria-label': say, onclick: nextTheme }, icon(THEME_ICONS[t])));
  mount($('account'), accountLine());
}

function accountLine() {
  const a = S.state.auth;
  if (!a.signed_in) return [h('button', { class: 'btn primary', onclick: signIn }, 'Sign in')];
  return [a.avatar ? h('img', { class: 'avatar', src: a.avatar + (a.avatar.includes('?') ? '&' : '?') + 's=56', alt: '' }) : null, h('span', { class: 'login' }, a.login)];
}

// renderMore is the phone's way to everything the bar at the bottom has no
// room for.
function renderMore() {
  const st = S.state;
  if (!st) return;
  const row = (ico, text, go) => h('button', { onclick: go }, icon(ico), text, icon('next'));
  mount($('tab-more'),
    h('div', { class: 'card row' }, accountLine()),
    h('div', { class: 'card menu' },
      IN_MORE.map((p) => row(p, PAGES[p].title, () => selectTab(p))),
      row('activity', 'Send feedback', feedbackDialog)),
    h('div', { class: 'row' }, h('button', { class: 'btn' + (st.paused ? ' primary' : ''), onclick: () => setPaused(null, !st.paused) }, st.paused ? 'Resume this computer' : 'Pause this computer')),
    h('p', { class: 'muted small' }, 'gh-runners ' + st.version));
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
