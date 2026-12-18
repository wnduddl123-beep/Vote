// 순수 도메인 로직 (UI/Firebase 비의존) — 단위 테스트 대상
import type {
  Ballot, Candidate, ClassItem, Team, RoundRules, RoundStatus, Submission, ResultRow,
  TieDecision, AwardWinner, CeremonyConfig, BoardConfig, AwardDef,
} from './types';

export const STATUS_LABEL: Record<RoundStatus, string> = {
  draft: '작성', scheduled: '예정', open: '진행', paused: '일시중지', closed: '종료', finalized: '확정',
};

export const MODE_LABEL = { single: '단일 선택', multi: '복수 선택', rank: '순위 투표' } as const;
export const SCOPE_LABEL = { none: '반 미사용', same: '동일 반', selected: '지정 반', all: '전체 반' } as const;
export const CAND_TYPE_LABEL = {
  team: '팀', individual: '개인', idea: '아이디어', content: '발표 콘텐츠', option: '일반 선택지',
} as const;

export function uid(prefix = ''): string {
  const a = new Uint8Array(10);
  crypto.getRandomValues(a);
  return prefix + Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 16);
}

export function defaultCeremony(): CeremonyConfig {
  return {
    title: '시상식', subtitle: '', eventName: '', congratsText: '수상을 진심으로 축하합니다!',
    theme: 'A', accentColor: '#d4af37',
    awards: [
      { id: 'aw1', name: '대상', rank: 1 },
      { id: 'aw2', name: '최우수상', rank: 2 },
      { id: 'aw3', name: '우수상', rank: 3 },
    ],
    revealMode: 'nameFirst', revealOrder: 'ascending',
    showScore: true, showPercent: true, showVotes: false,
    sound: true, animation: true, finalLayout: 'podium', showAllResults: true,
  };
}

export function defaultBoard(): BoardConfig {
  return {
    showEventName: true, showBallotTitle: true, showQr: true, showGuide: true,
    guideText: '휴대폰 카메라로 QR 코드를 스캔해 투표에 참여하세요.',
    showCount: true, showExpected: true, showRate: true, showTime: true, showStatus: true,
  };
}

export function selectionBounds(b: Pick<Ballot, 'votingMode' | 'selectionRule' | 'maxSelections' | 'rankWeights'>, candidateCount: number) {
  if (b.votingMode === 'single') return { min: 1, max: 1 };
  if (b.votingMode === 'rank') {
    const n = Math.max(1, Math.min(b.rankWeights.length || 1, candidateCount));
    return { min: n, max: n };
  }
  const n = Math.max(1, Math.min(b.maxSelections || 1, candidateCount));
  return b.selectionRule === 'exact' ? { min: n, max: n } : { min: 1, max: n };
}

export interface SnapshotInput {
  ballot: Ballot;
  useClasses: boolean;
  classes: ClassItem[];
  teams: Team[];
}

export class ConfigError extends Error {}

/** 회차 시작 시 확정되는 규칙 스냅샷 (서버 규칙 검증의 기준) */
export function buildRoundRules({ ballot, useClasses, classes, teams }: SnapshotInput): RoundRules {
  let candidates = [...ballot.candidates].sort((a, b) => a.order - b.order);
  if (ballot.candidateFilter && ballot.candidateFilter.length) {
    const f = new Set(ballot.candidateFilter);
    candidates = candidates.filter((c) => f.has(c.id));
  }
  if (candidates.length === 0) throw new ConfigError('후보가 없습니다.');
  const names = new Set<string>();
  for (const c of candidates) {
    if (!c.name.trim()) throw new ConfigError('이름이 비어 있는 후보가 있습니다.');
    names.add(c.id);
  }
  if (names.size !== candidates.length) throw new ConfigError('후보 ID가 중복되었습니다.');
  const { min, max } = selectionBounds(ballot, candidates.length);
  if (ballot.votingMode === 'multi' && ballot.maxSelections > candidates.length)
    throw new ConfigError(`선택 수(${ballot.maxSelections})가 후보 수(${candidates.length})보다 많습니다.`);
  if (ballot.votingMode === 'rank') {
    if (!ballot.rankWeights.length) throw new ConfigError('순위 배점을 입력하세요.');
    if (ballot.rankWeights.length > candidates.length)
      throw new ConfigError('순위 개수가 후보 수보다 많습니다.');
    if (ballot.rankWeights.some((w) => !(w > 0))) throw new ConfigError('순위 배점은 0보다 커야 합니다.');
  }

  let eligibleClassIds: string[] = [];
  const scope = useClasses ? ballot.scope : 'none';
  if (useClasses) {
    if (classes.length === 0) throw new ConfigError('반 사용 프로젝트에 반이 없습니다.');
    const all = classes.map((c) => c.id);
    if (scope === 'all' || scope === 'none') eligibleClassIds = all;
    else if (scope === 'same') {
      if (!ballot.scopeClassId || !all.includes(ballot.scopeClassId)) throw new ConfigError('대상 반을 선택하세요.');
      eligibleClassIds = [ballot.scopeClassId];
    } else {
      eligibleClassIds = ballot.eligibleClassIds.filter((id) => all.includes(id));
      if (!eligibleClassIds.length) throw new ConfigError('참여 가능한 반을 1개 이상 선택하세요.');
    }
  }

  const teamClass: Record<string, string> = {};
  const teamCandidates: Record<string, string[]> = {};
  const relevantTeams = useClasses ? teams.filter((t) => t.classId && eligibleClassIds.includes(t.classId)) : teams;
  if (ballot.excludeOwnTeam) {
    if (relevantTeams.length === 0) throw new ConfigError('본인 팀 제한을 사용하려면 팀이 필요합니다.');
    for (const t of relevantTeams) {
      teamClass[t.id] = useClasses ? (t.classId as string) : '_';
      teamCandidates[t.id] = candidates.filter((c) => c.teamId === t.id).map((c) => c.id);
    }
  }
  const classesOut = useClasses
    ? classes.filter((c) => eligibleClassIds.includes(c.id)).sort((a, b) => a.order - b.order).map((c) => ({ id: c.id, name: c.name }))
    : [];
  return {
    votingMode: ballot.votingMode,
    selectionRule: ballot.selectionRule,
    minSel: min,
    maxSel: max,
    rankWeights: ballot.votingMode === 'rank' ? ballot.rankWeights.slice(0, max) : [],
    useClasses,
    scope,
    eligibleClassIds,
    excludeOwnTeam: ballot.excludeOwnTeam,
    teamClass,
    teamCandidates,
    candidateIds: candidates.map((c) => c.id),
    candidates: candidates.map((c) => ({ ...c, description: c.description || '' })),
    classes: classesOut,
    teams: ballot.excludeOwnTeam
      ? relevantTeams.sort((a, b) => a.order - b.order).map((t) => ({ id: t.id, name: t.name, classId: t.classId }))
      : [],
    winnerCount: ballot.winnerCount,
  };
}

