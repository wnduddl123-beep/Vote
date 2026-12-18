// 가상 데이터 생성 (실제 사내 정보 대신 가상 데이터)
// 사용: GCLOUD_PROJECT=<id> node scripts/seed-demo.mjs  (에뮬레이터: FIRESTORE_EMULATOR_HOST 지정)
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const projectId = process.env.GCLOUD_PROJECT || 'demo-vote-v2';
const emu = !!process.env.FIRESTORE_EMULATOR_HOST;
initializeApp(emu ? { projectId } : { projectId, credential: applicationDefault() });
const db = getFirestore();
const ts = FieldValue.serverTimestamp();
const id = () => db.collection('_').doc().id;

const ceremony = (eventName) => ({
  title: '시상식', subtitle: '함께한 모든 팀에게 박수를', eventName, congratsText: '수상을 진심으로 축하합니다!',
  theme: 'A', accentColor: '#d4af37',
  awards: [{ id: 'aw1', name: '대상', rank: 1 }, { id: 'aw2', name: '최우수상', rank: 2 }, { id: 'aw3', name: '우수상', rank: 3 }],
  revealMode: 'nameFirst', revealOrder: 'ascending', showScore: true, showPercent: true, showVotes: false,
  sound: true, animation: true, finalLayout: 'podium', showAllResults: true,
});
const board = { showEventName: true, showBallotTitle: true, showQr: true, showGuide: true, guideText: '휴대폰 카메라로 QR 코드를 스캔해 투표에 참여하세요.', showCount: true, showExpected: true, showRate: true, showTime: true, showStatus: true };
const ballotBase = (projectId, order) => ({
  projectId, description: '', targetType: 'team', votingMode: 'single', selectionRule: 'exact', maxSelections: 2, rankWeights: [5, 3, 1],
  scope: 'all', scopeClassId: null, eligibleClassIds: [], excludeOwnTeam: false, expectedParticipants: null, winnerCount: 3,
  scheduleStartsAt: null, scheduleEndsAt: null, board, currentRoundId: null, currentRoundNumber: 0, currentStatus: 'draft',
  currentStartsAt: null, currentEndsAt: null, candidateFilter: null, order, createdAt: ts, updatedAt: ts,
});

const pid = id();
await db.doc(`projects/${pid}`).set({
  title: '[가상] 2026 신입사원 입문교육 경진대회', year: 2026, courseName: '신입사원 입문교육', eventName: 'IDEA CHALLENGE 2026',
  cohort: '12기', session: '1차', date: '2026-12-18', description: '가상 데이터로 구성된 테스트 프로젝트입니다.',
  expectedParticipants: 40, useClasses: true, theme: 'event', accentColor: '#6d28d9', status: 'active', createdAt: ts, updatedAt: ts,
});
const classes = [{ name: 'A반', n: 20 }, { name: 'B반', n: 20 }].map((c, i) => ({ id: id(), ...c, order: i }));
for (const c of classes) await db.doc(`projects/${pid}/classes/${c.id}`).set({ projectId: pid, name: c.name, expectedParticipants: c.n, order: c.order });
const teamNames = ['1조', '2조', '3조', '4조'];
const ideas = ['스마트 회의실 예약 봇', '친환경 사내 카페 컵', '신규 입사자 온보딩 앱', '사내 지식 검색 챗봇', 'AI 출장 정산 도우미', '모바일 안전 점검표', '사내 중고 장터', '건강 걷기 챌린지'];
const teams = [];
let k = 0;
for (const c of classes) for (const [i, n] of teamNames.entries()) {
  const t = { id: id(), classId: c.id, name: n, order: i, idea: ideas[k++] };
  teams.push(t);
  await db.doc(`projects/${pid}/teams/${t.id}`).set({ projectId: pid, classId: c.id, name: n, description: t.idea, order: i });
}
const cand = (t, i) => ({ id: `c_${t.id.slice(0, 8)}`, name: `${t.name} ${t.idea}`, description: '', type: 'team', teamId: t.id, classId: t.classId, order: i });
// A반 우수 콘텐츠 / B반 우수 콘텐츠 / 전체 인기상 = 독립 투표
for (const [i, c] of classes.entries()) {
  await db.doc(`ballots/${id()}`).set({ ...ballotBase(pid, i), title: `${c.name} 우수 콘텐츠`, description: '가장 우수한 발표 콘텐츠 1개를 선택하세요. 본인 팀은 선택할 수 없습니다.', scope: 'same', scopeClassId: c.id, excludeOwnTeam: true, candidates: teams.filter((t) => t.classId === c.id).map(cand), ceremony: ceremony('IDEA CHALLENGE 2026'), winnerCount: 2 });
}
await db.doc(`ballots/${id()}`).set({ ...ballotBase(pid, 2), title: '전체 인기상 (순위 투표)', description: '1~3위를 순서대로 선택하세요. 1위 5점, 2위 3점, 3위 1점.', votingMode: 'rank', rankWeights: [5, 3, 1], candidates: teams.map(cand), ceremony: { ...ceremony('IDEA CHALLENGE 2026'), theme: 'B', accentColor: '#8b5cf6' } });
await db.doc(`ballots/${id()}`).set({ ...ballotBase(pid, 3), title: '워크숍 점심 메뉴 (복수 선택)', description: '최대 2개까지 고르세요.', targetType: 'option', votingMode: 'multi', selectionRule: 'max', maxSelections: 2,
  candidates: ['한식', '중식', '일식', '양식'].map((n, i) => ({ id: `opt${i}`, name: n, description: '', type: 'option', teamId: null, classId: null, order: i })), ceremony: { ...ceremony('워크숍'), theme: 'C', accentColor: '#2f5bea' }, winnerCount: 1 });
console.log(`가상 프로젝트 생성: ${pid}`);
process.exit(0);
