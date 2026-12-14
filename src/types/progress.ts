interface Timestamp { toMillis(): number; toDate(): Date }

export type ScreenId =
  | 'signin'
  | 'home'
  | 'workspace'
  | 'brainstorm'
  | 'confetti'
  | 'junctions'
  | 'sprint'
  | 'ship'
  | 'lantern'
  | 'harbor'
  | 'teams'
  | 'settings';

export type WorkspaceRole = 'owner' | 'admin' | 'member' | 'viewer';

export type MemberAvailability = 'available' | 'focus' | 'away' | 'offline';

export type RecordKind =
  | 'note'
  | 'source'
  | 'doc'
  | 'idea'
  | 'stroke'
  | 'board_summary'
  | 'decision'
  | 'criterion'
  | 'fact'
  | 'assumption'
  | 'risk'
  | 'project'
  | 'task'
  | 'milestone'
  | 'goal'
  | 'blocker'
  | 'checkin'
  | 'retrospective'
  | 'habit'
  | 'distraction'
  | 'announcement'
  | 'event'
  | 'sprint_room'
  | 'team_reflection';

export type BrainstormNodeType = 'sticky' | 'text' | 'image';

export interface Point2D {
  x: number;
  y: number;
}

export interface UserPreferences {
  briefingTime?: string;
  defaultSpaceId?: string;
  theme?: 'light' | 'warm' | 'contrast';
  keepHarborPrivate?: boolean;
  shareActivity?: boolean;
  showEvidence?: boolean;
  aiAdvisory?: boolean;
  dailyBriefing?: boolean;
  blockerAlerts?: boolean;
  weeklyLantern?: boolean;
  accountabilitySharePlan?: boolean;
}

export interface UserPublicProfile {
  uid: string;
  displayName: string;
  initials: string;
  accentColor: string;
  preferences?: UserPreferences;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserSpaceMembershipIndex {
  spaceId: string;
  spaceName: string;
  personal: boolean;
  ownerId: string;
  demoKey?: string;
  joinedAt?: Timestamp;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorName: string;
  actorInitials: string;
  actorColor: string;
  summary: string;
  createdAt?: Timestamp;
}

export interface WorkspaceSpace {
  id: string;
  name: string;
  personal: boolean;
  ownerId: string;
  inviteCode: string;
  githubRepo?: string;
  calendarConnected?: boolean;
  demoKey?: string;
  auditLog?: AuditLogEntry[];
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WorkspaceMember {
  uid: string;
  displayName: string;
  initials: string;
  accentColor?: string;
  role: WorkspaceRole;
  inviteCodeUsed: string;
  department?: string;
  skills?: string;
  responsibilities?: string;
  availability?: MemberAvailability;
  statusNote?: string;
  joinedAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WorkspaceInvite {
  code: string;
  spaceId: string;
  spaceName: string;
  createdBy: string;
  active: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BrainstormBoard {
  id: string;
  title: string;
  done: boolean;
  authorId: string;
  authorName: string;
  text?: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface RecordMeta {
  subType?: string;
  sourceType?: string;
  position?: string;
  cost?: string;
  confidence?: number;
  weight?: 'high' | 'medium' | 'low';
  scores?: Record<string, number>;
  priority?: 'High' | 'Medium' | 'Low';
  status?: 'To do' | 'In progress' | 'Blocked' | 'Done' | 'Shipped' | 'Next' | 'Planned';
  dependsOn?: string;
  startWeek?: number;
  spanWeeks?: number;
  progress?: number;
  rating?: number;
  baselineRating?: number;
  distractions?: number;
  plannedMinutes?: number;
  actualMinutes?: number;
  confirmed?: boolean;
  explanation?: string;
  streak?: string;
  question?: string;
  optionCode?: string;
  leaning?: boolean;
  shared?: boolean;
  facts?: string[];
  assumptions?: string[];
  day?: string;
  [key: string]: unknown;
}

export interface WorkspaceRecord {
  id: string;
  kind: RecordKind;
  title: string;
  text: string;
  authorId: string;
  authorName: string;
  boardId: string;
  referenceId: string;
  assigneeId: string;
  assigneeName: string;
  assigneeIds?: string[];
  nodeType?: BrainstormNodeType;
  dueDate?: string;
  estimateMinutes?: number;
  tags?: string;
  done: boolean;
  completedBy: string;
  x: number;
  y: number;
  color: string;
  points: Point2D[];
  meta?: RecordMeta;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface DecisionVote {
  decisionId: string;
  voterId: string;
  voterName: string;
  createdAt?: Timestamp;
}

export interface IdeaVote {
  ideaId: string;
  voterId: string;
  voterName: string;
  createdAt?: Timestamp;
}

export interface RecordComment {
  id: string;
  recordId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt?: Timestamp;
}

export interface TeamMessage {
  id: string;
  channel: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt?: Timestamp;
}

export interface DirectMessage {
  id: string;
  participants: string[];
  recipientId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt?: Timestamp;
}

export interface HarborEntry {
  id: string;
  kind: 'wellbeing' | 'journal' | 'recovery' | 'distraction';
  title: string;
  text: string;
  mood: string;
  meta?: RecordMeta;
  authorId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SprintSession {
  id: string;
  kind: 'focus' | 'recovery';
  title: string;
  durationSeconds: number;
  targetMinutes: number;
  spaceId: string;
  taskId?: string;
  projectTitle?: string;
  mode?: 'solo' | 'group' | 'adaptive';
  rating?: number;
  distractions?: number;
  authorId: string;
  completed: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ExperimentEntry {
  id: string;
  title: string;
  text: string;
  done: boolean;
  progress?: number;
  rating?: number;
  baselineRating?: number;
  authorId: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PeerCursor {
  uid: string;
  name: string;
  initials: string;
  color: string;
  x: number | null;
  y: number | null;
}

export interface RoundState {
  active: boolean;
  title: string;
  durationSeconds: number;
  endsAt: number;
  startedBy: string;
}

export interface SprintRoomState {
  active: boolean;
  title: string;
  targetMinutes: number;
  endsAt: number;
  startedBy: string;
  participants: { uid: string; name: string }[];
}

export const FIELD_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  GITHUB_REPO_PATTERN: /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/,
  ID_MAX: 128,
  DISPLAY_NAME_MAX: 80,
  SPACE_NAME_MAX: 100,
  TITLE_MAX: 200,
  TEXT_MAX: 4000,
  COMMENT_MAX: 1000,
  MESSAGE_MAX: 2000,
  DEPARTMENT_MAX: 60,
  SKILLS_MAX: 200,
  RESPONSIBILITIES_MAX: 240,
  TAGS_MAX: 120,
  DUE_DATE_MAX: 40,
  MOOD_MAX: 40,
  COLOR_MAX: 20,
  INVITE_MIN: 6,
  INVITE_MAX: 64,
  STROKE_POINTS_MAX: 250,
  ASSIGNEES_MAX: 10,
} as const;

export const STICKY_COLORS = [
  '#FFD23F',
  '#4ECDC4',
  '#FF9F45',
  '#FF6B9D',
  '#C7B8FF',
] as const;

export const ACCENT_COLORS = [
  '#6B4DF0',
  '#4ECDC4',
  '#FF9F45',
  '#FF6B9D',
  '#FFD23F',
] as const;

export function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  return parts
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 4);
}
