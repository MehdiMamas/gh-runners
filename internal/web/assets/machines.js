'use strict';
// Runners on this machine and the Machines tab. Loaded before
// app.js; it only declares things, which use app.js globals.

// ---------- this machine ----------
// setPaused pauses or resumes a machine: m is a machine of the main host, or
// null for this one. Pausing cancels a running job, so it asks first.
async function setPaused(m, on) {
  const base = m ? mbase(m) : '';
  const name = m ? machineName(m) : (S.state ? S.state.hostname : 'this machine');
  await guard(async () => {
    if (on) {
      const res = await confirmedPost(base + '/api/pause', 'Pausing');
      if (res === null) return;
      toast(name + ' is paused');
    } else {
      await api('POST', base + '/api/resume');
      toast(name + ' is resuming');
    }
    await refreshState();
    if (S.fleet) loadFleet();
  });
}

async function startSet(m, which) {
  const base = m ? mbase(m) : '';
  await guard(async () => {
    const res = await api('POST', base + '/api/runners/start-' + which);
    toast((m ? machineName(m) + ': ' : '') + (res && res.started ? res.started + ' runner(s) starting' : 'nothing to start'));
    await refreshState();
    if (m) setTimeout(loadFleet, 1500);
  });
}

function startSetButtons(m, last, anyStopped) {
  const lastTxt = 'Run what was on before it closed' + (last != null ? ' (' + last + ')' : '');
  return [
    last === 0 ? null : h('button', { class: 'btn small', 'data-act': 'start-last', onclick: () => startSet(m, 'last') }, lastTxt),
    anyStopped ? h('button', { class: 'btn small', 'data-act': 'start-all', onclick: () => startSet(m, 'all') }, 'Run all') : null];
}

async function startStop(r, stop) {
  await guard(async () => {
    const path = `/api/runners/${encodeURIComponent(r.id)}/${stop ? 'stop' : 'start'}`;
    // Stopping cancels a job the runner is running: ask first.
    const res = stop ? await confirmedPost(path, 'Stopping') : await api('POST', path);
    if (res === null) return;
    toast(who(r) + (stop ? ' is stopping' : ' is starting'));
    await refreshState();
  });
}

// busyNow asks GitHub again before a warning about a running job: what the
// page knows can be a minute old.
async function busyNow(r) {
  if (S.remote[r.id] !== 'busy') return false;
  try { S.remote = await api('GET', '/api/github-runners?fresh=1'); } catch { /* keep the warning */ }
  return S.remote[r.id] === 'busy';
}

// restartRunner stops the runner and starts it again, so it picks up tools
// installed since it started. A job it is running is cancelled.
async function restartRunner(r) {
  if (await busyNow(r) && !await confirmBusy([r.name], 'Restarting')) return;
  await guard(async () => { await api('POST', `/api/runners/${encodeURIComponent(r.id)}/restart`); loadTasks(); });
}

async function removeRunner(r) {
  const rest = S.state.runners.filter((x) => x.id !== r.id && x.scope.toLowerCase() === r.scope.toLowerCase());
  const body = [h('p', {}, 'This stops the runner ', h('b', {}, r.name), ', removes it from ', h('b', {}, r.scope), ' on GitHub and deletes its folder:'), h('p', {}, h('code', {}, r.dir)),
    rest.length ? h('p', { class: 'muted' }, 'The other runner' + (rest.length > 1 ? 's' : '') + ' of ' + r.scope + ' here (' + rest.map((x) => x.name).join(', ') + ') keep' + (rest.length > 1 ? '' : 's') + ' running.') : null];
  if (!await confirmDialog('Remove the runner ' + r.name + '?', body, 'Remove', true)) return;
  if (await busyNow(r) && !await confirmBusy([r.name], 'Removing')) return;
  await guard(async () => { await api('POST', `/api/runners/${encodeURIComponent(r.id)}/remove`); loadTasks(); });
}

function showLog(r, base = '', title) {
  const pre = h('pre', { class: 'log' }, 'Loading ...');
  let timer = null;
  let stick = true;
  pre.addEventListener('scroll', () => { stick = pre.scrollTop + pre.clientHeight >= pre.scrollHeight - 20; });
  const load = async () => {
    try {
      const d = await api('GET', r ? `${base}/api/runners/${encodeURIComponent(r.id)}/log?lines=500` : '/api/daemon-log?lines=500');
      if (pre.textContent !== d.text) { pre.textContent = d.text; if (stick) pre.scrollTop = pre.scrollHeight; }
    } catch (e) { pre.textContent = e.message; }
  };
  openDialog({ title: r ? 'Output of ' + (title || who(r)) : 'gh-runners background service log', body: pre, wide: true, onclose: () => clearInterval(timer) });
  load();
  timer = setInterval(load, 2000);
}

