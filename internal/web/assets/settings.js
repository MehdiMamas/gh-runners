'use strict';
// Automation, Settings, the folder picker and Health. Loaded before
// app.js; it only declares things, which use app.js globals.

// ---------- automation ----------
// The answer of Preview lives outside the page's own drawing, so the redraw
// every few seconds keeps it. Opening the page, a save and a sync clear it.
const syncPreview = document.createElement('div');

function markDirty(card) { card.setAttribute('data-dirty', '1'); }

function renderAutomation() {
  const el = $('tab-automation');
  const st = S.state;
  if (!st) return;
  const cfg = JSON.parse(JSON.stringify(st.config));
  cfg.sync = cfg.sync || {}; cfg.on_demand = cfg.on_demand || {};

  const syncCard = h('div', { class: 'card' });
  const odCard = h('div', { class: 'card' });
  const input = (card, obj, key, attrs) => h('input', Object.assign({ type: 'text', value: Array.isArray(obj[key]) ? list(obj[key]) : (obj[key] || ''),
    oninput: (e) => { obj[key] = attrs && attrs.isList ? split(e.target.value) : e.target.value; markDirty(card); } }, attrs || {}));
  const select = (card, obj, key, options, def) => h('select', { onchange: (e) => { obj[key] = e.target.value; markDirty(card); } },
    options.map(([v, t]) => h('option', { value: v, selected: (dur(obj[key]) || def) === dur(v) }, t)));
  const check = (card, obj, key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!obj[key], onchange: (e) => { obj[key] = e.target.checked; markDirty(card); } }), label);
  // Each card saves its own settings: edits in the other card stay unsaved.
  const save = async (card, msg) => guard(async () => {
    const now = JSON.parse(JSON.stringify(S.state.config));
    if (card === syncCard) { now.sync = cfg.sync; mount(syncPreview); } else { now.on_demand = cfg.on_demand; now.max_jobs = cfg.max_jobs; }
    await api('PUT', '/api/config', now);
    card.removeAttribute('data-dirty');
    toast(msg);
    await refreshState();
  });

  mount(syncCard,
    h('div', { class: 'card-head' },
      h('div', {}, h('h2', {}, 'A runner for every repository'), h('p', { class: 'muted' }, 'Adds a runner on this computer to each of your repositories that match the rules below. With auto-sync on, new repositories get one within the interval.')),
      sw(cfg.sync.auto, (v) => { cfg.sync.auto = v; save(syncCard, 'Auto-sync ' + (v ? 'on' : 'off')); }, 'Auto-sync')),
    h('div', { class: 'fields' },
      h('label', { class: 'field' }, 'Check every', select(syncCard, cfg.sync, 'interval', [['15m0s', '15 minutes'], ['1h0m0s', '1 hour'], ['6h0m0s', '6 hours'], ['24h0m0s', '24 hours']], '1h')),
      h('label', { class: 'field' }, 'Owners', input(syncCard, cfg.sync, 'owners', { isList: true, placeholder: st.auth.login || 'you' }), h('span', { class: 'hint' }, 'Users or organizations, comma separated')),
      h('label', { class: 'field' }, 'Only these', input(syncCard, cfg.sync, 'include', { isList: true, placeholder: 'all, or api-*, web' }), h('span', { class: 'hint' }, 'Names or patterns')),
      h('label', { class: 'field' }, 'Never these', input(syncCard, cfg.sync, 'exclude', { isList: true, placeholder: '*-archive' }))),
    h('div', { class: 'stack' },
      check(syncCard, cfg.sync, 'include_forks', 'Include forks'),
      check(syncCard, cfg.sync, 'include_public', 'Include public repositories (unsafe: anyone can run code here through a pull request)'),
      check(syncCard, cfg.sync, 'prune', 'Remove runners that sync added when their repository no longer matches')),
    h('div', { class: 'row', 'data-gap': '1' },
      h('button', { class: 'btn primary', onclick: () => save(syncCard, 'Sync rules saved') }, 'Save rules'),
      h('button', { class: 'btn', onclick: () => guard(async () => {
        mount(syncPreview, h('div', { class: 'row muted' }, h('div', { class: 'spinner' }), 'Checking your repositories ...'));
        const p = await api('POST', '/api/sync/plan', cfg.sync);
        mount(syncPreview, h('div', { class: 'card' },
          h('dl', { class: 'counts' }, [['Add', p.add.length, 'ok'], ['Keep', p.have, ''], ['Remove', p.prune.length, p.prune.length ? 'bad' : '']].map(([t, n, c]) => h('div', { class: c }, h('dt', {}, t), h('dd', {}, String(n))))),
          p.add.length ? [h('p', {}, h('b', {}, 'Would add ' + p.add.length + ':')), h('div', { class: 'chips' }, p.add.map((n) => h('span', { class: 'chip' }, n)))] : null,
          p.prune.length ? [h('p', {}, h('b', {}, 'Would remove ' + p.prune.length + ':')), h('div', { class: 'chips' }, p.prune.map((n) => h('span', { class: 'chip' }, n)))] : null,
          h('p', { class: 'muted small' }, 'Nothing is saved or changed yet.')));
      }) }, 'Preview'),
      h('button', { class: 'btn', onclick: () => guard(async () => {
        if (syncCard.hasAttribute('data-dirty')) throw new Error('Save the rules first: a sync uses the saved ones.');
        mount(syncPreview);
        await api('POST', '/api/sync/apply'); loadTasks();
      }) }, 'Sync now'),
      h('span', { class: 'muted small' }, st.last_sync ? 'Last auto-sync check ' + ago(st.last_sync) : ''),
      st.sync_error ? h('span', { class: 'err' }, 'Last sync failed: ' + st.sync_error) : null),
    syncPreview);

  mount(odCard,
    h('div', { class: 'card-head' },
      h('div', {}, h('h2', {}, 'On-demand runners'), h('p', { class: 'muted' }, 'No setup per repository: gh-runners watches your repositories and starts a one-job runner here when a job asks for labels this computer has. Nothing runs while nothing is queued.')),
      sw(cfg.on_demand.enabled, (v) => { cfg.on_demand.enabled = v; save(odCard, 'On-demand runners ' + (v ? 'on' : 'off')); }, 'On')),
    h('p', {}, 'Status: ', h('b', {}, st.on_demand || 'off')),
    h('p', {}, 'Jobs it takes: ', h('code', {}, 'runs-on: [self-hosted, ' + osName(st.os) + ']'), ' or any of ', h('span', { class: 'chips' }, st.machine_labels.map((l) => h('span', { class: 'chip' }, l)))),
    h('div', { class: 'fields' },
      h('label', { class: 'field' }, 'Runners at once', h('input', { type: 'number', min: 1, max: 64, value: cfg.on_demand.max_concurrent || 2, oninput: (e) => { cfg.on_demand.max_concurrent = parseInt(e.target.value, 10) || 0; markDirty(odCard); } })), h('label', { class: 'field' }, 'Max jobs at once on this machine', h('input', { type: 'number', min: 0, max: 64, value: cfg.max_jobs || 0, oninput: (e) => { cfg.max_jobs = parseInt(e.target.value, 10) || 0; markDirty(odCard); } }), h('span', { class: 'muted small' }, '0 = no limit')),
      h('label', { class: 'field' }, 'Check for jobs every', select(odCard, cfg.on_demand, 'poll', [['15s', '15 seconds'], ['30s', '30 seconds'], ['1m0s', '1 minute'], ['2m0s', '2 minutes']], '1m')),
      h('label', { class: 'field' }, 'Watch repos pushed within', select(odCard, cfg.on_demand, 'active_within', [['24h0m0s', '1 day'], ['168h0m0s', '7 days'], ['336h0m0s', '14 days'], ['720h0m0s', '30 days'], ['2160h0m0s', '90 days']], '336h')),
      h('label', { class: 'field' }, 'Owners', input(odCard, cfg.on_demand, 'owners', { isList: true, placeholder: st.auth.login || 'you' })),
      h('label', { class: 'field' }, 'Only these', input(odCard, cfg.on_demand, 'include', { isList: true, placeholder: 'all' })),
      h('label', { class: 'field' }, 'Never these', input(odCard, cfg.on_demand, 'exclude', { isList: true }))),
    check(odCard, cfg.on_demand, 'include_public', 'Include public repositories (unsafe)'),
    h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => save(odCard, 'On-demand settings saved') }, 'Save')));

  mount(el, h('div', { class: 'two' }, syncCard, odCard));
}

