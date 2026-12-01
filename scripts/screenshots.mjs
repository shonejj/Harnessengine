// Captures screenshots of every page into docs/screenshots.
// Usage: node scripts/screenshots.mjs [baseUrl]   (app must be running with some data)
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const base = process.argv[2] ?? 'http://localhost:3000';
const out = new URL('../docs/screenshots/', import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const shot = async (name, opts = {}) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: out + name, ...opts });
  console.log('saved', name);
};

const projects = await (await fetch(`${base}/api/projects`)).json();
const byName = (n) => projects.find((p) => p.name === n);

await page.goto(base);
await shot('01-projects.png');

await page.goto(`${base}/projects/new`);
await page.fill('#task', 'Add an endpoint that exports invoices as CSV, with tests');
await page.fill('#name', 'Invoice exports');
await page.getByRole('button', { name: /\.NET Web API/ }).click();
await page.locator('select').first().selectOption('9.0');
await page.waitForTimeout(1200);
await shot('02-new-project.png', { fullPage: true });

const dotnet = byName('Orders API (.NET)');
if (dotnet) {
  await page.goto(`${base}/projects/${dotnet.id}`);
  await page.waitForSelector('text=Checking the .NET toolchain');
  await page.locator('button:has-text("Creating the .NET Web API starter")').first().click();
  await page.evaluate(() => {
    const log = document.querySelector('[role="log"]');
    const scroller = [log, ...(log?.querySelectorAll('div') ?? [])].find((el) => el && el.scrollHeight > el.clientHeight + 10);
    scroller?.scrollTo({ top: 0 });
  });
  await shot('03-conversation.png');
  await page.goto(`${base}/projects/${dotnet.id}?tab=files`);
  await page.waitForSelector('text=Program.cs');
  await page.locator('[role="tabpanel"][data-state="active"]').getByText('Program.cs').first().click();
  await page.waitForSelector('text=WebApplication');
  await shot('04-files.png');
  await page.goto(`${base}/projects/${dotnet.id}?tab=environment`);
  await shot('05-project-environment.png');
}

await page.goto(`${base}/environments`);
await shot('06-environments.png', { fullPage: true });
await page.goto(`${base}/environments?tab=providers`);
await shot('07-environment-providers.png', { fullPage: true });

await page.goto(`${base}/servers`);
await page.fill('#srv', 'prod-worker-2');
await page.click('button:has-text("Generate install command")');
await page.waitForSelector('text=Run this on your server');
await shot('08-servers.png', { fullPage: true });

await page.goto(`${base}/connectors`);
await shot('09-connectors.png', { fullPage: true });

await page.goto(`${base}/settings`);
await shot('10-settings-models.png', { fullPage: true });
await page.goto(`${base}/settings?tab=agents`);
await shot('11-settings-agents.png', { fullPage: true });

await page.goto(`${base}/skills`);
await page.waitForSelector('text=Your library');
await shot('12-skills.png');

await page.goto(`${base}/agents`);
await shot('13-agents.png', { fullPage: true });

await browser.close();
