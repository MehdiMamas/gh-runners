'use strict';
// Sign in to GitHub. Loaded before
// app.js; it only declares things, which use app.js globals.

// ---------- sign in ----------
function signIn() {
  const can = S.state && S.state.auth.can_device;
  let mode = can ? 'device' : 'token';
  const body = h('div', {});
  const draw = () => {
    const seg = h('div', { class: 'seg' },
      can ? h('button', { class: mode === 'device' ? 'active' : '', onclick: () => { mode = 'device'; draw(); } }, 'Sign in with GitHub') : null,
      h('button', { class: mode === 'token' ? 'active' : '', onclick: () => { mode = 'token'; draw(); } }, 'Use a token'));
    if (mode === 'device') {
      mount(body, seg, h('p', {}, 'GitHub shows a page where you type a short code. gh-runners asks for the "repo" permission: enough to add runners to your repositories and to see queued jobs.'),
        h('div', { class: 'row' }, h('button', { class: 'btn primary big', onclick: startDevice }, 'Get a sign-in code')),
        h('div', { id: 'device-area' }),
        h('p', { class: 'muted small' }, 'You can also sign in with the GitHub CLI (gh auth login): gh-runners uses it when you have not signed in here.'));
    } else {
      const input = h('input', { type: 'password', placeholder: 'ghp_... or github_pat_...', autocomplete: 'off' });
      mount(body, seg,
        h('ol', { class: 'steps' },
          h('li', {}, h('a', { href: 'https://github.com/settings/personal-access-tokens/new', target: '_blank', rel: 'noopener' }, 'Create a fine-grained token on GitHub'), ' (pick an expiry). Under "Repository access" choose the repositories you run on, and also your ', h('code', {}, 'gh-runners-machines'), ' repository if you link several computers (create it first: a token cannot create it).'),
          h('li', {}, 'Under "Repository permissions" set:', h('ul', {}, ...[['Runners: ', 'Administration (read and write), Actions (read), Metadata (read, automatic).'], ['Linked computers and local CI: ', 'Contents (read and write).'], ['Local CI results: ', 'Commit statuses, Pull requests and Issues (all read and write).']].map(([a, b]) => h('li', {}, h('b', {}, a), b)))),
          h('li', {}, 'Paste it here:')), h('div', { class: 'row' }, input, h('button', { class: 'btn primary', onclick: () => guard(async () => {
          const r = await api('POST', '/api/login/token', { token: input.value });
          closeDialog(); toast('Signed in as ' + r.login); await refreshState(); loadRepos(true);
        }) }, 'Save')),
        h('p', { class: 'muted small' }, 'Simpler but broader: a ', h('a', { href: 'https://github.com/settings/tokens/new?scopes=repo&description=gh-runners', target: '_blank', rel: 'noopener' }, 'classic token'), ' with the "repo" scope (already ticked) covers everything. The token is stored in ' + (S.state ? S.state.home : '~/.gh-runners') + ' and only readable by you.'));
      setTimeout(() => input.focus(), 50);
    }
  };
  let polling = null;
  const stop = () => { if (polling) clearInterval(polling); polling = null; };
  async function startDevice() {
    await guard(async () => {
      const d = await api('POST', '/api/login/device');
      const area = $('device-area');
      mount(area,
        h('p', {}, '1. Copy this code:'),
        h('div', { class: 'code-box' }, d.user_code),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onclick: () => { copy(d.user_code); window.open(d.verification_uri, '_blank', 'noopener'); } }, 'Copy code and open GitHub'),
          h('a', { class: 'btn', href: d.verification_uri, target: '_blank', rel: 'noopener' }, d.verification_uri)),
        h('p', {}, '2. Paste it on GitHub and press Authorize.'),
        h('div', { class: 'row muted' }, h('div', { class: 'spinner' }), 'Waiting for GitHub ...'));
      stop();
      polling = setInterval(async () => {
        let v;
        try { v = await api('GET', '/api/login/device'); } catch { return; }
        if (v.state === 'done') {
          stop(); closeDialog(); toast('Signed in as ' + v.login); await refreshState(); loadRepos(true);
        } else if (v.state === 'failed') {
          stop(); mount($('device-area'), h('p', { class: 'err' }, v.error), h('button', { class: 'btn', onclick: startDevice }, 'Try again'));
        }
      }, 2000);
    });
  }
  draw();
  openDialog({ title: 'Sign in to GitHub', body, onclose: stop });
}
