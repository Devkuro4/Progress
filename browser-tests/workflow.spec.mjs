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
  folder = await mkdtemp(join(tmpdir(),'progress-browser-'));
  server = spawn(process.execPath,['scripts/local.mjs'],{
    env:{...process.env,PORT:'0',PROGRESS_DATA:join(folder,'test-data.json')},
    stdio:['ignore','pipe','inherit'],windowsHide:true
  });
  const [data] = await once(server.stdout,'data');
  origin = data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
});
test.afterAll(async () => {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server,'exit');
    server.kill();
    await exited;
  }
  if (folder) await rm(folder,{force:true,recursive:true});
});

test('two teammates brainstorm, decide, deliver and review in the original screens', async ({ browser }) => {
  const runId = randomUUID().slice(0,8);
  const testPassword = randomUUID();
  const ownerContext = await browser.newContext();
  const memberContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  const member = await memberContext.newPage();
  owner.setDefaultTimeout(12000);member.setDefaultTimeout(12000);
  const errors = [];
  for (const page of [owner,member]) page.on('pageerror',error => errors.push(error.message));
  const app = page => page.locator('#progress-panel');
  const open = async (page, name) => {
    await page.goto(origin + '/' + name + '.html');
    await expect(page.locator('select[name=space]')).toBeVisible();
  };
  const signup = async (page,email,landing = 'home') => {
    await page.locator('#email').fill(email);
    await page.locator('#password').fill(testPassword);
    await page.getByRole('button',{name:'Create local account',exact:true}).click();
    await expect(page).toHaveURL(new RegExp('/' + landing + '\\.html'));
    await expect(page.locator('select[name=space]')).toBeVisible();
  };
  const submit = async (page, titleLabel, title, button) => {
    await app(page).getByRole('textbox',{name:titleLabel,exact:true}).fill(title);
    await app(page).getByRole('button',{ name:button,exact:true }).click();
  };

  try {
    await owner.goto(origin);
    await signup(owner,'alex@progress-test-' + runId + '.test');
    await expect(owner.getByText('Welcome, alex')).toBeVisible();
    await app(owner).getByRole('button',{name:'Get workspace briefing'}).click();
    await expect(owner.locator('[data-progress-status]')).toContainText(process.env.PROGRESS_TEST_AI === '1' ? 'AI Gateway' : 'Workspace activity');
    await open(owner,'teams');
    await submit(owner,'Team name','Studio Five ' + runId,'Create team');
    await expect(owner.locator('select[name=space] option:checked')).toHaveText('Studio Five ' + runId);
    await app(owner).getByRole('button',{name:'Create invite'}).click();
    const link = await app(owner).getByRole('link',{name:'Open team invite link'}).getAttribute('href');
    await member.goto(origin + link);
    await signup(member,'sam@progress-test-' + runId + '.test','teams');
    await app(member).getByRole('button',{name:'Join team',exact:true}).click();
    await expect(member.locator('select[name=space] option:checked')).toHaveText('Studio Five ' + runId);

    await open(owner,'workspace');
    await owner.getByRole('button',{name:'New note',exact:true}).click();
    await expect(app(owner).getByRole('textbox',{name:'Note',exact:true})).toBeFocused();
    await submit(owner,'Note','Interview notes','Add note');
    await expect(app(owner).getByRole('strong').filter({hasText:'Interview notes'})).toBeVisible();
    await owner.getByRole('button',{name:'Start live brainstorm',exact:true}).click();
    await expect(owner).toHaveURL(/brainstorm\.html/);
    await submit(owner,'Brainstorm title','Demo planning','Start brainstorm');
    await expect(owner.locator('select[name=board] option:checked')).toHaveText('Demo planning');
    await open(member,'brainstorm');
    await member.getByLabel('Brainstorm session').selectOption({label:'Demo planning'});
    await expect(owner.locator('[data-presence]')).toHaveText('With you: sam');
    await expect(member.locator('[data-presence]')).toHaveText('With you: alex');
    await app(owner).getByRole('button',{name:'Start timed round',exact:true}).click();
    await expect(member.locator('[data-round-clock]')).toContainText('Rapid ideation');
    await app(member).getByRole('button',{name:'Stop round',exact:true}).click();
    await expect(owner.locator('[data-round-clock]')).toHaveCount(0);
    await app(owner).getByRole('button',{name:'Cluster & connect (AI)',exact:true}).click();
    await expect(owner.locator('[data-progress-status]')).toContainText('AI is not configured in local mode');
    await submit(owner,'Idea','Build a prototype','Add idea');
    const node = page => app(page).getByRole('button',{name:'Build a prototype',exact:true});
    await expect(node(member)).toBeVisible();

    await node(owner).scrollIntoViewIfNeeded();
    const card = await node(owner).boundingBox();
    const scale = (await owner.locator('.canvas').boundingBox()).width / 1200;
    const center = { x:card.x + card.width / 2,y:card.y + card.height / 2 };
    await owner.mouse.move(center.x,center.y);
    await expect(member.locator('.board-cursor')).toHaveText('alex');
    await owner.mouse.down();
    await owner.mouse.move(center.x + 178 * scale,center.y + 60 * scale,{steps:8});
    await owner.mouse.up();
    await expect(node(member)).toHaveCSS('left','198px');
    await node(member).click();
    await app(member).getByRole('textbox',{name:'Idea',exact:true}).fill('Prototype together');
    await app(member).getByRole('button',{name:'Save changes',exact:true}).click();
    await expect(app(owner).getByRole('button',{name:'Prototype together',exact:true})).toBeVisible();
    await app(owner).getByRole('textbox',{name:'Idea',exact:true}).fill('Test the prototype');
    await app(owner).getByLabel('Link to',{exact:true}).selectOption({label:'Prototype together'});
    await app(owner).getByRole('button',{name:'Add idea',exact:true}).click();
    await expect(member.locator('.edge')).toHaveCount(1);

    await app(owner).getByRole('button',{name:'Draw mode',exact:true}).click();
    const canvas = owner.locator('.canvas');
    await owner.locator('.canvas-scroll').scrollIntoViewIfNeeded();
    const viewport = await owner.getByRole('region',{name:'Mind map',exact:true}).count()
      ? owner.getByRole('region',{name:'Mind map',exact:true}) : owner.locator('.canvas-scroll');
    const visible = await viewport.boundingBox();
    const ink = await canvas.boundingBox();
    const inkScale = ink.width / 1200;
    const x = Math.max(visible.x,ink.x) + 60 * inkScale;
    const y = Math.max(visible.y,ink.y) + 220 * inkScale;
    const inkPoint = [Math.round((x-ink.x)/inkScale+20),Math.round((y-ink.y)/inkScale)];
    await owner.mouse.move(x,y);
    await owner.mouse.down();
    await owner.mouse.move(x+100*inkScale,y,{steps:10});
    await owner.mouse.up();
    await expect.poll(() => member.locator('.board-ink').evaluate((surface,[x,y]) =>
      surface.getContext('2d').getImageData(x,y,1,1).data[3],inkPoint)).toBeGreaterThan(0);
    await member.reload();
    await expect(member.locator('.edge')).toHaveCount(1);
    await expect.poll(() => member.locator('.board-ink').evaluate((surface,[x,y]) =>
      surface.getContext('2d').getImageData(x,y,1,1).data[3],inkPoint)).toBeGreaterThan(0);

    await app(owner).getByRole('button',{name:'End brainstorm',exact:true}).click();
    await expect(app(member).getByRole('button',{name:'Add idea',exact:true})).toHaveCount(0);
    await expect(owner.locator('#progress-sidebar .party')).toBeVisible();
    await app(owner).getByRole('button',{name:'Open Junctions'}).click();
    await app(owner).getByRole('textbox',{name:'Decision option',exact:true}).fill('Prototype first');
    await app(owner).getByLabel('Link to',{exact:true}).selectOption({label:'Prototype together'});
    await app(owner).getByRole('button',{name:'Add decision option',exact:true}).click();
    await open(member,'junctions');
    await app(member).getByRole('button',{name:'Vote',exact:true}).click();
    await expect(app(owner).getByText('1 vote',{exact:true})).toBeVisible();
    await app(owner).getByRole('button',{name:'Complete',exact:true}).click();
    await app(owner).getByRole('button',{name:'Plan in Ship',exact:true}).click();

    const roadmap = app(owner).getByRole('heading',{name:'Roadmap, milestones & goals',exact:true}).locator('..');
    await roadmap.getByRole('textbox',{name:'Project',exact:true}).fill('Hackathon demo');
    await roadmap.getByLabel('Link to',{exact:true}).selectOption({label:'Prototype first'});
    await roadmap.getByRole('button',{name:'Add project',exact:true}).click();
    await expect(roadmap.getByRole('strong').filter({hasText:'Hackathon demo'})).toBeVisible();
    const tasks = app(owner).getByRole('heading',{name:'Tasks & dependencies',exact:true}).locator('..');
    await tasks.getByRole('textbox',{name:'Task',exact:true}).fill('Build the demo');
    await tasks.getByRole('checkbox',{name:'sam',exact:true}).check();
    await tasks.getByLabel('Link to',{exact:true}).selectOption({label:'Hackathon demo'});
    await tasks.getByRole('button',{name:'Add task',exact:true}).click();
    await expect(tasks.getByText('Assigned to sam')).toBeVisible();
    await open(member,'ship');
    const task = app(member).locator('article').filter({hasText:'Build the demo'});
    await task.getByRole('button',{name:'Complete',exact:true}).click();
    await expect(app(owner).getByText('✓ Build the demo')).toBeVisible();
    await submit(member,'Daily check-in (update / plan / blocker)','Demo complete','Add daily check-in (update / plan / blocker)');
    await expect(app(owner).getByRole('strong').filter({hasText:'Demo complete'})).toBeVisible();

    await open(member,'sprint');
    await submit(member,'Focus goal','Rehearse presentation','Start');
    await app(member).getByRole('button',{name:'Pause',exact:true}).click();
    await app(member).getByRole('button',{name:'Resume',exact:true}).click();
    await app(member).getByRole('button',{name:'Finish',exact:true}).click();
    await expect(app(member).getByText('✓ Rehearse presentation')).toBeVisible();
    await open(member,'lantern');
    await expect(app(member).getByText(/1 sessions/)).toBeVisible();
    await submit(member,'Experiment or habit','Shorter rehearsals','Add experiment');
    await expect(app(member).getByRole('strong').filter({hasText:'Shorter rehearsals'})).toBeVisible();
    await submit(member,'Retrospective note','Keep rehearsal blocks short','Add retrospective note');
    await open(owner,'lantern');
    await expect(app(owner).getByRole('strong').filter({hasText:'Keep rehearsal blocks short'})).toBeVisible();
    await open(member,'harbor');
    await submit(member,'Journal entry','Private rehearsing reflection','Add journal entry');
    await expect(app(member).getByRole('strong').filter({hasText:'Private rehearsing reflection'})).toBeVisible();
    await submit(member,'Wellbeing check-in','Calm after practice','Add wellbeing check-in');
    await expect(app(member).getByRole('strong').filter({hasText:'Calm after practice'})).toBeVisible();
    await open(owner,'harbor');
    await expect(app(owner).getByRole('strong').filter({hasText:'Private rehearsing reflection'})).toHaveCount(0);
    await expect(app(owner).getByRole('strong').filter({hasText:'Calm after practice'})).toHaveCount(0);

    await open(owner,'teams');
    await expect(app(owner).locator('article').filter({hasText:'sam · member'})).toContainText('1 delivered');
    await app(owner).getByRole('button',{name:'Messaging & Announcements',exact:true}).click();
    await open(member,'teams');
    await app(member).getByRole('button',{name:'Messaging & Announcements',exact:true}).click();
    await submit(owner,'Message #general','Ready for the demo','Send message');
    await expect(app(member).getByText('Ready for the demo',{exact:true})).toBeVisible();
    await submit(member,'Direct message alex','Private handover','Send DM');
    await expect(app(owner).getByText('Private handover',{exact:true})).toBeVisible();
    await app(owner).getByRole('button',{name:/Members & Depts/}).click();
    await app(owner).getByLabel('Role for sam',{exact:true}).selectOption('viewer');
    await app(owner).getByRole('button',{name:'Update role',exact:true}).click();
    await expect(app(owner).getByText(/sam · viewer/)).toBeVisible();
    await open(member,'brainstorm');
    await expect(app(member).getByRole('button',{name:'Add idea',exact:true})).toHaveCount(0);

    await open(member,'settings');
    await submit(member,'Display name','Sam Ward','Save profile');
    await expect(member.locator('.progress-session')).toContainText('Sam Ward');
    await member.getByRole('button',{name:'Sign out',exact:true}).click();
    await expect(member).toHaveURL(origin + '/');
    expect(errors).toEqual([]);
    await owner.setViewportSize({width:390,height:844});
    for (const screen of ['home','workspace','brainstorm','junctions','ship','sprint','lantern','harbor','teams','settings']) {
      await open(owner,screen);
      expect(await owner.evaluate(() => document.documentElement.scrollWidth),screen + ' mobile width').toBeLessThanOrEqual(390);
    }
    await member.setViewportSize({width:390,height:844});
    expect(await member.evaluate(() => document.documentElement.scrollWidth),'sign-in mobile width').toBeLessThanOrEqual(390);
    await owner.goto(origin + '/confetti.html');
    expect(await owner.evaluate(() => document.documentElement.scrollWidth),'confetti mobile width').toBeLessThanOrEqual(390);
    await owner.setViewportSize({width:1351,height:633});
    await open(owner,'home');
    for (const item of [owner.locator('.home-timeline a').last(),owner.locator('.hnav')]) {
      await expect(item).toBeInViewport({ratio:1});
    }
    for (const screen of ['junctions','brainstorm','teams','lantern','sprint']) {
      await open(owner,screen);
      await expect(owner.locator('.progress-primary'),screen + ' primary loaded').toBeVisible();
      await expect(owner.locator('.progress-rail'),screen + ' sidebar loaded').toBeVisible();
      const primary = await owner.locator('.progress-primary').boundingBox();
      const rail = await owner.locator('.progress-rail').boundingBox();
      expect(primary.width,screen + ' primary width').toBeGreaterThan(rail.width * 2);
      if (screen === 'junctions' || screen === 'brainstorm') {
        const board = await owner.locator('.canvas-scroll').boundingBox();
        const drawing = await owner.locator('.canvas').boundingBox();
        expect(board.height,screen + ' board height').toBeGreaterThan(633 * 0.45);
        await expect(owner.locator('.canvas-scroll')).toBeInViewport({ratio:1});
        expect(drawing.x).toBeGreaterThanOrEqual(board.x);
        expect(drawing.y).toBeGreaterThanOrEqual(board.y);
        expect(drawing.x + drawing.width).toBeLessThanOrEqual(board.x + board.width);
        expect(drawing.y + drawing.height).toBeLessThanOrEqual(board.y + board.height);
      }
    }
    await member.setViewportSize({width:1351,height:633});
    await expect(member.getByRole('button',{name:'Create local account'})).toBeInViewport({ratio:1});
  } finally {
    await ownerContext.close().catch(()=>{});
    await memberContext.close().catch(()=>{});
  }
});