// ---------- settings ----------
// goSeconds turns a Go duration string ("10m0s", "1h30m0s") into seconds.
function goSeconds(d) {
  let t = 0;
  for (const [, n, u] of String(d || '').matchAll(/(\d+(?:\.\d+)?)(h|m|s)/g)) t += parseFloat(n) * { h: 3600, m: 60, s: 1 }[u];
  return t;
}

// intervalField is the "Check for updates every" setting: a number and a
// unit, so there is no format to get wrong, with the result spelled out live.
function intervalField(card, cfg) {
  const units = [['minutes', 60], ['hours', 3600], ['days', 86400]];
  const cur = goSeconds(cfg.update_interval);
  const [u0, f0] = cur ? units.slice().reverse().find(([, f]) => cur % f === 0) || units[0] : ['hours', 3600];
  const num = h('input', { type: 'number', min: 1, step: 1, value: cur ? String(cur / f0) : '6', 'aria-label': 'Update check interval', class: 'short' });
  const unit = h('select', { 'aria-label': 'Unit' }, units.map(([n]) => h('option', { value: n, selected: n === u0 }, n)));
  const say = h('span', { class: 'hint' });
  const save = h('button', { class: 'btn' }, 'Save');
  const secs = () => parseFloat(num.value) * units.find(([n]) => n === unit.value)[1];
  const words = (t) => { const [n, f] = units.slice().reverse().find(([, f]) => t >= f && t % f === 0) || ['minutes', 60]; const v = t / f; return v + ' ' + (v === 1 ? n.slice(0, -1) : n); };
  const check = () => {
    const t = secs();
    let err = '';
    if (!(t > 0)) err = 'Enter a number.';
    else if (t < 300) err = 'At least 5 minutes, so GitHub is not asked too often.';
    else if (t > 7 * 86400) err = 'At most 7 days.';
    say.className = err ? 'err' : 'hint';
    say.textContent = err || (t === 6 * 3600 ? 'Checks every 6 hours (the default).' : 'Checks every ' + words(t) + '.');
    save.disabled = !!err;
    return err ? 0 : t;
  };
  const edited = () => { markDirty(card); check(); };
  num.oninput = edited; unit.onchange = edited;
  const put = (val, msg) => guard(async () => {
    cfg.update_interval = val;
    await api('PUT', '/api/config', cfg);
    card.removeAttribute('data-dirty');
    toast(msg);
    await refreshState();
  });
  save.onclick = () => { const t = check(); if (t) put(t === 6 * 3600 ? '' : t + 's', 'Checking for updates every ' + words(t)); };
  num.onkeydown = (e) => { if (e.key === 'Enter') save.click(); };
  check();
  return h('div', { class: 'field' },
    h('div', { class: 'row' }, h('label', { class: 'muted small' }, 'Check every '), num, unit, save,
      cur ? h('button', { class: 'btn ghost', onclick: () => put('', 'Checking for updates every 6 hours (default)') }, 'Use default') : null),
    say);
}

