// 관리자 인증: Firebase Auth(이메일/비밀번호) + admins/{uid} 권한 확인(규칙에서도 강제)
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged, reauthenticateWithCredential,
  EmailAuthProvider, updatePassword, type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../lib/fb-full';
import { promptDialog, toast } from '../lib/ui';

const LOCK_KEY = 'v2.admin.loginFail';
const MAX_FAILS = 5;
const LOCK_MS = 5 * 60_000;
export const SESSION_MAX_MS = 12 * 3600_000; // 규칙과 동일 (auth_time + 12h)
export const REAUTH_WINDOW_MS = 9 * 60_000; // 규칙(10분)보다 약간 짧게

interface FailState { count: number; until: number }
function readFail(): FailState {
  try { return JSON.parse(localStorage.getItem(LOCK_KEY) || '') as FailState; } catch { return { count: 0, until: 0 }; }
}
function writeFail(s: FailState) { try { localStorage.setItem(LOCK_KEY, JSON.stringify(s)); } catch { /* noop */ } }

export function lockRemainingMs(): number {
  return Math.max(0, readFail().until - Date.now());
}

export class AuthError extends Error {}

/** 아이디만 입력해도 로그인 (예: juyoung7 → juyoung7@vote-v2.test) */
export const ID_DOMAIN = 'vote-v2.test';
export const toLoginEmail = (id: string) => { const v = id.trim().toLowerCase(); return v.includes('@') ? v : `${v}@${ID_DOMAIN}`; };
export const displayId = (email: string | null | undefined) => (email || '').replace('@' + ID_DOMAIN, '');

export async function login(email: string, password: string): Promise<User> {
  const remain = lockRemainingMs();
  if (remain > 0) throw new AuthError(`로그인 시도가 너무 많습니다. ${Math.ceil(remain / 60000)}분 후 다시 시도하세요.`);
  try {
    const cred = await signInWithEmailAndPassword(auth, toLoginEmail(email), password);
    const ok = await isRegisteredAdmin(cred.user.uid);
    if (!ok) {
      await signOut(auth);
      throw new AuthError('관리자 권한이 없는 계정입니다.');
    }
    writeFail({ count: 0, until: 0 });
    return cred.user;
  } catch (e: any) {
    if (e instanceof AuthError) throw e;
    const f = readFail();
    const count = f.count + 1;
    writeFail({ count: count >= MAX_FAILS ? 0 : count, until: count >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
    if (e?.code === 'auth/too-many-requests') throw new AuthError('비정상적인 시도로 일시 차단되었습니다. 잠시 후 다시 시도하세요.');
    if (e?.code === 'auth/network-request-failed') throw new AuthError('네트워크 연결을 확인하세요.');
    // 민감 정보 노출 방지: 계정 존재 여부를 구분하지 않음
    const left = MAX_FAILS - count;
    throw new AuthError(left > 0 ? `이메일 또는 비밀번호가 올바르지 않습니다. (남은 시도 ${left}회)` : '로그인 시도가 너무 많아 5분간 잠금됩니다.');
  }
}

export async function isRegisteredAdmin(uid: string): Promise<boolean> {
  try { return (await getDoc(doc(db, 'admins', uid))).exists(); } catch { return false; }
}

export async function logout(reason?: string) {
  await signOut(auth);
  if (reason) sessionStorage.setItem('v2.logoutReason', reason);
}

export function watchAuth(cb: (u: User | null) => void) { return onAuthStateChanged(auth, cb); }

export async function authTimeMs(): Promise<number> {
  const u = auth.currentUser;
  if (!u) return 0;
  const r = await u.getIdTokenResult();
  return Number(r.claims.auth_time || 0) * 1000;
}

/** 중요 작업 전 재인증 (규칙: auth_time 10분 이내) */
export async function requireReauth(reason: string): Promise<boolean> {
  const u = auth.currentUser;
  if (!u || !u.email) return false;
  if (Date.now() - (await authTimeMs()) < REAUTH_WINDOW_MS) return true;
  const pw = await promptDialog({ title: '본인 확인', label: `${reason} — 관리자 비밀번호를 다시 입력하세요`, type: 'password', ok: '확인' });
  if (!pw) return false;
  try {
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, pw));
    await u.getIdToken(true);
    return true;
  } catch (e: any) {
    toast(e?.code === 'auth/too-many-requests' ? '시도가 너무 많습니다. 잠시 후 다시 시도하세요.' : '비밀번호가 올바르지 않습니다.', 'error');
    return false;
  }
}

export function passwordPolicy(pw: string): string | null {
  if (pw.length < 10) return '10자 이상이어야 합니다.';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return '영문과 숫자를 모두 포함해야 합니다.';
  if (pw === '2611') return '이전 공개 비밀번호는 사용할 수 없습니다.';
  return null;
}

export async function changePassword(current: string, next: string) {
  const u = auth.currentUser;
  if (!u || !u.email) throw new AuthError('로그인이 필요합니다.');
  const pol = passwordPolicy(next);
  if (pol) throw new AuthError(pol);
  try {
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, current));
  } catch {
    throw new AuthError('현재 비밀번호가 올바르지 않습니다.');
  }
  await updatePassword(u, next);
  await u.getIdToken(true);
}
