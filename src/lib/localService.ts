import { request, type User, type Unsubscribe } from './localAuth';
import type * as T from '../types/progress';

export interface SnapshotPayload {
  spaces: T.UserSpaceMembershipIndex[];
  profile: T.UserPublicProfile;
  harbor: T.HarborEntry[];
  sprints: T.SprintSession[];
  experiments: T.ExperimentEntry[];
  distractions: T.HarborEntry[];
  space?: T.WorkspaceSpace | null;
  members?: T.WorkspaceMember[];
  boards?: T.BrainstormBoard[];
  records?: T.WorkspaceRecord[];
  ideaVotes?: T.IdeaVote[];
  decisionVotes?: T.DecisionVote[];
  comments?: T.RecordComment[];
  messages?: T.TeamMessage[];
  directMessages?: T.DirectMessage[];
}

export function revive(value: any): any {
  if (Array.isArray(value)) return value.map(revive);
  if (value && typeof value === 'object') {
    if (typeof value.$time === 'number') {
      const ms = value.$time;
      return { toMillis: () => ms, toDate: () => new Date(ms) };
    }
    return Object.fromEntries(Object.entries(value).map(([key, val]) => [key, revive(val)]));
  }
  return value;
}

type Watch = { callback: (v: any) => void; key: string; previous?: string };
const groups = new Map<string, { watches: Set<Watch>; timer: ReturnType<typeof setInterval>; busy: boolean }>();

async function poll(space: string) {
  const group = groups.get(space);
  if (!group || group.busy) return;
  group.busy = true;
  try {
    const data = await request('snapshot', [space]);
    document.getElementById('progress-sync-error')?.remove();
    for (const watch of group.watches) {
      const raw = watch.key === '*' ? data : data[watch.key];
      const serialized = JSON.stringify(raw);
      if (serialized !== watch.previous) {
        watch.previous = serialized;
        watch.callback(revive(raw));
      }
    }
  } catch (error) {
    if (!document.getElementById('progress-sync-error')) {
      const status = document.createElement('p');
      status.id = 'progress-sync-error';
      status.setAttribute('role', 'alert');
      status.textContent =
        error instanceof Error ? error.message : 'Local server unavailable. Refresh after restarting Progress.';
      document.body.append(status);
    }
  } finally {
    group.busy = false;
  }
}

function subscribe(space: string, key: string, callback: (v: any) => void): Unsubscribe {
  let group = groups.get(space);
  if (!group) {
    group = { watches: new Set(), timer: setInterval(() => void poll(space), 700), busy: false };
    groups.set(space, group);
  }
  const watch = { key, callback };
  group.watches.add(watch);
  queueMicrotask(() => void poll(space));
  return () => {
    group.watches.delete(watch);
    if (!group.watches.size) {
      clearInterval(group.timer);
      groups.delete(space);
    }
  };
}

export async function mutate(action: string, args: unknown[]): Promise<any> {
  const result = await request(action, args);
  for (const space of groups.keys()) void poll(space);
  return result;
}

export const fetchSnapshot = async (spaceId: string): Promise<SnapshotPayload> =>
  revive(await request('snapshot', [spaceId]));

export const subscribeSnapshot = (space: string, cb: (v: SnapshotPayload) => void): Unsubscribe =>
  subscribe(space, '*', cb);

export const ensureUserAndPersonalSpace = (_user: User): Promise<T.UserPublicProfile> => request('profile');
export const loadDemoWorkspace = (): Promise<{ spaceId: string }> => mutate('loadDemoWorkspace', []);
export const updateUserProfile = (uid: string, name: string, color: string, spaces: string[]) =>
  mutate('updateUserProfile', [uid, name, color, spaces]);
export const updateUserPreferences = (uid: string, prefs: Partial<T.UserPreferences>, spaceId = '') =>
  mutate('updateUserPreferences', [uid, prefs, spaceId]);
export const updateMemberProfile = (space: string, uid: string, updates: Partial<T.WorkspaceMember>) =>
  mutate('updateMemberProfile', [space, uid, updates]);
export const updateSpaceGithubRepo = (space: string, repo: string) => mutate('updateSpaceGithubRepo', [space, repo]);
export const toggleCalendarIntegration = (space: string, connected: boolean) =>
  mutate('toggleCalendarIntegration', [space, connected]);
export const createTeamSpace = (uid: string, user: T.UserPublicProfile, name: string): Promise<string> =>
  mutate('createTeamSpace', [uid, user, name]);
export const rotateInviteCode = (uid: string, space: T.WorkspaceSpace): Promise<string> =>
  mutate('rotateInviteCode', [uid, space]);
export const joinSpaceByInviteCode = (uid: string, user: T.UserPublicProfile, code: string): Promise<string> =>
  mutate('joinSpaceByInviteCode', [uid, user, code]);
export const updateMemberRole = (space: string, uid: string, role: T.WorkspaceRole) =>
  mutate('updateMemberRole', [space, uid, role]);
