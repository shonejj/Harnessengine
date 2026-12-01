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
await page.fill('#task', 'Build a landing page UI for our invoicing product with pricing and a waitlist form');
await page.fill('#name', 'Invoicing launch page');
await page.waitForTimeout(1200);
await shot('02-new-project.png', { fullPage: true });

const git = byName('Acme pricing page');
if (git) {
  await page.goto(`${base}/projects/${git.id}`);
  await page.waitForSelector('text=Loaded');
  await page.locator('button:has-text("Ran a command")').first().click();
  await shot('03-conversation.png');
  await page.goto(`${base}/projects/${git.id}?tab=files`);
  await page.waitForSelector('text=Pricing.tsx');
  await page.locator('text=Pricing.tsx').first().click();
  await page.waitForSelector('text=formatPrice');
  await shot('04-files.png');
}

const srv = byName('Billing portal refresh');
if (srv) {
  await page.goto(`${base}/projects/${srv.id}?tab=environment`);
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
