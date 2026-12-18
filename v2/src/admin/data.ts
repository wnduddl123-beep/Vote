// 관리자 데이터 계층: Firestore 구독/변경 + 감사 로그
import {
  collection, doc, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc, serverTimestamp, writeBatch, getDocs,
  query, where, Timestamp, orderBy, limit, type DocumentData, type QuerySnapshot, getDoc,
} from 'firebase/firestore';
import { useEffect, useState } from 'preact/hooks';
import { auth, db } from '../lib/fb-full';
import type { Project, ClassItem, Team, Ballot, Round, Submission, FinalResult, AuditLog, RoundStatus } from '../lib/types';
import { buildRoundRules, defaultBoard, defaultCeremony, uid } from '../lib/domain';

/* ───────── 감사 로그 ───────── */
export async function audit(action: string, targetId: string, changeSummary: string, projectId: string | null = null) {
  const u = auth.currentUser;
  if (!u) return;
  try {
    await addDoc(collection(db, 'auditLogs'), {
      action, targetId, projectId, changeSummary: changeSummary.slice(0, 2000),
      administratorId: u.uid, administratorEmail: u.email || '', timestamp: serverTimestamp(),
    });
  } catch (e) { console.warn('audit failed', e); }
}

/* ───────── 구독 훅 ───────── */
function mapSnap<T>(s: QuerySnapshot<DocumentData>): T[] {
  return s.docs.map((d) => ({ id: d.id, ...d.data() }) as T);
}

export function useCollection<T>(path: string | null, deps: unknown[] = [], q?: (c: ReturnType<typeof collection>) => any): { data: T[]; loading: boolean; error: string | null } {
  const [state, set] = useState<{ data: T[]; loading: boolean; error: string | null }>({ data: [], loading: true, error: null });
  useEffect(() => {
    if (!path) { set({ data: [], loading: false, error: null }); return; }
    set((s) => ({ ...s, loading: true }));
    const c = collection(db, path);
    return onSnapshot(q ? q(c) : c, (s: QuerySnapshot<DocumentData>) => set({ data: mapSnap<T>(s), loading: false, error: null }),
      (e) => set({ data: [], loading: false, error: e.message }));
  }, [path, ...deps]);
  return state;
}

export function useDoc<T>(path: string | null): { data: T | null; loading: boolean } {
  const [state, set] = useState<{ data: T | null; loading: boolean }>({ data: null, loading: true });
  useEffect(() => {
    if (!path) { set({ data: null, loading: false }); return; }
    return onSnapshot(doc(db, path), (s) => set({ data: s.exists() ? ({ id: s.id, ...s.data() } as T) : null, loading: false }),
      () => set({ data: null, loading: false }));
  }, [path]);
  return state;
}

export const useProjects = () => useCollection<Project>('projects');
export const useBallots = () => useCollection<Ballot>('ballots');
export const useClasses = (pid: string | null) => useCollection<ClassItem>(pid ? `projects/${pid}/classes` : null);
export const useTeams = (pid: string | null) => useCollection<Team>(pid ? `projects/${pid}/teams` : null);
export const useRounds = (bid: string | null) => useCollection<Round>(bid ? `ballots/${bid}/rounds` : null);
export const useSubmissions = (bid: string | null, rid: string | null) =>
  useCollection<Submission>(bid && rid ? `ballots/${bid}/rounds/${rid}/submissions` : null);
export const useFinal = (bid: string | null, rid: string | null) =>
  useDoc<FinalResult>(bid && rid ? `ballots/${bid}/rounds/${rid}/results/final` : null);
export const useLogs = (n = 300) => useCollection<AuditLog>('auditLogs', [n], (c) => query(c, orderBy('timestamp', 'desc'), limit(n)));

/* ───────── 프로젝트 ───────── */
export function emptyProject(): Omit<Project, 'id'> {
  return {
    title: '', year: new Date().getFullYear(), courseName: '', eventName: '', cohort: '', session: '',
    date: new Date().toISOString().slice(0, 10), description: '', expectedParticipants: null, useClasses: false,
    theme: 'corporate', accentColor: '#3b5bdb', status: 'active',
  };
}