// memberNotice tells a fleet member where its machines are managed.
function memberNotice() {
  const m0 = S.fleet && !S.fleet.main_host && S.fleet.member;
  const m = m0 && Object.assign({}, m0, { can_manage: !!S.fleet.can_manage });
  if (!m0 || !m0.joined) return null;
  return h('div', { class: 'notice' }, h('div', { class: 'grow' },
    'This computer is part of ' + (m.host_name || 'a main host') + '\'s fleet' + (m.connected ? '' : ' (not connected right now)') +
    (m.can_manage ? '. You can manage the fleet from the Machines tab.' : '. Other machines are managed from the main host\'s dashboard; its Machines tab shows this computer too. The main host can allow this computer to manage the fleet.')));
}

function renderMachine() {
  const el = $('tab-machine');
  const st = S.state;
  if (!st) return;
  const cards = st.runners.map((r) => {
    const remote = S.remote[r.id];
    const runsOn = '[self-hosted, ' + (r.labels.find((l) => l !== 'gh-runners') || osName(st.os)) + ']';
    return h('div', { class: 'card runner' },
      h('div', { class: 'card-head' },
        h('div', {}, h('div', { class: 'title' }, r.kind === 'org' ? r.scope + ' (organization)' : who(r)), h('div', { class: 'muted small' }, 'runner name: ' + r.name)),
        pill(r.state)),
      h('dl', { class: 'kv' },
        h('dt', {}, 'GitHub'), h('dd', {}, remote ? pill(remote) : h('span', { class: 'muted' }, st.auth.signed_in ? 'checking ...' : 'sign in to see')),
        h('dt', {}, 'Labels'), h('dd', {}, h('div', { class: 'chips' }, ['self-hosted', osName(st.os)].concat(r.labels).map((l) => h('span', { class: 'chip' }, l)))),
        r.restarts ? [h('dt', {}, 'Restarts'), h('dd', {}, String(r.restarts))] : null,
        r.last_exit ? [h('dt', {}, 'Last exit'), h('dd', { class: 'err' }, r.last_exit)] : null,
        h('dt', {}, 'Folder'), h('dd', { class: 'mono small' }, r.dir),
        h('dt', {}, 'Runner'), h('dd', {}, (r.version || '?') + (r.source === 'sync' ? ' · added by sync' : ''))),
      h('div', { class: 'snippet' }, h('code', {}, 'runs-on: ' + runsOn), h('button', { class: 'btn small ghost', onclick: () => copy('runs-on: ' + runsOn) }, 'Copy')),
      h('div', { class: 'row', 'data-gap': '1' },
        r.disabled ? h('button', { class: 'btn', onclick: () => startStop(r, false) }, 'Start') : h('button', { class: 'btn', onclick: () => startStop(r, true) }, 'Stop'),
        r.disabled || st.paused ? null : h('button', { class: 'btn', title: 'Stop and start again, with the current PATH and other variables', onclick: () => restartRunner(r) }, 'Restart'),
        h('button', { class: 'btn', onclick: () => showLog(r) }, 'Logs'),
        r.kind !== 'org' && st.auth.signed_in ? h('button', { class: 'btn', onclick: () => editLocalLabels(r) }, 'Edit labels') : null,
        h('div', { class: 'grow' }),
        h('button', { class: 'btn danger', onclick: () => removeRunner(r) }, 'Remove')));
  });
  const od = st.on_demand_runners.length ? h('div', { class: 'card' },
    h('h3', {}, 'On-demand runners right now'),
    st.on_demand_runners.map((p) => h('div', { class: 'row' }, pill(p.state), h('span', { class: 'mono small' }, p.id), h('span', { class: 'muted small' }, 'since ' + ago(p.since))))) : null;
  mount(el,
    memberNotice(),
    foundBanner(),
    nothingRunning(st.runners),
    st.runners.some((r) => r.disabled) && !st.paused ? h('div', { class: 'row', 'data-gap': '1' }, startSetButtons(null, st.last_session, true)) : null,
    h('p', { class: 'muted' }, 'Target any runner of this computer from a workflow with ', h('code', {}, 'runs-on: [self-hosted, ' + st.machine_labels[3 + (st.config.labels || []).length] + ']'), ' or by its OS: ', h('code', {}, 'runs-on: [self-hosted, ' + osName(st.os) + ']'), '.'),
    od,
    h('p', { class: 'muted small' }, 'Folder: ', h('code', {}, st.runners_dir)),
    cards.length ? h('div', { class: 'grid' }, cards) : h('div', { class: 'card empty' },
      h('h2', {}, 'No runners on this computer yet'),
      h('p', {}, 'Go to Repositories and click "Add runner" next to a repository, or turn on on-demand runners under Automation.'),
      h('button', { class: 'btn primary', onclick: () => selectTab('repos') }, 'Pick repositories')));
}

