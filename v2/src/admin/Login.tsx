import { useEffect, useState } from 'preact/hooks';
import { login, lockRemainingMs, AuthError } from './auth';
import { USE_EMULATOR } from '../lib/config';

export function Login(props: { title?: string }) {
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState(sessionStorage.getItem('v2.logoutReason') || '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { sessionStorage.removeItem('v2.logoutReason'); }, []);
  const submit = async (e: Event) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setErr('');
    try { await login(email, pw); }
    catch (x) { setErr(x instanceof AuthError ? x.message : '로그인 중 오류가 발생했습니다.'); setPw(''); }
    finally { setBusy(false); }
  };
  const locked = lockRemainingMs() > 0;
  return (
    <div class="login-wrap">
      <form class="login-card card" onSubmit={submit} aria-labelledby="login-title">
        <div class="brand-mark" aria-hidden="true">V2</div>
        <h1 id="login-title">{props.title || 'VOTE SYSTEM 관리자'}</h1>
        <p class="muted small">등록된 관리자 계정으로 로그인하세요.</p>
        <div class="field"><label for="em">아이디</label>
          <input id="em" class="input" type="text" autoCapitalize="none" autoCorrect="off" spellcheck={false} autoComplete="username" required value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} /></div>
        <div class="field"><label for="pw">비밀번호</label>
          <input id="pw" class="input" type="password" autoComplete="current-password" required value={pw} onInput={(e) => setPw((e.target as HTMLInputElement).value)} /></div>
        {err && <div class="notice danger" role="alert">{err}</div>}
        <button class="btn primary lg block" disabled={busy || locked}>{busy ? <span class="spinner" /> : '로그인'}</button>
        <p class="muted small">5회 연속 실패 시 5분간 잠금 · 일정 시간 미사용 시 자동 로그아웃</p>
        {USE_EMULATOR && <p class="notice warn small">로컬 에뮬레이터 모드</p>}
      </form>
    </div>
  );
}

