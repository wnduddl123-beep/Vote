// Firestore Security Rules 테스트 (에뮬레이터) — T03~T10, T18~T20, T25, T35 서버 측 검증
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { describe, it, beforeAll, afterAll, beforeEach } from 'vitest';
import {
  initializeTestEnvironment, assertFails, assertSucceeds, RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  doc, getDoc, setDoc, getDocs, collection, serverTimestamp, updateDoc, deleteDoc, Timestamp, addDoc,
} from 'firebase/firestore';

let env: RulesTestEnvironment;
const PROJECT = 'demo-vote-v2';
const now = () => Math.floor(Date.now() / 1000);
const sid = (s: string) => createHash('sha256').update(s).digest('hex');

const baseRules = {
  votingMode: 'single', selectionRule: 'exact', minSel: 1, maxSel: 1, rankWeights: [],
  useClasses: true, scope: 'selected', eligibleClassIds: ['clsA'], excludeOwnTeam: true,
  teamClass: { tA1: 'clsA', tA2: 'clsA', tB1: 'clsB' },
  teamCandidates: { tA1: ['c1'], tA2: ['c2'], tB1: ['c3'] },
  candidateIds: ['c1', 'c2', 'c3'], candidates: [], classes: [], teams: [], winnerCount: 3,
};

function admin(authAgeSec = 60) {
  return env.authenticatedContext('admin1', {
    firebase: { sign_in_provider: 'password' }, auth_time: now() - authAgeSec, email: 'admin@test.local',
  } as any).firestore();
}
function fakeAdmin() {
  return env.authenticatedContext('intruder', { firebase: { sign_in_provider: 'password' }, auth_time: now() } as any).firestore();
}
const anon = () => env.unauthenticatedContext().firestore();

async function seedRound(id: string, data: Record<string, unknown>) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await setDoc(doc(ctx.firestore(), `ballots/b1/rounds/${id}`), {
      ballotId: 'b1', projectId: 'p1', roundNumber: 1, status: 'open', startsAt: null, endsAt: null,
      rules: baseRules, ...data,
    });
  });
}

function sub(round: string, extra: Record<string, unknown> = {}) {
  return {
    ballotId: 'b1', roundId: round, projectId: 'p1', voterClassId: 'clsA', voterTeamId: 'tA1',
    selections: ['c2'], submittedAt: serverTimestamp(), requestId: 'req-1', ...extra,
  };
}

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
afterAll(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const f = ctx.firestore();
    await setDoc(doc(f, 'admins/admin1'), { email: 'admin@test.local' });
    await setDoc(doc(f, 'projects/p1'), { title: 'P1' });
    await setDoc(doc(f, 'ballots/b1'), { projectId: 'p1', title: 'B1' });
  });
  await seedRound('r1', {});
});

