// 논리 데이터 모델 (PRD §5) — Firestore 문서 구조
export type Ts = { toMillis(): number } | null;

export type ProjectStatus = 'active' | 'archived';
export type ParticipantTheme = 'corporate' | 'minimal' | 'event';
export type CeremonyTheme = 'A' | 'B' | 'C';

export interface Project {
  id: string;
  title: string;
  year: number | null;
  courseName: string;
  eventName: string;
  cohort: string;
  session: string;
  date: string; // YYYY-MM-DD
  description: string;
  expectedParticipants: number | null;
  useClasses: boolean;
  theme: ParticipantTheme;
  accentColor: string;
  status: ProjectStatus;
  createdAt?: Ts;
  updatedAt?: Ts;
}

export interface ClassItem {
  id: string;
  projectId: string;
  name: string;
  expectedParticipants: number | null;
  order: number;
}

export interface Team {
  id: string;
  projectId: string;
  classId: string | null;
  name: string;
  description: string;
  order: number;
}

export type CandidateType = 'team' | 'individual' | 'idea' | 'content' | 'option';

export interface Candidate {
  id: string;
  name: string;
  description: string;
  type: CandidateType;
  teamId: string | null;
  classId: string | null;
  order: number;
}

export type VotingMode = 'single' | 'multi' | 'rank';
export type SelectionRule = 'exact' | 'max';
export type Scope = 'none' | 'same' | 'selected' | 'all';
export type RoundStatus = 'draft' | 'scheduled' | 'open' | 'paused' | 'closed' | 'finalized';
export type RevealMode = 'sequential' | 'simultaneous' | 'nameFirst';
export type RevealOrder = 'ascending' | 'descending'; // ascending = 3위→1위

export interface AwardDef {
  id: string;
  name: string; // 상 이름
  rank: number; // 대응 순위 (1 = 1위)
}

export interface CeremonyConfig {
  title: string;
  subtitle: string;
  eventName: string;
  congratsText: string;
  theme: CeremonyTheme;
  accentColor: string;
  awards: AwardDef[];
  revealMode: RevealMode;
  revealOrder: RevealOrder;
  showScore: boolean;
  showPercent: boolean;
  showVotes: boolean;
  sound: boolean;
  animation: boolean;
  finalLayout: 'podium' | 'cards';
  showAllResults: boolean;
}

export interface Ballot {
  id: string;
  projectId: string;
  title: string;
  description: string;
  targetType: CandidateType;
  candidates: Candidate[];
  votingMode: VotingMode;
  selectionRule: SelectionRule;
  maxSelections: number;
  rankWeights: number[];
  scope: Scope;
  scopeClassId: string | null; // scope=same
  eligibleClassIds: string[]; // scope=selected
  excludeOwnTeam: boolean;
  expectedParticipants: number | null;
  winnerCount: number;
  scheduleStartsAt: number | null; // ms, 예약 시작
  scheduleEndsAt: number | null; // ms, 예약 종료
  ceremony: CeremonyConfig;
  board: BoardConfig;
  // 현재 회차 미러 (목록 표시용, 검증은 회차 문서 기준)
  currentRoundId: string | null;
  currentRoundNumber: number;
  currentStatus: RoundStatus;
  currentStartsAt: number | null; // ms
  currentEndsAt: number | null; // ms
  candidateFilter: string[] | null; // 동점 후보 재투표 시 후보 제한
  order: number;
  createdAt?: Ts;
  updatedAt?: Ts;
}

export interface BoardConfig {
  showEventName: boolean;
  showBallotTitle: boolean;
  showQr: boolean;
  showGuide: boolean;
  guideText: string;
  showCount: boolean;
  showExpected: boolean;
  showRate: boolean;
  showTime: boolean;
  showStatus: boolean;
}

export interface RoundRules {
  votingMode: VotingMode;
  selectionRule: SelectionRule;
  minSel: number;
  maxSel: number;
  rankWeights: number[];
  useClasses: boolean;
  scope: Scope;
  eligibleClassIds: string[];
  excludeOwnTeam: boolean;
  teamClass: Record<string, string>; // teamId -> classId | '_'
  teamCandidates: Record<string, string[]>; // teamId -> candidateIds
  candidateIds: string[];
  candidates: Candidate[];
  classes: { id: string; name: string }[];
  teams: { id: string; name: string; classId: string | null }[];
  winnerCount: number;
}

export interface Round {
  id: string;
  ballotId: string;
  projectId: string;
  roundNumber: number;
  status: RoundStatus;
  startsAt: Ts;
  endsAt: Ts;
  rules: RoundRules;
  parentRoundId: string | null;
  note: string;
  createdAt?: Ts;
  closedAt?: Ts;
  finalizedAt?: Ts;
}

export interface Submission {
  id: string; // browserIdentifierHash
  ballotId: string;
  roundId: string;
  projectId: string;
  voterClassId: string | null;
  voterTeamId: string | null;
  selections: string[];
  submittedAt: Ts;
  requestId: string;
}

export type TieMethod = 'joint' | 'admin' | 'lottery' | 'revote';

export interface TieDecision {
  rank: number;
  candidateIds: string[];
  method: TieMethod;
  order: string[]; // 결정된 순서 (joint면 동일 순위)
  note: string;
  decidedAt: number;
}

export interface AwardWinner {
  awardId: string;
  awardName: string;
  rank: number;
  candidateIds: string[];
}

export interface ResultRow {
  candidateId: string;
  name: string;
  description: string;
  classId: string | null;
  className?: string | null; // 확정 시 저장 (반별 동일 팀명 구분)
  teamId: string | null;
  votes: number;
  rate: number; // 득표율 (분모: 제출 인원)
  score: number;
  rank: number;
  finalRank: number;
  awardName: string | null;
  byClass: Record<string, number>;
}

export interface FinalResult {
  id: string;
  ballotId: string;
  roundId: string;
  projectId: string;
  rows: ResultRow[];
  winners: AwardWinner[];
  tieDecisions: TieDecision[];
  participants: number;
  selectionsCount: number;
  denominatorNote: string;
  finalizedAt: Ts;
  finalizedBy: string;
  version: number;
}

export interface AuditLog {
  id: string;
  action: string;
  targetId: string;
  projectId: string | null;
  administratorId: string;
  administratorEmail: string;
  timestamp: Ts;
  changeSummary: string;
}
