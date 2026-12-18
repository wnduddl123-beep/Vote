import { useEffect, useState } from 'preact/hooks';
import type { User } from 'firebase/auth';
import { changePassword, AuthError, authTimeMs, passwordPolicy } from '../auth';
import { getSettings, saveSettings, audit } from '../data';
import { Field, toast } from '../../lib/ui';
import { fmtDateTime } from '../../lib/domain';
import { USE_EMULATOR, firebaseConfig, APP_VERSION } from '../../lib/config';

export function SettingsPage({ user }: { user: User }) {
  const [cur, setCur] = useState('');
  const [n1, setN1] = useState('');
  const [n2, setN2] = useState('');
  const [busy, setBusy] = useState(false);
  const [idle, setIdle] = useState(30);
  const [authAt, setAuthAt] = useState(0);
  useEffect(() => { getSettings().then((s) => setIdle(s.idleMinutes)); authTimeMs().then(setAuthAt); }, []);
  const pol = n1 ? passwordPolicy(n1) : null;
  const change = async (e: Event) => {
    e.preventDefault();
    if (n1 !== n2) { toast('새 비밀번호가 일치하지 않습니다.', 'error'); return; }
    setBusy(true);
    try { await changePassword(cur, n1); await audit('admin.password', user.uid, '관리자 비밀번호 변경'); toast('비밀번호가 변경되었습니다.', 'success'); setCur(''); setN1(''); setN2(''); }
    catch (x) { toast(x instanceof AuthError ? x.message : '변경 실패', 'error'); }
    finally { setBusy(false); }
  };
  return (
    <div class="stack">
      <div class="page-head"><div><h1>설정</h1><div class="sub">관리자 계정 · 보안 · 시스템 정보</div></div></div>
      <div class="grid c2" style="align-items:start">
        <form class="card card-pad stack" onSubmit={change}>
          <h3>비밀번호 변경</h3>
          <input type="text" autoComplete="username" value={user.email || ''} hidden readOnly />
          <Field label="현재 비밀번호"><input class="input" type="password" autoComplete="current-password" required value={cur} onInput={(e) => setCur((e.target as HTMLInputElement).value)} /></Field>
          <Field label="새 비밀번호" hint="10자 이상, 영문+숫자 포함"><input class="input" type="password" autoComplete="new-password" required value={n1} aria-invalid={!!pol} onInput={(e) => setN1((e.target as HTMLInputElement).value)} /></Field>
          {pol && <span class="small" style="color:var(--danger)">{pol}</span>}
          <Field label="새 비밀번호 확인"><input class="input" type="password" autoComplete="new-password" required value={n2} onInput={(e) => setN2((e.target as HTMLInputElement).value)} /></Field>
          <button class="btn primary" disabled={busy || !!pol}>변경</button>
        </form>
        <div class="stack">
          <section class="card card-pad stack">
            <h3>세션 · 보안</h3>
            <Field label="미사용 자동 로그아웃 (분)" hint="5~240분. 최대 세션은 12시간(서버 규칙에서 강제)">
              <div class="row"><input class="input" style="width:120px" type="number" min={5} max={240} value={idle} onInput={(e) => setIdle(Number((e.target as HTMLInputElement).value))} />
                <button class="btn" onClick={async () => { const v = Math.max(5, Math.min(240, idle || 30)); await saveSettings({ idleMinutes: v }); setIdle(v); toast('저장되었습니다. 다음 로그인부터 적용됩니다.', 'success'); }}>저장</button></div>
            </Field>
            <dl class="kv">
              <dt>계정</dt><dd>{user.email}</dd>
              <dt>최근 인증</dt><dd>{fmtDateTime(authAt)}</dd>
              <dt>세션 만료</dt><dd>{authAt ? fmtDateTime(authAt + 12 * 3600_000) : '-'}</dd>
            </dl>
            <div class="notice small">삭제·확정 결과 변경·종료 후 재개는 최근 10분 이내 재인증이 필요합니다(서버 규칙 강제). 로그인 5회 연속 실패 시 5분 잠금, Firebase 자체 비정상 시도 차단이 함께 적용됩니다.</div>
          </section>
          <section class="card card-pad stack">
            <h3>시스템 정보</h3>
            <dl class="kv">
              <dt>버전</dt><dd>v{APP_VERSION}</dd>
              <dt>Firebase 프로젝트</dt><dd class="mono small">{firebaseConfig.projectId}{USE_EMULATOR ? ' (에뮬레이터)' : ''}</dd>
              <dt>데이터베이스</dt><dd>Cloud Firestore (테스트 전용, 기존 운영 RTDB와 분리)</dd>
            </dl>
            <div class="notice warn small">참여자 중복 방지는 브라우저 식별자 기준입니다. 다른 브라우저·기기 사용이나 브라우저 데이터 삭제 시 중복 참여, 허위 소속 선택은 완전히 차단할 수 없습니다.</div>
          </section>
        </div>
      </div>
    </div>
  );
}
