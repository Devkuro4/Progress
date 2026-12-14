import {build} from 'vite';
import {createServer} from 'node:http';
import {createReadStream,existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {resolve,extname,dirname,sep} from 'node:path';
import {Readable} from 'node:stream';
import {WebSocketServer} from 'ws';
import {api} from '../server/api.mjs';
import {initial,apply} from '../server/model.mjs';
import {localAction,access,identify,snapshot,fail} from '../server/local-model.mjs';
const root=resolve(process.env.PROGRESS_BUILD_DIR||'dist');
await build({logLevel:'silent',build:{outDir:root}});
const file=resolve(process.env.PROGRESS_DATA||'.progress-local.json');
const port=Number(process.env.PORT||8888);
const store=(write,operate)=>{
  const state=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):initial();
  const result=operate(state);
  if(write){mkdirSync(dirname(file),{recursive:true});writeFileSync(file+'.tmp',JSON.stringify(state),{mode:0o600});renameSync(file+'.tmp',file);}
  return result;
};
const legacy=api(store,{secure:false});
const cookieToken=req=>req.headers.cookie?.match(/(?:^|;\s*)progress=([a-f\d]{64})(?:;|$)/)?.[1];
const send=(res,status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
async function readBody(req){let raw='';for await(const part of req){raw+=part;if(Buffer.byteLength(raw)>128000)fail(413,'Request is too large.');}try{return JSON.parse(raw||'{}');}catch{fail(400,'Invalid JSON.');}}
const server=createServer(async(req,res)=>{
 try{
  const origin='http://'+req.headers.host,url=new URL(req.url,origin),token=cookieToken(req);
  if(url.pathname.startsWith('/api')){
   if(req.headers.origin&&req.headers.origin!==origin)fail(403,'Invalid origin.');
   if(req.headers['sec-fetch-site']&&!['same-origin','none'].includes(req.headers['sec-fetch-site']))fail(403,'Invalid origin.');
  }
  if(url.pathname==='/api'){
   const body=req.method==='POST'?{body:Readable.toWeb(req),duplex:'half'}:{};
   const response=await legacy(new Request(url,{method:req.method,headers:req.headers,...body}));
   res.writeHead(response.status,Object.fromEntries(response.headers));return res.end(await response.text());
  }
  if(url.pathname==='/api/local'){
   if(req.method!=='POST')fail(405,'Use POST.');const {action,args=[]}=await readBody(req);
   if(!Array.isArray(args))fail(400,'Invalid arguments.');
   if(['signup','signin'].includes(action)){
    const session=store(true,state=>apply(state,null,action,{email:args[0],password:args[1]})).session;
    res.setHeader('Set-Cookie',`progress=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`);
    return send(res,200,store(false,state=>localAction(state,session,'currentUser')));
   }
   if(action==='signout'){
    store(true,state=>apply(state,token,'signout'));res.setHeader('Set-Cookie','progress=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');return send(res,200,{});
   }
   return send(res,200,store(!['currentUser','profile','snapshot'].includes(action),state=>localAction(state,token,action,args)));
  }
  if(url.pathname==='/api/assist'){
   store(false,state=>identify(state,token));return send(res,503,{error:'AI is not configured in local mode. Use the manual tools for now. Netlify AI Gateway will be connected when we deploy.'});
  }
  if(url.pathname==='/api/briefing'){
   if(req.method!=='POST')fail(405,'Use POST.');const input=await readBody(req);
   const data=store(false,state=>snapshot(state,token,input.spaceId));if(!data.records)fail(400,'Choose a workspace.');
   const tasks=data.records.filter(r=>r.kind==='task'&&!r.done);
   const blockers=data.records.filter(r=>r.kind==='blocker'&&!r.done);
   const decisions=data.records.filter(r=>r.kind==='decision'&&!r.done);
   const boards=data.boards.filter(b=>!b.done);
   const summary=tasks.length||blockers.length||decisions.length||boards.length
     ? `${tasks.length} open tasks · ${blockers.length} blockers · ${decisions.length} decision options · ${boards.length} brainstorms.`
     : 'Clean slate in this workspace. Capture a note, start a brainstorm, or plan your first sprint.';
   return send(res,200,{source:'Workspace activity',summary,nextAction:tasks[0]?`Next task: ${tasks[0].title}`:'Capture an idea or start a brainstorm.',highlights:tasks.slice(0,3).map(t=>t.title)});
  }
  if(url.pathname==='/api/github/activity'){
   store(false,state=>identify(state,token));return send(res,503,{error:'GitHub activity is not connected in this local build. Repository settings can still be saved.'});
  }
  if(!['GET','HEAD'].includes(req.method))fail(405,'Method unavailable.');
  if(url.pathname==='/favicon.ico')return res.writeHead(204).end();
  const path=decodeURIComponent(url.pathname==='/'?'/index.html':url.pathname),target=resolve(root,'.'+path);
  if(!target.startsWith(root+sep)||!existsSync(target)||!extname(target))return res.writeHead(404).end();
  const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
  res.setHeader('Content-Type',types[extname(target)]||'application/octet-stream');res.setHeader('Cache-Control','no-cache');
  if(req.method==='HEAD')return res.end();createReadStream(target).on('error',()=>res.destroy()).pipe(res);
 }catch(error){if(!res.headersSent)send(res,error.status||500,{error:error.status?error.message:'Local server error. Check the terminal.'});else res.destroy();}
});
const wss=new WebSocketServer({noServer:true,maxPayload:16000});
server.on('upgrade',(req,socket,head)=>{
 if(req.url!=='/ws'||(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host))return socket.destroy();
 try{store(false,state=>identify(state,cookieToken(req)));wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));}catch{socket.destroy();}
});
const peers=new Map();
const broadcast=(room,data,except)=>{const raw=JSON.stringify(data);for(const [ws,p] of peers)if(p.room===room&&ws!==except&&ws.readyState===1)ws.send(raw);};
const roster=room=>{const values=[...peers.values()].filter(p=>p.room===room).map(({uid,name,initials,color,x,y})=>({uid,name,initials,color,x,y}));broadcast(room,{type:'presence:state',peers:values});};
wss.on('connection',(ws,req)=>{
 const token=cookieToken(req),authTimer=setTimeout(()=>ws.close(1008,'Sign in required'),5000);
 ws.on('message',raw=>{
  try{
   const msg=JSON.parse(raw.toString());
   if(msg.type==='auth'){
    const {person}=store(false,state=>{
     const a=access(state,token,msg.spaceId);
     if(!['default','sprint_lobby'].includes(msg.boardId)){
      const b=state.records[msg.boardId];if(!b||b.space!==msg.spaceId||!['board','sprint_room'].includes(b.kind))fail(403,'Room unavailable.');
     }return a;
    });
    const old=peers.get(ws)?.room;
    const p={uid:person.id,name:person.name,initials:person.name.slice(0,2).toUpperCase(),color:person.accentColor||'#6B4DF0',x:null,y:null,spaceId:msg.spaceId,boardId:msg.boardId,room:msg.spaceId+':'+msg.boardId};
    peers.set(ws,p);clearTimeout(authTimer);if(old)roster(old);roster(p.room);
    const states=store(false,state=>state.rooms?.[p.room]||{});
    for(const type of ['round','sprint'])ws.send(JSON.stringify({type:type+':state',[type]:states[type]?.endsAt>Date.now()?states[type]:null}));return;
   }
   const p=peers.get(ws);if(!p)fail(401,'Sign in required.');
   store(false,state=>access(state,token,p.spaceId,msg.type!=='cursor:moved'));
   if(msg.type==='cursor:moved'){
    for(const key of ['x','y'])p[key]=Number.isFinite(msg[key])?Math.max(0,Math.min(1200,msg[key])):null;
    return broadcast(p.room,{type:'cursor:moved',...p},ws);
   }
   if(!['round:start','round:stop','sprint:start','sprint:stop'].includes(msg.type))return;
   const [type,action]=msg.type.split(':');
   const duration=type==='round'?Math.max(10,Math.min(3600,Number(msg.durationSeconds)||300)):Math.max(60,Math.min(86400,(Number(msg.targetMinutes)||25)*60));
   const value=action==='stop'?null:{active:true,title:typeof msg.title==='string'?msg.title.trim().slice(0,200):'Focus together',durationSeconds:duration,targetMinutes:duration/60,endsAt:Date.now()+duration*1000,startedBy:p.name,participants:[]};
   store(true,state=>{state.rooms??={};state.rooms[p.room]??={};state.rooms[p.room][type]=value;});broadcast(p.room,{type:type+':state',[type]:value});
  }catch{ws.close(1008,'Access denied or invalid message.');}
 });
 ws.on('close',()=>{clearTimeout(authTimer);const p=peers.get(ws);peers.delete(ws);if(p)roster(p.room);});
});
server.listen(port,'127.0.0.1',()=>console.log('Progress running at http://127.0.0.1:'+server.address().port));