// ---------- machines ----------
// The main host manages other computers through their own dashboards:
// everything for machine <id> goes to /api/machines/<id> + the path the
// machine's dashboard knows.
function mbase(m) { return '/api/machines/' + encodeURIComponent(m.id); }

async function loadFleet() {
  try { S.fleet = await api('GET', '/api/machines'); } catch { return; }
  syncMachinesTab();
  redraw('machines');
  if (S.tab === 'machines') loadMachineGh();
}

// syncMachinesTab shows how many other machines there are next to Machines.
function syncMachinesTab() {
  const n = S.fleet && S.fleet.machines ? S.fleet.machines.length : 0;
  $('count-machines').textContent = n ? String(n + 1) : '';
}

// loadMachineGh asks each online machine which of its runners GitHub sees
// as busy.
async function loadMachineGh() {
  if (!S.fleet) return;
  await Promise.all(S.fleet.machines.filter((m) => m.online).map(async (m) => {
    try { S.mgh[m.id] = await api('GET', mbase(m) + '/api/github-runners'); } catch { /* shown as unknown */ }
  }));
  redraw('machines');
}

// watchTask follows a task of a machine and reports how it ended.
function watchTask(m, res, title) {
  if (!res || !res.task) return;
  const key = m.id + ':' + res.task;
  if (S.mwatch.has(key)) return;
  S.mwatch.add(key);
  const poll = async () => {
    let t;
    try { t = await api('GET', mbase(m) + '/api/tasks/' + res.task); } catch (e) {
      if (e.status === 503) { S.mwatch.delete(key); return; } // the machine restarted: it shows up again when back
      // Any other answer from gh-runners will not change by asking again.
      if (e.status) { S.mwatch.delete(key); toast(machineName(m) + ': ' + title + ': ' + e.message, true); return; }
      return setTimeout(poll, 3000);
    }
    if (t.state === 'done') toast(machineName(m) + ': ' + (t.title || title) + ': done');
    else if (t.state === 'failed') toast(machineName(m) + ': ' + (t.title || title) + ': ' + (t.error || 'failed'), true);
    else return setTimeout(poll, 1500);
    S.mwatch.delete(key);
    loadFleet(); loadMachineGh();
  };
  setTimeout(poll, 1000);
}

function machineName(m) { return (m.info && m.info.hostname) || m.id; }

