'use strict';
// The way to a first job: the welcome page, the Add page and the checklist
// after it. Loaded before app.js; it only declares things, which use app.js
// globals.

// ---------- welcome ----------
const FIRST_STEPS = ['Sign in', 'Pick a repository', 'Review the runner'];
// stepsRow shows where someone is on the way to their first runner.
function stepsRow(now) {
  return h('ol', { class: 'way' }, FIRST_STEPS.map((t, i) => h('li', { class: i < now ? 'done' : i === now ? 'now' : '', 'aria-current': i === now ? 'step' : null },
    h('span', { class: 'n' }, i < now ? icon('check') : String(i + 1)), t)));
}

const TRUST = 'Jobs can read and change the files you can.';

// waitingForGitHub is shown instead of a sign-in when there is one, but GitHub
// can't answer now: signing in again would not help.
function waitingForGitHub(st) {
  return h('div', { class: 'card' },
    h('h2', {}, 'Waiting for GitHub'),
    h('p', {}, st.auth.error + '.'),
    h('p', { class: 'muted' }, 'You don\'t need to sign in again. This page keeps trying, and the runners you have keep running.'));
}

function welcome(st) {
  if (st.auth.waiting) return waitingForGitHub(st);
  return h('div', { class: 'card welcome' },
    stepsRow(0),
    h('p', { class: 'lead' }, 'Your workflows run on this computer instead of on GitHub\'s, so they cost no minutes. You sign in, pick a repository, and gh-runners sets up the runner and keeps it going.'),
    h('div', { class: 'notice' }, icon('warn'), h('div', { class: 'grow' }, h('b', {}, 'Only run code you trust. '), 'It runs as you. ' + TRUST + ' Start with one private repository of your own.')),
    st.auth.error && !st.auth.error.startsWith('not signed in') ? h('p', { class: 'err' }, st.auth.error) : null,
    h('div', { class: 'row' }, h('button', { class: 'btn primary big', onclick: signIn }, 'Sign in with GitHub')),
    h('p', { class: 'muted small' }, 'Signing in changes nothing else: no runner is added, nothing starts at login and no other computer is linked until you say so. If you use the GitHub CLI, run ', h('code', {}, 'gh auth login'), ' and gh-runners uses that sign-in.'));
}

// firstRepoCard is above the repositories until this computer has a runner.
function firstRepoCard(st) {
  if (st.runners.length) return null;
  const from = st.auth.saved ? '' : ' (from ' + (/^gh /.test(st.auth.source) ? 'the GitHub CLI' : st.auth.source) + ')';
  return h('div', { class: 'card welcome' }, stepsRow(1),
    h('p', { class: 'lead' }, 'Signed in as ', h('b', {}, st.auth.login), from + '. Pick a private repository you trust and press "Add runner". You see everything it changes before it is added.'));
}

// ---------- add ----------
// openAdd opens the Add page for repositories. machine is one of the other
// machines, or nothing for this computer; another adds one more runner where
// there already is one.
function openAdd(names, { another = false, machine = null } = {}) {
  S.add = { names, another, machine };
  selectTab('add', names.length === 1 ? names[0] + (machine ? '/on/' + machine.id : '') : '');
}

// addFromAddress rebuilds what to add after a reload: the address has the
// repository and the machine.
function addFromAddress() {
  const [owner, repo, on, id] = S.arg.split('/');
  if (!owner || !repo) return null;
  const machine = on === 'on' ? ((S.fleet && S.fleet.machines) || []).find((m) => m.id === id) : null;
  if (on === 'on' && !machine) return null;
  const full = owner + '/' + repo;
  const have = machine ? machine.info.runners || [] : S.state.runners;
  return { names: [full], machine, another: have.some((r) => r.scope.toLowerCase() === full.toLowerCase()) };
}

async function renderAdd() {
  const el = $('tab-add');
  const a = S.add && (S.add.names.length > 1 || S.arg.startsWith(S.add.names[0])) ? S.add : addFromAddress();
  if (!a || !S.state.auth.signed_in) { selectTab('repos'); return; }
  S.add = a;
  drawPageHead();
  const base = a.machine ? mbase(a.machine) : '';
  mount(el, h('div', { class: 'card row' }, h('div', { class: 'spinner' }), 'Getting ready ...'));
  let st, repos;
  try {
    [st, repos] = await Promise.all([a.machine ? api('GET', base + '/api/state') : S.state, api('GET', base + '/api/repos').then((d) => d.repos || [])]);
  } catch (e) {
    if (S.add === a) mount(el, h('div', { class: 'card' }, h('p', { class: 'err' }, e.message), h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => selectTab('repos') }, 'Back'), h('button', { class: 'btn primary', onclick: renderAdd }, 'Try again'))));
    return;
  }
  if (S.add !== a || S.tab !== 'add') return; // someone moved on meanwhile
  drawAdd(el, a, st, repos, base);
}