function renderSettings() {
  const el = $('tab-settings');
  const st = S.state;
  if (!st) return;
  const a = st.auth;
  const cfg = JSON.parse(JSON.stringify(st.config));
  const account = h('div', { class: 'card' },
    h('h2', {}, 'GitHub account'),
    a.signed_in
      ? [h('div', { class: 'row' }, a.avatar ? h('img', { class: 'avatar', src: a.avatar, alt: '' }) : null, h('b', {}, a.login), a.name ? h('span', { class: 'muted' }, a.name) : null),
        h('p', { class: 'muted small' }, 'Token from: ' + a.source + (a.scopes ? ' · permissions: ' + a.scopes : '')),
        h('div', { class: 'row' }, h('button', { class: 'btn', onclick: signIn }, 'Sign in with another account'),
          a.saved ? h('button', { class: 'btn danger', onclick: () => guard(async () => { await api('POST', '/api/logout'); S.repos = null; toast('Signed out'); await refreshState(); }) }, 'Sign out') : null),
        !a.saved ? h('p', { class: 'muted small' }, 'This token comes from ' + a.source + '. Signing in here takes priority over it.') : null]
      : a.waiting ? [h('p', {}, 'Waiting for GitHub: ' + a.error + '.'), h('p', { class: 'muted small' }, 'You don\'t need to sign in again.')]
      : [h('p', {}, 'Not signed in.'), a.error ? h('p', { class: 'muted small' }, a.error) : null, h('button', { class: 'btn primary', onclick: signIn }, 'Sign in to GitHub')]);

  const folder = h('div', { class: 'card' },
    h('h2', {}, 'Runners folder'),
    h('p', { class: 'muted' }, 'Each runner gets a subfolder here with the GitHub runner program and the checkouts of the jobs it runs, so pick a disk with room.'),
    h('div', { class: 'snippet' }, h('code', {}, st.runners_dir), h('button', { class: 'btn small', onclick: pickFolder }, 'Change ...')),
    st.runners_dir !== st.default_runners_dir ? h('p', {}, h('button', { class: 'btn small ghost', onclick: () => moveTo('') }, 'Back to the default folder (' + st.default_runners_dir + ')')) : null);

  const defaults = h('div', { class: 'card' });
  mount(defaults,
    h('h2', {}, 'New runners'),
    h('p', { class: 'muted' }, 'Used for runners you add from now on.'),
    h('div', { class: 'fields' },
      h('label', { class: 'field' }, 'Runner name', h('input', { type: 'text', value: cfg.runner_name || '', placeholder: st.hostname, oninput: (e) => { cfg.runner_name = e.target.value; markDirty(defaults); } }), h('span', { class: 'hint' }, 'Shown on GitHub. Default: this computer\'s name')),
      h('label', { class: 'field' }, 'Extra labels', h('input', { type: 'text', value: list(cfg.labels), placeholder: 'gh-runners, gpu', oninput: (e) => { cfg.labels = split(e.target.value); markDirty(defaults); } }), h('span', { class: 'hint' }, 'Comma separated. GitHub adds self-hosted, the OS and the CPU itself'))),
    h('button', { class: 'btn primary', onclick: () => guard(async () => { await api('PUT', '/api/config', cfg); defaults.removeAttribute('data-dirty'); toast('Saved'); await refreshState(); }) }, 'Save'));

  const svc = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Background service'),
      h('p', { class: 'muted' }, 'gh-runners runs in the background and keeps your runners going. With "Start at login" on it comes back after every restart.' + (st.os === 'windows' ? ' On Windows that means while you are signed in.' : ''))),
    sw(st.service.installed, (v) => serviceAction(v ? 'install' : 'uninstall'), 'Start at login')),
    h('p', { class: 'muted small' }, st.service.installed ? 'Registered in ' + st.service.where : ''),
    h('div', { class: 'row' },
      h('button', { class: 'btn', onclick: () => serviceAction('restart') }, 'Restart'),
      h('button', { class: 'btn danger', onclick: async () => {
        if (await confirmDialog('Stop gh-runners?', 'Every runner on this computer stops, and so does this dashboard, until you open gh-runners again' + (st.service.installed ? ' or sign in again.' : '.'), 'Stop everything', true)) serviceAction('stop');
      } }, 'Stop everything')));

  const u = st.update || {};
  const autoUpdate = cfg.auto_update !== false;
  const newer = u.latest && u.latest !== st.version && u.note !== 'up to date';
  const updates = h('div', { class: 'card' });
  mount(updates,
    h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Updates'),
      h('p', { class: 'muted' }, 'gh-runners checks for a new version every few hours. With auto-update on it installs it and restarts by itself, but only while no runner here is running a job.')),
    sw(autoUpdate, (v) => guard(async () => { cfg.auto_update = v; await api('PUT', '/api/config', cfg); toast('Auto-update ' + (v ? 'on' : 'off')); await refreshState(); }), 'Auto-update')),
    h('dl', { class: 'kv' },
      h('dt', {}, 'This version'), h('dd', {}, st.version),
      h('dt', {}, 'Latest'), h('dd', {}, (u.latest || 'not checked yet') + (u.checked ? ' · checked ' + ago(u.checked) : '')),
      h('dt', {}, 'Check every'), h('dd', {}, (u.every || '6h') + (u.next ? ' · next ' + new Date(u.next).toLocaleString() : ''))),
    h('div', { class: 'row' },
      intervalField(updates, cfg)),
    u.note ? h('p', {}, u.note) : null,
    u.error ? h('p', { class: 'err' }, 'Last check failed: ' + u.error) : null,
    h('div', { class: 'row' },
      h('button', { class: 'btn' + (newer ? ' primary' : ''), onclick: () => guard(async () => {
        await api('POST', '/api/update');
        toast(newer ? 'Updating once no job is running ...' : 'Checking for updates ...');
        setTimeout(refreshState, 3000);
        setTimeout(refreshState, 10000);
        setTimeout(refreshState, 20000);
      }) }, newer ? 'Update to ' + u.latest + ' now' : 'Check now')));

  const docker = h('div', { class: 'card' },
    h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Docker cleanup'),
      h('p', { class: 'muted' }, 'Once a day, deletes stopped containers, unused networks, untagged images and build cache older than a day. This covers all of Docker on this computer, not only what your jobs made. Volumes are kept.')),
    sw(!!cfg.docker_prune, (v) => guard(async () => { cfg.docker_prune = v; await api('PUT', '/api/config', cfg); toast('Docker cleanup ' + (v ? 'on' : 'off')); await refreshState(); }), 'Docker cleanup')));

  const about = h('div', { class: 'card' }, h('h2', {}, 'About'),
    h('dl', { class: 'kv' },
      h('dt', {}, 'Version'), h('dd', {}, st.version),
      h('dt', {}, 'Computer'), h('dd', {}, st.hostname + ' · ' + osName(st.os) + ' ' + st.arch),
      h('dt', {}, 'Settings folder'), h('dd', { class: 'mono small' }, st.home),
      h('dt', {}, 'Running since'), h('dd', {}, ago(st.started) + ' (pid ' + st.pid + ')')),
    h('p', {}, h('a', { href: 'https://github.com/MehdiMamas/gh-runners', target: '_blank', rel: 'noopener' }, 'github.com/MehdiMamas/gh-runners')));

  mount(el, h('div', { class: 'two' }, h('div', {}, account, folder, defaults), h('div', {}, svc, hostCard(), updates, docker, about)));
}

