import { describe, it, expect } from 'vitest';
import {
  buildRoundRules, tally, findTieGroups, applyTieDecisions, assignAwards, lotteryOrder, validateSelection,
  effectiveStatus, selectionBounds, autoNames, defaultCeremony, defaultBoard, ConfigError,
} from '../../src/lib/domain';
import type { Ballot, ClassItem, Team, Candidate } from '../../src/lib/types';

const classes: ClassItem[] = [
  { id: 'A', projectId: 'p', name: 'A반', expectedParticipants: 10, order: 0 },
  { id: 'B', projectId: 'p', name: 'B반', expectedParticipants: 10, order: 1 },
];
// 동일 팀명 '1조'가 A반/B반에 각각 존재 (독립 ID)
const teams: Team[] = [
  { id: 'A1', projectId: 'p', classId: 'A', name: '1조', description: '', order: 0 },
  { id: 'A2', projectId: 'p', classId: 'A', name: '2조', description: '', order: 1 },
  { id: 'B1', projectId: 'p', classId: 'B', name: '1조', description: '', order: 0 },
];
const cand = (id: string, teamId: string | null, classId: string | null, order: number): Candidate =>
  ({ id, name: id, description: '', type: 'team', teamId, classId, order });

function ballot(p: Partial<Ballot> = {}): Ballot {
  return {
    id: 'b', projectId: 'p', title: 't', description: '', targetType: 'team',
    candidates: [cand('cA1', 'A1', 'A', 0), cand('cA2', 'A2', 'A', 1), cand('cB1', 'B1', 'B', 2)],
    votingMode: 'single', selectionRule: 'exact', maxSelections: 1, rankWeights: [5, 3, 1],
    scope: 'all', scopeClassId: null, eligibleClassIds: [], excludeOwnTeam: false, expectedParticipants: null,
    winnerCount: 3, scheduleStartsAt: null, scheduleEndsAt: null, ceremony: defaultCeremony(), board: defaultBoard(),
    currentRoundId: null, currentRoundNumber: 0, currentStatus: 'draft', currentStartsAt: null, currentEndsAt: null, candidateFilter: null, order: 0, ...p,
  };
}

describe('T01 반별 동일 팀명 독립 집계', () => {
  it('A반 1조와 B반 1조는 독립 후보로 집계', () => {
    const r = buildRoundRules({ ballot: ballot(), useClasses: true, classes, teams });
    const t = tally(r, [
      { selections: ['cA1'], voterClassId: 'A' }, { selections: ['cA1'], voterClassId: 'B' },
      { selections: ['cB1'], voterClassId: 'B' },
    ]);
    expect(t.rows.find((x) => x.candidateId === 'cA1')!.votes).toBe(2);
    expect(t.rows.find((x) => x.candidateId === 'cB1')!.votes).toBe(1);
    expect(t.rows.find((x) => x.candidateId === 'cA1')!.byClass).toEqual({ A: 1, B: 1 });
    expect(t.byClassParticipants).toEqual({ A: 1, B: 2 });
  });
});

describe('규칙 스냅샷', () => {
  it('동일 반 범위', () => {
    const r = buildRoundRules({ ballot: ballot({ scope: 'same', scopeClassId: 'A' }), useClasses: true, classes, teams });
    expect(r.eligibleClassIds).toEqual(['A']);
  });
  it('본인 팀 제한 매핑', () => {
    const r = buildRoundRules({ ballot: ballot({ excludeOwnTeam: true }), useClasses: true, classes, teams });
    expect(r.teamClass).toEqual({ A1: 'A', A2: 'A', B1: 'B' });
    expect(r.teamCandidates.A1).toEqual(['cA1']);
    expect(validateSelection(r, ['cA1'], 'A', 'A1')).toMatch('본인 팀');
    expect(validateSelection(r, ['cA2'], 'A', 'A1')).toBeNull();
    expect(validateSelection(r, ['cA2'], 'A', 'B1')).toMatch('반에 속한');
  });
  it('반 미사용', () => {
    const r = buildRoundRules({ ballot: ballot(), useClasses: false, classes: [], teams: [] });
    expect(r.useClasses).toBe(false);
    expect(validateSelection(r, ['cA1'], null, null)).toBeNull();
  });
  it('잘못된 설정 거부', () => {
    expect(() => buildRoundRules({ ballot: ballot({ votingMode: 'multi', maxSelections: 5 }), useClasses: false, classes: [], teams: [] })).toThrow(ConfigError);
    expect(() => buildRoundRules({ ballot: ballot({ candidates: [] }), useClasses: false, classes: [], teams: [] })).toThrow(ConfigError);
    expect(() => buildRoundRules({ ballot: ballot({ scope: 'selected', eligibleClassIds: [] }), useClasses: true, classes, teams })).toThrow(ConfigError);
  });
  it('동점 재투표용 후보 제한', () => {
    const r = buildRoundRules({ ballot: ballot({ candidateFilter: ['cA1', 'cB1'] }), useClasses: true, classes, teams });
    expect(r.candidateIds).toEqual(['cA1', 'cB1']);
  });
  it('선택 범위', () => {
    expect(selectionBounds({ votingMode: 'multi', selectionRule: 'max', maxSelections: 2, rankWeights: [] }, 5)).toEqual({ min: 1, max: 2 });
    expect(selectionBounds({ votingMode: 'multi', selectionRule: 'exact', maxSelections: 2, rankWeights: [] }, 5)).toEqual({ min: 2, max: 2 });
    expect(selectionBounds({ votingMode: 'rank', selectionRule: 'exact', maxSelections: 1, rankWeights: [5, 3, 1] }, 5)).toEqual({ min: 3, max: 3 });
  });
});