/** 클라이언트 측 사전 검증 (서버 규칙과 동일한 조건) — 메시지 표시용 */
export function validateSelection(rules: RoundRules, sel: string[], voterClassId: string | null, voterTeamId: string | null): string | null {
  if (rules.useClasses && (!voterClassId || !rules.eligibleClassIds.includes(voterClassId))) return '참여 가능한 소속 반을 선택하세요.';
  if (rules.excludeOwnTeam) {
    if (!voterTeamId || !(voterTeamId in rules.teamClass)) return '소속 팀을 선택하세요.';
    if (rules.useClasses && rules.teamClass[voterTeamId] !== voterClassId) return '선택한 반에 속한 팀을 선택하세요.';
    const own = rules.teamCandidates[voterTeamId] || [];
    if (sel.some((s) => own.includes(s))) return '본인 팀 후보에는 투표할 수 없습니다.';
  }
  if (new Set(sel).size !== sel.length) return '같은 후보를 중복 선택할 수 없습니다.';
  if (sel.some((s) => !rules.candidateIds.includes(s))) return '유효하지 않은 후보가 포함되어 있습니다.';
  if (sel.length < rules.minSel) {
    return rules.minSel === rules.maxSel ? `${rules.minSel}개를 선택해야 합니다.` : `최소 ${rules.minSel}개를 선택하세요.`;
  }
  if (sel.length > rules.maxSel) return `최대 ${rules.maxSel}개까지 선택할 수 있습니다.`;
  return null;
}

export interface Tally {
  participants: number; // 제출 인원 (득표율 분모)
  selectionsCount: number; // 선택 건수
  rows: ResultRow[];
  byClassParticipants: Record<string, number>;
}

/** 집계: 득표 수, 득표율(분모=제출 인원), 가중 점수, 순위(동점 동일 순위) */
export function tally(rules: RoundRules, subs: Pick<Submission, 'selections' | 'voterClassId'>[]): Tally {
  const votes: Record<string, number> = {};
  const score: Record<string, number> = {};
  const byClass: Record<string, Record<string, number>> = {};
  const byClassParticipants: Record<string, number> = {};
  let selectionsCount = 0;
  for (const c of rules.candidateIds) { votes[c] = 0; score[c] = 0; byClass[c] = {}; }
  for (const s of subs) {
    const k = s.voterClassId || '_';
    byClassParticipants[k] = (byClassParticipants[k] || 0) + 1;
    s.selections.forEach((cid, i) => {
      if (!(cid in votes)) return;
      selectionsCount++;
      votes[cid]++;
      byClass[cid][k] = (byClass[cid][k] || 0) + 1;
      score[cid] += rules.votingMode === 'rank' ? (rules.rankWeights[i] ?? 0) : 1;
    });
  }
  const participants = subs.length;
  const rows: ResultRow[] = rules.candidates.map((c) => ({
    candidateId: c.id, name: c.name, description: c.description, classId: c.classId, teamId: c.teamId,
    votes: votes[c.id], rate: participants ? votes[c.id] / participants : 0, score: score[c.id],
    rank: 0, finalRank: 0, awardName: null, byClass: byClass[c.id],
  }));
  rows.sort((a, b) => b.score - a.score || b.votes - a.votes || orderOf(rules, a.candidateId) - orderOf(rules, b.candidateId));
  // 순위: 점수 동일 시 동일 순위 (1,1,3) — 득표 수는 표시용이며 순위는 점수 기준
  rows.forEach((r, i) => {
    r.rank = i > 0 && rows[i - 1].score === r.score ? rows[i - 1].rank : i + 1;
    r.finalRank = r.rank;
  });
  return { participants, selectionsCount, rows, byClassParticipants };
}