function drawAdd(el, a, st, repos, base) {
  const { names, another, machine } = a;
  const one = names.length === 1;
  const where = machine ? machineName(machine) : st.hostname;
  const fixed = st.machine_labels.slice();
  const chosen = [];
  const known = repos.filter((r) => names.includes(r.full_name));
  const pub = known.filter((r) => !r.private).map((r) => r.full_name);

  // Which computer.
  const others = ((S.fleet && S.fleet.machines) || []).filter((m) => m.online && !m.via);
  const pickMachine = one && others.length ? h('select', { 'aria-label': 'Computer', onchange: (e) => {
    const m = others.find((x) => x.id === e.target.value) || null;
    const have = m ? m.info.runners || [] : S.state.runners;
    openAdd(names, { machine: m, another: have.some((r) => r.scope.toLowerCase() === names[0].toLowerCase()) });
  } }, h('option', { value: '', selected: !machine }, S.state.hostname + ' (this computer)'),
  others.map((m) => h('option', { value: m.id, selected: machine && machine.id === m.id }, machineName(m)))) : null;
  const target = h('div', { class: 'card' },
    h('dl', { class: 'facts' },
      h('div', {}, h('dt', {}, 'Computer'), h('dd', {}, pickMachine || h('b', {}, where), h('div', { class: 'muted small' }, osName(st.os) + ' · ' + st.arch))),
      h('div', {}, h('dt', {}, one ? 'Repository' : names.length + ' repositories'), h('dd', {}, one ? h('b', {}, names[0]) : h('div', { class: 'chips' }, names.map((n) => h('span', { class: 'chip' }, n))),
        one && known.length ? h('div', { class: 'muted small' }, known[0].private ? 'Private' : 'Public') : null))),
    another ? h('p', { class: 'muted' }, 'It already has a runner there. A runner takes one job at a time: a second one with other labels, say light next to heavy, lets short jobs run while a long one is busy.') : null);

  // Which jobs.
  let found = null;
  const setsBox = h('div', {}, h('div', { class: 'row muted' }, h('div', { class: 'spinner' }), 'Reading the workflows ...'));
  const drawSets = () => {
    if (!found) return;
    const pick = (set, on) => {
      for (const l of customOf(set.labels)) {
        const i = lower(chosen).indexOf(l.toLowerCase());
        if (on && i < 0 && !lower(fixed).includes(l.toLowerCase())) chosen.push(l);
        if (!on && i >= 0) chosen.splice(i, 1);
      }
      editor.redraw(); drawSets();
    };
    mount(setsBox,
      found.sets.length ? setsList(found.sets, fixed, fixed.concat(chosen), pick)
        : h('p', { class: 'muted' }, 'No workflow in ' + (one ? names[0] : 'these repositories') + ' asks for a self-hosted runner yet. That is fine: after this you get the line to put in one.'),
      found.more ? h('p', { class: 'muted small' }, 'Looked at the workflows of the first ' + found.more + ' repositories.') : null,
      found.errors.length ? h('p', { class: 'err' }, 'Could not read: ' + found.errors.join('; ')) : null);
  };
  const editor = labelEditor(chosen, fixed, () => drawSets());
  const jobs = h('div', { class: 'card' },
    h('h2', {}, 'Which jobs match?'),
    h('p', { class: 'muted' }, 'A job runs here when the runner has every label in its runs-on. GitHub picks the runner.'),
    setsBox);

  // Labels and name.
  const nameBase = (st.config && st.config.runner_name) || st.hostname;
  const name = one ? h('input', { type: 'text', 'aria-label': 'Runner name', placeholder: another ? nameBase + '-2' : nameBase, maxlength: '64' }) : null;
  const labels = h('div', { class: 'card' },
    h('h2', {}, 'Labels'), editor.el,
    h('p', { class: 'muted small' }, 'The grey ones are always there. You can change the others later.'),
    name ? h('label', { class: 'field' }, 'Name on GitHub', name, h('span', { class: 'hint' }, 'Leave it empty for ' + (another ? 'the next free name, like ' + nameBase + '-2.' : nameBase + '.'))) : null);

  // What it changes on the computer.
  const agree = h('input', { type: 'checkbox', onchange: () => { add.disabled = !agree.checked; } });
  const needsYes = pub.length > 0 && !another;
  const startup = h('input', { type: 'checkbox', checked: true });
  const hasStartup = !st.service || st.service.installed;
  const review = h('div', { class: 'card' },
    h('h2', {}, 'What changes on ' + where),
    h('ul', { class: 'changes' },
      h('li', {}, icon('check'), h('span', {}, 'GitHub\'s runner program goes into ', h('code', {}, st.runners_dir), ' and starts now.')),
      h('li', {}, icon('warn'), h('span', {}, h('b', {}, 'It runs code as you. '), TRUST))),
    hasStartup ? h('p', { class: 'muted small' }, 'gh-runners already starts at login there, so the runner comes back after a restart.')
      : h('label', { class: 'check tall' }, startup, h('span', {}, 'Start gh-runners when I sign in to this computer', h('span', { class: 'hint' }, 'Off: after a restart the runner stays off until you open gh-runners.'))),
    needsYes ? h('div', { class: 'notice bad' }, h('div', { class: 'grow' },
      h('p', {}, h('b', {}, pub.join(', ')), (pub.length === 1 ? ' is' : ' are') + ' public. Anyone on GitHub can open a pull request whose workflow then runs on this computer. GitHub recommends self-hosted runners only for private repositories.'),
      h('label', { class: 'check tall' }, agree, h('span', {}, 'I understand that strangers\' code can run here')))) : null);

  const add = h('button', { class: 'btn primary big', disabled: needsYes, onclick: () => guard(async () => {
    editor.take();
    add.disabled = true;
    try {
      const had = st.runners.map((r) => r.id);
      const res = await api('POST', base + '/api/add', { repos: names, labels: chosen, allow_public: pub.length > 0, another: !!another, name: (name && name.value.trim()) || undefined, no_startup: !hasStartup && !startup.checked });
      S.picked.clear();
      if (!machine) loadTasks(); else watchTask(machine, res, 'Add ' + names[0]);
      S.add = null;
      if (one) { S.ready = { name: names[0], machine, had, task: res && res.task }; selectTab('ready', names[0] + (machine ? '/on/' + machine.id : '')); } else selectTab('activity');
    } finally { add.disabled = needsYes && !agree.checked; }
  }) }, (one ? 'Add on ' : 'Add ' + names.length + ' runners on ') + where);
  mount(el, target, jobs, labels, review,
    h('div', { class: 'action-bar' }, h('button', { class: 'btn big', onclick: () => selectTab(machine ? 'machines' : 'repos') }, 'Cancel'), add));

  const look = names.slice(0, 20);
  workflowSets(look, base).then((r) => {
    found = Object.assign(r, { more: names.length > look.length ? look.length : 0 });
    // Preselect the labels of the most used set this computer can take.
    const extra = (s) => customOf(s.labels).filter((l) => !lower(fixed).includes(l.toLowerCase()));
    const best = found.sets.find((s) => setFits(s, fixed) && extra(s).length);
    if (best && !chosen.length) chosen.push(...extra(best));
    editor.redraw();
    drawSets();
  });
}

