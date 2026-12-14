import { randomBytes, randomUUID } from 'node:crypto';
import { apply } from './model.mjs';

export const DEMO_KEY = 'design-demo-v1';
export const DEMO_NAME = 'Progress Design Demo';

export function ensureDemoWorkspace(state, requesterUid = null, { seedPersonalForRequester = false } = {}) {
  let existingSpace = Object.values(state.spaces).find((s) => s.demoKey === DEMO_KEY);
  const now = Date.now();
  const minAgo = (m) => now - m * 60_000;
  const hourAgo = (h) => now - h * 3_600_000;
  const dayAgo = (d) => now - d * 86_400_000;

  if (existingSpace) {
    if (requesterUid && !existingSpace.members[requesterUid]) {
      existingSpace.members[requesterUid] = 'admin';
      existingSpace.auditLog ??= [];
      const p = state.people[requesterUid];
      if (p) {
        existingSpace.auditLog.unshift({
          id: randomUUID(),
          actorId: requesterUid,
          actorName: p.name,
          actorInitials: p.name.slice(0, 1).toUpperCase(),
          actorColor: p.accentColor || '#6B4DF0',
          summary: 'joined Progress Design Demo',
          created: now,
        });
      }
    }
    return { spaceId: existingSpace.id, created: false, ownerEmail: 'demo@progress.test', password: null };
  }

  const password = randomBytes(15).toString('base64url');
  const ownerEmail = 'demo@progress.test';

  const ensurePerson = (displayName, email, accentColor, secret = randomBytes(24).toString('hex')) => {
    const found = Object.values(state.people).find((p) => p.email === email);
    if (found) {
      found.accentColor ||= accentColor;
      return { id: found.id, session: null, name: found.name, accentColor: found.accentColor };
    }
    const { session } = apply(state, '', 'signup', { name: displayName, email, password: secret });
    const id = apply(state, session, 'view').user.id;
    state.people[id].accentColor = accentColor;
    return { id, session, name: displayName, accentColor };
  };

  const dev = ensurePerson('Dev', ownerEmail, '#6B4DF0', password);
  const alex = ensurePerson('Alex', 'alex-demo@progress.test', '#FF9F45');
  const sam = ensurePerson('Sam', 'sam-demo@progress.test', '#FF6B9D');
  const chris = ensurePerson('Chris', 'chris-demo@progress.test', '#4ECDC4');

  const spaceId = randomUUID();
  state.spaces[spaceId] = { id: spaceId, name: DEMO_NAME, personal: false, members: { [dev.id]: 'owner' }, invite: null };
  const space = state.spaces[spaceId];
  space.demoKey = DEMO_KEY;
  space.invite = 'PROGRESS-DEMO-' + randomBytes(3).toString('hex').toUpperCase();
  space.githubRepo = 'progress-app/progress-workspace';
  space.calendarConnected = true;

  for (const personId of [alex.id, sam.id, chris.id]) {
    space.members[personId] = 'member';
  }
  if (requesterUid && !space.members[requesterUid]) {
    space.members[requesterUid] = 'admin';
  }

  space.memberProfiles = {
    [dev.id]: {
      department: 'TEAM LEAD',
      skills: 'Architecture, Auth, Facilitation',
      responsibilities: 'Shipped auth, led the brainstorm',
      availability: 'available',
      statusNote: 'Available',
    },
    [alex.id]: {
      department: 'DEVELOPER',
      skills: 'Frontend, Canvas, Code review',
      responsibilities: '3 pull requests, 4 reviews',
      availability: 'focus',
      statusNote: 'In focus until 2 PM',
    },
    [sam.id]: {
      department: 'DESIGNER',
      skills: 'Brand system, Mockups, UX',
      responsibilities: 'Brand system and 2 mockups',
      availability: 'away',
      statusNote: 'Blocked',
    },
    [chris.id]: {
      department: 'RESEARCHER',
      skills: 'Competitor research, Synthesis, Docs',
      responsibilities: 'Competitor research and notes',
      availability: 'available',
      statusNote: 'Available',
    },
  };

  space.auditLog = [
    {
      id: randomUUID(),
      actorId: dev.id,
      actorName: 'Dev',
      actorInitials: 'D',
      actorColor: '#6B4DF0',
      summary: 'changed Harbor privacy',
      created: hourAgo(2),
    },
    {
      id: randomUUID(),
      actorId: alex.id,
      actorName: 'Alex',
      actorInitials: 'A',
      actorColor: '#FF9F45',
      summary: 'accepted an invite as Member',
      created: dayAgo(2),
    },
    {
      id: randomUUID(),
      actorId: chris.id,
      actorName: 'Chris',
      actorInitials: 'C',
      actorColor: '#4ECDC4',
      summary: 'connected workspace tools',
      created: dayAgo(6),
    },
  ];

  const put = (authorId, kind, title, text, extra = {}) => {
    const id = randomUUID();
    const t = extra.created || now;
    state.records[id] = {
      id,
      kind,
      title,
      text: text || '',
      author: authorId,
      authorName: extra.authorName,
      space: extra.private ? null : spaceId,
      originalSpace: extra.private ? spaceId : undefined,
      reference: extra.reference || '',
      board: extra.board || '',
      assignee: extra.assignee || '',
      assigneeIds: extra.assigneeIds || (extra.assignee ? [extra.assignee] : []),
      nodeType: extra.nodeType,
      dueDate: extra.dueDate || '',
      estimateMinutes: extra.estimateMinutes,
      tags: extra.tags || '',
      done: !!extra.done,
      completedBy: extra.done ? extra.completedBy || authorId : '',
      x: extra.x ?? 40,
      y: extra.y ?? 40,
      color: extra.color || '#FFD23F',
      points: extra.points,
      votes: extra.votes || [],
      meta: extra.meta || {},
      created: t,
      updated: extra.updated || t,
    };
    return id;
  };

  // --- Workspace notes, docs, sources, scratchpad, whiteboard, mind map ---
  const authNote = put(dev.id, 'note', 'Auth approach', 'Prefer hosted authentication for the hackathon. Compare integration time, callback handling, and account recovery.', { created: hourAgo(3), meta: { subType: 'Note', location: 'Auth research' } });
  put(dev.id, 'note', 'Auth decision notes', 'Keep auth setup simple, document callback URLs, and compare managed vs self-hosted cost before 10:00 Junctions.', { created: hourAgo(4), meta: { subType: 'Note', location: 'Auth research' } });
  put(sam.id, 'note', 'Daily rhythm', 'Briefing -> brainstorm -> decision -> focus -> recap.', { created: dayAgo(1), meta: { subType: 'Note', location: 'Product' } });
  put(dev.id, 'note', 'Quick capture', '3 unsorted items.', { color: '#FFD23F', x: 80, y: 120, created: hourAgo(1), meta: { subType: 'Scratchpad', location: 'Unsorted', pinnedCard: true, label: 'SCRATCHPAD' } });
  put(chris.id, 'doc', 'Launch checklist', '1. Verify sign-in and invite flow\n2. Confirm responsive mobile breakpoints\n3. Run two-account end-to-end walkthrough', { created: dayAgo(1), meta: { subType: 'Smart doc', location: 'Beta' } });
  put(sam.id, 'doc', 'Weekly review', 'Gather last 7 days of notes, decisions, and blockers for Friday Lantern review.', { created: dayAgo(5), meta: { subType: 'Workflow', location: 'Lantern' } });
  put(chris.id, 'note', 'Sprint planning', '4 people invited.', { color: '#A6EDE6', x: 380, y: 120, created: dayAgo(2), meta: { subType: 'Whiteboard', location: 'Sprint 12', pinnedCard: true, label: 'WHITEBOARD' } });

  put(chris.id, 'source', 'OAuth provider docs', 'Official documentation covering hosted login, callback URLs, and free tier quotas.', { created: dayAgo(1), meta: { sourceType: 'Docs', position: 'Managed auth', cost: 'Free tier', confidence: 90 } });
  put(alex.id, 'source', 'Open-source case study', 'Engineering writeup on operating self-hosted sessions and WebSocket presence at small team scale.', { created: dayAgo(1), meta: { sourceType: 'Case study', position: 'Self-hosted', cost: 'Dev hours', confidence: 75 } });
  put(dev.id, 'source', 'Vendor pricing page', 'Pricing tiers showing managed service cost jump past 10k monthly active users.', { created: hourAgo(20), meta: { sourceType: 'Pricing', position: 'Managed auth', cost: 'Rises at 10k', confidence: 60 } });

  const onboardingBoard = put(alex.id, 'board', 'Onboarding flow', 'Theme: smooth first-run experience', { created: dayAgo(1), meta: { subType: 'Mind map', location: 'Onboarding', pinnedCard: true, label: 'MIND MAP' } });
  const obRoot = put(alex.id, 'idea', 'First sign-in', 'Landing straight in your personal workspace with zero friction.', { board: onboardingBoard, x: 120, y: 220, color: '#FFB3CB', nodeType: 'sticky' });
  put(dev.id, 'idea', 'Workspace briefing card', 'Show one clear next step right on Home.', { board: onboardingBoard, reference: obRoot, x: 420, y: 160, color: '#FFD23F', nodeType: 'sticky' });
  put(sam.id, 'idea', 'Team invite link', 'One-click invite into shared brainstorms.', { board: onboardingBoard, reference: obRoot, x: 420, y: 340, color: '#4ECDC4', nodeType: 'sticky' });

  // --- Live Brainstorm board ---
  const board = put(dev.id, 'board', 'Product brainstorm', 'Theme: a daily rhythm', { created: hourAgo(2), meta: { roundTitle: 'Round 2 of 3', recapText: '0:45 · recorded by Sam' } });
  const bMorning = put(dev.id, 'idea', 'Morning briefing on Home', 'Daily priorities, deadlines and blockers on Home.', { board, x: 110, y: 120, color: '#FFD23F', nodeType: 'sticky', votes: [dev.id, alex.id, sam.id, chris.id] });
  const bCursors = put(alex.id, 'idea', 'Live cursors and presence', 'Cursors, presence and sticky notes for the team.', { board, reference: bMorning, x: 460, y: 95, color: '#FF6B9D', nodeType: 'sticky', votes: [dev.id, alex.id] });
  const bAnon = put(chris.id, 'idea', 'Anonymous ideas round', 'Collect early ideas before revealing authors.', { board, reference: bCursors, x: 820, y: 130, color: '#4ECDC4', nodeType: 'sticky', votes: [sam.id] });
  const bPause = put(sam.id, 'idea', 'Pause before big decisions', 'Facts versus assumptions before a vote closes.', { board, reference: bMorning, x: 115, y: 455, color: '#6B4DF0', nodeType: 'sticky', votes: [sam.id, chris.id] });
  put(dev.id, 'idea', 'Vote with dots', 'Give everyone 3 dots to compare ideas.', { board, reference: bPause, x: 470, y: 445, color: '#FF9F45', nodeType: 'sticky', votes: [dev.id] });
  const bConvert = put(alex.id, 'idea', 'Idea to project in one click', 'Turn selected ideas into a delivery plan.', { board, reference: bPause, x: 825, y: 470, color: '#FFE680', nodeType: 'sticky', votes: [dev.id, alex.id, sam.id] });
  put(sam.id, 'stroke', 'Connector sketch', '', { board, points: [[760, 645], [812, 625], [874, 625], [910, 653]] });
  put(sam.id, 'board_summary', 'Round 2 voice recap', '0:45 · recorded by Sam — Team aligns on Morning briefing, Live board, and Decision pause as core MVP pillars.', { board, created: minAgo(25) });

  // Add 4 comments on brainstorm ideas
  state.comments ??= {};
  for (const [authorObj, recId, body] of [
    [alex, bMorning, 'Keep the briefing under 3 sentences so it fits above the timeline.'],
    [sam, bCursors, 'Color-coded pills make it easy to spot who is editing.'],
    [chris, bPause, 'We should highlight unverified assumptions before voting closes.'],
    [dev, bConvert, 'Let us wire this straight to Ship and keep authorship.'],
  ]) {
    const cid = randomUUID();
    state.comments[cid] = { id: cid, space: spaceId, recordId: recId, authorId: authorObj.id, authorName: authorObj.name, text: body, created: minAgo(30) };
  }

  // --- Junctions: Question, Options, Criteria, Facts, Risks ---
  put(dev.id, 'board_summary', 'Pick the real-time approach', 'For the hackathon. Decide by Friday, 5 PM.', {
    reference: authNote,
    meta: { subType: 'decision_question', deadline: 'Friday, 5 PM', leaning: 'Option A' },
  });

  const optA = put(dev.id, 'decision', 'Managed realtime service', 'Fast to ship, less control. Speed 5/5 · Control 3/5 · AI fit 4/5', {
    x: 380, y: 60, color: '#FFE680', reference: bMorning, votes: [dev.id, alex.id],
    meta: { optionCode: 'OPTION A', scores: { speed: 5, control: 3, ai: 4 } },
  });
  const optB = put(sam.id, 'decision', 'Custom WebSocket server', 'Full control, more to build. Speed 2/5 · Control 5/5 · AI fit 3/5', {
    x: 380, y: 240, color: '#FFB3CB', reference: bCursors, votes: [sam.id],
    meta: { optionCode: 'OPTION B', scores: { speed: 2, control: 5, ai: 3 } },
  });
  const optC = put(chris.id, 'decision', 'Hosted canvas SDK', 'Quickest canvas, limited AI hooks. Speed 4/5 · Control 2/5 · AI fit 2/5', {
    x: 380, y: 420, color: '#A6EDE6', reference: bAnon, votes: [],
    meta: { optionCode: 'OPTION C', scores: { speed: 4, control: 2, ai: 2 } },
  });

  put(dev.id, 'criterion', 'Speed to ship', 'Shipping a reliable collaborative workflow before the Friday demo.', {
    meta: { key: 'speed', weight: 'high', scores: { [optA]: 5, [optB]: 2, [optC]: 4 } },
  });
  put(sam.id, 'criterion', 'Control over the stack', 'Ability to customize presence, room access rules, and persistence.', {
    meta: { key: 'control', weight: 'medium', scores: { [optA]: 3, [optB]: 5, [optC]: 2 } },
  });
  put(alex.id, 'criterion', 'Fit with the AI features', 'Keeping hooks open for structured summaries and facilitation.', {
    meta: { key: 'ai', weight: 'high', scores: { [optA]: 4, [optB]: 3, [optC]: 2 } },
  });

  for (const title of [
    'Decision deadline is Friday 5 PM',
    'Four teammates are active in the workspace',
    'Managed free tier fits expected demo traffic',
    'Board state stays below 50 KB',
  ]) put(dev.id, 'fact', title, 'Verified in Auth research.');

  for (const title of [
    'Vendor pricing rises sharply at 10k users',
    'Custom WebSockets need reconnect handling',
    'Hosted SDK limits custom AI hooks',
  ]) put(chris.id, 'risk', title, 'Monitor before Beta.');

  // --- Ship: Projects, Tasks, Blockers, Goals, Check-ins ---
  const pAuth = put(dev.id, 'project', 'Auth', 'Authentication, sessions, and workspace access.', { done: true, reference: optA, meta: { status: 'Shipped', startWeek: 1, spanWeeks: 2, color: '#4ECDC4' } });
  const pDash = put(dev.id, 'project', 'Dashboard', 'Core home briefing, cards, and shared focus views.', { reference: optA, meta: { status: 'In progress', startWeek: 2, spanWeeks: 4, color: '#FFD23F' } });
  put(sam.id, 'project', 'Daily briefing', 'Morning priorities connected to live workspace activity.', { meta: { status: 'Next', startWeek: 4, spanWeeks: 2, color: '#FF9F45' } });
  put(alex.id, 'project', 'Harbor private mode', 'Private check-ins, journals, and optional team pulse.', { meta: { status: 'Planned', startWeek: 5, spanWeeks: 2, color: '#6B4DF0' } });
  const pBeta = put(alex.id, 'project', 'Beta', 'Cross-screen verification and team onboarding.', { meta: { status: 'In progress', startWeek: 3, spanWeeks: 4, color: '#FF6B9D' } });
  const pSprint12 = put(dev.id, 'project', 'Sprint 12', 'Current sprint polish and brainstorm wrap-up.', { meta: { status: 'In progress', startWeek: 1, spanWeeks: 3, color: '#A6EDE6' } });

  put(dev.id, 'task', 'Dashboard cards', 'Connect Home and Workspace cards to live counts.', { reference: pDash, assignee: dev.id, dueDate: 'Fri', estimateMinutes: 60, meta: { priority: 'High', status: 'In progress', dependsOn: 'Shared deps' } });
  put(chris.id, 'task', 'Shared dependency fix', 'Unblock Auth review by finalizing shared schema helper.', { reference: pDash, assignee: chris.id, dueDate: 'Thu', estimateMinutes: 45, meta: { priority: 'High', status: 'In progress', dependsOn: '—' } });
  put(sam.id, 'task', 'Auth review', 'Review callback edge cases once shared deps land.', { reference: pAuth, assignee: sam.id, dueDate: 'Mon', estimateMinutes: 45, meta: { priority: 'Medium', status: 'Blocked', dependsOn: 'Shared deps' } });
  put(alex.id, 'task', 'Invite flow', 'Verify link-based onboarding for new teammates.', { reference: pBeta, assignee: alex.id, dueDate: 'Next wk', estimateMinutes: 40, meta: { priority: 'Medium', status: 'To do', dependsOn: 'Auth' } });
  put(chris.id, 'task', 'Write handover', 'Document Harbor privacy and local setup notes.', { reference: pBeta, assignee: chris.id, dueDate: 'Next wk', estimateMinutes: 40, meta: { priority: 'Low', status: 'To do', dependsOn: '—' } });
  put(alex.id, 'task', 'Brainstorm summary', 'Archive round 2 brainstorm choices into Ship.', { reference: pSprint12, assignee: alex.id, dueDate: 'Done', done: true, completedBy: alex.id, estimateMinutes: 30, meta: { priority: 'Low', status: 'Done', dependsOn: '—' } });
  put(dev.id, 'task', 'Auth flow', 'Implement local session cookies and role checks.', { reference: pAuth, assignee: dev.id, dueDate: 'Done', done: true, completedBy: dev.id, estimateMinutes: 90, meta: { priority: 'High', status: 'Done', dependsOn: '—' } });
  put(sam.id, 'task', 'Beta checklist', 'Check mobile 390px and laptop 1366px viewports.', { reference: pBeta, assignee: sam.id, dueDate: 'Next wk', estimateMinutes: 35, meta: { priority: 'Medium', status: 'To do', dependsOn: 'Invite flow' } });

  put(sam.id, 'blocker', 'Auth review waits on the shared dependency.', 'Ten minutes with Chris before the brainstorm could save a day.', { assignee: chris.id, dueDate: 'Thu', reference: pAuth });
  put(dev.id, 'goal', 'Launch beta by end of sprint', 'All core workflows verified with two accounts.', { meta: { progress: 60 } });
  put(sam.id, 'goal', 'Improve handover quality', 'Include decisions and assumptions in every handover doc.', { meta: { progress: 35 } });

  put(dev.id, 'checkin', 'Morning plan', 'Finished Auth, brainstorm summary · Next: Dashboard cards · Blocking: Shared dependency', { created: hourAgo(2) });
  put(chris.id, 'checkin', 'Dependency fix underway', 'Cleaning up the shared schema types before Thu.', { created: hourAgo(1) });
  put(alex.id, 'checkin', '3 pull requests & reviews done', 'In focus until 2 PM reviewing PRs.', { created: minAgo(40) });

  // --- Team Sprint Rooms / Presence ---
  put(alex.id, 'sprint_room', 'Review · until 2 PM', '48 min', { meta: { remaining: '48 min', statusText: 'Review · until 2 PM' } });
  put(sam.id, 'sprint_room', 'Blocked · waiting on Chris', '', { meta: { remaining: '', statusText: 'Blocked · waiting on Chris' } });
  put(chris.id, 'sprint_room', 'Handover · until 1 PM', '35 min', { meta: { remaining: '35 min', statusText: 'Handover · until 1 PM' } });

  // --- Lantern: Retrospectives & Habits ---
  put(dev.id, 'retrospective', 'Estimates run long', 'Review tasks took about 20% longer than planned in 3 of 4 sessions, based on recorded sessions.', { created: dayAgo(1), meta: { badge: 'Confirmed', seen: '3x', evidence: '3 of 4 sessions' } });
  put(sam.id, 'retrospective', 'Sprint 12', 'Keep short stand-ups. Change handovers.', { created: dayAgo(2), meta: { badge: 'Sprint 12', tag: 'RETROSPECTIVE' } });
  put(dev.id, 'habit', 'Morning plan', '5 day streak', { meta: { count: 4, target: 5, label: '4 / 5' } });
  put(dev.id, 'habit', 'Daily check-in', 'Posted 4 days', { meta: { count: 4, target: 5 } });
  put(dev.id, 'habit', 'Break after focus', '2 of 4 sessions', { meta: { count: 2, target: 4 } });

  // --- Teams messages ---
  state.messages ??= {};
  const msgId = randomUUID();
  state.messages[msgId] = { id: msgId, space: spaceId, channel: 'general', authorId: dev.id, authorName: 'Dev', text: 'Morning everyone! Decision pause on Auth ends before 10:00 Junctions.', created: hourAgo(3) };

  // Seed private demo records for Dev (the demo owner)
  seedPrivateDemoRecordsForUser(state, dev.id, spaceId);

  if (seedPersonalForRequester && requesterUid && requesterUid !== dev.id) {
    const hasPersonal = Object.values(state.records).some(
      (r) => r.author === requesterUid && ['journal', 'wellbeing', 'focus', 'recovery', 'experiment', 'distraction'].includes(r.kind)
    );
    if (!hasPersonal) {
      seedPrivateDemoRecordsForUser(state, requesterUid, spaceId);
    }
  }

  for (const account of [dev, alex, sam, chris]) {
    if (account.session) apply(state, account.session, 'signout');
  }

  return { spaceId, created: true, ownerEmail, password: dev.session ? password : null };
}