function orderOf(rules: RoundRules, id: string) {
  return rules.candidateIds.indexOf(id);
}

/** 수상 범위(winnerCount) 경계 안에서 해결이 필요한 동점 그룹 */
export function findTieGroups(rows: ResultRow[], winnerCount: number): { rank: number; candidateIds: string[] }[] {
  const groups: Record<number, string[]> = {};
  for (const r of rows) (groups[r.rank] ||= []).push(r.candidateId);
  return Object.entries(groups)
    .map(([rank, ids]) => ({ rank: Number(rank), candidateIds: ids }))
    .filter((g) => g.candidateIds.length > 1 && g.rank <= winnerCount)
    .sort((a, b) => a.rank - b.rank);
}

/** 동점 결정 적용 → finalRank 재계산 */
export function applyTieDecisions(rows: ResultRow[], decisions: TieDecision[]): ResultRow[] {
  const out = rows.map((r) => ({ ...r }));
  for (const d of decisions) {
    if (d.method === 'joint' || d.method === 'revote') continue;
    d.order.forEach((cid, i) => {
      const r = out.find((x) => x.candidateId === cid);
      if (r) r.finalRank = d.rank + i;
    });
  }
  out.sort((a, b) => a.finalRank - b.finalRank || b.score - a.score);
  return out;
}

/** 공정 추첨 (crypto 난수, Fisher-Yates) */
export function lotteryOrder(ids: string[], rand: () => number = cryptoRandom): string[] {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function cryptoRandom(): number {
  const u = new Uint32Array(1);
  crypto.getRandomValues(u);
  return u[0] / 2 ** 32;
}

/** 상 이름 매핑: 상의 rank 와 finalRank 일치하는 후보 모두 (공동 수상 대응) */
export function assignAwards(rows: ResultRow[], awards: AwardDef[], winnerCount: number): { rows: ResultRow[]; winners: AwardWinner[] } {
  const out = rows.map((r) => ({ ...r, awardName: null as string | null }));
  const winners: AwardWinner[] = [];
  const sorted = [...awards].sort((a, b) => a.rank - b.rank);
  for (const aw of sorted) {
    if (aw.rank > winnerCount) continue;
    const ids = out.filter((r) => r.finalRank === aw.rank && r.votes > 0).map((r) => r.candidateId);
    if (!ids.length) continue;
    ids.forEach((id) => { const r = out.find((x) => x.candidateId === id)!; r.awardName = aw.name; });
    winners.push({ awardId: aw.id, awardName: aw.name, rank: aw.rank, candidateIds: ids });
  }
  return { rows: out, winners };
}

export function effectiveStatus(status: RoundStatus, startsAt: number | null, endsAt: number | null, now = Date.now()): RoundStatus {
  if (status === 'scheduled') {
    if (startsAt != null && now < startsAt) return 'scheduled';
    if (endsAt != null && now >= endsAt) return 'closed';
    return 'open';
  }
  if (status === 'open' && endsAt != null && now >= endsAt) return 'closed';
  return status;
}

export function isAccepting(status: RoundStatus, startsAt: number | null, endsAt: number | null, now = Date.now()) {
  return effectiveStatus(status, startsAt, endsAt, now) === 'open';
}

export function fmtDateTime(ms: number | null | undefined): string {
  if (ms == null) return '-';
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fmtRemain(ms: number): string {
  if (ms <= 0) return '0초';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h) return `${h}시간 ${m}분`;
  if (m) return `${m}분 ${sec}초`;
  return `${sec}초`;
}

export function pct(n: number, digits = 1): string {
  return (n * 100).toFixed(digits) + '%';
}

/** 반/팀 자동 이름 생성 */
export function autoNames(count: number, pattern: string): string[] {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  return Array.from({ length: count }, (_, i) =>
    pattern.replace(/\{n\}/g, String(i + 1)).replace(/\{A\}/g, letters[i % 26] + (i >= 26 ? Math.floor(i / 26) : '')),
  );
}

export function candidateLabel(c: Candidate, classes: { id: string; name: string }[]): string {
  const cls = c.classId ? classes.find((x) => x.id === c.classId)?.name : '';
  return cls ? `${cls} · ${c.name}` : c.name;
}
