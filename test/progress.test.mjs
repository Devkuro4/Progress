import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { once } from 'node:events';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

test('local application, two members, persisted workflows and access controls', { timeout: 25000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(),'progress-test-'));
  const file = join(dir, 'state.json');
  let server;
  const start = async () => {
    server = spawn(process.execPath,['scripts/local.mjs'],{
      env:{ ...process.env, PORT:'0', PROGRESS_DATA:file, PROGRESS_BUILD_DIR:join(dir,'dist') }, stdio:['ignore','pipe','inherit']
    });
    const [chunk] = await once(server.stdout,'data');
    return chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  };
  const stop = async () => {
    if (!server || server.exitCode !== null || server.signalCode) return;
    const exited = once(server,'exit');
    server.kill();
    await exited;
  };
  t.after(async () => { await stop(); await rm(dir,{recursive:true,force:true}); });
  let origin = await start();
  const as = () => {
    let cookie = '';
    return async (action, fields = {}, expected = 200) => {
      const query = fields.space ? '?space=' + fields.space : '';
      const options = action === 'view' ? {} : {
        method:'POST', body:JSON.stringify({ ...fields, action }),
        headers:{ 'Content-Type':'application/json' }
      };
      const result = await fetch(origin + '/api' + query, { ...options, headers:{ ...options.headers, Cookie:cookie } });
      const data = await result.json();
      assert.equal(result.status, expected, JSON.stringify(data));
      if (result.headers.has('set-cookie')) {
        const header = result.headers.get('set-cookie');
        assert.match(header,/HttpOnly; SameSite=Lax/);
        cookie = header.split(';')[0];
      }
      return data;
    };
  };
  const files = ['','home','workspace','brainstorm','confetti','junctions','sprint','ship','lantern','harbor','teams','settings'];
  for (const screen of files) {
    const page = await fetch(origin + '/' + (screen ? screen + '.html' : ''));
    assert.equal(page.status,200);
    assert.ok((await page.text()).includes('data-screen="' + (screen || 'signin') + '"'));
  }
  const owner = as();
  const member = as();
  await owner('view',{},401);
  await owner('signup',{ email:'owner@example.test',password:'long-password' });
  await member('signup',{ email:'member@example.test',password:'long-password' });
  const memberId = (await member('view')).user.id;
  const { space } = await owner('create-space',{ name:'Studio' });
  await member('view',{ space },403);
  const { invite } = await owner('invite',{ space });
  await member('join',{ invite });
  const { id:board } = await owner('save',{ space,kind:'board',title:'Planning session' });
  const { id:idea } = await owner('save',{ space,kind:'idea',board,title:'Prototype',x:40,y:50 });
  const { id:child } = await member('save',{ space,kind:'idea',board,title:'Sketch',reference:idea });
  const ownerTab = randomUUID();
  const memberTab = randomUUID();
  await owner('presence',{ space,board,client:ownerTab,x:15,y:40 });
  assert.deepEqual((await member('presence',{ space,board,client:memberTab })).peers.map(peer => [peer.name,peer.x,peer.y]), [['owner',15,40]]);
  assert.deepEqual((await member('presence',{ space,client:memberTab })).peers,[]);
  await member('save',{ space,kind:'stroke',board,title:'Sketch',points:[[0,5],[4,9]] });
  const original = (await owner('view',{space})).records.find(item => item.id === idea);
  await member('save',{space,id:idea,x:101,y:91,expected:original.updated});
  await owner('save',{space,id:idea,x:40,y:30,expected:original.updated},409);
  await owner('save',{space,id:idea,reference:child},409);
  await owner('save',{ space,id:board,done:true });
  await member('save',{ space,kind:'idea',board,title:'Late idea' },409);
  const { id:decision } = await owner('save',{ space,kind:'decision',title:'Build prototype',reference:idea });
  await member('vote',{space,id:decision});
  await owner('save',{space,id:decision,done:true});
  await member('vote',{space,id:decision},409);
  const { id:project } = await owner('save',{ space,kind:'project',title:'Demo',reference:decision });
  const { id:task } = await owner('save',{ space,kind:'task',title:'Build screens',assignee:memberId,reference:project });
  await member('save',{ space,id:task,done:true });
  await member('save',{ space,kind:'checkin',title:'First update' });
  const { id:privateId } = await member('save',{ space,kind:'journal',title:'Personal entry' });
  await member('save',{ space,kind:'focus',title:'Prototype session',done:true });
  await member('save',{ space,kind:'experiment',title:'Shorter work blocks' });
  await owner('save',{ space,id:privateId,title:'Forbidden edit' },404);
  const state = await owner('view',{ space });
  assert.equal(state.records.find(item => item.id === task).completedBy, memberId);
  assert.equal(state.records.find(item => item.id === child).reference,idea);
  assert.deepEqual(state.records.find(item => item.id === decision).votes,[memberId]);
  assert.deepEqual(state.records.find(item => item.kind === 'stroke').points,[[0,5],[4,9]]);
  assert.equal(state.records.find(item => item.id === privateId),undefined);
  assert.equal((await member('view')).records.find(item => item.id === privateId).title,'Personal entry');
  assert.equal((await owner('briefing',{space})).source,'Workspace activity');
  await owner('role',{ space,member:memberId,role:'viewer' });
  await member('save',{ space,kind:'idea',title:'Forbidden idea' },403);
  await member('save',{ space,kind:'wellbeing',title:'Private check-in' });
  await stop();
  origin = await start();
  assert.equal((await owner('view',{ space })).members.find(item => item.id === memberId).role,'viewer');
  assert.ok((await owner('view',{ space })).records.some(item => item.id === task && item.done));
  await owner('signout');
  await owner('view',{space},401);
  await owner('signin',{ email:'owner@example.test',password:'wrong-password' },401);
  await owner('signin',{ email:'owner@example.test',password:'long-password' });
  assert.ok((await owner('view',{ space })).records.some(item => item.id === task));
});

