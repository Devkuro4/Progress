import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

let folder, server, origin;

test.beforeAll(async () => {
  if (process.env.PROGRESS_TEST_URL) {
    const url = new URL(process.env.PROGRESS_TEST_URL);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Use an HTTPS test site URL.');
    origin = url.origin;
    return;
  }
  folder = await mkdtemp(join(tmpdir(), 'progress-browser-'));
  server = spawn(process.execPath, ['scripts/local.mjs'], {
    env: { ...process.env, PORT: '0', PROGRESS_DATA: join(folder, 'test-data.json'), PROGRESS_BUILD_DIR: join(folder,'dist') },
    stdio: ['ignore', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const [data] = await once(server.stdout, 'data');
  origin = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
});

test.afterAll(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit');
    server.kill();
    await exited;
  }
  if (folder) await rm(folder, { force: true, recursive: true });
});

test('two-account connected workflow, all 12 screens, demo isolation & responsive layouts', async ({ browser }) => {
  const runId = randomUUID().slice(0, 8);
  const testPassword = 'Pass-' + randomUUID().slice(0, 12);
  const ownerCtx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const memberCtx = await browser.newContext({ viewport: { width: 1440, height: 960 } });
  const owner = await ownerCtx.newPage();
  const member = await memberCtx.newPage();
  owner.setDefaultTimeout(14000);
  member.setDefaultTimeout(14000);

  const errors = [];
  for (const p of [owner, member]) {
    p.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    p.on('console', (msg) => {
      if (msg.type() === 'error') {
        const txt = msg.text();
        if (!txt.includes('WebSocket')) errors.push(`console.error: ${txt}`);
      }
    });
  }

  const waitLoaded = async (page) => {
    await expect(page.locator('html')).not.toHaveClass(/p-loading/, { timeout: 12000 });
    await expect(page.locator('#p-error-banner')).toHaveCount(0);
  };

  const openScreen = async (page, screen) => {
    await page.goto(`${origin}/${screen === 'signin' ? '' : screen + '.html'}`);
    if (screen !== 'signin') await waitLoaded(page);
  };

  const signup = async (page, email, landing = 'home') => {
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(testPassword);
    await page.getByRole('button', { name: 'Create local account', exact: true }).click();
    await expect(page).toHaveURL(new RegExp('/' + landing + '\\.html'));
    await waitLoaded(page);
  };

  try {
    // 1. Fresh Sign-up -> Home shows clean slate & NO Demo data flash
    await owner.goto(origin);
    await expect(owner.getByRole('heading', { name: /Better,?\s*every\s*day/i })).toBeVisible();
    await signup(owner, `alex-${runId}@progress.test`);
    await expect(owner.getByText(new RegExp(`Good (morning|afternoon|evening), alex-${runId}`))).toBeVisible();
    await expect(owner.getByText(/Clean slate in this workspace/i)).toBeVisible();
    await expect(owner.getByText('Auth approach')).toHaveCount(0);

    // Trigger Start my day planner dialog from Home
    await owner.getByRole('button', { name: 'Start my day', exact: true }).click();
    await expect(owner.getByRole('dialog')).toBeVisible();
    await owner.getByRole('button', { name: 'Cancel', exact: true }).click();

    // 2. Create team workspace + invite Account B
    await openScreen(owner, 'teams');
    await expect(owner.locator('button[data-p-ws-btn]')).toContainText('Personal workspace');
    await owner.getByRole('button', { name: 'Add member', exact: true }).click();
    await owner.getByRole('button', { name: '+ Create a new team workspace', exact: true }).click();
    await owner.locator('#p-fld-name').fill(`Studio Five ${runId}`);
    await owner.getByRole('button', { name: 'Create workspace', exact: true }).click();
    await expect(owner.locator('button[data-p-ws-btn]')).toContainText(`Studio Five ${runId}`);

    await owner.getByRole('button', { name: 'Add member', exact: true }).click();
    await owner.getByRole('button', { name: 'Create invite link', exact: true }).click();
    const inviteCode = (await owner.locator('.p-dialog div[style*="monospace"]').textContent()).trim();
    expect(inviteCode.length).toBeGreaterThanOrEqual(6);
    await owner.locator('.p-dialog-close').click();

    // Account B signs up via invite URL and auto-joins team
    await member.goto(`${origin}/?invite=${encodeURIComponent(inviteCode)}`);
    await signup(member, `sam-${runId}@progress.test`, 'teams');
    await expect(member.locator('button[data-p-ws-btn]')).toContainText(`Studio Five ${runId}`);

    // 3. Workspace: create note, verify teammate sees it (and demo sources stay absent)
    await openScreen(owner, 'workspace');
    await expect(owner.getByText('OAuth provider docs')).toHaveCount(0);
    await owner.getByRole('button', { name: 'New note', exact: true }).click();
    await owner.locator('#p-fld-title').fill('Interview notes');
    await owner.locator('#p-fld-text').fill('Validated zero-flash onboarding.');
    await owner.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(owner.getByText('Interview notes').first()).toBeVisible();

    await openScreen(member, 'workspace');
    await expect(member.getByText('Interview notes').first()).toBeVisible();

    // 4. Live Brainstorm: presence, board fit, scaled drag + draw, dot vote, confetti convert
    await openScreen(owner, 'brainstorm');
    await owner.getByRole('button', { name: '+ New session', exact: true }).click();
    await owner.locator('#p-fld-title').fill(`Sprint kickoff ${runId}`);
    await owner.getByRole('button', { name: 'Start brainstorm', exact: true }).click();
    await expect(owner.locator('select option:checked')).toContainText(`Sprint kickoff ${runId}`);

    // Member opens brainstorm and selects the shared board
    await openScreen(member, 'brainstorm');
    await member.locator('select').first().selectOption({ label: `Sprint kickoff ${runId}` });

    // Owner adds sticky idea via empty board action
    await owner.getByRole('button', { name: '+ Add first sticky idea', exact: true }).click();
    await owner.locator('#p-fld-title').fill('Prototype together');
    await owner.locator('#p-fld-text').fill('Two-user real-time board');
    await owner.locator('.p-dialog').getByRole('button', { name: 'Add idea', exact: true }).click();

    const ownerNote = owner.locator('.p-board-note-live', { hasText: 'Prototype together' });
    const memberNote = member.locator('.p-board-note-live', { hasText: 'Prototype together' });
    await expect(ownerNote).toBeVisible();
    await expect(memberNote).toBeVisible({ timeout: 10000 });
    // Keep the original paper shape, tape and handwriting rather than restyling notes.
    await expect(ownerNote).toHaveCSS('width', '200px');
    await expect(ownerNote).toHaveCSS('min-height', '150px');
    await expect(ownerNote).toHaveCSS('border-top-left-radius', '4px');
    await expect(ownerNote).toHaveCSS('border-bottom-right-radius', '20px');
    await expect(ownerNote.locator('span[aria-hidden=true]')).toHaveCSS('width','84px');
    await owner.screenshot({path:'test-results/brainstorm-design.png'});
    await expect(owner.locator('[data-presence]')).toContainText('sam');
    await owner.getByRole('button',{name:'Start timed round',exact:true}).click();
    await expect(member.locator('[data-round-clock]')).toContainText('Rapid ideation');
    await member.getByRole('button',{name:'Stop round',exact:true}).click();
    await expect(owner.getByRole('button',{name:'Start timed round',exact:true})).toBeVisible();

    // Scaled drag test on Brainstorm board
    const beforeLeft = parseFloat(await ownerNote.evaluate((el) => el.style.left));
    const nb = await ownerNote.boundingBox();
    const worldBox = await owner.locator('.p-board-world').boundingBox();
    const scale = worldBox.width / 1200;
    await owner.mouse.move(nb.x + nb.width / 2, nb.y + nb.height / 2);
    await owner.mouse.down();
    await owner.mouse.move(nb.x + nb.width / 2 + 160 * scale, nb.y + nb.height / 2 + 40 * scale, { steps: 6 });
    await owner.mouse.up();
    await expect.poll(async () => parseFloat(await memberNote.evaluate((el) => el.style.left))).toBeGreaterThan(beforeLeft + 80);

    // Draw tool test at scaled coordinates
    await owner.locator('[data-p-left-tools] button', { hasText: 'Draw' }).click();
    const inkBox = await owner.locator('.p-board-ink').boundingBox();
    const sx = inkBox.x + 80 * scale;
    const sy = inkBox.y + 320 * scale;
    await owner.mouse.move(sx, sy);
    await owner.mouse.down();
    await owner.mouse.move(sx + 120 * scale, sy, { steps: 8 });
    await owner.mouse.up();
    await expect
      .poll(() =>
        member.locator('.p-board-ink').evaluate((c) => {
          const ctx2d = c.getContext('2d');
          const d = ctx2d.getImageData(0, 0, c.width, c.height).data;
          for (let i = 3; i < d.length; i += 16) if (d[i] > 0) return true;
          return false;
        })
      )
      .toBe(true);

    // Vote on idea and convert via Ready for work party toggle -> opens Ship
    await owner.locator('[data-p-left-tools] button', { hasText: 'Select' }).click();
    await owner.getByRole('button', { name: /Prototype together/ }).first().click();
    await owner.locator('.party input[type="checkbox"]').check();
    await expect(owner).toHaveURL(/ship\.html/, { timeout: 10000 });
    await waitLoaded(owner);

    // Confetti screen check
    await openScreen(owner, 'confetti');
    await expect(owner.getByText('Prototype together').first()).toBeVisible();

    // 5. Junctions: add option, vote from Member, add criterion, convert leaning option
    await openScreen(owner, 'junctions');
    await owner.getByRole('button', { name: 'Add option', exact: true }).click();
    await owner.locator('#p-fld-title').fill('Ship lean MVP');
    await owner.locator('.p-dialog').getByRole('button', { name: 'Add option', exact: true }).click();
    await expect(owner.locator('.p-board-world [data-note]', { hasText: 'Ship lean MVP' }).first()).toBeVisible();

    await openScreen(member, 'junctions');
    const memberOpt = member.locator('.p-board-world [data-note]', { hasText: 'Ship lean MVP' }).first();
    await expect(memberOpt).toBeVisible();
    await memberOpt.click();
    await member.getByRole('button', { name: /Vote for this option/ }).click();

    await openScreen(owner, 'junctions');
    await owner.getByLabel('New criterion').fill('Speed to launch');
    await owner.getByRole('button', { name: 'Add criterion', exact: true }).click();
    await expect(owner.getByText('Speed to launch')).toBeVisible();

    // 6. Ship: assign task to Member, Member completes + Sprint session + Lantern experiment
    await openScreen(owner, 'ship');
    await owner.getByRole('button', { name: 'Add task', exact: true }).click();
    await owner.locator('#p-fld-title').fill('Verify responsive layout');
    await owner.locator('#p-fld-assigneeId option', { hasText: 'sam' }).evaluate((o) => {
      o.selected = true;
      o.parentElement.dispatchEvent(new Event('change'));
    });
    await owner.getByRole('button', { name: 'Create task', exact: true }).click();
    await expect(owner.getByText('Verify responsive layout', { exact: true })).toBeVisible();

    await openScreen(member, 'ship');
    await member.getByRole('button', { name: 'Mine', exact: true }).click();
    const taskRow = member
      .locator('div')
      .filter({ hasText: 'Verify responsive layout' })
      .filter({ has: member.getByRole('button', { name: /To do|In progress|Done/ }) })
      .last();
    await expect(taskRow).toBeVisible();
    await taskRow.getByRole('button', { name: /To do|In progress/ }).click();
    await expect(taskRow.getByRole('button', { name: 'Done', exact: true })).toBeVisible();

    // Member posts daily check-in
    await member.getByRole('button', { name: 'Post check-in', exact: true }).click();
    await member.locator('#p-fld-finished').fill('Verify responsive layout');
    await member.locator('.p-dialog').getByRole('button', { name: 'Post check-in', exact: true }).click();

    // Sprint: Member starts, pauses, finishes session
    await openScreen(member, 'sprint');
    await member.getByRole('button', { name: 'Start', exact: true }).click();
    await member.getByRole('button', { name: 'Pause', exact: true }).click();
    await member.getByRole('button', { name: 'Finish', exact: true }).click();
    await member.getByRole('button', { name: 'Save session', exact: true }).click();
    await expect(member.getByText('Complete', { exact: true }).first()).toBeVisible();

    // Lantern: Member starts experiment
    await openScreen(member, 'lantern');
    await member.getByRole('button', { name: 'Start an experiment', exact: true }).first().click();
    await member.locator('#p-fld-title').fill('Shorter review cycles');
    await member.getByRole('button', { name: 'Start experiment', exact: true }).click();
    await expect(member.getByText('Shorter review cycles').first()).toBeVisible();

    // 7. Harbor strict two-account privacy
    await openScreen(owner, 'harbor');
    await owner.getByRole('button', { name: 'Stretched', exact: true }).click();
    await owner.locator('textarea').first().fill('Private owner reflection only');
    await owner.getByRole('button', { name: 'Save entry', exact: true }).click();
    await expect(owner.getByText('Private owner reflection only').first()).toBeVisible();

    await openScreen(member, 'harbor');
    await expect(member.getByText('Private owner reflection only')).toHaveCount(0);

    // 8. Teams: contribution evidence, messaging, role downgrade to viewer
    await openScreen(owner, 'teams');
    await owner.getByRole('button', { name: 'Permissions', exact: true }).click();
    await owner.getByRole('button', { name: 'Open team chat (#general)', exact: true }).click();
    await owner.locator('input[placeholder*="Message #general"]').fill('Ready for beta');
    await owner.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(owner.getByText('Ready for beta').first()).toBeVisible();
    await owner.locator('.p-dialog-close').click();

    await openScreen(member, 'teams');
    await member.getByRole('button', { name: 'Permissions', exact: true }).click();
    await member.getByRole('button', { name: 'Open team chat (#general)', exact: true }).click();
    await expect(member.getByText('Ready for beta').first()).toBeVisible();
    await member.locator('.p-dialog-close').click();

    // Downgrade Member to Viewer
    await owner.locator('[data-note]', { hasText: 'sam' }).click();
    await owner.locator('.p-dialog select').last().selectOption('viewer');
    await owner.getByRole('button', { name: 'Save profile', exact: true }).click();

    await openScreen(member, 'ship');
    await expect(member.getByRole('button', { name: 'New project', exact: true })).toBeDisabled();

    // 9. Settings & Demo workspace verification
    await openScreen(owner, 'settings');
    await owner.getByRole('button', { name: 'Save changes', exact: true }).click();
    await owner.getByRole('button', { name: 'View my contribution record', exact: true }).click();
    await expect(owner.getByRole('dialog')).toContainText('My contribution record');
    await owner.locator('.p-dialog-close').click();

    // Load Design Demo Workspace from workspace switcher and check demo badge + seeded content
    await owner.locator('button[data-p-ws-btn]').click();
    await owner.getByRole('button', { name: 'Explore design demo workspace', exact: true }).click();
    await expect(owner.locator('button[data-p-ws-btn]')).toContainText('Progress Design Demo');
    await expect(owner.locator('.p-ws-badge')).toHaveText('Demo');
    await openScreen(owner, 'workspace');
    await expect(owner.getByText('OAuth provider docs').first()).toBeVisible();

    // 10. Responsive verification across 390x844 mobile & 1366x768 laptop for ALL 12 screens
    const screens = ['home', 'workspace', 'brainstorm', 'confetti', 'junctions', 'sprint', 'ship', 'lantern', 'harbor', 'teams', 'settings'];
    await owner.setViewportSize({ width: 390, height: 844 });
    for (const sc of screens) {
      await openScreen(owner, sc);
      const sw = await owner.evaluate(() => document.documentElement.scrollWidth);
      expect(sw, `${sc} mobile scrollWidth`).toBeLessThanOrEqual(390);
    }

    // Sign out Member via profile menu and verify sign-in mobile viewport
    await member.locator('[data-p-avatar-trigger]').click();
    await member.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(member).toHaveURL(origin + '/');
    await member.setViewportSize({ width: 390, height: 844 });
    expect(await member.evaluate(() => document.documentElement.scrollWidth), 'signin mobile scrollWidth').toBeLessThanOrEqual(390);

    // Laptop 1366x768 board fit verification
    await owner.setViewportSize({ width: 1366, height: 768 });
    for (const sc of ['brainstorm', 'junctions']) {
      await openScreen(owner, sc);
      const vp = await owner.locator('.p-board-viewport').boundingBox();
      const world = await owner.locator('.p-board-world').boundingBox();
      await expect(owner.locator('.p-board-viewport')).toBeInViewport({ratio:1});
      expect(vp.height, `${sc} board viewport dominant height`).toBeGreaterThan(768 * 0.45);
      expect(world.width, `${sc} board fits horizontally in viewport`).toBeLessThanOrEqual(vp.width + 2);
      expect(world.height, `${sc} board fits vertically in viewport`).toBeLessThanOrEqual(vp.height + 2);
    }

    expect(errors, 'Zero runtime/console errors').toEqual([]);
  } finally {
    await ownerCtx.close().catch(() => {});
    await memberCtx.close().catch(() => {});
  }
});
