import { mountScreen } from './screen-layout.js';
import { mindMap, showPeers } from './mind-map.js';

const screen = document.body.dataset.screen;
const route = name => name === 'signin' ? '/' : '/' + name + '.html';
const byText = text => [...document.querySelectorAll('button, a')].find(node => node.textContent.trim() === text);

async function request(action, data = {}) {
  const space = sessionStorage.getItem('progress-space');
  const response = action === 'view'
    ? await fetch('/api' + (space ? '?space=' + encodeURIComponent(space) : ''))
    : await fetch('/api', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ space, ...data, action }) });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), { status:response.status });
  return result;
}

function element(tag, text, attributes = {}) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
  return node;
}
function button(label, handler) {
  const node = element('button', label, { type:'button' });
  node.addEventListener('click', handler);
  return node;
}
function field(name, label, options = {}) {
  return element('input', undefined, { name, placeholder:label, 'aria-label':label, ...options });
}
function select(name, label, choices) {
  const node = element('select', undefined, { name, 'aria-label':label });
  for (const [id, title] of choices) node.append(element('option', title, { value:id }));
  return node;
}
function confirmAction(title, message) {
  return new Promise(resolve => {
    const dialog = element('dialog',undefined,{class:'progress-dialog','aria-label':title});
    const cancel = button('Cancel',() => dialog.close('cancel'));
    const confirm = button(title,() => dialog.close('confirm'));
    confirm.classList.add('destructive-action');
    dialog.append(element('h2',title),element('p',message),cancel,confirm);
    dialog.addEventListener('close',() => {
      const accepted = dialog.returnValue === 'confirm';
      dialog.remove();
      resolve(accepted);
    },{once:true});
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}
function form(fields, label, submit) {
  const node = element('form');
  for (const input of fields) {
    const name = input.getAttribute('aria-label');
    const wrapper = element('label',undefined,{class:'progress-field'});
    const feedback = element('span','',{class:'field-error',role:'alert'});
    wrapper.append(element('span',name),input,feedback);
    input.addEventListener('invalid',event => {
      event.preventDefault();
      feedback.textContent = input.validationMessage;
      input.setAttribute('aria-invalid','true');
      node.querySelector(':invalid')?.focus();
    });
    input.addEventListener('input',() => {
      feedback.textContent = '';
      input.removeAttribute('aria-invalid');
    });
    node.append(wrapper);
  }
  node.append(element('button', label, { type:'submit' }),element('p','',{class:'form-error',role:'alert'}));
  node.addEventListener('submit', async event => {
    event.preventDefault();
    const submitButton = node.querySelector('[type=submit]');
    node.querySelector('.form-error').textContent = '';
    submitButton.disabled = true;
    try { await submit(Object.fromEntries(new FormData(node))); }
    finally { submitButton.disabled = false; }
  });
  return node;
}

if (screen === 'signin') {
  const signin = byText('Sign in');
  const message = element('p', '', { id:'progress-login-status', role:'status' });
  const email = document.querySelector('#email');
  const password = document.querySelector('#password');
  email.autocomplete = 'email';
  password.autocomplete = 'current-password';
  signin.dataset.primary = '';
  signin.closest('section')?.classList.add('signin-content');
  const login = async action => {
    signin.disabled = signup.disabled = true;
    try {
      if (!email.value || email.validity.typeMismatch) { email.focus(); throw new Error('Enter a valid email address.'); }
      if (password.value.length < 8) { password.focus(); throw new Error('Enter at least eight password characters.'); }
      await request(action, { email:email.value, password:password.value });
      sessionStorage.removeItem('progress-space');
      const inviteCode = new URLSearchParams(location.search).get('invite');
      location.assign(inviteCode ? '/teams.html?invite=' + encodeURIComponent(inviteCode) : route('home'));
    } catch (error) { message.textContent = error.message; }
    finally { signin.disabled = signup.disabled = false; }
  };
  const signup = button('Create account', () => login('signup'));
  signup.dataset.progressSignup = '';
  signin.addEventListener('click', event => { event.preventDefault(); login('signin'); });
  password.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); login('signin'); } });
  signin.after(signup, message);
  const google = byText('Continue with Google');
  if (google) google.hidden = true;
  byText('Create or join a workspace')?.addEventListener('click', event => {
    event.preventDefault();
    email.focus();
    message.textContent = 'Create an account or sign in, then open Teams to create or join a workspace.';
  });
} else {
  run();
}