function renderMachines() {
  const el = $('tab-machines');
  const st = S.state;
  const f = S.fleet;
  if (!st || !f) return;
  const members = f.machines || [];
  if (!f.main_host && !f.account && f.can_manage) {
    // A member the main host lets manage the fleet: the host is in the list.
    mount(el, memberNotice(), members.map(machineCard));
    return;
  }
  const mine = h('div', { class: 'card' },
    h('div', { class: 'card-head' },
      h('div', {}, h('div', { class: 'row' }, h('h2', {}, st.hostname), f.main_host && (f.machines || []).some(otherAccountMember) ? h('span', { class: 'pill plain info' }, 'Main host') : null, h('span', { class: 'pill plain' }, 'This computer'), st.paused ? h('span', { class: 'pill warn' }, 'Paused') : null),
        h('div', { class: 'muted small' }, 'gh-runners ' + st.version + ' · ' + osName(st.os) + ' · ' + st.arch)),
      h('div', { class: 'row' },
        h('button', { class: 'btn small', onclick: () => setPaused(null, !st.paused) }, st.paused ? 'Resume machine' : 'Pause machine'),
        h('button', { class: 'btn', onclick: () => selectTab('machine') }, 'Manage runners'))),
    st.runners.length ? h('div', { class: 'mrunners' }, st.runners.map((r) => h('div', { class: 'mrunner' },
      h('div', { class: 'who' }, h('div', { class: 'name' }, r.kind === 'org' ? r.scope + ' (organization)' : who(r)), h('div', { class: 'muted small' }, r.name)),
      h('div', { class: 'row' }, S.remote[r.id] ? pill(S.remote[r.id]) : null, pill(r.state)))))
      : h('p', { class: 'muted' }, 'No runners on this computer.'),
    f.account ? h('div', { class: 'manage-switch' },
      sw(f.allow_control !== false, (on) => setAllowControl(on), 'Let my other PCs control this one'),
      h('p', { class: 'muted small' }, 'PCs signed in to the same GitHub account can start, stop and change the runners here. They can do nothing else: no sign-in, settings or files. Off, and they only see this computer.'),
      f.link === 'on' ? h('div', { class: 'row' }, h('button', { class: 'btn small', onclick: unlink }, 'Unlink this computer')) : null) : null,
    (st.ci_active || []).length ? [h('h3', {}, 'Local CI running now'), h('div', { class: 'mrunners' }, ciActiveRows(st.ci_active))] : null);
  mount(el,
    memberNotice(),
    f.main_host && members.length ? h('div', { class: 'toolbar' }, h('div', { class: 'grow' }), h('button', { class: 'btn primary', onclick: addMachine }, 'Add a machine')) : null,
    (f.account_error || f.account_note) ? h('div', { class: f.account_error ? 'notice bad' : 'notice' }, h('div', { class: 'grow' }, f.account_error ? 'Cannot reach your other PCs: ' + f.account_error + '.' : f.account_note)) : null,
    (f.listening || !f.main_host) ? null : h('div', { class: 'notice bad' }, h('div', { class: 'grow' }, 'Not listening for machines' + (f.error ? ': ' + f.error : '') + '.'), h('button', { class: 'btn', onclick: () => selectTab('settings') }, 'Open settings')),
    mine,
    f.link === 'on' || !st.auth.signed_in ? null : linkCard(),
    members.length ? members.map(machineCard) : f.link !== 'on' && !f.main_host ? null : h('div', { class: 'card empty' },
      h('h2', {}, 'No other machines yet'),
      f.main_host ? h('p', {}, 'Add a machine to see and manage its runners from here.') : h('p', {}, 'Sign in to the same GitHub account on another PC and it shows up here by itself.'),
      f.main_host ? h('button', { class: 'btn primary', onclick: addMachine }, 'Add a machine') : null));
}

// linkCard asks whether to link this computer with the account's other ones.
// Nothing is linked or published before someone says so here.
function linkCard() {
  const asked = S.fleet.link === 'off';
  const control = h('input', { type: 'checkbox', checked: S.linkControl, onchange: (e) => { S.linkControl = e.target.checked; } });
  return h('div', { class: 'card', id: 'link-card' },
    h('h2', {}, asked ? 'This computer is not linked' : 'Do you have other computers?'),
    h('p', {}, 'Link them to see and manage all your runners from one place. Computers signed in to the same GitHub account and linked find each other by themselves.'),
    h('p', { class: 'muted small' }, 'This saves a small file about this computer (name, system, version, addresses) in ', h('code', {}, 'gh-runners-machines'), ', a private repository on your GitHub account. gh-runners creates it if you don\'t have it yet.'),
    h('label', { class: 'check tall' }, control, h('span', {}, 'Let my other computers control the runners here', h('span', { class: 'hint' }, 'Start, stop, add and remove. Off: they only see this one. You can change it any time.'))),
    h('div', { class: 'row', 'data-gap': '1' },
      h('button', { class: 'btn primary', onclick: () => setLink(true, S.linkControl) }, 'Link this computer'),
      asked ? null : h('button', { class: 'btn', onclick: () => setLink(false, false) }, 'Not now')));
}

async function setLink(on, control) {
  await guard(async () => {
    S.fleet = await api('POST', '/api/machines/link', { on, control });
    toast(on ? 'Linking this computer. Your other ones show up in about a minute' : 'This computer is not linked');
    syncMachinesTab();
    redraw('machines');
    setTimeout(loadFleet, 4000);
  });
}