// hostCard is the Settings card for the main host: turn this computer into
// one, or, when it is managed by one, leave it.
function hostCard() {
  const f = S.fleet;
  if (!f) return null;
  const m = f.member;
  if (m && m.joined) {
    return h('div', { class: 'card', id: 'host-card' },
      h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Main host'), h('p', { class: 'muted' }, 'Managed by the main host ', h('b', {}, m.host_name || m.addr || '?'), '. It can see and change the runners on this computer, and its GitHub sign-in is used here when you have none of your own.')),
        m.connected ? h('span', { class: 'pill ok' }, 'Connected') : h('span', { class: 'pill bad' }, 'Not connected')),
      m.connected && m.since ? h('p', { class: 'muted small' }, 'Connected ' + ago(m.since) + (m.addr ? ' · ' + m.addr : '')) : null,
      m.error ? h('p', { class: 'err' }, m.error) : null,
      h('div', { class: 'row' }, h('button', { class: 'btn danger', onclick: leaveHost }, 'Leave the main host')));
  }
  return h('div', { class: 'card', id: 'host-card' },
    h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Main host'),
      h('p', { class: 'muted' }, 'One main host controls the runners on your other PCs: they connect to it, and you manage them all from its Machines page. Turning it on opens TLS port ' + f.port + ' on this computer\'s network.')),
      f.main_host ? h('span', { class: 'pill ' + (f.listening ? 'ok' : 'bad') }, f.listening ? 'Listening' : 'Not listening') : null),
    f.main_host ? h('dl', { class: 'kv' }, h('dt', {}, 'Port'), h('dd', {}, String(f.port)), h('dt', {}, 'Machines'), h('dd', {}, String((f.machines || []).length))) : null,
    f.error ? h('p', { class: 'err' }, f.error) : null,
    h('div', { class: 'row' }, f.main_host
      ? h('button', { class: 'btn danger', onclick: () => setHost(false) }, 'Turn off')
      : h('button', { class: 'btn primary', onclick: () => setHost(true) }, 'Make this the main host')));
}