// ---------- ready ----------
// The checklist after an add. It follows the task, the runner here and what
// GitHub says about it, each on its own, until someone leaves the page.
function renderReady() {
  const el = $('tab-ready');
  if (!S.ready || !S.arg.startsWith(S.ready.name)) {
    const a = addFromAddress();
    if (!a) { selectTab('repos'); return; }
    S.ready = { name: a.names[0], machine: a.machine, had: [], task: 0 };
  }
  const r = S.ready;
  const base = r.machine ? mbase(r.machine) : '';
  mount(el, h('div', { class: 'card row' }, h('div', { class: 'spinner' }), 'Starting ...'));
  let n = 0;
  const follow = async () => {
    if (S.ready !== r || S.tab !== 'ready') return;
    const get = (p) => api('GET', base + p).catch(() => null);
    const [st, gh, task] = await Promise.all([get('/api/state'), get('/api/github-runners' + (!r.ok || n++ % 3 === 0 ? '?fresh=1' : '')), r.task ? get('/api/tasks/' + r.task) : null]);
    if (S.ready !== r || S.tab !== 'ready') return;
    if (st) drawReady(el, r, st, gh || {}, task);
    setTimeout(follow, r.ok ? 5000 : 3000);
  };
  follow();
}

function drawReady(el, r, st, gh, task) {
  const same = st.runners.filter((x) => x.scope.toLowerCase() === r.name.toLowerCase());
  const run = same.find((x) => !r.had.includes(x.id)) || (r.task ? null : same[same.length - 1]);
  const where = r.machine ? machineName(r.machine) : st.hostname;
  const failed = !!task && task.state === 'failed';
  const online = run && (gh[run.id] === 'online' || gh[run.id] === 'busy');
  const registered = !!run && run.configured !== false;
  const listening = registered && run.state === 'running';
  const startup = !st.service || st.service.installed;
  const ok = !!(registered && listening && online);
  if (ok !== !!r.ok || r.where !== where) { r.ok = ok; r.where = where; drawPageHead(); }

  // Each check stands alone: a failed add stops the ones after it.
  const check = (state, title, text) => h('li', { class: 'ck ' + state, 'data-check': title },
    h('span', { class: 'mark' }, state === 'now' ? h('div', { class: 'spinner' }) : state === 'ok' ? icon('check') : state === 'bad' || state === 'warn' ? icon('warn') : null),
    h('div', {}, h('b', {}, title), h('div', { class: 'muted small' }, text)));
  const wait = failed ? 'wait' : 'now';
  const stopped = registered && run.state === 'stopped';
  const checks = h('ol', { class: 'checks' },
    check(registered ? 'ok' : failed ? 'bad' : 'now', 'Registered', registered ? run.name + ' belongs to ' + r.name : failed ? task.error || 'The add failed.' : 'Downloading the runner and registering it ...'),
    check(listening ? 'ok' : !registered ? 'wait' : stopped ? 'warn' : wait, 'Listening', listening ? 'It runs on ' + where + ' and waits for jobs' : stopped ? 'It is stopped. Start it under Machines.' : 'The runner starts and connects to GitHub'),
    check(online ? 'ok' : listening ? 'now' : 'wait', 'Online on GitHub', online ? 'GitHub sees it and can send it jobs' : gh && run && gh[run.id] === 'error' ? 'GitHub is not answering: unknown for now' : 'GitHub sees it within a minute'),
    check(startup ? 'ok' : 'warn', 'Starts at login', startup ? 'It comes back after a restart' : 'Off: after a restart it stays off until you open gh-runners'));

  const extra = run ? run.labels.filter((l) => !lower(st.machine_labels).includes(l.toLowerCase())) : [];
  const line = 'runs-on: [' + ['self-hosted'].concat(extra.length ? extra : [osName(st.os)]).join(', ') + ']';
  const code = h('code', {}, line);
  const busy = run && gh[run.id] === 'busy';
  mount(el,
    h('div', { class: 'card' }, checks,
      failed ? [h('pre', { class: 'log' }, task.log || ''), h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => openAdd([r.name], { machine: r.machine }) }, 'Try again'))] : null,
      !startup && !r.machine ? h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => serviceAction('install') }, 'Turn on "Start at login"')) : null),
    registered ? h('div', { class: 'card' },
      h('div', { class: 'card-head' }, h('div', {}, h('h2', {}, 'Send it a job')), h('span', { class: 'pill ' + (busy ? 'info' : '') }, busy ? 'Running a job now' : 'Waiting for a job')),
      h('p', { class: 'muted' }, 'Use this line for a job in a workflow of ', h('b', {}, r.name), ', then push or run the workflow:'),
      h('div', { class: 'snippet' }, code, h('button', { class: 'btn small', onclick: () => copy(line, code) }, 'Copy')),
      h('div', { class: 'row', 'data-gap': '1' },
        h('a', { class: 'btn', href: 'https://github.com/' + r.name + '/actions', target: '_blank', rel: 'noopener' }, 'Open its Actions on GitHub'),
        h('button', { class: 'btn', onclick: () => showLog(run, base, run.name) }, 'Runner log'))) : null,
    ok && !r.machine && S.fleet && S.fleet.link === 'ask' ? linkCard() : null,
    h('div', { class: 'row' }, h('button', { class: 'btn' + (ok ? ' primary' : ''), onclick: () => selectTab(r.machine ? 'machines' : 'repos') }, ok ? 'Done' : 'Leave it running and go back')));
}