async function unlink() {
  if (!await confirmDialog('Unlink this computer?', 'Your other computers no longer see it, and it no longer sees them. Its runners keep running.', 'Unlink', true)) return;
  await setLink(false, false);
}

async function setAllowControl(on) {
  await guard(async () => {
    S.fleet = await api('POST', '/api/machines/allow-control', { on });
    toast(on ? 'Your other PCs can control this one' : 'Your other PCs can no longer control this one');
    redraw('machines');
  });
}

// otherAccountMember is a member of this main host that is not on this
// computer's GitHub account (or not signed in): the ones that still need the
// main host. Members of the same account switch to account machines.
function otherAccountMember(m) {
  const f = S.fleet;
  return !m.peer && m.id !== 'host' && !(f.login && m.info && m.info.login === f.login);
}

function machineCard(m) {
  const info = m.info || { runners: [] };
  const gh = S.mgh[m.id] || {};
  const off = !m.online;
  const why = m.peer ? 'Signed in, can\'t reach it' : 'Offline: this PC is not connected to the main host';
  const btn = (text, fn, cls) => h('button', { class: 'btn small' + (cls ? ' ' + cls : ''), disabled: off, title: off ? why : null, onclick: fn }, text);
  const rows = (info.runners || []).map((r) => {
    const stopped = r.state === 'stopped';
    const paused = r.state === 'paused';
    const extra = (r.labels || []).filter((l) => !BUILTIN.includes(l.toLowerCase()));
    return h('div', { class: 'mrunner', 'data-runner': r.id },
      h('div', { class: 'who' },
        h('div', { class: 'name' }, r.scope.includes('/') ? r.scope : r.scope + ' (organization)', h('span', { class: 'muted small' }, ' · ' + r.name)),
        h('div', { class: 'chips' }, extra.length ? extra.map((l) => h('span', { class: 'chip custom' }, l)) : h('span', { class: 'muted small' }, 'No custom labels'))),
      h('div', { class: 'row' }, off ? null : (gh[r.id] ? pill(gh[r.id]) : null), pill(r.state)),
      h('div', { class: 'acts' },
        stopped ? btn('Start', () => machineRunnerAction(m, r, 'start')) : btn('Stop', () => machineRunnerAction(m, r, 'stop')),
        stopped || paused ? null : btn('Restart', () => machineRunnerAction(m, r, 'restart')),
        btn('Logs', () => showLog(r, mbase(m), machineName(m) + ' · ' + r.name)),
        r.scope.includes('/') ? btn('Edit labels', () => editLocalLabels({ scope: r.scope, name: r.name }, mbase(m))) : null,
        btn('Remove', () => machineRunnerAction(m, r, 'remove'), 'danger')));
  });
  return h('div', { class: 'card machine-card', 'data-machine': m.id },
    h('div', { class: 'card-head' },
      h('div', {}, h('div', { class: 'row' }, h('h2', {}, machineName(m)), m.online ? h('span', { class: 'pill ok' }, 'Online') : (m.peer ? h('span', { class: 'pill bad' }, 'Signed in, can\'t reach it') : h('span', { class: 'pill' }, 'Offline')), info.paused ? h('span', { class: 'pill warn' }, 'Paused') : null),
        h('div', { class: 'muted small' }, ['gh-runners ' + (info.version || '?'), osName(info.os) + (info.arch ? ' · ' + info.arch : ''),
          m.via ? 'reached through ' + (m.via_name || m.via) : m.relay ? 'Linked through the relay' : m.online ? 'live' : (m.last_seen ? 'last seen ' + ago(m.last_seen) : 'never connected')].join(' · '))),
      h('div', { class: 'row' },
        // A machine that can't be reached can't take any of these, so only
        // Remove stays.
        off ? null : btn(info.paused ? 'Resume machine' : 'Pause machine', () => setPaused(m, !info.paused)),
        (info.paused || off) ? null : (info.runners || []).some((r) => r.state === 'stopped') ? [btn('Run what was on before it closed', () => startSet(m, 'last')), btn('Run all', () => startSet(m, 'all'))] : null,
        off ? null : btn('Add runner', () => addToMachine(m)),
        off ? null : btn('Update gh-runners', () => updateMachine(m)),
        (S.fleet.can_manage || m.id === 'host') ? null : h('button', { class: 'btn small danger', onclick: () => removeMachine(m) }, m.peer ? 'Remove from my machines' : 'Remove machine'))),
    m.online && m.via ? h('p', { class: 'muted small via-note' }, 'Reached through ' + (m.via_name || m.via) + '. This PC cannot connect to it directly, so ' + (m.via_name || m.via) + ' passes the calls on.') : null,
    S.fleet.main_host && otherAccountMember(m) ? h('div', { class: 'manage-switch' },
      sw(!!m.manage, (on) => setManage(m, on), 'Can manage the fleet'),
      h('p', { class: 'muted small' }, 'Lets that computer start, stop and watch runners here and on the other machines.')) : null,
    info.paused ? h('p', { class: 'muted small' }, 'Paused: no runner, on-demand runner, sync or update runs on this machine until you resume it.') : null,
    off && m.peer ? h('div', { class: 'peer-why' },
      h('p', { class: 'err' }, (m.error || 'Not connected yet.')),
      h('p', { class: 'muted small' }, 'Tried ' + ((m.addrs || []).map((a) => a + ':' + m.port).join(', ') || 'no address') + '. Tip: with Tailscale on both PCs they reach each other from anywhere. Otherwise both must be on the same network, and the firewall must allow TCP port ' + (m.port || '?') + '.')) : null,
    off && !m.peer ? h('p', { class: 'muted small' }, 'Offline: its runners keep running, but you can change them here only when it is back.') : null,
    rows.length ? h('div', { class: 'mrunners' }, rows) : h('p', { class: 'muted' }, m.via ? 'Its runners are listed when this PC connects to it directly.' : 'No runners on this machine yet.'),
    info.ci && (info.ci.active || []).length ? [h('h3', {}, 'Local CI running now'), h('div', { class: 'mrunners' }, ciActiveRows(info.ci.active))] : null);
}