async function setHost(on) {
  if (!on && !await confirmDialog('Turn off the main host?', 'The machines you added disconnect and you can no longer manage them from here. They keep their runners and can be added again.', 'Turn off', true)) return;
  await guard(async () => {
    S.fleet = await api('POST', '/api/machines/host', { on });
    toast(on ? 'This computer is now the main host' : 'Main host turned off');
    syncMachinesTab();
    render();
  });
}

async function leaveHost() {
  if (!await confirmDialog('Leave the main host?', 'The main host can no longer manage the runners here. They keep running. GitHub calls here then need a sign-in of its own.', 'Leave', true)) return;
  await guard(async () => {
    const r = await api('POST', '/api/machines/leave');
    toast(r && r.told_host === false ? 'Left. The main host could not be told: remove this machine there too' : 'Left the main host');
    await loadFleet();
    await refreshState();
  });
}

async function serviceAction(action) {
  await guard(async () => {
    await api('POST', '/api/service/' + action);
    const msg = { install: 'Turning on "Start at login" ...', uninstall: 'Turning off "Start at login" ...', restart: 'Restarting ...', stop: 'Stopping gh-runners ...' }[action];
    toast(msg);
    if (action === 'stop') { $('offline-text').textContent = 'gh-runners is stopped. Open gh-runners again to start it.'; }
    setTimeout(refreshState, 2500);
    setTimeout(refreshState, 8000);
  });
}