async function run() {
  const nav = document.querySelector('nav');
  const panel = element('section', undefined, { id:'progress-panel', 'aria-label':'Progress workspace' });
  const bar = element('div', undefined, { class:'progress-session' });
  const status = element('p', 'Loading workspace…', { role:'status', 'data-progress-status':'' });
  const body = element('div');
  const layout = mountScreen(screen,nav,panel,bar,status,body);
  body.append(element('div','',{class:'progress-skeleton','aria-hidden':'true'}));
  if (screen === 'home') panel.append(body);
  let content = body;
  const focusedScreen = ['brainstorm','junctions','teams','lantern','sprint'].includes(screen);
  const boardScreen = screen === 'brainstorm' || screen === 'junctions';
  function fitBoard() {
    const stage = panel.querySelector('.canvas-scroll');
    if (!stage) return;
    const pageScale = Number(getComputedStyle(document.body.firstElementChild).zoom) || 1;
    const top = stage.getBoundingClientRect().top + window.scrollY;
    const padding = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--dock-clearance')) || 104;
    const available = (document.documentElement.clientHeight - top - padding) / pageScale;
    stage.style.maxHeight = Math.max(120, Math.floor(available)) + 'px';
  }
  if (boardScreen) {
    window.addEventListener('resize',fitBoard);
    new ResizeObserver(fitBoard).observe(status);
    document.fonts.ready.then(fitBoard);
  }
  let primary = body;
  let rail;
  const useCard = (key, title, destination = primary) => {
    content = layout.slots[key] || element('section', undefined, {class:'progress-card'});
    content.replaceChildren(element('h2',title));
    destination.append(content);
  };
  let view;
  let edit;
  const params = new URLSearchParams(location.search);
  let selectedBoard = params.get('board') || sessionStorage.getItem('progress-board') || '';
  if (screen === 'brainstorm' && params.has('space')) sessionStorage.setItem('progress-space',params.get('space'));
  let pointer = { x:null,y:null };
  let peers = [];
  let mode = 'select';
  let graphView;
  let peerRequest = false;
  const client = crypto.randomUUID();
  const presence = async () => {
    if (!view || document.hidden || peerRequest) return;
    const board = selectedBoard;
    const space = view.space;
    peerRequest = true;
    try {
      const result = await request('presence',{ space,board,client,...pointer });
      if (board !== selectedBoard || space !== view.space) return;
      peers = result.peers;
      const badge = panel.querySelector('[data-presence]');
      if (!badge) return;
      badge.textContent = peers.length
        ? 'With you: ' + [...new Set(peers.map(peer => peer.name))].join(', ') : 'You’re alone on this board';
      showPeers(panel.querySelector('.canvas'),peers);
    } catch {
      const badge = panel.querySelector('[data-presence]');
      if (badge) badge.textContent = 'Presence reconnecting…';
    } finally { peerRequest = false; }
  };
  const selectBoard = id => {
    selectedBoard = id;
    pointer = { x:null,y:null };
    peers = [];
    edit = undefined;
    sessionStorage.setItem('progress-board',id);
    history.replaceState(null,'',route('brainstorm'));
    render();
    presence();
  };
  let fingerprint;
  let pending = false;
  let refreshVersion = 0;
  const invite = new URLSearchParams(location.search).get('invite');

  async function refresh(force = false) {
    const version = ++refreshVersion;
    let next;
    try { next = await request('view'); }
    catch (error) {
      if (error.status === 401) location.replace(invite ? '/?invite=' + encodeURIComponent(invite) : '/');
      else if (error.status === 403 && sessionStorage.getItem('progress-space')) {
        sessionStorage.removeItem('progress-space');
        return refresh(force);
      } else status.textContent = error.message;
      return;
    }
    if (version !== refreshVersion) return;
    const serialized = JSON.stringify(next);
    const canvas = panel.querySelector('.canvas');
    if (!force && (pending || canvas?.dataset.interacting || fingerprint === serialized)) return;
    const editing = body.contains(document.activeElement) && document.activeElement.matches('input, textarea, select');
    if (!force && editing) {
      if (screen === 'brainstorm' && next.space === view?.space) {
        view = next;
        graphView?.();
      }
      return;
    }
    view = next;
    fingerprint = serialized;
    render();
  }
  async function act(action, data, report) {
    if (pending) return;
    pending = true;
    try {
      const result = await request(action, data);
      if (result.space) sessionStorage.setItem('progress-space', result.space);
      edit = undefined;
      await refresh(true);
      status.textContent = report || 'Saved.';
      return result;
    } catch (error) {
      if (error.status === 409) { edit = undefined; await refresh(true); }
      status.textContent = error.message;
      const feedback = document.activeElement?.closest('form')?.querySelector('.form-error');
      if (feedback) feedback.textContent = error.message;
    } finally { pending = false; }
  }
  const records = kind => view.records.filter(item => item.kind === kind &&
    (screen !== 'brainstorm' || !['idea','stroke'].includes(kind) || (item.board || '') === selectedBoard));
  const names = () => Object.fromEntries(view.members.map(member => [member.id,member.name]));
  const go = name => location.assign(route(name));

  function renderer(kind, title, extraFields = () => [], references = []) {
    if (view.role === 'viewer' && !['wellbeing','journal','experiment'].includes(kind)) return;
    const record = edit?.kind === kind ? edit : undefined;
    const titleInput = field('title', title, { required:'', maxlength:200, value:record?.title ?? '' });
    if (record) titleInput.dataset.edit = '';
    const notes = element('textarea', record?.text, { name:'text', 'aria-label':'Details', placeholder:'Details', maxlength:4000 });
    const fields = [titleInput, notes, ...extraFields(record)];
    if (references.length) {
      const ref = select('reference','Link to', [['','No link'], ...references.filter(row => row.id !== record?.id).map(row => [row.id,row.title])]);
      ref.value = record?.reference ?? '';
      fields.push(ref);
    }
    const controls = form(fields, record ? 'Save changes' : 'Add ' + title.toLowerCase(), data =>
      act('save', { ...data, kind, id:record?.id, expected:record?.updated, board:kind === 'idea' ? selectedBoard : undefined,
        ...(kind === 'idea' || kind === 'decision' ? { x:Number(data.x), y:Number(data.y) } : {}) }));
    if (record) controls.append(button('Cancel', () => { edit = undefined; render(); }));
    content.append(controls);
  }
  function list(kind, { complete = false, editable = true } = {}) {
    if (!records(kind).length) {
      const messages = {
        note:'Capture your first workspace note.',source:'Save a source to start the research library.',
        decision:'Add an option to compare and vote on.',project:'Create a project to plan delivery.',
        task:'Add a task to track what needs doing.',checkin:'Post a check-in to share progress.',
        focus:'Completed focus sessions appear here.',experiment:'Start an experiment to try a new way of working.',
        retrospective:'Add a note about what the team can improve.',wellbeing:'Check in privately about how you feel.',
        journal:'Write a private entry to reflect on your day.'
      };
      const empty = element('div',messages[kind],{class:'progress-empty'});
      const input = content.querySelector('form input[name=title]') ||
        (kind === 'decision' ? primary.querySelector('form input[name=title]') : null);
      if (input) empty.append(button('Create first item',() => input.focus()));
      content.append(empty);
      return;
    }
    for (const item of records(kind).slice().reverse()) {
      const row = element('article', undefined, { class:'record' });
      row.append(element('strong', (item.done ? '✓ ' : '') + item.title));
      if (item.done) row.append(element('span','✓ Completed',{class:'progress-badge progress-success'}));
      if (item.text) row.append(element('p', item.text));
      const linked = view.records.find(record => record.id === item.reference);
      if (linked) row.append(element('p', 'Linked to ' + linked.title));
      if (item.assignee) row.append(element('p', 'Assigned to ' + names()[item.assignee]));
      if (kind === 'decision') {
        const votes = item.votes || [];
        row.append(element('p',String(votes.length) + (votes.length === 1 ? ' vote' : ' votes')));
        if (!item.done && view.role !== 'viewer')
          row.append(button(votes.includes(view.user.id) ? 'Remove vote' : 'Vote', () => act('vote',{id:item.id})));
      }
      if (editable && (view.role !== 'viewer' || ['wellbeing','journal','experiment'].includes(kind))) row.append(button('Edit', () => { edit = item; render(); body.querySelector('form [data-edit]')?.focus(); }));
      if (complete && (view.role !== 'viewer' || kind === 'experiment'))
        row.append(button(item.done ? 'Reopen' : 'Complete', () => act('save', { id:item.id, done:!item.done,expected:item.updated })));
      content.append(row);
    }
  }
  function graph(kind) {
    const isIdea = kind === 'idea';
    const items = records(kind);
    const closed = kind === 'idea' && records('board').find(board => board.id === selectedBoard)?.done;
    const target = content;
    let editor;
    if (!closed && view.role !== 'viewer') {
      useCard('map-editor',isIdea ? 'Idea details' : 'Option details',rail);
      editor = content;
    }
    if (!closed && view.role !== 'viewer') renderer(kind, kind === 'idea' ? 'Idea' : 'Decision option', record => {
      const index = items.length;
      return [field('x','Horizontal position',{ type:'number', min:0, max:1000, value:record?.x ?? 20 + index % 5 * 180 }),
        field('y','Vertical position',{ type:'number', min:0, max:1000, value:record?.y ?? 20 + Math.floor(index / 5) % 11 * 90 })];
    }, kind === 'idea' ? items : [...records('idea'), ...items]);
    content = target;
    let previous = '';
    const update = () => {
      const nodes = records(kind);
      const strokes = isIdea ? records('stroke') : [];
      const signature = JSON.stringify([nodes,strokes,selectedBoard,mode,view.role,closed]);
      if (previous === signature) return;
      previous = signature;
      const before = target.querySelector('.canvas-scroll');
      const scroller = mindMap({ nodes,strokes,board:selectedBoard,mode,style:layout.canvas,
        writable:!closed && view.role !== 'viewer',
        onEdit:item => { edit = item; render(); body.querySelector('[data-edit]')?.focus(); },
        onMove:async (item,x,y) => {
          if (!(await act('save',{id:item.id,x,y,expected:item.updated}))) { previous = ''; update(); }
        },
        onDraw:async points => {
          if (!(await act('save',{kind:'stroke',title:'Sketch',board:selectedBoard,points}))) { previous = ''; update(); }
        },
        onPointer:(x,y) => { pointer = {x,y}; }
      });
      if (!nodes.length && !strokes.length) {
        const empty = element('div',isIdea ? 'Add an idea or start drawing to build your mind map.' : 'Add an option to start your decision map.',{class:'board-empty'});
        const input = editor?.querySelector('form input[name=title]');
        if (input) empty.append(button(isIdea ? 'Create first idea' : 'Create first option',() => input.focus()));
        scroller.append(empty);
      }
      if (before) {
        const {scrollLeft,scrollTop} = before;
        before.replaceWith(scroller);
        scroller.scrollLeft = scrollLeft;
        scroller.scrollTop = scrollTop;
      } else target.append(scroller);
      fitBoard();
      showPeers(scroller.querySelector('.canvas'),peers);
    };
    if (isIdea) graphView = update;
    update();
    if (!isIdea) {
      useCard('options','Decision options',rail);
      list(kind, { complete:true, editable:false });
    }
  }
  const timerKey = () => 'progress-timer-' + view.user.id;
  const timer = () => JSON.parse(localStorage.getItem(timerKey()) || 'null');
  const setTimer = value => localStorage.setItem(timerKey(), JSON.stringify(value));
  function updateClock() {
    const display = panel.querySelector('[data-clock]');
    if (!display || !view) return;
    const time = timer();
    const elapsed = Math.floor(((time?.paused || Date.now()) - (time?.start || Date.now())) / 1000);
    const remaining = Math.max(0, (time?.minutes ?? 25) * 60 - elapsed);
    display.textContent = String(Math.floor(remaining / 60)).padStart(2,'0') + ':' + String(remaining % 60).padStart(2,'0');
  }

  function render() {
    const chooser = select('space','Workspace',view.spaces.map(item => [item.id,item.name]));
    chooser.value = view.space;
    chooser.onchange = () => {
      sessionStorage.setItem('progress-space',chooser.value);
      if (screen === 'brainstorm') {
        history.replaceState(null,'',route('brainstorm'));
        selectedBoard = '';
        peers = [];
        pointer = {x:null,y:null};
        sessionStorage.removeItem('progress-board');
      }
      edit = undefined;
      refresh(true);
    };
    bar.replaceChildren(chooser, element('span',view.user.name),
      button('Sign out', async () => { try { await request('signout'); location.assign('/'); } catch (error) { status.textContent = error.message; }; }));
    const sidebar = layout.sidebar;
    if (screen !== 'home') {
      sidebar.replaceChildren();
      const card = element('section',undefined,{class:'progress-card'});
      sidebar.append(card);
      card.append(element('h2',screen === 'brainstorm' ? 'In this brainstorm' : 'Workspace'),
        element('p',view.spaces.find(space => space.id === view.space)?.name),
        element('p',view.members.map(member => member.name).join(' · ')));
      if (screen === 'brainstorm') {
        card.append(element('p','Drag a note to move it. Select a note to edit its text or link it to another note.'));
        if (layout.celebration && records('board').find(board => board.id === selectedBoard)?.done)
          card.append(layout.celebration);
      }
      if (screen === 'harbor') card.append(element('p','Only you can view your check-ins and journal.'),
        button('Start a recovery break', () => location.assign('/sprint.html?recovery=1')));
      if (screen === 'ship') card.append(element('p',records('task').filter(item => item.done).length + ' delivered'),
        element('p',records('task').filter(item => !item.done).length + ' in progress'));
    }
    const scroller = panel.querySelector('.canvas-scroll');
    const scroll = scroller ? [scroller.scrollLeft,scroller.scrollTop] : null;
    content = body;
    body.replaceChildren();
    if (focusedScreen) {
      body.classList.add('progress-focused-content');
      primary = element('div',undefined,{class:'progress-primary'});
      rail = element('div',undefined,{class:'progress-rail'});
      body.append(primary,rail);
    }
    status.textContent = '';
    switch (screen) {
      case 'home': {
        const open = records('task').filter(item => !item.done);
        if (layout.slots.greeting) layout.slots.greeting.textContent = 'Welcome, ' + view.user.name;
        content.append(element('p',open.length + ' open tasks · ' + open.filter(item => item.assignee === view.user.id).length + ' assigned to you'),
          button('Get workspace briefing', async () => {
            status.textContent = 'Preparing briefing…';
            try { const result = await request('briefing'); status.textContent = result.source + '\n' + result.summary; }
            catch (error) { status.textContent = error.message; }
          }));
        const cards = [['Workspace','Capture notes', 'workspace'], ['Live brainstorm',records('board').filter(item => !item.done).length + ' open sessions','brainstorm'],
          ['Decide','Compare options','junctions'], ['Focus','Start a session','sprint'], ['Ship',open.length + ' open tasks','ship']];
        [...(layout.slots.cards?.children || [])].filter(node => node.tagName === 'DIV').forEach((card,index) => {
          const [label,detail,to] = cards[index] || [];
          if (!to) { card.hidden = true; return; }
          card.dataset.stage = to;
          card.replaceChildren(element('h2',label),element('p',detail),element('a','Open ' + label + ' →',{href:route(to)}));
        });
        break;
      }
      case 'workspace':
        useCard('notes','Recent work');
        renderer('note','Note');
        list('note');
        useCard('research','Research library');
        renderer('source','Research source');
        list('source');
        break;
      case 'brainstorm':
        useCard('brainstorm','Live mind map');
        const sessionCard = sidebar.firstElementChild;
        sessionCard.append(button('Open Junctions', () => go('junctions')));
        content.append(element('p',peers.length ?
          'With you: ' + [...new Set(peers.map(peer => peer.name))].join(', ') : 'Connecting to the board…',{'data-presence':''}));
        if (selectedBoard && !records('board').some(board => board.id === selectedBoard)) selectedBoard = '';
        if (view.role !== 'viewer') sidebar.firstElementChild.append(form([field('title','Brainstorm title',{required:''})],'Start brainstorm', async data => {
          const result = await act('save',{...data,kind:'board'});
          if (result) selectBoard(result.id);
        }));
        const boards = select('board','Brainstorm session',[['','Workspace mind map'], ...records('board').map(board => [board.id,board.title])]);
        boards.value = selectedBoard;
        boards.onchange = () => selectBoard(boards.value);
        content.append(boards);
        if (view.role !== 'viewer') for (const tool of ['select','draw']) {
          const control = button(tool === 'select' ? 'Select' : 'Draw', () => { mode = tool; render(); });
          control.setAttribute('aria-pressed',String(mode === tool));
          content.append(control);
        }
        const share = new URL('/brainstorm.html',location.origin);
        share.searchParams.set('space',view.space);
        if (selectedBoard) share.searchParams.set('board',selectedBoard);
        sessionCard.append(button('Copy board link', async () => {
          try { await navigator.clipboard.writeText(share.href); status.textContent = 'Board link copied.'; }
          catch { status.textContent = share.href; }
        }));
        const current = records('board').find(board => board.id === selectedBoard);
        if (current && (['owner','admin'].includes(view.role) || current.author === view.user.id) && view.role !== 'viewer') sessionCard.append(button(current.done ? 'Reopen brainstorm' : 'End brainstorm',
          async () => {
            const result = await act('save',{id:current.id,done:!current.done,expected:current.updated});
            if (result && !current.done) {
              const celebrate = layout.celebration?.querySelector('input');
              if (celebrate) celebrate.checked = true;
            }
          }));
        graph('idea');
        break;
      case 'junctions':
        useCard('junctions','Decisions and options');
        content.append(button('Plan in Ship', () => go('ship')));
        graph('decision');
        break;
      case 'ship':
        useCard('projects','Roadmap');
        renderer('project','Project', undefined, records('decision'));
        list('project');
        useCard('tasks','Tasks');
        renderer('task','Task', record => {
          const assignee = select('assignee','Assignee',[['','Unassigned'], ...view.members.map(member => [member.id,member.name])]);
          assignee.value = record?.assignee ?? '';
          return [assignee];
        }, records('project'));
        list('task',{ complete:true });
        useCard('checkins','Team check-ins');
        renderer('checkin','Check-in');
        list('checkin');
        break;
      case 'sprint':
        useCard('focus',params.has('recovery') ? 'Recovery break' : 'Focus session');
        content.append(element('strong','25:00',{'data-clock':''}));
        if (!timer()) content.append(form([field('title','Focus goal',{ required:'',value:params.has('recovery') ? 'Recovery break' : '' }),field('minutes','Minutes',{ type:'number',min:1,max:180,value:params.has('recovery') ? 10 : 25,required:'' })],'Start', data => {
          setTimer({ start:Date.now(), title:data.title, minutes:Number(data.minutes) }); render();
        }));
        else content.append(button(timer().paused ? 'Resume' : 'Pause', () => {
          const time = timer();
          const now = Date.now();
          setTimer(time.paused ? { ...time, start:time.start + now - time.paused, paused:null } : { ...time, paused:now });
          render();
        }), button('Finish', async () => {
          const time = timer();
          const seconds = Math.max(0, Math.round(((time.paused || Date.now()) - time.start) / 1000));
          if (await act('save',{ kind:'focus',title:time.title,text:seconds + ' seconds',done:true })) { setTimer(null); render(); }
        }));
        updateClock();
        useCard('sessions','Recorded sessions',rail);
        list('focus',{editable:false});
        break;
      case 'lantern':
        useCard('review','Weekly insights');
        content.append(element('p',records('focus').length + ' focus sessions logged · ' +
          records('task').filter(item => item.completedBy === view.user.id).length + ' tasks currently complete in this workspace'));
        useCard('experiments','Experiments');
        renderer('experiment','Experiment');
        list('experiment',{complete:true});
        useCard('retrospective','Team retrospective',rail);
        renderer('retrospective','Retrospective note');
        list('retrospective');
        break;
      case 'harbor':
        useCard('wellbeing','How are you arriving?');
        renderer('wellbeing','Wellbeing check-in');
        list('wellbeing');
        useCard('journal','Private journal');
        renderer('journal','Journal entry');
        list('journal');
        break;
      case 'teams': {
        useCard('membership','Team access',rail);
        content.append(form([field('name','Team name',{required:''})],'Create team', data => act('create-space',data,'Team created.')),
          form([field('invite','Invite code',{value:invite ?? '',required:''})],'Join team', data => act('join',data,'Team joined.')));
        if (['owner','admin'].includes(view.role) && !view.spaces.find(item => item.id === view.space).personal) {
          const inviteButton = button(view.invite ? 'Replace invite' : 'Create invite', async () => {
            if (!view.invite || await confirmAction('Replace invite','The current invite link will stop working.')) act('invite',{});
          });
          if (view.invite) inviteButton.classList.add('destructive-action');
          content.append(inviteButton);
          if (view.invite) content.append(element('a','Open team invite link',{ href:'/teams.html?invite=' + view.invite }),
            field('copy-invite','Invite code',{value:view.invite,readonly:''}));
        }
        useCard('members','Contributions');
        for (const member of view.members) {
          const ideas = records('idea').filter(item => item.author === member.id).length;
          const tasks = records('task').filter(item => item.done && item.completedBy === member.id).length;
          const checkins = records('checkin').filter(item => item.author === member.id).length;
          content.append(element('div',member.name + ' · ' + member.role + ' · ' + ideas + ' ideas · ' + tasks + ' tasks completed · ' + checkins + ' check-ins',{class:'record'}));
          if (view.role === 'owner' && member.role !== 'owner') {
            const roles = select('role','Role for ' + member.name,[['admin','Admin'],['member','Member'],['viewer','Viewer']]);
            roles.value = member.role;
            content.append(form([roles],'Update role', data => act('role',{member:member.id,...data})));
          }
        }
        break;
      }
      case 'settings':
        useCard('profile','Account settings');
        content.append(element('p',view.user.email),
          form([field('name','Display name',{value:view.user.name,required:''})],'Save profile',data => act('profile',data)),
          button('View contributions', () => go('teams')));
        break;
    }
    if (screen === 'brainstorm') rail.append(sidebar);
    const preferred = {
      workspace:'Add note', brainstorm:'Add idea', junctions:'Add decision option', sprint:'Start',
      ship:'Add task', lantern:'Add experiment', harbor:'Add wellbeing check-in', teams:'Create team', settings:'Save profile'
    };
    const controls = [...panel.querySelectorAll('button:not(.board-note)')];
    const primaryAction = screen === 'home' ? layout.original.get('Start my day') :
      controls.find(control => control.textContent === (edit ? 'Save changes' : preferred[screen])) ||
      controls.find(control => control.type === 'submit');
    if (primaryAction && !primaryAction.classList.contains('destructive-action')) primaryAction.dataset.primary = '';
    if (boardScreen) fitBoard();
    if (scroll) {
      const next = panel.querySelector('.canvas-scroll');
      if (next) [next.scrollLeft,next.scrollTop] = scroll;
    }
  }

  const links = { 'Start my day':'sprint', 'Start live brainstorm':'brainstorm', 'Send to Ship':'ship',
    'View my contribution record':'teams', 'Plan the day':'ship', 'Invite the team':'teams',
    'Start a recovery session':'sprint' };
  const forms = { 'New note':'Note','New research':'Research source','Start a session':'Focus goal',
    'New project':'Project','Add task':'Task','Post check-in':'Check-in','Start an experiment':'Experiment',
    'Check in':'Wellbeing check-in','Open journal':'Journal entry','Add member':'Invite code','Permissions':'Team name',
    'Team retrospective':'Retrospective note',
    'Save changes':'Display name','Add option':'Decision option' };
  for (const [title,node] of layout.original) {
    if (!node.isConnected) continue;
    if (links[title]) {
      node.hidden = false;
      node.onclick = () => title === 'Start a recovery session' ? location.assign('/sprint.html?recovery=1') : go(links[title]);
    } else if (forms[title]) {
      node.hidden = false;
      node.onclick = () => [...body.querySelectorAll('input')].find(field => field.getAttribute('aria-label') === forms[title])?.focus();
    } else if (title === 'Delivery report' || title === 'Weekly insights') {
      node.hidden = false;
      node.onclick = () => {
        if (title === 'Delivery report') layout.sidebar.scrollIntoView({block:'nearest'});
        else layout.slots.review?.scrollIntoView({block:'start'});
      };
    } else node.hidden = true;
  }
  await refresh(true);
  if (view && invite && screen === 'teams') status.textContent = 'Select Join team to accept the invite.';
  if (screen === 'sprint') setInterval(updateClock, 1000);
  if (screen === 'brainstorm') {
    presence();
    setInterval(presence, 700);
  }
  let polling = false;
  setInterval(async () => {
    if (document.hidden || pending || polling) return;
    polling = true;
    try { await refresh(); } finally { polling = false; }
  }, screen === 'brainstorm' ? 800 : 2500);
}