// machineRunnerAction runs start, stop, restart or remove on a runner of
// a machine. Stop, restart and remove ask first when GitHub says it runs a job.
async function machineRunnerAction(m, r, verb) {
  const path = `${mbase(m)}/api/runners/${encodeURIComponent(r.id)}/${verb}`;
  if (verb === 'remove') {
    const body = [h('p', {}, 'This stops the runner ', h('b', {}, r.name), ' on ', h('b', {}, machineName(m)), ', removes it from ', h('b', {}, r.scope), ' on GitHub and deletes its folder there.')];
    if (!await confirmDialog('Remove the runner ' + r.name + '?', body, 'Remove', true)) return;
  }
  await guard(async () => {
    const res = verb === 'start' ? await api('POST', path) : await confirmedPost(path, { stop: 'Stopping', restart: 'Restarting', remove: 'Removing' }[verb]);
    if (res === null) return;
    toast(r.name + ' on ' + machineName(m) + ': ' + { start: 'starting', stop: 'stopping', restart: 'restarting', remove: 'removing' }[verb] + ' ...');
    watchTask(m, res, verb + ' ' + r.name);
    setTimeout(loadFleet, 1500);
  });
}

async function updateMachine(m) {
  await guard(async () => {
    const res = await confirmedPost(mbase(m) + '/api/update', 'Updating');
    if (res === null) return;
    toast('Updating gh-runners on ' + machineName(m) + ' ...');
    watchTask(m, res, 'Update gh-runners');
  });
}

async function setManage(m, on) {
  await guard(async () => {
    await api('POST', mbase(m) + '/manage', { on });
    toast(machineName(m) + (on ? ' can now manage the fleet' : ' can no longer manage the fleet'));
    await loadFleet();
  });
}

async function removeMachine(m) {
  const ok = m.peer ? await confirmDialog('Remove ' + machineName(m) + ' from your machines?', [
    h('p', {}, 'This deletes its entry from your private gh-runners-machines repository. Its runners are not touched. If gh-runners is still running there, it lists itself again within a minute.')], 'Remove', true) : await confirmDialog('Remove ' + machineName(m) + '?', [
    h('p', {}, 'The runners on ', h('b', {}, machineName(m)), ' stay on that PC and keep running, but this main host can no longer manage them or make GitHub calls for it.'),
    h('p', { class: 'muted' }, 'To manage it again, add it as a machine again.')], 'Remove machine', true);
  if (!ok) return;
  await guard(async () => { await api('POST', mbase(m) + '/remove'); toast(machineName(m) + ' removed'); await loadFleet(); });
}

