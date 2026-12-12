import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const initial = () => ({ people: {}, sessions: {}, spaces: {}, records: {} });
const token = () => randomBytes(32).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
const own = (object, key) => Object.hasOwn(object, key) ? object[key] : undefined;
const clean = (value, limit = 200) => typeof value === 'string' ? value.trim().slice(0, limit) : '';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };
const privateKinds = new Set(['journal', 'wellbeing', 'focus', 'experiment']);
const kinds = new Set(['note', 'idea', 'decision', 'project', 'task', 'checkin', 'journal', 'wellbeing', 'focus', 'experiment', 'board', 'stroke', 'source', 'retrospective']);
const administrative = role => role === 'owner' || role === 'admin';

function addSpace(state, name, user, personal = false) {
  const id = randomUUID();
  state.spaces[id] = { id, name, personal, members: { [user]: 'owner' }, invite: null };
  return id;
}

export function apply(state, sessionToken, action, input = {}) {
  const now = Date.now();
  if (action === 'signup' || action === 'signin') {
    const email = clean(input.email).toLowerCase();
    const password = typeof input.password === 'string' ? input.password : '';
    if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8 || password.length > 256)
      fail(400, 'Enter an email and a password of 8–256 characters.');
    let person = Object.values(state.people).find(value => value.email === email);
    if (action === 'signup') {
      if (person) fail(409, 'An account already uses that email.');
      const id = randomUUID();
      const salt = token();
      person = { id, email, name: clean(input.name) || email.split('@')[0],
        salt, hash: scryptSync(password, salt, 64).toString('hex') };
      state.people[id] = person;
      addSpace(state, 'Personal workspace', id, true);
    } else {
      const derived = scryptSync(password, person?.salt ?? 'progress-signin', 64);
      if (!person || !timingSafeEqual(Buffer.from(person.hash, 'hex'), derived))
        fail(401, 'Email or password is incorrect.');
    }
    const session = token();
    state.sessions[digest(session)] = { user: person.id, expires: now + 7 * 86400000 };
    return { session };
  }
  const key = digest(sessionToken || '');
  const session = own(state.sessions, key);
  if (!session || session.expires <= now) fail(401, 'Sign in to continue.');
  const user = session.user;
  if (action === 'signout') { delete state.sessions[key]; return {}; }
  if (action === 'profile') {
    const name = clean(input.name);
    if (!name) fail(400, 'Enter a display name.');
    state.people[user].name = name;
    return {};
  }
  if (action === 'create-space') {
    const name = clean(input.name);
    if (!name) fail(400, 'Enter a team name.');
    return { space: addSpace(state, name, user) };
  }
  if (action === 'join') {
    const invite = clean(input.invite);
    const space = invite && Object.values(state.spaces).find(item => item.invite === invite);
    if (!space) fail(404, 'This invite is unavailable.');
    space.members[user] ??= 'member';
    return { space: space.id };
  }
  const spaces = Object.values(state.spaces).filter(item => own(item.members, user));
  const space = input.space ? own(state.spaces, input.space) :
    spaces.find(item => item.demoKey && item.members[user] === 'owner') || spaces.find(item => item.personal);
  const role = space && own(space.members, user);
  if (!role) fail(403, 'You do not have access to this workspace.');
  const visible = item => privateKinds.has(item.kind) ? item.author === user : item.space === space.id;
  const validBoard = id => !id || (own(state.records,id)?.kind === 'board' && state.records[id].space === space.id);
  if (action === 'presence') {
    const board = clean(input.board);
    if (!validBoard(board)) fail(404, 'This brainstorm is unavailable.');
    state.presence ??= {};
    for (const [id, entry] of Object.entries(state.presence))
      if (entry.expires <= now) delete state.presence[id];
    const client = clean(input.client, 40);
    if (!/^[a-f0-9-]{36}$/.test(client)) fail(400, 'This browser session is invalid.');
    const coord = value => Number.isFinite(value) ? Math.round(Math.min(1200, Math.max(0, value))) : null;
    state.presence[user + ':' + client] = { user, board, space:space.id, x:coord(input.x), y:coord(input.y), expires:now + 5000 };
    return { peers:Object.values(state.presence).filter(entry =>
      entry.space === space.id && entry.board === board && entry.user !== user && own(space.members, entry.user))
      .map(({user,x,y}) => ({user,x,y,name:state.people[user].name})) };
  }
  if (action === 'view') {
    const { name, email } = state.people[user];
    return { user: { id: user, name, email }, space: space.id, role,
      spaces: spaces.map(({ id, name, personal }) => ({ id, name, personal })),
      members: Object.entries(space.members).map(([id, role]) => ({ id, role, name: state.people[id].name })),
      invite: administrative(role) ? space.invite : null,
      records: Object.values(state.records).filter(visible) };
  }
  if (action === 'invite' || action === 'role') {
    if (space.personal || !administrative(role)) fail(403, 'Team managers can change team access.');
    if (action === 'invite') return { invite: space.invite = token() };
    if (role !== 'owner' || !own(space.members, input.member) || space.members[input.member] === 'owner')
      fail(403, 'Only the owner can change member roles.');
    if (!['admin', 'member', 'viewer'].includes(input.role)) fail(400, 'Choose a valid role.');
    space.members[input.member] = input.role;
    return {};
  }
  if (action === 'vote') {
    if (role === 'viewer') fail(403,'This workspace is read only.');
    const choice = own(state.records,input.id);
    if (!choice || choice.space !== space.id || choice.kind !== 'decision') fail(404,'This option is unavailable.');
    if (choice.done) fail(409,'Voting is closed for this option.');
    choice.votes ??= [];
    const index = choice.votes.indexOf(user);
    if (index < 0) choice.votes.push(user);
    else choice.votes.splice(index,1);
    return {};
  }
  if (action !== 'save') fail(404, 'Unknown action.');
  const existing = input.id ? own(state.records, input.id) : undefined;
  if (input.id && (!existing || !visible(existing))) fail(404, 'Record is unavailable.');
  const kind = existing?.kind ?? input.kind;
  if (!kinds.has(kind)) fail(400, 'Choose a valid record type.');
  const privateRecord = privateKinds.has(kind);
  if (!privateRecord && role === 'viewer') fail(403, 'This workspace is read only.');
  if (existing && kind !== 'task' && existing.author !== user && !administrative(role) && kind !== 'idea')
    fail(403, 'Only the author or a team manager can edit this item.');
  if (existing?.kind === 'task' && existing.author !== user && existing.assignee !== user && !administrative(role))
    fail(403, 'Only the author, assignee, or a team manager can edit this task.');
  const id = existing?.id ?? randomUUID();
  const title = clean(input.title ?? existing?.title);
  if (!title) fail(400, 'Enter a title.');
  const reference = clean(input.reference ?? existing?.reference);
  const target = reference && own(state.records, reference);
  if (reference && (!target || target.space !== space.id || privateKinds.has(target.kind)))
    fail(400, 'Choose an item in this workspace.');
  const assignee = kind === 'task' ? clean(input.assignee ?? existing?.assignee) : '';
  if (assignee && !own(space.members, assignee)) fail(400, 'Choose a workspace member.');
  const board = ['idea','stroke'].includes(kind) ? clean(input.board ?? existing?.board) : '';
  if (!validBoard(board))
    fail(400, 'Choose a brainstorm in this workspace.');
  if (kind === 'idea' && target && (target.kind !== 'idea' || (target.board ?? '') !== board))
    fail(400, 'Link ideas in the same brainstorm.');
  if (['idea','stroke'].includes(kind) && board && state.records[board].done)
    fail(409, 'This brainstorm has ended.');
  if (existing && input.expected !== undefined && input.expected !== existing.updated)
    fail(409, 'This item changed. Refresh and try again.');
  const points = kind === 'stroke' && Array.isArray(input.points) ? input.points.slice(0,300).map(point =>
    Array.isArray(point) && point.length === 2 && point.every(n => Number.isFinite(n) && n >= 0 && n <= 1200) ? point : null
  ).filter(Boolean) : undefined;
  if (kind === 'stroke' && (!points || points.length < 2)) fail(400, 'Draw a line with at least two points.');
  if (kind === 'idea') {
    let ancestor = target;
    const seen = new Set([id]);
    while (ancestor) {
      if (seen.has(ancestor.id)) fail(409, 'This link would create a cycle.');
      seen.add(ancestor.id);
      ancestor = own(state.records, ancestor.reference);
    }
  }
  const done = input.done === undefined ? existing?.done ?? false : input.done === true;
  const coordinate = (value, fallback) => Number.isFinite(value) ? Math.max(0, Math.min(1000, value)) : fallback;
  state.records[id] = { id, kind, title, text: clean(input.text ?? existing?.text, 4000),
    author: existing?.author ?? user, space: privateRecord ? null : space.id, reference, board, assignee, done, points, votes:existing?.votes,
    completedBy: done ? existing?.completedBy || user : null,
    x: coordinate(input.x, existing?.x ?? 20), y: coordinate(input.y, existing?.y ?? 20),
    created: existing?.created ?? now, updated: Math.max(now, (existing?.updated ?? 0) + 1) };
  return { id };
}


