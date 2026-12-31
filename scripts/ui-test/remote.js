// Manages a runner on another machine from the main host's dashboard: add
// one there (repository picker, then labels), stop it, Run all, remove it.
// It registers a real runner on that machine: use a test repository.
// Usage: node remote.js <unlock-url of the main host> <outdir> <machine id> <owner/repo>
const { open, sleep, log } = require('./lib');

const [url, out, id, repo] = process.argv.slice(2);
const name = 'ghr-remote-test-' + Date.now().toString(36);
let before = null; // runner ids on that machine before the add
let added = null; // the runner the test added

(async () => {
  const t = await open(url, out, 'remote');
  const { page } = t;
  const card = `#tab-machine .machine-card[data-machine="${id}"]`;
  const dialogText = () => page.evaluate(() => (document.querySelector('#dialog[open]')?.innerText || ''));
  const runners = async () => (await t.get(`/api/machines/${id}/api/state`)).runners || [];
  // mine is the runner this test added: named so when the dialog asks for a
  // name (Add another), else the one new id.
  const mine = async () => (await runners()).find((r) => (added ? r.id === added : r.name === name || !before.has(r.id)));
  const row = async () => {
    const r = await mine();
    return r && page.$(`${card} .mrunner[data-runner="${CSS_escape(r.id)}"]`);
  };

  before = new Set((await runners()).map((r) => r.id));
  await t.tab('machines');
  await t.waitFor('row of ' + id, () => page.$(`#tab-machines .machine-row[data-machine="${id}"]`), 30);
  await t.shot('0-machines');
  await page.click(`#tab-machines .machine-row[data-machine="${id}"]`);
  await t.waitFor('card of ' + id, () => page.$(card), 30);

  // 1. Add runner: pick the repository, then the Add page must open for that
  // machine and its button must send the add.
  await t.click(card, 'Add runner');
  await t.waitFor('repository picker', async () => /Pick a repository/.test(await dialogText()), 30);
  await page.type('#dialog input[aria-label="Filter repositories"]', repo.split('/')[1]);
  await sleep(300);
  const item = await t.waitFor('row of ' + repo, () => page.$(`#dialog .item.pick[data-repo="${repo}"]`), 30);
  const pick = (await t.button(item, 'Add another')) || (await t.button(item, 'Add runner'));
  await pick.click();
  await sleep(300);
  await t.addPage();
  if (!(await page.evaluate(() => location.hash)).endsWith('/on/' + id)) throw new Error('the Add page is not about ' + id);
  for (;;) {
    const x = await page.$('#tab-add .stack .chip.custom button.x');
    if (!x) break;
    await x.click();
  }
  await page.type('#tab-add input[aria-label="Runner name"]', name);
  await t.shot('1-add');
  await (await page.$('#tab-add .action-bar .primary')).click();
  log('clicked Add for', name);
  await t.waitFor('checklist', async () => (await page.evaluate(() => location.hash)).startsWith('#/ready/'), 10);
  let r = await t.waitFor('runner running there', async () => { const x = await mine(); return x && x.state === 'running' ? x : null; }, 600);
  added = r.id;
  log('runner', r.id);
  await t.waitFor('checklist says ready', () => page.evaluate(() => /is ready/.test(document.querySelector('h1').innerText)), 90);
  await t.tab('machine/' + id);
  await t.waitFor('its row on the card', row, 60);
  await t.shot('2-added');
  await t.showRepo(repo);
  await t.waitFor('Repositories shows it', async () => /Ready|Busy/.test(await (await t.repoRow(repo)).evaluate((e) => e.innerText)), 30);
  await t.shot('2-repos');
  await t.tab('machine/' + id);

  // 2. Stop it, then Run all on the card starts it again.
  await t.click(await row(), 'Stop');
  await t.waitFor('stopped', async () => (await mine()).state === 'stopped', 120);
  await t.waitFor('Run all shown', async () => !!(await t.button(card, 'Run all')), 60);
  await t.click(card, 'Run all');
  await t.waitFor('running again', async () => (await mine()).state === 'running', 120);
  await t.shot('3-run-all');

  // 3. Remove it.
  await t.click(await row(), 'Remove');
  await t.waitFor('remove dialog', async () => /Remove the runner/.test(await dialogText()), 30);
  await t.click('#dialog .dlg-foot', 'Remove');
  await t.waitFor('removed', async () => !(await mine()), 180);
  await t.shot('4-removed');
  await t.done();
  log('PASS');
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });

function CSS_escape(s) { return s.replace(/["\\]/g, '\\$&'); }