// ---------- folder picker ----------
function pickFolder() {
  let cur = S.state.runners_dir;
  const pathInput = h('input', { type: 'text', value: cur, onkeydown: (e) => { if (e.key === 'Enter') go(pathInput.value); } });
  const folders = h('div', { class: 'folders' });
  const roots = h('div', { class: 'row' });
  const target = h('code', {});
  const useBtn = h('button', { class: 'btn primary', onclick: () => { closeDialog(); moveTo(cur); } }, 'Use this folder');
  async function go(p) {
    try {
      const d = await api('GET', '/api/fs?path=' + encodeURIComponent(p));
      cur = d.path;
      pathInput.value = d.path;
      target.textContent = d.path;
      mount(roots, d.roots.map((r) => h('button', { class: 'btn small', onclick: () => go(r.path) }, r.name)));
      mount(folders,
        d.parent ? h('div', { class: 'folder', onclick: () => go(d.parent) }, h('span', { class: 'ico' }), '..') : null,
        d.error ? h('div', { class: 'folder err' }, d.error) : null,
        d.dirs.map((x) => h('div', { class: 'folder', onclick: () => go(x.path) }, h('span', { class: 'ico' }), x.name)),
        !d.dirs.length && !d.error ? h('div', { class: 'empty small' }, 'No folders inside') : null);
    } catch (e) { toast(e.message, true); }
  }
  const newFolder = async () => {
    const name = h('input', { type: 'text', placeholder: 'gh-runners' });
    const row = h('div', { class: 'row' }, name, h('button', { class: 'btn primary small', onclick: () => guard(async () => {
      const d = await api('POST', '/api/fs/mkdir', { parent: cur, name: name.value });
      await go(d.path);
    }) }, 'Create'));
    folders.prepend(row);
    name.focus();
  };
  openDialog({
    title: 'Choose the runners folder',
    body: [h('div', { class: 'picker-path' }, pathInput, h('button', { class: 'btn', onclick: () => go(pathInput.value) }, 'Go')),
      roots, h('div', { class: 'row' }, h('div', { class: 'grow' }), h('button', { class: 'btn small', onclick: newFolder }, 'New folder')), folders,
      h('p', { class: 'muted small' }, 'Runners go in ', target, '. Runners you already have are stopped, moved there and started again.')],
    foot: [h('button', { class: 'btn', onclick: closeDialog }, 'Cancel'), useBtn],
  });
  go(cur);
}

async function moveTo(path) {
  await guard(async () => {
    await api('POST', '/api/runners-dir', { path });
    toast('Moving the runners folder ...');
    loadTasks();
  });
}

// ---------- health ----------
async function renderHealth() {
  const el = $('tab-health');
  mount(el, h('div', { class: 'card row' }, h('div', { class: 'spinner' }), 'Checking this computer ...'));
  try {
    const checks = await api('GET', '/api/doctor');
    const bad = checks.filter((c) => c.level === 'fix').length;
    mount(el, h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, bad ? bad + ' thing' + (bad > 1 ? 's' : '') + ' to fix' : 'All good'), null),
        h('button', { class: 'btn', onclick: renderHealth }, 'Check again')),
      checks.map((c) => h('div', { class: 'check' }, h('span', { class: 'mark ' + c.level }, { ok: '✓', fix: '!', note: 'i' }[c.level]), h('div', {}, c.text)))));
  } catch (e) { mount(el, h('div', { class: 'card err' }, e.message)); }
}