describe('참여자 제출 검증', () => {
  it('T03 단일 선택 정상 제출', async () => {
    await assertSucceeds(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u1')}`), sub('r1')));
  });
  it('T03 단일 선택에서 2개 선택 거부', async () => {
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u1')}`), sub('r1', { selections: ['c2', 'c3'], voterTeamId: 'tA1' })));
  });
  it('선택 0개 거부', async () => {
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u1')}`), sub('r1', { selections: [] })));
  });
  it('T04 복수 선택 정확히 N개', async () => {
    await seedRound('r2', { rules: { ...baseRules, votingMode: 'multi', minSel: 2, maxSel: 2, excludeOwnTeam: false, eligibleClassIds: ['clsA', 'clsB'] } });
    const ok = sub('r2', { selections: ['c1', 'c3'], voterTeamId: null });
    await assertSucceeds(setDoc(doc(anon(), `ballots/b1/rounds/r2/submissions/${sid('a')}`), ok));
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r2/submissions/${sid('b')}`), { ...ok, selections: ['c1'] }));
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r2/submissions/${sid('c')}`), { ...ok, selections: ['c1', 'c2', 'c3'] }));
  });
  it('T04 복수 선택 최대 N개 (1~N 허용)', async () => {
    await seedRound('r3', { rules: { ...baseRules, votingMode: 'multi', selectionRule: 'max', minSel: 1, maxSel: 2, excludeOwnTeam: false } });
    const s = (sel: string[], k: string) => setDoc(doc(anon(), `ballots/b1/rounds/r3/submissions/${sid(k)}`), sub('r3', { selections: sel, voterTeamId: null }));
    await assertSucceeds(s(['c1'], 'x1'));
    await assertSucceeds(s(['c1', 'c2'], 'x2'));
    await assertFails(s(['c1', 'c2', 'c3'], 'x3'));
  });
  it('T05 순위 투표 동일 후보 중복 거부', async () => {
    await seedRound('r4', { rules: { ...baseRules, votingMode: 'rank', minSel: 2, maxSel: 2, rankWeights: [5, 3], excludeOwnTeam: false } });
    const s = (sel: string[], k: string) => setDoc(doc(anon(), `ballots/b1/rounds/r4/submissions/${sid(k)}`), sub('r4', { selections: sel, voterTeamId: null }));
    await assertFails(s(['c1', 'c1'], 'y1'));
    await assertSucceeds(s(['c2', 'c1'], 'y2'));
  });
  it('존재하지 않는 후보 거부', async () => {
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u1')}`), sub('r1', { selections: ['zzz'] })));
  });
  it('T06 본인 팀 후보 거부 / 팀 미선택 거부 / 다른 반 팀 거부', async () => {
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u1')}`), sub('r1', { selections: ['c1'] })));
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u2')}`), sub('r1', { voterTeamId: null })));
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u3')}`), sub('r1', { voterTeamId: 'tB1' })));
  });
  it('T07 참여 범위 밖 반 거부', async () => {
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u1')}`), sub('r1', { voterClassId: 'clsB', voterTeamId: 'tB1' })));
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('u2')}`), sub('r1', { voterClassId: null })));
  });
  it('T08/T10 동일 식별자 중복 제출 거부 (생성 전용)', async () => {
    const ref = doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('dup')}`);
    await assertSucceeds(setDoc(ref, sub('r1')));
    await assertFails(setDoc(ref, sub('r1', { selections: ['c3'] })));
    await assertFails(updateDoc(ref, { selections: ['c3'] }));
    await assertFails(deleteDoc(ref));
  });
  it('T11 재시도 시 본인 제출 단건 조회 가능 (멱등 확인)', async () => {
    const ref = doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('retry')}`);
    await assertSucceeds(setDoc(ref, sub('r1')));
    const snap = await assertSucceeds(getDoc(ref));
    if (!snap.exists()) throw new Error('should exist');
  });
  it('서버 시간 위조 거부', async () => {
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('t')}`), sub('r1', { submittedAt: Timestamp.fromMillis(0) })));
  });
  it('식별자 형식 위반 / 추가 필드 거부', async () => {
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/abc`), sub('r1')));
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('f')}`), sub('r1', { name: '홍길동' })));
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('g')}`), sub('r1', { projectId: 'other' })));
  });
  it('T19 일시중지 중 제출 거부', async () => {
    await seedRound('r5', { status: 'paused' });
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/r5/submissions/${sid('p')}`), sub('r5')));
  });
  it('T20 종료/확정/작성 상태 제출 거부', async () => {
    for (const st of ['closed', 'finalized', 'draft']) {
      await seedRound('rs' + st, { status: st });
      await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/rs${st}/submissions/${sid(st)}`), sub('rs' + st)));
    }
  });
  it('T18 예약 시작 전 거부, 예약 시간 내 허용, 종료 시각 이후 거부', async () => {
    const t = Date.now();
    await seedRound('rf', { status: 'scheduled', startsAt: Timestamp.fromMillis(t + 3600_000), endsAt: null });
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/rf/submissions/${sid('s1')}`), sub('rf')));
    await seedRound('rn', { status: 'scheduled', startsAt: Timestamp.fromMillis(t - 60_000), endsAt: Timestamp.fromMillis(t + 3600_000) });
    await assertSucceeds(setDoc(doc(anon(), `ballots/b1/rounds/rn/submissions/${sid('s2')}`), sub('rn')));
    await seedRound('re', { status: 'open', startsAt: null, endsAt: Timestamp.fromMillis(t - 1000) });
    await assertFails(setDoc(doc(anon(), `ballots/b1/rounds/re/submissions/${sid('s3')}`), sub('re')));
  });
  it('T12 회차별 독립: 같은 식별자로 다른 회차 제출 가능', async () => {
    await seedRound('r9', {});
    await assertSucceeds(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('same')}`), sub('r1')));
    await assertSucceeds(setDoc(doc(anon(), `ballots/b1/rounds/r9/submissions/${sid('same')}`), sub('r9')));
  });
});

describe('참여자 접근 차단 (T25, T35)', () => {
  it('제출 목록 조회 불가', async () => {
    await assertFails(getDocs(collection(anon(), 'ballots/b1/rounds/r1/submissions')));
  });
  it('확정 결과 조회 불가', async () => {
    await assertFails(getDoc(doc(anon(), 'ballots/b1/rounds/r1/results/final')));
  });
  it('감사 로그 / 설정 / 관리자 목록 조회 불가', async () => {
    await assertFails(getDocs(collection(anon(), 'auditLogs')));
    await assertFails(getDoc(doc(anon(), 'settings/app')));
    await assertFails(getDocs(collection(anon(), 'admins')));
  });
  it('프로젝트/투표/회차 쓰기 불가', async () => {
    await assertFails(setDoc(doc(anon(), 'projects/x'), { title: 'x' }));
    await assertFails(updateDoc(doc(anon(), 'ballots/b1'), { title: 'hack' }));
    await assertFails(updateDoc(doc(anon(), 'ballots/b1/rounds/r1'), { status: 'closed' }));
  });
  it('admins 미등록 로그인 사용자는 관리자 권한 없음', async () => {
    const f = fakeAdmin();
    await assertFails(getDocs(collection(f, 'ballots/b1/rounds/r1/submissions')));
    await assertFails(setDoc(doc(f, 'projects/x'), { title: 'x' }));
    await assertFails(setDoc(doc(f, 'admins/intruder'), { email: 'x' }));
  });
  it('익명 로그인(비밀번호 아님) 사용자는 관리자 권한 없음', async () => {
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'admins/anonX'), {}); });
    const f = env.authenticatedContext('anonX', { firebase: { sign_in_provider: 'anonymous' }, auth_time: now() } as any).firestore();
    await assertFails(getDocs(collection(f, 'ballots/b1/rounds/r1/submissions')));
  });
});

describe('관리자 권한 (T13~T15, T20)', () => {
  it('관리자는 제출 목록 조회 및 프로젝트 생성 가능', async () => {
    await assertSucceeds(getDocs(collection(admin(), 'ballots/b1/rounds/r1/submissions')));
    await assertSucceeds(setDoc(doc(admin(), 'projects/p2'), { title: 'P2' }));
  });
  it('T15 세션 만료(12시간 초과) 시 거부', async () => {
    await assertFails(setDoc(doc(admin(13 * 3600), 'projects/p3'), { title: 'P3' }));
  });
  it('중요 작업(삭제)은 최근 재인증 필요', async () => {
    await assertFails(deleteDoc(doc(admin(30 * 60), 'projects/p1')));
    await assertSucceeds(deleteDoc(doc(admin(60), 'projects/p1')));
  });
  it('시작 후 규칙 스냅샷 변경 거부, 상태 변경은 허용', async () => {
    await assertFails(updateDoc(doc(admin(), 'ballots/b1/rounds/r1'), { 'rules.maxSel': 3 }));
    await assertSucceeds(updateDoc(doc(admin(), 'ballots/b1/rounds/r1'), { status: 'paused' }));
  });
  it('종료 후 재개는 재인증 필요', async () => {
    await seedRound('rc', { status: 'closed' });
    await assertFails(updateDoc(doc(admin(30 * 60), 'ballots/b1/rounds/rc'), { status: 'open' }));
    await assertSucceeds(updateDoc(doc(admin(60), 'ballots/b1/rounds/rc'), { status: 'open' }));
  });
  it('결과 확정은 종료 후에만, 확정 변경은 재인증 필요', async () => {
    await assertFails(setDoc(doc(admin(), 'ballots/b1/rounds/r1/results/final'), { v: 1 }));
    await seedRound('rd', { status: 'closed' });
    await assertSucceeds(setDoc(doc(admin(), 'ballots/b1/rounds/rd/results/final'), { v: 1 }));
    await assertFails(updateDoc(doc(admin(30 * 60), 'ballots/b1/rounds/rd/results/final'), { v: 2 }));
    await assertSucceeds(updateDoc(doc(admin(60), 'ballots/b1/rounds/rd/results/final'), { v: 2 }));
  });
  it('감사 로그: 생성만 가능, 위조/수정/삭제 불가', async () => {
    const f = admin();
    await assertSucceeds(addDoc(collection(f, 'auditLogs'), { action: 'test', administratorId: 'admin1', timestamp: serverTimestamp() }));
    await assertFails(addDoc(collection(f, 'auditLogs'), { action: 'test', administratorId: 'other', timestamp: serverTimestamp() }));
    await env.withSecurityRulesDisabled(async (ctx) => { await setDoc(doc(ctx.firestore(), 'auditLogs/l1'), { action: 'x' }); });
    await assertFails(updateDoc(doc(f, 'auditLogs/l1'), { action: 'y' }));
    await assertFails(deleteDoc(doc(f, 'auditLogs/l1')));
  });
  it('관리자도 제출 기록 수정 불가', async () => {
    await assertSucceeds(setDoc(doc(anon(), `ballots/b1/rounds/r1/submissions/${sid('k')}`), sub('r1')));
    await assertFails(updateDoc(doc(admin(), `ballots/b1/rounds/r1/submissions/${sid('k')}`), { selections: ['c3'] }));
  });
});