export function seedPrivateDemoRecordsForUser(state, uid, spaceId) {
  const now = Date.now();
  const hourAgo = (h) => now - h * 3_600_000;
  const dayAgo = (d) => now - d * 86_400_000;
  const putPriv = (kind, title, text, extra = {}) => {
    const id = randomUUID();
    const t = extra.created || now;
    state.records[id] = {
      id,
      kind,
      title,
      text: text || '',
      author: uid,
      space: null,
      originalSpace: spaceId,
      mood: extra.mood || '',
      durationSeconds: extra.durationSeconds ?? 0,
      targetMinutes: extra.targetMinutes ?? 25,
      done: !!extra.done,
      meta: { demoSeed: true, ...(extra.meta || {}) },
      created: t,
      updated: t,
    };
    return id;
  };

  putPriv('focus', 'Standup prep', 'Ship · Sprint 12', { durationSeconds: 18 * 60, targetMinutes: 20, done: true, created: hourAgo(4), meta: { projectTitle: 'Sprint 12', distractions: 0, rating: 4.4 } });
  putPriv('focus', 'Write handover', 'Ship · Beta', { durationSeconds: 52 * 60, targetMinutes: 40, done: true, created: hourAgo(2), meta: { projectTitle: 'Beta', distractions: 2, rating: 3.9 } });
  putPriv('recovery', 'Ten minutes recovery', 'Walked away from desk before the demo.', { durationSeconds: 10 * 60, targetMinutes: 10, done: true, created: dayAgo(1) });
  putPriv('distraction', 'Chat pings x3', '10:12 · confirmed by you', { created: hourAgo(3), meta: { count: 3 } });
  putPriv('distraction', 'Email x1', '10:40 · confirmed by you', { created: hourAgo(2), meta: { count: 1 } });

  putPriv('experiment', 'Pomodoro 50/10', 'Day 3 of 5 · focus rating 4.2 vs 3.6 baseline. Result lands in Lantern.', { done: false, created: dayAgo(3), meta: { progress: 60, rating: 4.2, baselineRating: 3.6 } });
  putPriv('experiment', '25% estimate buffer', 'Add 25% buffer for review tasks and compare planned versus actual time.', { done: false, created: dayAgo(1), meta: { progress: 0, rating: null } });

  putPriv('wellbeing', 'Stretched', 'A little stretched today before the decision session.', { mood: 'Stretched', created: hourAgo(2), meta: { day: 'Fri' } });
  putPriv('journal', 'Friday handover', 'Facts: the deadline is Friday and two tasks remain. Handover is nearly complete.', { mood: 'calm', created: dayAgo(1) });
  putPriv('journal', 'Before the demo', 'Focus on the connected workflow and keep notes concise.', { mood: 'focused', created: dayAgo(4) });
  putPriv('journal', 'Good week', 'Team rhythm felt steady once blockers were visible early.', { mood: 'calm', created: dayAgo(7) });
}
