// T32 부하 테스트: N명 동시 접속(조회) + 동시 제출 + 관리자/발표 화면 실시간 리스너
// 에뮬레이터: FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 node tests/load/load.mjs
// 실제 프로젝트: FB_PROJECT_ID=.. FB_API_KEY=.. ADMIN_EMAIL=.. ADMIN_PASSWORD=.. NODE_USE_ENV_PROXY=1 node tests/load/load.mjs
// 옵션: N=100, BALLOT=<기존 진행 중 투표 ID> (없으면 테스트용 프로젝트/투표를 관리자 권한으로 생성)
import { createHash, randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { initializeApp } from 'firebase/app';
import * as lite from 'firebase/firestore/lite';
import * as full from 'firebase/firestore';
import { getAuth, signInWithEmailAndPassword, connectAuthEmulator } from 'firebase/auth';

const N = Number(process.env.N || 100);
const emu = !!process.env.FIRESTORE_EMULATOR_HOST;
const projectId = process.env.FB_PROJECT_ID || 'demo-vote-v2';
const cfg = { apiKey: process.env.FB_API_KEY || 'demo', projectId, authDomain: `${projectId}.firebaseapp.com` };
const EMAIL = process.env.ADMIN_EMAIL || 'admin@test.local';
const PW = process.env.ADMIN_PASSWORD || 'EmuAdmin2026x';
const [eh, ep] = (process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080').split(':');

function mkLite(name) {
  const app = initializeApp(cfg, name);
  const db = lite.getFirestore(app);
  if (emu) lite.connectFirestoreEmulator(db, eh, Number(ep));
  return db;
}
async function mkAdmin(name) {
  const app = initializeApp(cfg, name);
  const auth = getAuth(app);
  if (emu) connectAuthEmulator(auth, 'http://' + process.env.FIREBASE_AUTH_EMULATOR_HOST, { disableWarnings: true });
  await signInWithEmailAndPassword(auth, EMAIL, PW);
  const db = full.initializeFirestore(app, { localCache: full.memoryLocalCache() });
  if (emu) full.connectFirestoreEmulator(db, eh, Number(ep));
  return db;
}
const pctl = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; };

(async () => {
  const adminDb = await mkAdmin('admin');
  let ballotId = process.env.BALLOT;
  let roundId, rules, pid;
  if (!ballotId) {
    // 부하 테스트 전용 투표 생성 (반 미사용, 후보 8, 복수 최대 2)
    const p = await full.addDoc(full.collection(adminDb, 'projects'), { title: '[부하테스트] 가상 프로젝트', useClasses: false, status: 'active', theme: 'minimal', accentColor: '#3b5bdb', expectedParticipants: N, createdAt: full.serverTimestamp() });
    pid = p.id;
    const cands = Array.from({ length: 8 }, (_, i) => ({ id: `c${i}`, name: `후보 ${i + 1}`, description: '', type: 'option', teamId: null, classId: null, order: i }));
    const b = await full.addDoc(full.collection(adminDb, 'ballots'), { projectId: pid, title: '[부하테스트] 동시 제출', candidates: cands, votingMode: 'multi', selectionRule: 'max', maxSelections: 2, currentStatus: 'open', currentRoundNumber: 1, currentStartsAt: null, currentEndsAt: null });
    ballotId = b.id;
    rules = { votingMode: 'multi', selectionRule: 'max', minSel: 1, maxSel: 2, rankWeights: [], useClasses: false, scope: 'none', eligibleClassIds: [], excludeOwnTeam: false, teamClass: {}, teamCandidates: {}, candidateIds: cands.map((c) => c.id), candidates: cands, classes: [], teams: [], winnerCount: 3 };
    const r = await full.addDoc(full.collection(adminDb, `ballots/${ballotId}/rounds`), { ballotId, projectId: pid, roundNumber: 1, status: 'open', startsAt: null, endsAt: null, rules, parentRoundId: null, note: 'load', createdAt: full.serverTimestamp() });
    roundId = r.id;
    await full.updateDoc(full.doc(adminDb, 'ballots', ballotId), { currentRoundId: roundId });
  }

  // 관리자 화면 1 + 발표 화면 2 (실시간 리스너)
  const listeners = [];
  let seen = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    const db = k === 0 ? adminDb : await mkAdmin('display' + k);
    await new Promise((res) => {
      const un = full.onSnapshot(full.collection(db, `ballots/${ballotId}/rounds/${roundId}/submissions`), (s) => { seen[k] = s.size; res(); });
      listeners.push(un);
    });
  }

  // N명 참여자: 각자 독립 클라이언트
  const dbs = Array.from({ length: N }, (_, i) => mkLite('v' + i));
  const loadLat = [], subLat = [];
  let ok = 0, fail = 0, dupOk = 0;
  const errors = {};
  const t0 = Date.now();
  // 1) 동시 접속: 투표/회차 조회 + 본인 제출 여부 확인
  await Promise.all(dbs.map(async (db, i) => {
    const s = Date.now();
    try {
      const bd = await lite.getDoc(lite.doc(db, 'ballots', ballotId));
      const rd = await lite.getDoc(lite.doc(db, `ballots/${ballotId}/rounds/${bd.data().currentRoundId}`));
      rules = rules || rd.data().rules; roundId = roundId || rd.id; pid = pid || bd.data().projectId;
      loadLat.push(Date.now() - s);
    } catch (e) { errors['load:' + (e.code || e.message)] = (errors['load:' + (e.code || e.message)] || 0) + 1; }
  }));
  // 2) 동시 제출 (같은 순간에 N건)
  const secrets = dbs.map(() => randomBytes(32).toString('hex'));
  await Promise.all(dbs.map(async (db, i) => {
    const sid = createHash('sha256').update(`${secrets[i]}|${ballotId}|${roundId}`).digest('hex');
    const sel = [rules.candidateIds[i % rules.candidateIds.length], rules.candidateIds[(i * 3 + 1) % rules.candidateIds.length]].filter((v, k, a) => a.indexOf(v) === k);
    const s = Date.now();
    try {
      await lite.setDoc(lite.doc(db, `ballots/${ballotId}/rounds/${roundId}/submissions/${sid}`), {
        ballotId, roundId, projectId: pid, voterClassId: null, voterTeamId: null, selections: sel, submittedAt: lite.serverTimestamp(), requestId: 'load-' + i,
      });
      subLat.push(Date.now() - s); ok++;
    } catch (e) { fail++; errors['submit:' + (e.code || e.message)] = (errors['submit:' + (e.code || e.message)] || 0) + 1; }
  }));
  // 3) 중복 재제출 시도 (모두 거부되어야 함)
  await Promise.all(dbs.slice(0, 20).map(async (db, i) => {
    const sid = createHash('sha256').update(`${secrets[i]}|${ballotId}|${roundId}`).digest('hex');
    try { await lite.setDoc(lite.doc(db, `ballots/${ballotId}/rounds/${roundId}/submissions/${sid}`), { ballotId, roundId, projectId: pid, voterClassId: null, voterTeamId: null, selections: [rules.candidateIds[0]], submittedAt: lite.serverTimestamp(), requestId: 'dup' }); dupOk++; }
    catch { /* 기대: 거부 */ }
  }));
  const total = Date.now() - t0;
  await new Promise((r) => setTimeout(r, 3000));
  const count = (await full.getCountFromServer(full.collection(adminDb, `ballots/${ballotId}/rounds/${roundId}/submissions`))).data().count;
  listeners.forEach((u) => u());
  const report = {
    target: emu ? 'Firestore Emulator (로컬)' : `Firebase project ${projectId}`, at: new Date().toISOString(), participants: N,
    extraConnections: '관리자 1 + 발표 화면 2 실시간 리스너',
    load: { ok: loadLat.length, p50: pctl(loadLat, 50), p95: pctl(loadLat, 95), max: Math.max(...loadLat) },
    submit: { ok, fail, p50: pctl(subLat, 50), p95: pctl(subLat, 95), max: Math.max(...subLat) },
    duplicateAttemptsAccepted: dupOk, storedCount: count, listenerCounts: seen, totalMs: total, errors, ballotId, roundId,
  };
  console.log(JSON.stringify(report, null, 2));
  writeFileSync(new URL(`./report-${emu ? 'emulator' : 'live'}.json`, import.meta.url), JSON.stringify(report, null, 2));
  const pass = ok === N && fail === 0 && dupOk === 0 && count === N && seen.every((x) => x === N) && report.submit.p95 <= 2000;
  console.log(pass ? 'T32 PASS' : 'T32 FAIL');
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(1); });
