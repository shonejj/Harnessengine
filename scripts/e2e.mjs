// Click-through test: exercises every page and action in the dashboard and
// fails on console errors, failed API calls or missing results.
// Usage: node scripts/e2e.mjs [baseUrl]   (app running, Postgres seeded)
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const base = process.argv[2] ?? 'http://localhost:3000';
const MCP_URL = process.env.E2E_MCP_URL; // optional local MCP server for the connector test

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const problems = [];
page.on('console', (m) => m.type() === 'error' && !/favicon|DevTools|ERR_ABORTED|Failed to load resource/.test(m.text()) && problems.push(`console: ${m.text()}`));
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('response', (r) => r.status() >= 400 && problems.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`));
page.on('dialog', (d) => d.accept());

let step = 0;
async function check(name, fn) {
  step++;
  try {
    await fn();
    console.log(`✓ ${step}. ${name}`);
  } catch (e) {
    problems.push(`${name}: ${e.message.split('\n')[0]}`);
    console.log(`✗ ${step}. ${name} – ${e.message.split('\n')[0]}`);
  }
}
const see = (text, timeout = 15000) => page.getByText(text, { exact: false }).first().waitFor({ timeout });
const panel = () => page.locator('[role="tabpanel"][data-state="active"]');
const seeIn = (text, timeout = 15000) => panel().getByText(text, { exact: false }).first().waitFor({ timeout });

// ---------------------------------------------------------------- projects
await check('Projects page loads with stats', async () => {
  await page.goto(base);
  await see('Active environments');
});
await check('New project button opens the form', async () => {
  await page.getByRole('link', { name: 'New project' }).first().click();
  await see('Choose a starting point');
});
let projectUrl;
await check('Create a Python project from a template (demo agent, This machine)', async () => {
  await page.fill('#task', 'Add a /version endpoint');
  await page.fill('#name', `E2E python ${Date.now() % 10000}`);
  await page.getByRole('button', { name: /Python \+ FastAPI/ }).click();
  await page.getByRole('button', { name: /Demo \(offline\)/ }).click();
  await page.getByRole('button', { name: /This machine/ }).click();
  await page.getByRole('button', { name: 'Create project & start' }).click();
  await page.waitForURL(/\/projects\/[0-9a-f-]{36}/, { timeout: 20000 });
  projectUrl = page.url();
  await see('Done', 240000);
  await see('Checking the Python toolchain');
});
await check('Follow-up message runs a second task', async () => {
  await page.getByPlaceholder(/Ask for a change/).fill('Also add a README');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.waitForFunction(() => document.querySelectorAll('[class*="is-user"]').length >= 2 || document.body.innerText.split('Also add a README').length > 1, null, { timeout: 15000 });
  await page.waitForFunction(() => (document.body.innerText.match(/\bDone\b/g) ?? []).length >= 2, null, { timeout: 120000 });
});

// ---------------------------------------------------------------- files
await check('Files tab shows the working tree with git badges', async () => {
  await page.getByRole('tab', { name: 'Files' }).click();
  await seeIn('requirements.txt');
  await seeIn('git working tree');
  await seeIn('PLAN.md');
});
await check('Open a file preview', async () => {
  await panel().getByText('requirements.txt').first().click();
  await seeIn('fastapi');
});
await check('Filter files', async () => {
  await page.getByPlaceholder('Filter files').fill('main.py');
  await seeIn('main.py');
  await page.getByPlaceholder('Filter files').fill('');
});
await check('Upload a file', async () => {
  writeFileSync('/tmp/e2e-upload.txt', 'hello from e2e\n');
  await page.locator('input[type=file]').setInputFiles('/tmp/e2e-upload.txt');
  await seeIn('e2e-upload.txt');
});
await check('Download link serves the file', async () => {
  await panel().getByText('e2e-upload.txt').first().click();
  await panel().locator('span.font-mono', { hasText: 'e2e-upload.txt' }).first().waitFor();
  const href = await page.getByRole('link', { name: 'Download' }).getAttribute('href');
  const res = await page.request.get(base + href);
  if ((await res.text()) !== 'hello from e2e\n') throw new Error('download content mismatch');
});
await check('Delete a file', async () => {
  await panel().locator('button.text-destructive').first().click();
  await page.waitForFunction(() => !document.body.innerText.includes('e2e-upload.txt'), null, { timeout: 10000 });
});

// ---------------------------------------------------------------- environment
await check('Environment tab: save a snapshot', async () => {
  await page.getByRole('tab', { name: 'Environment' }).click();
  await page.getByRole('button', { name: 'Save snapshot' }).click();
  await see('1 snapshot');
});
await check('Environment tab: restore the snapshot', async () => {
  const select = page.locator('select', { hasText: 'Restore snapshot' });
  const value = await select.locator('option').nth(1).getAttribute('value');
  await select.selectOption(value);
  await page.reload();
  await page.getByRole('tab', { name: 'Environment' }).click();
  await panel().locator('li', { hasText: /restore/i }).first().waitFor();
});

// ---------------------------------------------------------------- project settings
await check('Project settings: save instructions', async () => {
  await page.getByRole('tab', { name: 'Settings' }).click();
  await page.getByPlaceholder(/Use pnpm/).fill('Keep functions small.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await see('Saved');
});

// ---------------------------------------------------------------- environments
await check('Environments: monitoring lists environments', async () => {
  await page.goto(`${base}/environments`);
  await see('Snapshots');
});
await check('Environments: save a provider configuration', async () => {
  await page.goto(`${base}/environments?tab=providers`);
  const card = page.locator('div.rounded-xl', { hasText: 'Container per project' }).first();
  await card.getByLabel(/CPU limit/).fill('');
  await card.getByRole('button', { name: 'Save connection' }).click();
  await card.getByText('Saved').waitFor();
});
await check('Environments: activity log', async () => {
  await page.goto(`${base}/environments?tab=activity`);
  await see('snapshot');
});

// ---------------------------------------------------------------- servers
await check('Servers: generate an install command', async () => {
  await page.goto(`${base}/servers`);
  await page.fill('#srv', 'e2e-box');
  await page.getByRole('button', { name: 'Generate install command' }).click();
  await see('install.sh');
  const cmd = await page.locator('span.break-all').innerText();
  const res = await page.request.get(cmd.match(/https?:\/\/\S+\/install\.sh/)[0]);
  if (!(await res.text()).includes('Harnessengine server agent installer')) throw new Error('install.sh not served');
});

// ---------------------------------------------------------------- connectors
if (MCP_URL) {
  await check('Connectors: connect a custom MCP server and list its tools', async () => {
    await page.goto(`${base}/connectors`);
    await page.getByRole('button', { name: /Custom MCP server \(URL\)/ }).click();
    await page.getByLabel('Server URL').fill(MCP_URL);
    await page.getByLabel(/Bearer token/).fill('acme-internal-token');
    await page.getByRole('button', { name: 'Connect' }).click();
    await page.reload();
    await see('tools available');
  });
  await check('Connectors: disable, re-test and remove', async () => {
    const row = page.locator('div.border-b', { hasText: 'tools available' }).last();
    await row.getByRole('switch').click();
    await row.getByRole('button', { name: 'Test' }).click();
    await page.waitForTimeout(800);
    await row.locator('button.text-muted-foreground').last().click();
    await page.waitForTimeout(800);
  });
}

// ---------------------------------------------------------------- skills
await check('Skills: search and quick filters', async () => {
  await page.goto(`${base}/skills`);
  await page.getByRole('button', { name: 'debugging' }).click();
  await see('systematic-debugging');
});
await check('Skills: add a skill to the library', async () => {
  await page.getByRole('button', { name: /In library|Add to library/ }).first().click();
  await page.waitForTimeout(1500);
});

// ---------------------------------------------------------------- settings
await check('Settings: add, test, edit and delete a model provider', async () => {
  await page.goto(`${base}/settings`);
  await page.getByRole('button', { name: /Custom \(OpenAI-compatible\)/ }).click();
  await page.getByLabel('Display name').fill('E2E gateway');
  await page.getByLabel('Base URL').fill('http://127.0.0.1:9/v1');
  await page.getByLabel(/Models/).fill('test-model');
  await page.getByRole('button', { name: 'Save provider' }).click();
  await see('E2E gateway');
  const row = page.locator('div.rounded-xl', { hasText: 'E2E gateway' }).first();
  await row.getByRole('button', { name: 'Test' }).click();
  await row.getByText(/Could not reach/).waitFor({ timeout: 15000 });
  await row.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Save provider' }).click();
  await row.locator('button.text-muted-foreground').last().click();
  await page.waitForFunction(() => !document.body.innerText.includes('E2E gateway'), null, { timeout: 10000 });
});
await check('Settings: save an agent account token', async () => {
  await page.goto(`${base}/settings?tab=agents`);
  const card = page.locator('div.rounded-xl', { hasText: 'GitHub Copilot' }).first();
  await card.locator('input').first().fill('ghp_e2e_dummy_token');
  await card.getByRole('button', { name: 'Save credentials' }).click();
  await card.getByText(/Saved/).first().waitFor();
  // Remove the dummy token again so the agent does not look connected.
  await page.request.post(`${base}/api/settings`, { data: { action: 'agent.save', harnessId: 'github-copilot', values: { COPILOT_GITHUB_TOKEN: null } } });
});
await check('Settings: general', async () => {
  await page.goto(`${base}/settings?tab=general`);
  await page.getByRole('button', { name: 'Save' }).click();
  await see('Saved');
});
await check('Agents page lists every agent', async () => {
  await page.goto(`${base}/agents`);
  for (const n of ['Claude Code', 'Codex CLI', 'GitHub Copilot CLI', 'OpenCode', 'Pi']) await see(n);
});

await browser.close();
console.log(problems.length ? `\n${problems.length} problem(s):\n- ${problems.join('\n- ')}` : '\nAll checks passed.');
process.exit(problems.length ? 1 : 0);
