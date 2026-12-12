import { randomBytes } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { apply, initial } from '../server/model.mjs';

const file = process.env.PROGRESS_DATA || '.progress-local.json';
const demoKey = 'design-demo-v1';
const name = 'Progress Design Demo';
let state;
try {
  state = JSON.parse(await readFile(file,'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  state = initial();
}

if (Object.values(state.spaces).some(space => space.demoKey === demoKey)) {
  console.log('The Progress Design Demo workspace already exists.');
} else {
  const existingMembers = Object.keys(state.people);
  const password = randomBytes(15).toString('base64url');
  const ownerEmail = 'demo@progress.test';
  const signup = (displayName,email,secret = randomBytes(24).toString('hex')) => {
    const {session} = apply(state,'','signup',{name:displayName,email,password:secret});
    return {session,id:apply(state,session,'view').user.id};
  };
  const dev = signup('Dev',ownerEmail,password);
  const sam = signup('Sam','sam-demo@progress.test');
  const alex = signup('Alex','alex-demo@progress.test');
  const mira = signup('Mira','mira-demo@progress.test');
  const {space} = apply(state,dev.session,'create-space',{name});
  state.spaces[space].demoKey = demoKey;
  for (const member of [...existingMembers,...[sam,alex,mira].map(person => person.id)]) {
    state.spaces[space].members[member] = 'member';
  }
  const save = (author,kind,title,text,extra = {}) =>
    apply(state,author.session,'save',{space,kind,title,text,...extra}).id;

  save(dev,'note','Auth approach','Prefer hosted authentication for the hackathon. Compare integration time, callback handling, and account recovery.');
  save(sam,'note','Daily rhythm','Briefing → brainstorm → decision → focus → recap.');
  save(alex,'note','Dashboard card notes','Keep the most important action and its supporting context visible.');
  save(mira,'source','OAuth provider docs','Documentation and callback setup notes.');
  save(sam,'source','Open-source case study','A small team’s implementation notes for presence and live cursors.');
  save(dev,'source','Vendor pricing page','Compare the managed service’s free limits against the expected demo traffic.');

  const board = save(dev,'board','Product brainstorm','Theme: a daily rhythm');
  const idea = (author,title,text,x,y,reference = '') =>
    save(author,'idea',title,text,{board,x,y,reference});
  const morning = idea(dev,'Morning briefing','Show what matters without making people read a long summary.',100,120);
  const presence = idea(sam,'Live cursors and presence','Show who else is working on the board.',465,90,morning);
  idea(alex,'Anonymous ideas round','Collect early ideas before revealing authors.',820,130,presence);
  const pause = idea(mira,'Pause before big decisions','Create space to compare assumptions and facts.',105,455,morning);
  idea(sam,'Vote with dots','Help the team compare its strongest ideas.',465,445,pause);
  idea(alex,'Idea to project in one click','Turn the selected approach into a delivery plan.',820,470,pause);
  save(dev,'idea','Product brainstorming','Open the Product brainstorm session for the team’s ideas.',{x:95,y:155});
  save(mira,'stroke','Research sketch','',{board,points:[[760,645],[812,625],[874,625],[910,653]]});

  const managed = save(dev,'decision','Managed realtime service','Speed 5/5 · Control 3/5 · AI fit 4/5',{x:105,y:120,reference:presence});
  const custom = save(sam,'decision','Custom WebSocket server','Speed 2/5 · Control 5/5 · AI fit 3/5',{x:465,y:120,reference:managed});
  const hosted = save(alex,'decision','Hosted canvas SDK','Speed 4/5 · Control 2/5 · AI fit 2/5',{x:825,y:120,reference:managed});
  for (const [voter,id] of [[dev,managed],[mira,managed],[sam,custom],[alex,hosted]]) {
    apply(state,voter.session,'vote',{space,id});
  }

  const dashboard = save(dev,'project','Dashboard','Milestone: a working daily briefing and focus workflow.',{reference:managed});
  const access = save(alex,'project','Harbor private mode','Keep private reflections visible only to their author.');
  save(dev,'task','Daily briefing','Connect the Home briefing to open tasks.',{reference:dashboard,assignee:dev.id});
  save(sam,'task','Shared dependency fix','Resolve the blocker for dashboard integration.',{reference:dashboard,assignee:sam.id,done:true});
  save(alex,'task','Dashboard cards','Review the Fit-to-Screen layout at laptop and mobile widths.',{reference:dashboard,assignee:alex.id});
  save(mira,'task','Brainstorm summary','Share the decisions from the Product brainstorm.',{reference:dashboard,assignee:mira.id,done:true});
  save(alex,'task','Write handover','Document how private Harbor entries work.',{reference:access,assignee:alex.id});
  for (const [author,title,text] of [
    [dev,'Morning plan','Finish the briefing flow, then review the delivery board.'],
    [sam,'Dependency cleared','Dashboard integration can continue.'],
    [mira,'Research ready','The shortlist is ready for the team to vote.']
  ]) save(author,'checkin',title,text);

  save(dev,'focus','Standup prep','780 seconds',{done:true});
  save(dev,'focus','Dashboard · focus session','2520 seconds',{done:true});
  save(dev,'focus','Write handover','1320 seconds',{done:true});
  save(dev,'experiment','Estimate review tasks','Try adding a buffer for review and compare planned versus actual time.');
  save(dev,'experiment','Shorter focus blocks','A 25-minute block made it easier to restart work after an interruption.',{done:true});
  save(sam,'retrospective','Weekly insight: Estimates run long','Review tasks ran longer than planned. Split review into an explicit task next sprint.');
  save(dev,'wellbeing','How are you arriving?','A little stretched today. Take a short break before the decision session.');
  save(dev,'journal','Decision pause','Facts: the deadline is Friday and two tasks remain. Ask for help before assuming the schedule will slip.');

  for (const account of [dev,sam,alex,mira]) apply(state,account.session,'signout');
  const temporary = file + '.seed-' + randomBytes(6).toString('hex');
  await writeFile(temporary,JSON.stringify(state),{flag:'wx',mode:0o600});
  await rename(temporary,file);
  console.log('Created the Progress Design Demo workspace. Existing local accounts can select it.');
  console.log('Sign in as ' + ownerEmail + ' to see the demo’s private Focus, Lantern, and Harbor records.');
  console.log('Local-only demo password: ' + password);
}
