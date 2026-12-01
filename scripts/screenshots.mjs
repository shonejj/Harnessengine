// Drives the running app end to end and captures screenshots into docs/screenshots.
// Usage: node scripts/screenshots.mjs [baseUrl]
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright');

const base = process.argv[2] ?? 'http://localhost:3000';
const out = new URL('../docs/screenshots/', import.meta.url).pathname;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });

// 1. Create a project through the UI.
await page.goto(base);
await page.fill('input[placeholder="acme-landing"]', 'waitlist-landing');
await page.fill('textarea', 'Build a landing page UI for a minimal todo app with a waitlist form');
await page.waitForSelector('text=apply skill-finder picks');
await page.screenshot({ path: out + '01-new-project.png' });
await page.click('text=apply skill-finder picks');
await page.click('button:has-text("Create & run")');

// 2. Watch the run stream in the project workspace.
await page.waitForURL(/\/projects\//);
await page.waitForSelector('text=completed', { timeout: 60_000 });
await page.waitForTimeout(800);
const file = page.locator('aside button', { hasText: 'index.html' }).first();
if (await file.count()) await file.click();
await page.waitForTimeout(500);
await page.screenshot({ path: out + '02-project-session.png' });

// 3. Follow-up turn in the same sandbox.
await page.fill('textarea', 'Add a short README for the project');
await page.click('button:has-text("Send")');
await page.waitForFunction(() => document.querySelectorAll('.rounded-br-sm').length >= 2);
await page.waitForFunction(() => [...document.querySelectorAll('span')].filter((s) => s.textContent?.trim() === 'completed').length >= 2, null, { timeout: 60_000 });
await page.waitForTimeout(500);

// 4. Dashboard, skill finder, registry.
await page.goto(base);
await page.screenshot({ path: out + '03-dashboard.png' });
await page.goto(base + '/skills');
await page.fill('input[placeholder^="Search skills"]', 'design');
await page.waitForTimeout(2500);
await page.screenshot({ path: out + '04-skill-finder.png' });
await page.goto(base + '/registry');
await page.screenshot({ path: out + '05-registry.png', fullPage: true });

await browser.close();
console.log('saved to', out);