export async function saveProject(p: Partial<Project> & { id?: string }) {
  const { id, ...data } = p;
  if (id) {
    await updateDoc(doc(db, 'projects', id), { ...data, updatedAt: serverTimestamp() });
    await audit('project.update', id, `프로젝트 수정: ${data.title ?? ''}`, id);
    return id;
  }
  const ref = await addDoc(collection(db, 'projects'), { ...emptyProject(), ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await audit('project.create', ref.id, `프로젝트 생성: ${data.title}`, ref.id);
  return ref.id;
}

async function commitInChunks(ops: ((b: ReturnType<typeof writeBatch>) => void)[]) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach((op) => op(b));
    await b.commit();
  }
}

/** 설정만 복제 (반/팀/투표 구성 포함, 회차·제출 기록 제외) */
export async function duplicateProject(src: Project) {
  const newId = doc(collection(db, 'projects')).id;
  const [cls, tms, bls] = await Promise.all([
    getDocs(collection(db, `projects/${src.id}/classes`)),
    getDocs(collection(db, `projects/${src.id}/teams`)),
    getDocs(query(collection(db, 'ballots'), where('projectId', '==', src.id))),
  ]);
  const clsMap: Record<string, string> = {};
  const teamMap: Record<string, string> = {};
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  const { id: _i, createdAt: _c, updatedAt: _u, ...pdata } = src;
  ops.push((b) => b.set(doc(db, 'projects', newId), { ...pdata, title: `${src.title} (복사본)`, status: 'active', createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  cls.docs.forEach((d) => {
    const nid = doc(collection(db, `projects/${newId}/classes`)).id;
    clsMap[d.id] = nid;
    ops.push((b) => b.set(doc(db, `projects/${newId}/classes/${nid}`), { ...d.data(), projectId: newId }));
  });
  tms.docs.forEach((d) => {
    const nid = doc(collection(db, `projects/${newId}/teams`)).id;
    teamMap[d.id] = nid;
    const t = d.data();
    ops.push((b) => b.set(doc(db, `projects/${newId}/teams/${nid}`), { ...t, projectId: newId, classId: t.classId ? clsMap[t.classId] ?? null : null }));
  });
  bls.docs.forEach((d) => {
    const bdat = d.data() as Ballot;
    const nid = doc(collection(db, 'ballots')).id;
    ops.push((b) => b.set(doc(db, 'ballots', nid), {
      ...bdat, projectId: newId,
      candidates: (bdat.candidates || []).map((c) => ({ ...c, teamId: c.teamId ? teamMap[c.teamId] ?? null : null, classId: c.classId ? clsMap[c.classId] ?? null : null })),
      scopeClassId: bdat.scopeClassId ? clsMap[bdat.scopeClassId] ?? null : null,
      eligibleClassIds: (bdat.eligibleClassIds || []).map((x) => clsMap[x]).filter(Boolean),
      currentRoundId: null, currentRoundNumber: 0, currentStatus: 'draft', currentStartsAt: null, currentEndsAt: null, candidateFilter: null,
      createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
    }));
  });
  await commitInChunks(ops);
  await audit('project.duplicate', newId, `프로젝트 복제: ${src.title} → ${src.title} (복사본)`, newId);
  return newId;
}

/** 프로젝트 전체 삭제 (재인증 필요 — 규칙에서 강제) */
export async function deleteProjectDeep(p: Project) {
  const ops: ((b: ReturnType<typeof writeBatch>) => void)[] = [];
  const bls = await getDocs(query(collection(db, 'ballots'), where('projectId', '==', p.id)));
  for (const bd of bls.docs) {
    const rounds = await getDocs(collection(db, `ballots/${bd.id}/rounds`));
    for (const rd of rounds.docs) {
      const [subs, res] = await Promise.all([
        getDocs(collection(db, `ballots/${bd.id}/rounds/${rd.id}/submissions`)),
        getDocs(collection(db, `ballots/${bd.id}/rounds/${rd.id}/results`)),
      ]);
      subs.docs.forEach((s) => ops.push((b) => b.delete(s.ref)));
      res.docs.forEach((s) => ops.push((b) => b.delete(s.ref)));
      ops.push((b) => b.delete(rd.ref));
    }
    ops.push((b) => b.delete(bd.ref));
  }
  const [cls, tms] = await Promise.all([getDocs(collection(db, `projects/${p.id}/classes`)), getDocs(collection(db, `projects/${p.id}/teams`))]);
  cls.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
  tms.docs.forEach((d) => ops.push((b) => b.delete(d.ref)));
  ops.push((b) => b.delete(doc(db, 'projects', p.id)));
  await commitInChunks(ops);
  await audit('project.delete', p.id, `프로젝트 삭제: ${p.title} (투표 ${bls.size}개 포함)`, p.id);
}

/* ───────── 반 / 팀 ───────── */
export async function addClasses(pid: string, names: string[], startOrder: number, expected: number | null) {
  const refs = names.map(() => doc(collection(db, `projects/${pid}/classes`)));
  const ops = names.map((name, i) => (b: ReturnType<typeof writeBatch>) =>
    b.set(refs[i], { projectId: pid, name, expectedParticipants: expected, order: startOrder + i }));
  await commitInChunks(ops);
  await audit('class.create', pid, `반 추가: ${names.join(', ')}`, pid);
  return refs.map((r) => r.id);
}
export async function saveClass(pid: string, c: ClassItem) {
  const { id, ...data } = c;
  await setDoc(doc(db, `projects/${pid}/classes/${id}`), data);
  await audit('class.update', id, `반 수정: ${c.name}`, pid);
}
export async function deleteClass(pid: string, c: ClassItem, teams: Team[]) {
  const ops = teams.filter((t) => t.classId === c.id).map((t) => (b: ReturnType<typeof writeBatch>) => b.delete(doc(db, `projects/${pid}/teams/${t.id}`)));
  ops.push((b) => b.delete(doc(db, `projects/${pid}/classes/${c.id}`)));
  await commitInChunks(ops);
  await audit('class.delete', c.id, `반 삭제: ${c.name} (소속 팀 ${ops.length - 1}개 포함)`, pid);
}
export async function addTeams(pid: string, classId: string | null, names: string[], startOrder: number, topics?: string[]) {
  const ops = names.map((name, i) => (b: ReturnType<typeof writeBatch>) =>
    b.set(doc(collection(db, `projects/${pid}/teams`)), { projectId: pid, classId, name, description: topics?.[i] || '', order: startOrder + i }));
  await commitInChunks(ops);
  await audit('team.create', pid, `팀 추가: ${names.join(', ')}`, pid);
}
export async function saveTeam(pid: string, t: Team) {
  const { id, ...data } = t;
  await setDoc(doc(db, `projects/${pid}/teams/${id}`), data);
  await audit('team.update', id, `팀 수정: ${t.name}`, pid);
}
export async function deleteTeam(pid: string, t: Team) {
  await deleteDoc(doc(db, `projects/${pid}/teams/${t.id}`));
  await audit('team.delete', t.id, `팀 삭제: ${t.name}`, pid);
}

/* ───────── 투표 ───────── */
export function emptyBallot(projectId: string, order = 0): Omit<Ballot, 'id'> {
  return {
    projectId, title: '', description: '', targetType: 'team', candidates: [], votingMode: 'single', selectionRule: 'exact',
    maxSelections: 2, rankWeights: [5, 3, 1], scope: 'all', scopeClassId: null, eligibleClassIds: [], excludeOwnTeam: false,
    expectedParticipants: null, winnerCount: 3, scheduleStartsAt: null, scheduleEndsAt: null,
    ceremony: defaultCeremony(), board: defaultBoard(), currentRoundId: null, currentRoundNumber: 0, currentStatus: 'draft',
    currentStartsAt: null, currentEndsAt: null, candidateFilter: null, order,
  };
}

export async function saveBallot(b: Partial<Ballot> & { id?: string; projectId: string }) {
  const { id, ...data } = b;
  if (id) {
    await updateDoc(doc(db, 'ballots', id), { ...data, updatedAt: serverTimestamp() });
    await audit('ballot.update', id, `투표 수정: ${data.title ?? ''}`, b.projectId);
    return id;
  }
  const ref = await addDoc(collection(db, 'ballots'), { ...emptyBallot(b.projectId), ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await audit('ballot.create', ref.id, `투표 생성: ${data.title}`, b.projectId);
  return ref.id;
}

export async function duplicateBallot(b: Ballot) {
  const { id: _i, createdAt: _c, updatedAt: _u, ...data } = b;
  const ref = await addDoc(collection(db, 'ballots'), {
    ...data, title: `${b.title} (복사본)`, currentRoundId: null, currentRoundNumber: 0, currentStatus: 'draft',
    currentStartsAt: null, currentEndsAt: null, candidateFilter: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });
  await audit('ballot.duplicate', ref.id, `투표 복제: ${b.title}`, b.projectId);
  return ref.id;
}

export async function deleteBallotDeep(b: Ballot) {
  const ops: ((x: ReturnType<typeof writeBatch>) => void)[] = [];
  const rounds = await getDocs(collection(db, `ballots/${b.id}/rounds`));
  for (const rd of rounds.docs) {
    const [subs, res] = await Promise.all([
      getDocs(collection(db, `ballots/${b.id}/rounds/${rd.id}/submissions`)),
      getDocs(collection(db, `ballots/${b.id}/rounds/${rd.id}/results`)),
    ]);
    subs.docs.forEach((s) => ops.push((x) => x.delete(s.ref)));
    res.docs.forEach((s) => ops.push((x) => x.delete(s.ref)));
    ops.push((x) => x.delete(rd.ref));
  }
  ops.push((x) => x.delete(doc(db, 'ballots', b.id)));
  await commitInChunks(ops);
  await audit('ballot.delete', b.id, `투표 삭제: ${b.title} (회차 ${rounds.size}개)`, b.projectId);
}

/* ───────── 회차 / 상태 ───────── */
const tsOrNull = (ms: number | null | undefined) => (ms == null ? null : Timestamp.fromMillis(ms));

/** 시작(즉시) 또는 예약 — 이 시점의 설정이 규칙 스냅샷으로 잠김 */
export async function startRound(ballot: Ballot, project: Project, classes: ClassItem[], teams: Team[], opts: { startsAt: number | null; endsAt: number | null; note?: string }) {
  const rules = buildRoundRules({ ballot, useClasses: project.useClasses, classes, teams });
  const rid = doc(collection(db, `ballots/${ballot.id}/rounds`)).id;
  const scheduled = opts.startsAt != null && opts.startsAt > Date.now();
  const status: RoundStatus = scheduled ? 'scheduled' : 'open';
  const roundNumber = (ballot.currentRoundNumber || 0) + 1;
  const b = writeBatch(db);
  b.set(doc(db, `ballots/${ballot.id}/rounds/${rid}`), {
    ballotId: ballot.id, projectId: ballot.projectId, roundNumber, status,
    startsAt: tsOrNull(opts.startsAt), endsAt: tsOrNull(opts.endsAt), rules,
    parentRoundId: ballot.currentRoundId || null, note: opts.note || '', createdAt: serverTimestamp(),
  });
  b.update(doc(db, 'ballots', ballot.id), {
    currentRoundId: rid, currentRoundNumber: roundNumber, currentStatus: status, candidateFilter: null,
    currentStartsAt: opts.startsAt, currentEndsAt: opts.endsAt, updatedAt: serverTimestamp(),
  });
  await b.commit();
  await audit(scheduled ? 'round.schedule' : 'round.start', rid,
    `${ballot.title} ${roundNumber}회차 ${scheduled ? '예약' : '시작'} (후보 ${rules.candidateIds.length}명, 선택 ${rules.minSel}~${rules.maxSel})`, ballot.projectId);
  return rid;
}

export async function setRoundStatus(ballot: Ballot, round: Round, status: RoundStatus, extra: { endsAt?: number | null } = {}) {
  const b = writeBatch(db);
  const upd: Record<string, unknown> = { status };
  const bupd: Record<string, unknown> = { currentStatus: status, updatedAt: serverTimestamp() };
  if (status === 'closed') upd.closedAt = serverTimestamp();
  if (status === 'open' && round.status !== 'paused') {
    // 재개 시 종료 시각 조정 (지난 종료 시각 제거)
    upd.endsAt = tsOrNull(extra.endsAt ?? null);
    bupd.currentEndsAt = extra.endsAt ?? null;
    if (round.status === 'scheduled') { upd.startsAt = null; bupd.currentStartsAt = null; }
  }
  b.update(doc(db, `ballots/${ballot.id}/rounds/${round.id}`), upd);
  if (ballot.currentRoundId === round.id) b.update(doc(db, 'ballots', ballot.id), bupd);
  await b.commit();
  await audit(`round.${status}`, round.id, `${ballot.title} ${round.roundNumber}회차 상태 변경: ${round.status} → ${status}`, ballot.projectId);
}

export async function updateRoundTimes(ballot: Ballot, round: Round, startsAt: number | null, endsAt: number | null) {
  const b = writeBatch(db);
  b.update(doc(db, `ballots/${ballot.id}/rounds/${round.id}`), { startsAt: tsOrNull(startsAt), endsAt: tsOrNull(endsAt) });
  b.update(doc(db, 'ballots', ballot.id), { currentStartsAt: startsAt, currentEndsAt: endsAt });
  await b.commit();
  await audit('round.time', round.id, `${ballot.title} ${round.roundNumber}회차 시간 변경`, ballot.projectId);
}

/** 새 회차 준비 (기존 회차 보존, 동일 QR 유지). candidateFilter: 동점 후보 재투표 */
export async function prepareNewRound(ballot: Ballot, candidateFilter: string[] | null, reason: string) {
  await updateDoc(doc(db, 'ballots', ballot.id), {
    currentRoundId: null, currentStatus: 'draft', currentStartsAt: null, currentEndsAt: null, candidateFilter, updatedAt: serverTimestamp(),
    // 이전 회차 번호는 유지 → 다음 시작 시 +1
  });
  await audit('round.new', ballot.id, `${ballot.title} 새 회차 준비 (${reason})`, ballot.projectId);
}

export async function saveFinal(ballot: Ballot, round: Round, data: Omit<FinalResult, 'id' | 'finalizedAt' | 'finalizedBy' | 'version'>, existing: FinalResult | null) {
  const u = auth.currentUser!;
  const b = writeBatch(db);
  b.set(doc(db, `ballots/${ballot.id}/rounds/${round.id}/results/final`), {
    ...data, finalizedAt: serverTimestamp(), finalizedBy: u.email || u.uid, version: (existing?.version || 0) + 1,
  });
  b.update(doc(db, `ballots/${ballot.id}/rounds/${round.id}`), { status: 'finalized', finalizedAt: serverTimestamp() });
  if (ballot.currentRoundId === round.id) b.update(doc(db, 'ballots', ballot.id), { currentStatus: 'finalized', updatedAt: serverTimestamp() });
  await b.commit();
  const summary = data.winners.map((w) => `${w.awardName}: ${w.candidateIds.map((id) => data.rows.find((r) => r.candidateId === id)?.name).join(', ')}`).join(' / ');
  await audit(existing ? 'result.update' : 'result.finalize', round.id,
    `${ballot.title} ${round.roundNumber}회차 결과 ${existing ? '변경' : '확정'} — ${summary}; 동점 처리 ${data.tieDecisions.length}건`, ballot.projectId);
}

export async function getSettings(): Promise<{ idleMinutes: number }> {
  try {
    const s = await getDoc(doc(db, 'settings', 'app'));
    return { idleMinutes: 30, ...(s.data() as any) };
  } catch { return { idleMinutes: 30 }; }
}
export async function saveSettings(s: { idleMinutes: number }) {
  await setDoc(doc(db, 'settings', 'app'), s, { merge: true });
  await audit('settings.update', 'app', `설정 변경: 자동 로그아웃 ${s.idleMinutes}분`);
}

export function tsMs(t: any): number | null {
  if (!t) return null;
  if (typeof t === 'number') return t;
  if (typeof t.toMillis === 'function') return t.toMillis();
  return null;
}

export { uid };
