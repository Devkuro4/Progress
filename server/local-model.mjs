// Local adapter. Existing accounts and records keep their original identifiers.
import {randomUUID,createHash} from 'node:crypto';
import {apply} from './model.mjs';
export const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const text=(v,max=200)=>typeof v==='string'?v.trim().slice(0,max):'';
const initials=name=>name.split(/\s+/).map(p=>p[0]).join('').slice(0,2).toUpperCase();
const time=value=>({$time:typeof value==='number'?value:Date.now()});
const privateKinds=new Set(['journal','wellbeing','focus','recovery','experiment']);
const kinds=new Set(['note','source','doc','idea','stroke','board_summary','decision','project','task','goal','blocker','checkin','retrospective','announcement','event','sprint_room','team_reflection','board']);
export function identify(state,token){
  const entry=state.sessions[createHash('sha256').update(token||'').digest('hex')];
  if(!entry || entry.expires<=Date.now() || !state.people[entry.user]) fail(401,'Sign in to continue.');
  return state.people[entry.user];
}
export function access(state,token,spaceId,write=false){
  const person=identify(state,token);const space=state.spaces[spaceId];const role=space?.members[person.id];
  if(!role)fail(403,'You do not have access to this workspace.');
  if(write&&role==='viewer')fail(403,'This workspace is read only.');
  return {person,space,role,manager:['owner','admin'].includes(role)};
}
const profile=p=>({uid:p.id,displayName:p.name,initials:initials(p.name),accentColor:p.accentColor||'#6B4DF0'});
const member=(p,role,extra={})=>({...profile(p),role,inviteCodeUsed:'',...extra});
function record(state,r){
  return {...r,authorId:r.author,authorName:r.authorName==='Anonymous'?'Anonymous':state.people[r.author]?.name||'Teammate',boardId:r.board||'',referenceId:r.reference||'',assigneeId:r.assignee||'',assigneeIds:r.assigneeIds|| (r.assignee?[r.assignee]:[]),assigneeName:state.people[r.assignee]?.name||'',text:r.text||'',done:!!r.done,completedBy:r.completedBy||'',x:r.x??40,y:r.y??40,color:r.color||'#FFD23F',points:(r.points||[]).map(p=>Array.isArray(p)?{x:p[0],y:p[1]}:p),createdAt:time(r.created),updatedAt:time(r.updated)};
}
export function snapshot(state,token,spaceId){
  const person=identify(state,token),uid=person.id;
  const spaces=Object.values(state.spaces).filter(s=>s.members[uid])
    .sort((a,b)=>Number(Boolean(b.demoKey&&b.members[uid]==='owner'))-Number(Boolean(a.demoKey&&a.members[uid]==='owner')))
    .map(s=>({spaceId:s.id,spaceName:s.name,personal:s.personal,ownerId:Object.keys(s.members).find(id=>s.members[id]==='owner')}));
  const personal=Object.values(state.records).filter(r=>r.author===uid&&privateKinds.has(r.kind)).map(r=>record(state,r));
  const result={spaces,harbor:personal.filter(r=>['wellbeing','journal'].includes(r.kind)),sprints:personal.filter(r=>['focus','recovery'].includes(r.kind)).map(r=>({...r,spaceId:r.originalSpace||'',completed:!!r.done})),experiments:personal.filter(r=>r.kind==='experiment')};
  if(!spaceId)return result;
  const {space,manager}=access(state,token,spaceId);
  const records=Object.values(state.records).filter(r=>r.space===spaceId&&!privateKinds.has(r.kind)).map(r=>record(state,r));
  const votes=kind=>records.filter(r=>r.kind===kind).flatMap(r=>(r.votes||[]).map(v=>({[kind==='idea'?'ideaId':'decisionId']:r.id,voterId:v,voterName:state.people[v]?.name||'Teammate'})));
  return {...result,space:{id:space.id,name:space.name,personal:space.personal,ownerId:spaces.find(s=>s.spaceId===spaceId).ownerId,inviteCode:manager?space.invite||'':'',githubRepo:space.githubRepo||''},members:Object.entries(space.members).map(([id,role])=>member(state.people[id],role,space.memberProfiles?.[id])),boards:records.filter(r=>r.kind==='board'),records:records.filter(r=>r.kind!=='board'),ideaVotes:votes('idea'),decisionVotes:votes('decision'),comments:Object.values(state.comments||{}).filter(r=>r.space===spaceId).map(r=>({...r,createdAt:time(r.created)})),messages:Object.values(state.messages||{}).filter(r=>r.space===spaceId).map(r=>({...r,createdAt:time(r.created)})),directMessages:Object.values(state.directMessages||{}).filter(r=>r.space===spaceId&&r.participants.includes(uid)).map(r=>({...r,createdAt:time(r.created)}))};
}
export function localAction(state,token,action,args=[]){
  if(action==='currentUser') {const p=identify(state,token);return {uid:p.id,email:p.email,displayName:p.name};}
  const person=identify(state,token),uid=person.id;
  if(action==='profile')return profile(person);
  if(action==='snapshot')return snapshot(state,token,args[0]);
  if(action==='updateUserProfile'){
    if(args[0]!==uid)fail(403,'You can update only your own profile.');
    apply(state,token,'profile',{name:args[1]});person.accentColor=/^#[a-f\d]{6}$/i.test(args[2])?args[2]:'#6B4DF0';return {};
  }
  if(action==='createTeamSpace')return apply(state,token,'create-space',{name:args[2]}).space;
  if(action==='joinSpaceByInviteCode')return apply(state,token,'join',{invite:text(args[2],64)}).space;
  if(action==='rotateInviteCode')return apply(state,token,'invite',{space:args[1]?.id}).invite;
  const privateSave=['saveHarborEntry','saveSprintSession','saveExperiment'].includes(action);
  if(privateSave||['deleteHarborEntry','deleteExperiment'].includes(action)){
    if(args[0]!==uid)fail(403,'This is private to its owner.');
    const deleting=action.startsWith('delete');
    let id=deleting?args[1]:action==='saveHarborEntry'?args[5]:action==='saveExperiment'?args[4]:null;
    const existing=id?state.records[id]:null;
    const allowed=action.includes('Harbor')?new Set(['journal','wellbeing']):action.includes('Experiment')?new Set(['experiment']):new Set(['focus','recovery']);
    if(id&&(!existing||existing.author!==uid||!allowed.has(existing.kind)))fail(404,'This private entry is unavailable.');
    if(deleting){delete state.records[id];return {};}
    id ||= randomUUID();let values;
    if(action==='saveHarborEntry'){
      if(!allowed.has(args[1]))fail(400,'Choose a journal or wellbeing entry.');
      values={kind:args[1],title:text(args[2]),text:text(args[3],4000),mood:text(args[4],40)};
    }else if(action==='saveExperiment')values={kind:'experiment',title:text(args[1]),text:text(args[2],4000),done:!!args[3]};
    else {
      access(state,token,args[1]);if(!allowed.has(args[2]))fail(400,'Choose focus or recovery.');
      values={kind:args[2],title:text(args[3]),durationSeconds:Math.max(0,Math.min(86400,Number(args[4])||0)),targetMinutes:Math.max(1,Math.min(1440,Number(args[5])||25)),originalSpace:args[1],done:true};
    }
    if(!values.title)fail(400,'Enter a title.');
    state.records[id]={...existing,...values,id,author:uid,space:null,created:existing?.created||Date.now(),updated:Date.now()};return {};
  }
  const [spaceId]=args;const {space,role,manager}=access(state,token,spaceId,!['updateMemberProfile'].includes(action));
  if(action==='updateMemberRole')return apply(state,token,'role',{space:spaceId,member:args[1],role:args[2]});
  if(action==='updateSpaceGithubRepo'){
    if(!manager)fail(403,'Team managers can change integrations.');
    const repo=text(args[1],200);if(repo&&!/^[\w.-]+\/[\w.-]+$/.test(repo))fail(400,'Use owner/repository.');space.githubRepo=repo;return {};
  }
  if(action==='updateMemberProfile'){
    if(!space.members[args[1]]||(args[1]!==uid&&!manager))fail(403,'You cannot change this member.');
    space.memberProfiles??={};const values=space.memberProfiles[args[1]]??={};
    for(const key of ['department','skills','responsibilities'])if(key in args[2])values[key]=text(args[2][key],240);
    if('availability' in args[2]){if(!['available','focus','away','offline'].includes(args[2].availability))fail(400,'Invalid availability.');values.availability=args[2].availability;}return {};
  }
  const find=id=>{const r=state.records[id];if(!r||r.space!==spaceId||privateKinds.has(r.kind))fail(404,'Record unavailable.');return r;};
  const editable=r=>{if(r.author!==uid&&!manager&&!['idea','stroke'].includes(r.kind)&&!(r.kind==='task'&&(r.assignee===uid||r.assigneeIds?.includes(uid))))fail(403,'Only the author, assignee, or a team manager can edit this item.');};
  if(action==='createBoard'){
    const id=randomUUID(),title=text(args[2]);if(!title)fail(400,'Enter a board title.');
    state.records[id]={id,kind:'board',space:spaceId,author:uid,title,done:false,created:Date.now(),updated:Date.now()};return id;
  }
  if(action==='toggleBoardDone'){const r=find(args[1]);if(r.kind!=='board')fail(400,'Choose a board.');editable(r);r.done=!!args[2];r.updated=Date.now();return {};}
  if(action==='saveWorkspaceRecord'){
    const input=args[2]||{},existing=input.id?find(input.id):null;if(existing)editable(existing);
    const kind=existing?.kind||input.kind;if(!kinds.has(kind)||kind==='board')fail(400,'Choose a valid record type.');
    const board=input.boardId??existing?.board??'';
    if(board){const b=find(board);if(b.kind!=='board')fail(400,'Choose a board.');if(b.done)fail(409,'This board is closed. Reopen it to edit.');}
    const reference=input.referenceId??existing?.reference??'';
    if(reference){find(reference);let ancestor=reference,seen=new Set([existing?.id]);while(ancestor){if(seen.has(ancestor))fail(409,'Connections cannot create a cycle.');seen.add(ancestor);ancestor=state.records[ancestor]?.reference;}}
    const assignees=Array.isArray(input.assigneeIds)?[...new Set(input.assigneeIds)].slice(0,10):existing?.assigneeIds||[];
    const assignee=input.assigneeId??existing?.assignee??'';
    if([assignee,...assignees].filter(Boolean).some(id=>!space.members[id]))fail(400,'Assign to a workspace member.');
    const r={...existing,id:existing?.id||randomUUID(),kind,space:spaceId,author:existing?.author||uid,created:existing?.created||Date.now(),updated:Date.now(),board,reference,assignee,assigneeIds:assignees};
    for(const [key,max] of Object.entries({title:200,text:4000,tags:120,dueDate:40,color:20}))if(input[key]!==undefined)r[key]=text(input[key],max);
    if(!r.title)fail(400,'Enter a title.');
    if(input.authorName==='Anonymous')r.authorName='Anonymous';
    if(input.nodeType!==undefined){if(!['sticky','text','image'].includes(input.nodeType))fail(400,'Invalid node type.');r.nodeType=input.nodeType;}
    for(const key of ['x','y'])if(input[key]!==undefined)r[key]=Math.round(Math.max(0,Math.min(1200,Number(input[key])||0)));
    if(input.points!==undefined){if(!Array.isArray(input.points))fail(400,'Invalid drawing.');r.points=input.points.slice(0,250).map(p=>[Math.max(0,Math.min(1200,Number(p.x)||0)),Math.max(0,Math.min(1200,Number(p.y)||0))]);}
    if(input.estimateMinutes!==undefined)r.estimateMinutes=Math.max(0,Math.min(10080,Number(input.estimateMinutes)||0));
    if(input.done!==undefined){r.done=!!input.done;r.completedBy=r.done?uid:'';}
    state.records[r.id]=r;return r.id;
  }
  if(action==='deleteWorkspaceRecord'){
    const r=find(args[1]);editable(r);
    for(const child of Object.values(state.records))if(child.space===spaceId&&child.reference===r.id)child.reference='';
    for(const [id,comment] of Object.entries(state.comments||{}))if(comment.space===spaceId&&comment.recordId===r.id)delete state.comments[id];
    delete state.records[r.id];return {};
  }
  if(['toggleDecisionVote','toggleIdeaVote'].includes(action)){
    const r=find(args[1]);if(r.kind!==(action==='toggleIdeaVote'?'idea':'decision'))fail(400,'Invalid vote.');
    if(r.done||(r.board&&find(r.board).done))fail(409,'Voting is closed.');
    const votes=new Set(r.votes||[]);if(args[3])votes.delete(uid);else votes.add(uid);r.votes=[...votes];return {};
  }
  if(action==='deleteRecordComment'){
    const r=state.comments?.[args[1]];if(!r||r.space!==spaceId)fail(404,'Comment unavailable.');if(r.authorId!==uid&&!manager)fail(403,'Only the author or manager can delete this comment.');delete state.comments[r.id];return {};
  }
  if(['addRecordComment','sendTeamMessage','sendDirectMessage'].includes(action)){
    const id=randomUUID(),body=text(args[3],action==='addRecordComment'?1000:2000);if(!body)fail(400,'Enter a message.');
    const values={id,space:spaceId,authorId:uid,authorName:person.name,text:body,created:Date.now()};
    let table;
    if(action==='addRecordComment'){find(args[1]);values.recordId=args[1];table='comments';}
    if(action==='sendTeamMessage'){values.channel=text(args[1],100)||'general';table='messages';}
    if(action==='sendDirectMessage'){if(!space.members[args[1]])fail(400,'Choose a workspace member.');values.recipientId=args[1];values.participants=[uid,args[1]];table='directMessages';}
    state[table]??={};state[table][id]=values;return id;
  }
  fail(404,'Unknown local action.');
}