// addToMachine picks a repository of the machine's GitHub account, then
// its labels, and asks the machine to add the runner.
async function addToMachine(m) {
  await guard(async () => {
    const base = mbase(m);
    const rs = await api('GET', base + '/api/repos');
    const have = new Set((m.info.runners || []).map((r) => r.scope.toLowerCase()));
    // Repositories without admin rights take no runner, but Local CI can
    // still run their pull requests on the fleet, this machine included.
    const repos = (rs.repos || []).filter((r) => !r.archived);
    const q = h('input', { type: 'search', placeholder: 'Filter repositories', 'aria-label': 'Filter repositories' });
    const box = h('div', { class: 'list' });
    const draw = () => {
      const needle = q.value.toLowerCase();
      const shown = repos.filter((r) => !needle || r.full_name.toLowerCase().includes(needle)).slice(0, 100);
      mount(box, shown.length ? shown.map((r) => {
        const has = have.has(r.full_name.toLowerCase());
        return h('div', { class: 'item pick', 'data-repo': r.full_name },
          h('div', {}, h('div', { class: 'name' }, r.full_name),
            h('div', { class: 'meta' }, h('span', { class: 'pill plain ' + (r.private ? '' : 'warn') }, r.private ? 'Private' : 'Public'), has ? h('span', { class: 'pill plain ok' }, 'Has a runner there') : null,
              ciSettingsOf(r.full_name).watch ? h('span', { class: 'pill plain ok' }, 'Local CI on') : null,
              r.admin ? null : h('span', { class: 'pill plain', title: 'Only repository admins can add runners.' }, 'No admin rights'))),
          h('div', { class: 'actions' },
            h('button', { class: 'btn small' + (r.admin ? '' : ' primary'), title: 'Run this repo\'s ci.yml on your machines, no runner needed.', onclick: () => { closeDialog(); ciDialog(r.full_name); } }, 'Local CI'),
            r.admin ? h('button', { class: 'btn small primary', onclick: () => { closeDialog(); openAdd([r.full_name], { machine: m, another: has }); } }, has ? 'Add another' : 'Add runner') : null));
      }) : h('div', { class: 'empty small' }, repos.length ? 'Nothing matches.' : 'No repositories on this machine\'s GitHub account.'));
    };
    q.addEventListener('input', draw);
    draw();
    openDialog({ title: 'Add a runner or Local CI on ' + machineName(m), body: [h('p', { class: 'muted' }, 'Pick a repository. Add runner sets up a runner on ' + machineName(m) + '. Local CI needs no admin rights: it runs the repo\'s ci.yml on the machines that fit each job, ' + machineName(m) + ' included.'), h('div', { class: 'toolbar' }, q), box], foot: [h('button', { class: 'btn', onclick: closeDialog }, 'Cancel')] });
    setTimeout(() => q.focus(), 50);
  });
}

// addMachine makes a one-time code and shows the commands to paste on the
// other PC.
async function addMachine() {
  const body = h('div', {}, h('div', { class: 'row muted' }, h('div', { class: 'spinner' }), 'Making a code ...'));
  openDialog({ title: 'Add a machine', body, foot: [h('button', { class: 'btn primary', onclick: closeDialog }, 'Done')], onclose: loadFleet });
  let inv;
  try { inv = await api('POST', '/api/machines/invite'); } catch (e) { mount(body, h('p', { class: 'err' }, e.message)); return; }
  const cmd = (label, text) => {
    const code = h('code', { class: 'cmd' }, text);
    return h('div', { class: 'stack' }, h('b', {}, label), h('div', { class: 'snippet cmd-row' }, code, h('button', { class: 'btn small', onclick: () => copy(text, code) }, 'Copy')));
  };
  const at = inv.expires ? new Date(inv.expires) : null;
  const left = at && !isNaN(at) ? Math.max(1, Math.round((at - Date.now()) / 60000)) : 0;
  mount(body,
    h('p', {}, 'Paste one of these on the other PC. The code works once and expires ' + (left ? 'in ' + left + ' minutes (at ' + at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ')' : 'in about an hour') + '.'),
    cmd('Windows (PowerShell)', inv.windows),
    cmd('macOS / Linux (Terminal)', inv.unix),
    h('p', { class: 'muted small' }, 'The other PC tries these addresses: ' + (inv.addrs || []).map((a) => a + ':' + inv.port).join(', ') + '. It must reach one of them.'));
}