describe('T05 순위 및 가중 점수', () => {
  it('5/3/1 배점', () => {
    const r = buildRoundRules({ ballot: ballot({ votingMode: 'rank' }), useClasses: false, classes: [], teams: [] });
    const t = tally(r, [
      { selections: ['cA1', 'cA2', 'cB1'], voterClassId: null },
      { selections: ['cA2', 'cA1', 'cB1'], voterClassId: null },
      { selections: ['cA2', 'cB1', 'cA1'], voterClassId: null },
    ]);
    const s = Object.fromEntries(t.rows.map((x) => [x.candidateId, x.score]));
    expect(s).toEqual({ cA1: 5 + 3 + 1, cA2: 3 + 5 + 5, cB1: 1 + 1 + 3 });
    expect(t.rows[0].candidateId).toBe('cA2');
    expect(t.selectionsCount).toBe(9);
    expect(t.participants).toBe(3);
    expect(t.rows[0].rate).toBeCloseTo(1);
  });
});

describe('T21 동점 처리', () => {
  const r = buildRoundRules({ ballot: ballot(), useClasses: false, classes: [], teams: [] });
  const t = tally(r, [{ selections: ['cA1'], voterClassId: null }, { selections: ['cA2'], voterClassId: null }, { selections: ['cB1'], voterClassId: null }, { selections: ['cB1'], voterClassId: null }]);
  it('동점 그룹 탐지 및 공동 순위', () => {
    expect(t.rows.map((x) => x.rank)).toEqual([1, 2, 2]);
    expect(findTieGroups(t.rows, 3)).toEqual([{ rank: 2, candidateIds: ['cA1', 'cA2'] }]);
    expect(findTieGroups(t.rows, 1)).toEqual([]);
  });
  it('공동 수상', () => {
    const a = assignAwards(applyTieDecisions(t.rows, [{ rank: 2, candidateIds: ['cA1', 'cA2'], method: 'joint', order: [], note: '', decidedAt: 0 }]), defaultCeremony().awards, 3);
    expect(a.winners.find((w) => w.rank === 2)!.candidateIds.sort()).toEqual(['cA1', 'cA2']);
    expect(a.winners.find((w) => w.rank === 3)).toBeUndefined();
  });
  it('관리자 결정 / 추첨', () => {
    const rows = applyTieDecisions(t.rows, [{ rank: 2, candidateIds: ['cA1', 'cA2'], method: 'admin', order: ['cA2', 'cA1'], note: '', decidedAt: 0 }]);
    expect(rows.map((x) => [x.candidateId, x.finalRank])).toEqual([['cB1', 1], ['cA2', 2], ['cA1', 3]]);
    const a = assignAwards(rows, defaultCeremony().awards, 3);
    expect(a.winners.map((w) => w.awardName)).toEqual(['대상', '최우수상', '우수상']);
    const seq = [0.9, 0.1];
    const ord = lotteryOrder(['x', 'y', 'z'], () => seq.shift() ?? 0);
    expect(ord.sort()).toEqual(['x', 'y', 'z']);
  });
});

describe('상태 계산', () => {
  it('예약 시작/종료', () => {
    expect(effectiveStatus('scheduled', 2000, 5000, 1000)).toBe('scheduled');
    expect(effectiveStatus('scheduled', 2000, 5000, 3000)).toBe('open');
    expect(effectiveStatus('scheduled', 2000, 5000, 6000)).toBe('closed');
    expect(effectiveStatus('open', null, 5000, 6000)).toBe('closed');
    expect(effectiveStatus('paused', null, null, 1)).toBe('paused');
  });
  it('자동 이름', () => {
    expect(autoNames(3, '{n}반')).toEqual(['1반', '2반', '3반']);
    expect(autoNames(2, '{A}반')).toEqual(['A반', 'B반']);
  });
});