export const createBoard = (
  space: string,
  user: T.UserPublicProfile,
  title: string,
  text = '',
  meta: T.RecordMeta = {}
): Promise<string> => mutate('createBoard', [space, user, title, text, meta]);
export const toggleBoardDone = (space: string, id: string, done: boolean) => mutate('toggleBoardDone', [space, id, done]);
export type SaveRecordInput = Partial<T.WorkspaceRecord> & { kind: T.RecordKind; title: string };
export const saveWorkspaceRecord = (
  space: string,
  user: T.UserPublicProfile,
  input: SaveRecordInput
): Promise<string> => mutate('saveWorkspaceRecord', [space, user, input]);
export const deleteWorkspaceRecord = (space: string, id: string) => mutate('deleteWorkspaceRecord', [space, id]);
export const toggleDecisionVote = (space: string, id: string, user: T.UserPublicProfile, voted: boolean) =>
  mutate('toggleDecisionVote', [space, id, user, voted]);
export const toggleIdeaVote = (space: string, id: string, user: T.UserPublicProfile, voted: boolean) =>
  mutate('toggleIdeaVote', [space, id, user, voted]);
export const addRecordComment = (
  space: string,
  id: string,
  user: T.UserPublicProfile,
  text: string
): Promise<string> => mutate('addRecordComment', [space, id, user, text]);
export const deleteRecordComment = (space: string, id: string) => mutate('deleteRecordComment', [space, id]);
export const sendTeamMessage = (
  space: string,
  channel: string,
  user: T.UserPublicProfile,
  text: string
): Promise<string> => mutate('sendTeamMessage', [space, channel, user, text]);
export const sendDirectMessage = (
  space: string,
  recipient: string,
  user: T.UserPublicProfile,
  text: string
): Promise<string> => mutate('sendDirectMessage', [space, recipient, user, text]);
export const saveHarborEntry = (
  uid: string,
  kind: string,
  title: string,
  text: string,
  mood: string,
  id?: string,
  meta?: T.RecordMeta
) => mutate('saveHarborEntry', [uid, kind, title, text, mood, id, meta]);
export const deleteHarborEntry = (uid: string, id: string) => mutate('deleteHarborEntry', [uid, id]);
export const saveSprintSession = (
  uid: string,
  space: string,
  kind: string,
  title: string,
  duration: number,
  target: number,
  meta?: T.RecordMeta
) => mutate('saveSprintSession', [uid, space, kind, title, duration, target, meta]);
export const saveExperiment = (
  uid: string,
  title: string,
  text: string,
  done = false,
  id?: string,
  meta?: T.RecordMeta
) => mutate('saveExperiment', [uid, title, text, done, id, meta]);
export const deleteExperiment = (uid: string, id: string) => mutate('deleteExperiment', [uid, id]);
export const saveDistraction = (uid: string, title: string, text = '', id?: string, count = 1) =>
  mutate('saveDistraction', [uid, title, text, id, count]);
export const deleteDistraction = (uid: string, id: string) => mutate('deleteDistraction', [uid, id]);

export const subscribeUserSpaces = (_uid: string, cb: (v: T.UserSpaceMembershipIndex[]) => void) =>
  subscribe('', 'spaces', cb);
export const subscribeSpace = (space: string, cb: (v: T.WorkspaceSpace | null) => void) => subscribe(space, 'space', cb);
export const subscribeSpaceMembers = (space: string, cb: (v: T.WorkspaceMember[]) => void) =>
  subscribe(space, 'members', cb);
export const subscribeSpaceBoards = (space: string, cb: (v: T.BrainstormBoard[]) => void) =>
  subscribe(space, 'boards', cb);
export const subscribeSpaceRecords = (space: string, cb: (v: T.WorkspaceRecord[]) => void) =>
  subscribe(space, 'records', cb);
export const subscribeDecisionVotes = (space: string, cb: (v: T.DecisionVote[]) => void) =>
  subscribe(space, 'decisionVotes', cb);
export const subscribeIdeaVotes = (space: string, cb: (v: T.IdeaVote[]) => void) => subscribe(space, 'ideaVotes', cb);
export const subscribeRecordComments = (space: string, cb: (v: T.RecordComment[]) => void) =>
  subscribe(space, 'comments', cb);
export const subscribeTeamMessages = (space: string, cb: (v: T.TeamMessage[]) => void) =>
  subscribe(space, 'messages', cb);
export const subscribeDirectMessages = (space: string, _uid: string, cb: (v: T.DirectMessage[]) => void) =>
  subscribe(space, 'directMessages', cb);
export const subscribeHarborEntries = (_uid: string, cb: (v: T.HarborEntry[]) => void) => subscribe('', 'harbor', cb);
export const subscribeSprintSessions = (_uid: string, cb: (v: T.SprintSession[]) => void) =>
  subscribe('', 'sprints', cb);
export const subscribeExperiments = (_uid: string, cb: (v: T.ExperimentEntry[]) => void) =>
  subscribe('', 'experiments', cb);
export const subscribeDistractions = (_uid: string, cb: (v: T.HarborEntry[]) => void) =>
  subscribe('', 'distractions', cb);
