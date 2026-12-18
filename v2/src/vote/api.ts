// 참여자 데이터 접근 (Firestore Lite: 단발 REST 요청, 오프라인 큐 없음)
import { doc, getDoc, getDocs, setDoc, collection, query, where, serverTimestamp } from 'firebase/firestore/lite';
import { db } from '../lib/fb-lite';
import type { Ballot, Project, Round } from '../lib/types';

export class NetError extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new NetError('timeout')), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

async function retry<T>(f: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try { return await withTimeout(f(), 10_000); }
    catch (e: any) {
      last = e;
      if (e?.code === 'permission-denied' || e?.code === 'not-found') throw e;
      await new Promise((r) => setTimeout(r, 600 * 2 ** i + Math.random() * 400));
    }
  }
  throw last instanceof Error ? last : new NetError('network');
}

export async function loadProject(id: string): Promise<Project | null> {
  const s = await retry(() => getDoc(doc(db, 'projects', id)));
  return s.exists() ? ({ id: s.id, ...s.data() } as Project) : null;
}
export async function loadBallot(id: string): Promise<Ballot | null> {
  const s = await retry(() => getDoc(doc(db, 'ballots', id)));
  return s.exists() ? ({ id: s.id, ...s.data() } as Ballot) : null;
}
export async function loadBallots(projectId: string): Promise<Ballot[]> {
  const s = await retry(() => getDocs(query(collection(db, 'ballots'), where('projectId', '==', projectId))));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }) as Ballot).sort((a, b) => (a.order || 0) - (b.order || 0));
}
export async function loadRound(ballotId: string, roundId: string): Promise<Round | null> {
  const s = await retry(() => getDoc(doc(db, `ballots/${ballotId}/rounds/${roundId}`)));
  return s.exists() ? ({ id: s.id, ...s.data() } as Round) : null;
}

/* ───────── 브라우저 식별자 ───────── */
const SECRET_KEY = 'v2.bsecret';
let memSecret = '';
export let storageAvailable = true;

function randomHex(bytes: number) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function browserSecret(): string {
  try {
    let s = localStorage.getItem(SECRET_KEY);
    if (!s) { s = randomHex(32); localStorage.setItem(SECRET_KEY, s); }
    if (localStorage.getItem(SECRET_KEY) !== s) throw new Error('no storage');
    return s;
  } catch {
    storageAvailable = false;
    if (!memSecret) memSecret = randomHex(32);
    return memSecret;
  }
}

/** 회차별 식별자 해시: 같은 브라우저라도 회차/투표 간 연결 불가 (개인정보 최소화) */
export async function submissionId(ballotId: string, roundId: string): Promise<string> {
  const data = new TextEncoder().encode(`${browserSecret()}|${ballotId}|${roundId}`);
  const h = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

export interface MySubmission { exists: boolean; requestId?: string; selections?: string[] }

export async function getMySubmission(ballotId: string, roundId: string): Promise<MySubmission> {
  const id = await submissionId(ballotId, roundId);
  const s = await retry(() => getDoc(doc(db, `ballots/${ballotId}/rounds/${roundId}/submissions/${id}`)));
  if (!s.exists()) return { exists: false };
  const d = s.data();
  return { exists: true, requestId: d.requestId, selections: d.selections };
}

export type SubmitOutcome =
  | { kind: 'ok' }
  | { kind: 'duplicate' } // 이 브라우저에서 이미 제출됨 (다른 탭 등)
  | { kind: 'rejected'; reason: string } // 서버 규칙 거부 (종료/일시중지/범위 등)
  | { kind: 'unknown' }; // 네트워크 문제로 결과 불확실 → 완료 표시 금지

/**
 * 원자적 단일 제출 + 멱등 재시도
 * - 문서 ID = 회차별 브라우저 식별자 해시, 서버 규칙은 생성만 허용 → 동시 요청 중 하나만 성공
 * - 같은 requestId 로 저장된 문서가 있으면 이전 시도가 성공한 것으로 간주 (재시도 멱등)
 */
export async function submitVote(args: {
  ballotId: string; roundId: string; projectId: string; voterClassId: string | null; voterTeamId: string | null; selections: string[]; requestId: string;
}): Promise<SubmitOutcome> {
  const id = await submissionId(args.ballotId, args.roundId);
  const ref = doc(db, `ballots/${args.ballotId}/rounds/${args.roundId}/submissions/${id}`);
  const payload = {
    ballotId: args.ballotId, roundId: args.roundId, projectId: args.projectId, voterClassId: args.voterClassId,
    voterTeamId: args.voterTeamId, selections: args.selections, submittedAt: serverTimestamp(), requestId: args.requestId,
  };
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      await withTimeout(setDoc(ref, payload), 12_000);
      return { kind: 'ok' };
    } catch (e: any) {
      // 이미 저장되었는지 서버에서 확인
      let existing: MySubmission | null = null;
      try { existing = await getMySubmission(args.ballotId, args.roundId); } catch { existing = null; }
      if (existing?.exists) return existing.requestId === args.requestId ? { kind: 'ok' } : { kind: 'duplicate' };
      if (e?.code === 'permission-denied') {
        if (existing === null) { await sleep(800 * (attempt + 1)); continue; }
        return { kind: 'rejected', reason: 'rules' };
      }
      await sleep(700 * 2 ** attempt + Math.random() * 500);
    }
  }
  return { kind: 'unknown' };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/* 로컬 제출 기록 (표시용 — 서버 확인이 기준) */
export function rememberSubmitted(roundId: string) {
  try { localStorage.setItem(`v2.done.${roundId}`, String(Date.now())); } catch { /* noop */ }
}
export function wasSubmittedLocally(roundId: string | null) {
  if (!roundId) return false;
  try { return !!localStorage.getItem(`v2.done.${roundId}`); } catch { return false; }
}
export function newRequestId() { return randomHex(12); }
