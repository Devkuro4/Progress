import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import WebSocket from 'ws';

test('local HTTP sessions and authenticated live rooms survive restart', {timeout:60000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'progress-local-http-'));let server;
 const start=async()=>{
  server=spawn(process.execPath,['scripts/local.mjs'],{env:{...process.env,PORT:'0',PROGRESS_DATA:join(dir,'state.json'),PROGRESS_BUILD_DIR:join(dir,'dist')},stdio:['ignore','pipe','inherit'],windowsHide:true});
  const [chunk]=await once(server.stdout,'data');return chunk.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
 };
 const stop=async()=>{if(server?.exitCode===null){const end=once(server,'exit');server.kill();await end;}};
 t.after(async()=>{await stop();await rm(dir,{recursive:true,force:true});});
 let origin=await start();
 const client=()=>{
  let cookie='';return {cookie:()=>cookie,call:async(action,args=[],status=200)=>{
   const res=await fetch(origin+'/api/local',{method:'POST',headers:{'Content-Type':'application/json',cookie},body:JSON.stringify({action,args})});
   if(res.headers.has('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];
   const data=await res.json();assert.equal(res.status,status,JSON.stringify(data));return data;
  }};
 };
 const owner=client(),member=client(),stranger=client();
 await owner.call('signup',['owner@http.test','password-123']);
 await member.call('signup',['member@http.test','password-123']);
 await stranger.call('signup',['other@http.test','password-123']);
 const op=await owner.call('profile'),mp=await member.call('profile');
 const space=await owner.call('createTeamSpace',[op.uid,op,'Studio']);
 const invite=await owner.call('rotateInviteCode',[op.uid,{id:space}]);
 await member.call('joinSpaceByInviteCode',[mp.uid,mp,invite]);
 const board=await owner.call('createBoard',[space,op,'Brainstorm']);
 const id=await owner.call('saveWorkspaceRecord',[space,op,{kind:'idea',title:'Live prototype',boardId:board}]);
 assert.equal((await member.call('snapshot',[space])).records[0].id,id);
 await stranger.call('snapshot',[space],403);
 const briefing=await fetch(origin+'/api/briefing',{method:'POST',headers:{cookie:owner.cookie(),'Content-Type':'application/json'},body:JSON.stringify({spaceId:space})});
 assert.equal((await briefing.json()).source,'Workspace activity');
 const ai=await fetch(origin+'/api/assist',{method:'POST',headers:{cookie:owner.cookie()}});assert.equal(ai.status,503);assert.match((await ai.json()).error,/not configured/);
 const sockets=[];t.after(()=>sockets.forEach(ws=>ws.terminate()));
 const connect=async user=>{
  const ws=new WebSocket(origin.replace('http:','ws:')+'/ws',{headers:{cookie:user.cookie(),origin}});sockets.push(ws);
  const messages=[];ws.on('message',raw=>messages.push(JSON.parse(raw.toString())));
  await once(ws,'open');ws.send(JSON.stringify({type:'auth',spaceId:space,boardId:board,name:'Spoofed name'}));
  return {ws,messages};
 };
 const wait=async predicate=>{for(let i=0;i<60;i++){if(predicate())return;await new Promise(r=>setTimeout(r,30));}assert.fail('Live room update was not received');};
 const a=await connect(owner),b=await connect(member);
 await wait(()=>a.messages.some(m=>m.type==='presence:state'&&m.peers.length===2));
 assert.ok(a.messages.at(-1).type);
 a.ws.send(JSON.stringify({type:'cursor:moved',x:142,y:91}));
 await wait(()=>b.messages.some(m=>m.type==='cursor:moved'&&m.uid===op.uid&&m.x===142&&m.name==='owner'));
 a.ws.send(JSON.stringify({type:'round:start',title:'Rapid ideas',durationSeconds:180}));
 await wait(()=>b.messages.some(m=>m.round?.title==='Rapid ideas'));
 const denied=await connect(stranger);const [code]=await once(denied.ws,'close');assert.equal(code,1008);
 for(const ws of sockets)ws.terminate();await stop();origin=await start();
 assert.equal((await member.call('snapshot',[space])).records[0].title,'Live prototype');
 const restarted=await connect(member);await wait(()=>restarted.messages.some(m=>m.round?.title==='Rapid ideas'));
 await member.call('signout');await member.call('profile',[],401);
 await member.call('signin',['member@http.test','password-123']);
 assert.equal((await member.call('currentUser')).uid,mp.uid);
});
