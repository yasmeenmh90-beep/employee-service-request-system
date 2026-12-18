// Browser smoke test across all roles. Needs a running, freshly seeded stack.
// Usage: BASE_URL=http://localhost:5173 node e2e/smoke.cjs   (requires the 'playwright' package)
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS_DIR ?? require('path').join(__dirname, '..', '..', 'docs', 'screenshots');
const BASE = process.env.BASE_URL ?? 'http://localhost:5173';
const log = (...a) => console.log('✔', ...a);
const errors = [];

async function login(page, email) {
  await page.goto(BASE + '/login');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', 'Password123');
  await page.click('button:has-text("Sign in")');
  await page.waitForSelector('h1:has-text("Dashboard")');
}

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') if (!/40[19]|422/.test(m.text())) errors.push('console: ' + m.text()); });

  // Login validation
  await page.goto(BASE + '/login');
  await page.screenshot({ path: `${SHOTS}/01-login.png` });
  await page.fill('input[type=email]', 'employee@example.com');
  await page.fill('input[type=password]', 'wrong');
  await page.click('button:has-text("Sign in")');
  await page.waitForSelector('text=Invalid email or password');
  log('wrong password shows error');

  // Employee: create request with validation
  await login(page, 'employee@example.com');
  await page.screenshot({ path: `${SHOTS}/02-employee-dashboard.png`, fullPage: true });
  await page.click('a:has-text("New request") >> nth=0');
  await page.click('button:has-text("Submit request")');
  await page.waitForSelector('text=Title must be at least 5 characters');
  log('client-side validation shown');
  await page.fill('input[placeholder^="Short summary"]', 'Docking station not detecting monitors');
  await page.fill('textarea', 'Since this morning my docking station does not detect either external monitor. Tried re-plugging.');
  await page.click('[data-priority=high]');
  await page.screenshot({ path: `${SHOTS}/03-new-request.png` });
  await page.click('button:has-text("Submit request")');
  await page.waitForSelector('text=created');
  const url = page.url();
  const ref = await page.locator('.mono.muted').first().textContent();
  log('created', ref, url);
  await page.click('button:has-text("Post reply")', { trial: true }).catch(() => {});
  await page.fill('textarea[aria-label=Comment]', 'It is urgent, I have a client demo at 3pm.');
  await page.click('button:has-text("Post reply")');
  await page.waitForSelector('text=Comment posted');
  log('employee commented; no internal-note option visible:', await page.locator('text=Internal note (staff only)').count() === 0);
  await page.click('button:has-text("Sign out")');

  // IT agent: pick up, internal note, resolve
  await login(page, 'it.agent@example.com');
  await page.screenshot({ path: `${SHOTS}/04-agent-dashboard.png`, fullPage: true });
  await page.goto(BASE + '/requests?unassigned=true');
  await page.waitForSelector('table');
  await page.screenshot({ path: `${SHOTS}/05-agent-queue.png` });
  await page.goto(url);
  await page.click('button:has-text("Start work")');
  await page.waitForSelector('text=Status changed to In progress');
  await page.fill('textarea[aria-label=Comment]', 'Firmware on dock model X is outdated; will update.');
  await page.check('text=Internal note (staff only)');
  await page.click('button:has-text("Add note")');
  await page.waitForSelector('text=Internal note added');
  await page.click('button:has-text("Mark resolved")');
  await page.fill('.note-form textarea', 'Updated dock firmware, both monitors detected.');
  await page.click('button:has-text("Confirm")');
  await page.waitForSelector('text=Status changed to Resolved');
  await page.screenshot({ path: `${SHOTS}/06-request-detail-agent.png`, fullPage: true });
  log('agent started, noted, resolved');
  await page.click('button:has-text("Sign out")');

  // Employee: internal note hidden, confirm & close
  await login(page, 'employee@example.com');
  await page.goto(url);
  await page.waitForSelector('text=Conversation');
  const leaked = await page.locator('text=Firmware on dock model X').count();
  log('internal note hidden from employee:', leaked === 0);
  if (leaked) errors.push('internal note leaked to employee');
  await page.click('button:has-text("Confirm & close")');
  await page.waitForSelector('text=Status changed to Closed');
  await page.screenshot({ path: `${SHOTS}/07-request-closed-employee.png`, fullPage: true });
  log('employee closed request');
  await page.click('button:has-text("Sign out")');

  // Manager: assign via dropdown + dashboard
  await login(page, 'it.manager@example.com');
  await page.screenshot({ path: `${SHOTS}/08-manager-dashboard.png`, fullPage: true });
  await page.goto(BASE + '/requests?unassigned=true&category=IT');
  await page.waitForSelector('tbody tr td.mono a');
  const first = page.locator('tbody tr td.mono a').first();
  {
    await first.click();
    await page.waitForSelector('select[aria-label=Assignee]');
    await page.selectOption('select[aria-label=Assignee]', { label: 'Jordan IT-Agent' });
    await page.waitForSelector('text=Assignee updated');
    log('manager assigned request');
  }

  // Stale-version conflict: second tab changes priority first
  const p2 = await ctx.newPage();
  await p2.goto(page.url());
  await p2.waitForSelector('select[aria-label=Priority]');
  const startP = await p2.inputValue('select[aria-label=Priority]');
  const p2Choice = ['critical', 'low'].find(x => x !== startP);
  await p2.selectOption('select[aria-label=Priority]', p2Choice);
  await p2.waitForSelector('text=Request updated');
  const curP = await page.inputValue('select[aria-label=Priority]');
  const [resp] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'PATCH' && r.url().includes('/api/v1/requests/')),
    page.selectOption('select[aria-label=Priority]', ['low', 'medium', 'high', 'critical'].find(x => x !== curP && x !== p2Choice)),
  ]);
  if (resp.status() !== 409) throw new Error('expected 409, got ' + resp.status());
  await page.waitForSelector('.alert-error:has-text("modified by someone else")');
  log('optimistic-lock conflict surfaced to user and reloaded');
  await p2.close();
  await page.click('button:has-text("Sign out")');

  // Admin: users, SLA, audit
  await login(page, 'admin@example.com');
  await page.screenshot({ path: `${SHOTS}/09-admin-dashboard.png`, fullPage: true });
  await page.goto(BASE + '/admin/users');
  await page.waitForSelector('text=Add user');
  await page.click('button:has-text("Create user")');
  await page.waitForSelector('text=Please fix the highlighted fields');
  log('admin user form validation');
  await page.screenshot({ path: `${SHOTS}/10-admin-users.png`, fullPage: true });
  await page.goto(BASE + '/sla');
  await page.waitForSelector('table');
  await page.screenshot({ path: `${SHOTS}/11-sla-policies.png`, fullPage: true });
  await page.goto(BASE + '/admin/audit');
  await page.waitForSelector('td.mono:has-text("auth.login")');
  await page.screenshot({ path: `${SHOTS}/12-audit-log.png` });
  log('audit log populated');

  // Command palette (Ctrl+K) navigates
  await page.keyboard.press('Control+K');
  await page.waitForSelector('.palette');
  await page.keyboard.type('users');
  await page.click('.palette-item:has(strong:text-is("Users"))');
  await page.waitForSelector('text=Add user');
  log('command palette navigates to Users');

  // Kanban board: move a card with the keyboard-friendly "Move to" menu
  await page.goto(BASE + '/requests?view=board');
  await page.waitForSelector('.col-open .board-card');
  await page.screenshot({ path: `${SHOTS}/14-board.png` });
  const bref = (await page.locator('.col-open .board-card .mono').first().textContent()).trim();
  await page.locator('.col-open .board-card select').first().selectOption('in_progress');
  await page.waitForSelector(`.toast:has-text("${bref} moved to In progress")`);
  await page.waitForSelector(`.col-in_progress .board-card:has-text("${bref}")`);
  log('board moved', bref, 'to In progress');

  // Dashboard tile is a link to the matching filtered list, shown as removable chips
  await page.goto(BASE + '/');
  await page.click('a.tile-link:has-text("Open backlog")');
  await page.waitForSelector('.chips .chip:has-text("On hold")');
  log('dashboard tile opened filtered list with', await page.locator('.chips .chip').count(), 'chips');

  // Saved view: save the current filters, change them, re-apply with one click
  await page.click('button:has-text("Save view")');
  await page.fill('input[aria-label="View name"]', 'Active backlog');
  await page.click('.save-view button:has-text("Save")');
  await page.waitForSelector('.view-pill.active:has-text("Active backlog")');
  await page.click('button[aria-label="Remove filter On hold"]');
  await page.waitForSelector('.view-pill:not(.active):has-text("Active backlog")');
  await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/v1/requests?') && r.ok()),
    page.click('.view-pill button:has-text("Active backlog")'),
  ]);
  await page.waitForSelector('.view-pill.active:has-text("Active backlog")');
  await page.waitForTimeout(200);
  log('saved view stored, filter chip removed, view re-applied');

  // CSV export of every matching request (not just the visible page)
  const total = Number((await page.locator('.page-head p.muted').textContent()).match(/\d+/)[0]);
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('button:has-text("Export CSV")')]);
  const csv = require('fs').readFileSync(await dl.path(), 'utf8').replace(/^\ufeff/, '');
  const lines = csv.trim().split('\r\n');
  if (!lines[0].startsWith('Reference,Title,Category') || lines.length - 1 !== total) throw new Error(`CSV mismatch: ${lines.length - 1} rows vs ${total}`);
  log('CSV export downloaded', dl.suggestedFilename(), 'with', total, 'rows');

  // Preview drawer: open from a row, act on the request, close with Esc
  await page.goto(BASE + '/requests?status=open');
  await page.locator('tbody tr td:nth-child(3)').first().click();
  await page.waitForSelector('.drawer h2');
  const dref = (await page.locator('.drawer-head .mono').textContent()).trim();
  if (!page.url().includes('preview=')) throw new Error('preview param missing');
  await page.screenshot({ path: `${SHOTS}/15-preview-drawer.png` });
  await page.click('.drawer-foot button:has-text("Put on hold")');
  await page.fill('.drawer-note textarea', 'Waiting for the vendor');
  await page.click('.drawer-note button:has-text("Confirm")');
  await page.waitForSelector(`.toast:has-text("${dref}: status changed to On hold")`);
  await page.keyboard.press('Escape');
  await page.waitForSelector('.drawer', { state: 'detached' });
  log('preview drawer opened', dref, ', put it on hold, closed with Esc');

  // Keyboard shortcuts: "?" opens help, "g d" jumps to the dashboard
  await page.locator('h1').click();
  await page.keyboard.press('Shift+Slash');
  await page.waitForSelector('.shortcut-help');
  await page.screenshot({ path: `${SHOTS}/16-shortcuts.png` });
  await page.keyboard.press('Escape');
  await page.waitForSelector('.shortcut-help', { state: 'detached' });
  await page.keyboard.press('g');
  await page.keyboard.press('d');
  await page.waitForSelector('h1:has-text("Dashboard")');
  log('shortcut help opened with ?, "g d" navigated to Dashboard');

  // RBAC in UI: employee cannot open admin pages
  await page.click('button:has-text("Sign out")');
  await login(page, 'employee@example.com');
  await page.goto(BASE + '/admin/users');
  await page.waitForSelector('h1:has-text("Dashboard")');
  log('employee redirected away from admin page; Users link hidden:', await page.locator('nav a:has-text("Users")').count() === 0);

  // Mobile layout sanity
  const m = await browser.newContext({ ...require('playwright').devices['iPhone 13'] });
  const mp = await m.newPage();
  await login(mp, 'it.agent@example.com');
  await mp.goto(url);
  await mp.waitForSelector('text=Activity');
  await mp.screenshot({ path: `${SHOTS}/13-mobile-detail.png` });

  await browser.close();
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'No page/console errors');
})().catch(e => { console.error('FAILED', e.message, errors); process.exit(1); });
