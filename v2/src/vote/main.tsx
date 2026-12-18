import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import '../styles/base.css';
import '../styles/vote.css';
import type { Ballot, Candidate, Project, Round } from '../lib/types';
import {
  loadProject, loadBallot, loadBallots, loadRound, getMySubmission, submitVote, rememberSubmitted, wasSubmittedLocally,
  newRequestId, storageAvailable,
} from './api';
import { effectiveStatus, fmtDateTime, fmtRemain, validateSelection, STATUS_LABEL } from '../lib/domain';
import { safeColor, useNow } from '../lib/ui';

const params = new URLSearchParams(location.search);
const P = params.get('p');
const B = params.get('b');

type Screen =
  | { s: 'loading' }
  | { s: 'error'; msg: string; retry: () => void }
  | { s: 'list' }
  | { s: 'ballot'; ballotId: string };

const tsMs = (t: any): number | null => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);

function inkFor(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return L > 0.45 ? '#111418' : '#ffffff';
}

function applyTheme(p: Project | null) {
  const root = document.documentElement;
  root.dataset.ptheme = p?.theme || 'corporate';
  const acc = safeColor(p?.accentColor, '#3b5bdb');
  root.style.setProperty('--accent', acc);
  root.style.setProperty('--accent-ink', inkFor(acc));
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', p?.theme === 'event' ? acc : '#ffffff');
}

function App() {
  const [screen, setScreen] = useState<Screen>({ s: 'loading' });
  const [project, setProject] = useState<Project | null>(null);
  const [ballots, setBallots] = useState<Ballot[]>([]);

  const load = async () => {
    setScreen({ s: 'loading' });
    try {
      if (B) {
        const b = await loadBallot(B);
        if (!b) { setScreen({ s: 'error', msg: '투표를 찾을 수 없습니다. QR 코드를 다시 확인하세요.', retry: load }); return; }
        const p = await loadProject(b.projectId);
        setProject(p); applyTheme(p);
        const all = await loadBallots(b.projectId).catch(() => [b]);
        setBallots(all.length ? all : [b]);
        setScreen({ s: 'ballot', ballotId: b.id });
        return;
      }
      if (P) {
        const p = await loadProject(P);
        if (!p) { setScreen({ s: 'error', msg: '행사를 찾을 수 없습니다. QR 코드를 다시 확인하세요.', retry: load }); return; }
        setProject(p); applyTheme(p);
        const all = await loadBallots(P);
        setBallots(all);
        const active = all.filter((b) => isOpen(b));
        if (active.length === 1 && !wasSubmittedLocally(active[0].currentRoundId)) setScreen({ s: 'ballot', ballotId: active[0].id });
        else setScreen({ s: 'list' });
        return;
      }
      setScreen({ s: 'error', msg: '잘못된 접속 주소입니다. 행사에서 안내한 QR 코드로 접속하세요.', retry: load });
    } catch {
      setScreen({ s: 'error', msg: '서버에 연결할 수 없습니다. 네트워크(LTE/5G/Wi-Fi) 연결을 확인한 뒤 다시 시도하세요.', retry: load });
    }
  };
  useEffect(() => { applyTheme(null); load(); }, []);

  const refreshList = async () => {
    if (!project) return;
    try { setBallots(await loadBallots(project.id)); } catch { /* 표시 유지 */ }
  };

  return (
    <div class="v-wrap">
      <header class="v-top">
        <div class="v-brand">{project?.eventName || project?.title || '투표'}</div>
        {project && (project.cohort || project.session || project.courseName) && <div class="v-sub">{[project.courseName, project.cohort, project.session].filter(Boolean).join(' · ')}</div>}
      </header>
      <main class="v-main" id="main">
        {screen.s === 'loading' && <div class="v-center" role="status"><span class="spinner" /> <span>불러오는 중…</span></div>}
        {screen.s === 'error' && (
          <div class="v-card v-msg" role="alert">
            <div class="v-ico">⚠️</div><h1>연결 문제</h1><p>{screen.msg}</p>
            <button class="btn primary lg block" onClick={screen.retry}>다시 시도</button>
          </div>
        )}
        {screen.s === 'list' && project && (
          <BallotList project={project} ballots={ballots} onPick={(id) => setScreen({ s: 'ballot', ballotId: id })} onRefresh={refreshList} />
        )}
        {screen.s === 'ballot' && project && (
          <BallotFlow key={screen.ballotId} project={project} ballot={ballots.find((b) => b.id === screen.ballotId)!}
            others={ballots.filter((b) => b.id !== screen.ballotId && isOpen(b))}
            onBack={() => { refreshList(); setScreen({ s: 'list' }); }} />
        )}
      </main>
      <footer class="v-foot">투표 결과는 참여 화면에서 공개되지 않습니다 · 개인정보를 수집하지 않습니다</footer>
    </div>
  );
}

function isOpen(b: Ballot, now = Date.now()) {
  return !!b.currentRoundId && effectiveStatus(b.currentStatus, b.currentStartsAt, b.currentEndsAt, now) === 'open';
}
function bStatus(b: Ballot, now = Date.now()) {
  return b.currentRoundId ? effectiveStatus(b.currentStatus, b.currentStartsAt, b.currentEndsAt, now) : 'draft';
}

function BallotList({ project, ballots, onPick, onRefresh }: { project: Project; ballots: Ballot[]; onPick: (id: string) => void; onRefresh: () => void }) {
  const now = useNow(5000);
  useEffect(() => { const t = setInterval(onRefresh, 20_000); return () => clearInterval(t); }, []);
  const visible = ballots.filter((b) => b.currentRoundId && bStatus(b, now) !== 'draft');
  const archived = project.status === 'archived';
  return (
    <div class="stack">
      <div><h1 class="v-title">{project.title}</h1>{project.description && <p class="v-desc">{project.description}</p>}</div>
      {archived && <div class="notice">종료된 행사입니다.</div>}
      {visible.length === 0 && <div class="v-card v-msg"><div class="v-ico">🕒</div><h2>진행 중인 투표가 없습니다</h2><p>투표가 시작되면 이 화면에 표시됩니다. 잠시 후 새로고침하세요.</p><button class="btn lg block" onClick={onRefresh}>새로고침</button></div>}
      <ul class="v-list" aria-label="투표 목록">
        {visible.map((b) => {
          const st = bStatus(b, now);
          const done = wasSubmittedLocally(b.currentRoundId);
          return (
            <li>
              <button class="v-ballot" disabled={st !== 'open' && !done} onClick={() => onPick(b.id)}>
                <div class="v-ballot-main"><b>{b.title}</b>
                  <span class="small muted">{st === 'scheduled' ? `시작 예정 ${fmtDateTime(b.currentStartsAt)}` : st === 'open' && b.currentEndsAt ? `마감 ${fmtDateTime(b.currentEndsAt)}` : ''}</span></div>
                {done ? <span class="badge finalized">참여 완료</span> : <span class={`badge ${st}`}>{st === 'finalized' ? '종료' : STATUS_LABEL[st]}</span>}
                {st === 'open' && !done && <span class="v-arrow" aria-hidden="true">›</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

type Phase = 'loading' | 'closed' | 'info' | 'select' | 'confirm' | 'submitting' | 'done' | 'already' | 'unknown' | 'error';

function BallotFlow({ project, ballot, others, onBack }: { project: Project; ballot: Ballot; others: Ballot[]; onBack: () => void }) {
  const [round, setRound] = useState<Round | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [why, setWhy] = useState('');
  const [cls, setCls] = useState<string | null>(() => sessionStorage.getItem(`v2.cls.${project.id}`));
  const [team, setTeam] = useState<string | null>(() => sessionStorage.getItem(`v2.team.${project.id}`));
  const [sel, setSel] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const reqId = useRef(newRequestId());
  const submitting = useRef(false);
  const now = useNow(1000);

  const check = async () => {
    setPhase('loading');
    try {
      if (!ballot.currentRoundId) { setWhy('아직 시작되지 않은 투표입니다.'); setPhase('closed'); return; }
      const r = await loadRound(ballot.id, ballot.currentRoundId);
      if (!r) { setWhy('투표 정보를 찾을 수 없습니다.'); setPhase('closed'); return; }
      setRound(r);
      const mine = await getMySubmission(ballot.id, r.id);
      if (mine.exists) { rememberSubmitted(r.id); setPhase('already'); return; }
      const st = effectiveStatus(r.status, tsMs(r.startsAt), tsMs(r.endsAt));
      if (st !== 'open') { setWhy(closedText(st, r)); setPhase('closed'); return; }
      const needInfo = r.rules.useClasses || r.rules.excludeOwnTeam;
      if (needInfo) {
        // 저장된 소속이 이번 회차에서 유효하지 않으면 다시 선택
        const okCls = !r.rules.useClasses || (cls && r.rules.eligibleClassIds.includes(cls));
        const okTeam = !r.rules.excludeOwnTeam || (team && team in r.rules.teamClass && (!r.rules.useClasses || r.rules.teamClass[team] === cls));
        setPhase(okCls && okTeam ? 'select' : 'info');
        if (!okCls) setCls(null);
        if (!okTeam) setTeam(null);
      } else { setCls(null); setTeam(null); setPhase('select'); }
    } catch { setWhy('서버에 연결할 수 없습니다. 네트워크 연결을 확인하세요.'); setPhase('error'); }
  };
  useEffect(() => { check(); }, []);

  // 진행 중 상태 변화 감지 (일시중지/종료) — 가벼운 주기 확인
  useEffect(() => {
    if (!round || !(phase === 'select' || phase === 'info' || phase === 'confirm')) return;
    const t = setInterval(async () => {
      try {
        const r = await loadRound(ballot.id, round.id);
        if (r) setRound(r);
      } catch { /* 무시 */ }
    }, 20_000);
    return () => clearInterval(t);
  }, [round?.id, phase]);

  // 뒤로 가기: 단계 이동 (확인 → 선택 → 소속)
  useEffect(() => {
    const onPop = () => {
      if (submitting.current) { history.pushState({ v: 1 }, ''); return; }
      setPhase((p) => (p === 'confirm' ? 'select' : p === 'select' && round && (round.rules.useClasses || round.rules.excludeOwnTeam) ? 'info' : p));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [round]);
  const go = (p: Phase) => { history.pushState({ phase: p }, ''); setPhase(p); window.scrollTo(0, 0); };

  if (phase === 'loading') return <div class="v-center" role="status"><span class="spinner" /> 확인 중…</div>;
  if (phase === 'error') return <Msg ico="⚠️" title="연결 문제" text={why} action={<button class="btn primary lg block" onClick={check}>다시 시도</button>} back={onBack} />;
  if (phase === 'closed') return <Msg ico="🕒" title={ballot.title} text={why} action={<button class="btn lg block" onClick={check}>새로고침</button>} back={onBack} />;
  if (phase === 'already') return <Done title={ballot.title} already others={others} onBack={onBack} />;
  if (phase === 'done') return <Done title={ballot.title} others={others} onBack={onBack} />;
  if (!round) return null;
  const rules = round.rules;
  const st = effectiveStatus(round.status, tsMs(round.startsAt), tsMs(round.endsAt), now);
  const endsAt = tsMs(round.endsAt);
  const clsName = rules.classes.find((c) => c.id === cls)?.name;
  const teamName = rules.teams.find((t) => t.id === team)?.name;
  const own = team && rules.excludeOwnTeam ? rules.teamCandidates[team] || [] : [];
  const cands = rules.candidates;
  const rank = rules.votingMode === 'rank';
  const single = rules.votingMode === 'single';

  const toggle = (c: Candidate) => {
    setErr('');
    if (own.includes(c.id)) return;
    if (single) { setSel([c.id]); return; }
    if (sel.includes(c.id)) { setSel(sel.filter((x) => x !== c.id)); return; }
    if (sel.length >= rules.maxSel) { setErr(rank ? `순위는 ${rules.maxSel}위까지입니다. 선택을 해제한 뒤 다시 고르세요.` : `최대 ${rules.maxSel}개까지 선택할 수 있습니다.`); return; }
    setSel([...sel, c.id]);
  };
  const guide = single ? '1개를 선택하세요' : rank ? `${rules.maxSel}개를 순서대로 선택하세요 (먼저 선택한 후보가 높은 순위)` : rules.minSel === rules.maxSel ? `정확히 ${rules.maxSel}개를 선택하세요` : `최대 ${rules.maxSel}개까지 선택하세요`;
  const vErr = validateSelection(rules, sel, rules.useClasses ? cls : null, rules.excludeOwnTeam ? team : null);

  const doSubmit = async () => {
    if (submitting.current) return; // 연속 클릭 차단
    submitting.current = true;
    setPhase('submitting');
    const out = await submitVote({
      ballotId: ballot.id, roundId: round.id, projectId: ballot.projectId,
      voterClassId: rules.useClasses ? cls : null, voterTeamId: rules.excludeOwnTeam ? team : null, selections: sel, requestId: reqId.current,
    });
    submitting.current = false;
    if (out.kind === 'ok') { rememberSubmitted(round.id); history.replaceState({ done: 1 }, ''); setPhase('done'); return; }
    if (out.kind === 'duplicate') { rememberSubmitted(round.id); setPhase('already'); return; }
    if (out.kind === 'rejected') {
      // 원인 확인: 상태 변경 여부
      try {
        const r = await loadRound(ballot.id, round.id);
        const s2 = r ? effectiveStatus(r.status, tsMs(r.startsAt), tsMs(r.endsAt)) : 'closed';
        if (s2 !== 'open' && r) { setRound(r); setWhy(closedText(s2, r)); setPhase('closed'); return; }
      } catch { /* noop */ }
      setErr('제출이 거부되었습니다. 선택 내용과 소속을 확인한 뒤 다시 시도하세요.'); setPhase('select'); return;
    }
    setPhase('unknown');
  };

  if (phase === 'unknown') {
    return <Msg ico="📶" title="제출 확인 필요" text="네트워크 문제로 제출 완료 여부를 확인하지 못했습니다. 아래 버튼으로 다시 확인하세요. (중복 제출되지 않습니다)"
      action={<button class="btn primary lg block" onClick={doSubmit}>제출 다시 확인</button>} />;
  }

  const header = (
    <div class="v-head">
      <h1 class="v-title">{ballot.title}</h1>
      {ballot.description && <p class="v-desc">{ballot.description}</p>}
      <div class="v-meta">
        {endsAt && st === 'open' && <span class="v-chip" aria-live="off">⏱ 남은 시간 {fmtRemain(endsAt - now)}</span>}
        {st !== 'open' && <span class="v-chip warn">{STATUS_LABEL[st]}</span>}
        {(clsName || teamName) && <span class="v-chip">소속 {[clsName, teamName].filter(Boolean).join(' · ')}</span>}
      </div>
    </div>
  );

  if (phase === 'info') {
    const teams = rules.teams.filter((t) => !rules.useClasses || t.classId === cls);
    return (
      <div class="stack">
        {header}
        <div class="v-card stack">
          <h2 class="v-h2">소속을 선택하세요</h2>
          {rules.useClasses && (
            <fieldset class="v-fs"><legend>반</legend>
              <div class="v-opts">{rules.classes.map((c) => (
                <button type="button" class={`v-opt${cls === c.id ? ' on' : ''}`} aria-pressed={cls === c.id} onClick={() => { setCls(c.id); setTeam(null); }}>{c.name}</button>))}</div>
            </fieldset>
          )}
          {rules.excludeOwnTeam && (!rules.useClasses || cls) && (
            <fieldset class="v-fs"><legend>팀</legend>
              <div class="v-opts">{teams.map((t) => (
                <button type="button" class={`v-opt${team === t.id ? ' on' : ''}`} aria-pressed={team === t.id} onClick={() => setTeam(t.id)}>{t.name}</button>))}</div>
            </fieldset>
          )}
          {rules.excludeOwnTeam && <p class="small muted">본인 팀 후보에는 투표할 수 없습니다. 정확한 소속을 선택해 주세요.</p>}
        </div>
        <div class="v-bar"><button class="btn primary lg block" disabled={(rules.useClasses && !cls) || (rules.excludeOwnTeam && !team)} onClick={() => {
          if (cls) sessionStorage.setItem(`v2.cls.${project.id}`, cls);
          if (team) sessionStorage.setItem(`v2.team.${project.id}`, team);
          setSel((s) => s.filter((x) => !(team && rules.excludeOwnTeam && (rules.teamCandidates[team] || []).includes(x))));
          go('select');
        }}>다음</button></div>
        {others.length > 0 && <button class="btn ghost block" onClick={onBack}>← 투표 목록</button>}
      </div>
    );
  }

  if (phase === 'select') {
    return (
      <div class="stack">
        {header}
        {!storageAvailable && <div class="notice warn small">브라우저 저장소를 사용할 수 없어 새로고침 시 참여 여부 확인이 제한될 수 있습니다.</div>}
        <div class="v-guide" aria-live="polite"><span>{guide}</span><b>{sel.length} / {rules.maxSel}</b></div>
        <ul class="v-cands" role={single ? 'radiogroup' : 'group'} aria-label="후보 목록">
          {cands.map((c) => {
            const idx = sel.indexOf(c.id);
            const on = idx >= 0;
            const disabled = own.includes(c.id);
            const cl = rules.useClasses && c.classId ? rules.classes.find((x) => x.id === c.classId)?.name : '';
            return (
              <li>
                <button type="button" class={`v-cand${on ? ' on' : ''}${disabled ? ' own' : ''}`} disabled={disabled}
                  role={single ? 'radio' : 'checkbox'} aria-checked={on} onClick={() => toggle(c)}>
                  <span class="v-mark" aria-hidden="true">{rank ? (on ? `${idx + 1}` : '') : on ? '✓' : ''}</span>
                  <span class="v-cand-txt">
                    {cl && <span class="v-cand-cls">{cl}</span>}
                    <span class="v-cand-name">{c.name}</span>
                    {c.description && <span class="v-cand-desc">{c.description}</span>}
                  </span>
                  {disabled && <span class="badge">본인 팀</span>}
                  {rank && on && <span class="v-rank-tag">{idx + 1}위</span>}
                </button>
              </li>
            );
          })}
        </ul>
        {err && <div class="notice danger" role="alert">{err}</div>}
        <div class="v-bar">
          {sel.length > 0 && <button class="btn lg" onClick={() => setSel([])}>선택 해제</button>}
          <button class="btn primary lg" style="flex:1" disabled={!!vErr || st !== 'open'} onClick={() => go('confirm')}>{vErr && sel.length ? vErr : '선택 완료'}</button>
        </div>
        {(rules.useClasses || rules.excludeOwnTeam) && <button class="btn ghost block" onClick={() => go('info')}>소속 다시 선택</button>}
        {others.length > 0 && <button class="btn ghost block" onClick={onBack}>← 투표 목록</button>}
      </div>
    );
  }

  // confirm / submitting
  const busy = phase === 'submitting';
  return (
    <div class="stack">
      {header}
      <div class="v-card stack">
        <h2 class="v-h2">최종 확인</h2>
        <p class="small muted">제출 후에는 변경하거나 다시 제출할 수 없습니다.</p>
        <ol class={`v-confirm${rank ? ' rank' : ''}`}>
          {sel.map((id, i) => { const c = cands.find((x) => x.id === id)!; return <li>{rank && <b class="v-rank-tag">{i + 1}위</b>}<span>{c.name}</span></li>; })}
        </ol>
        {(clsName || teamName) && <p class="small">소속: <b>{[clsName, teamName].filter(Boolean).join(' · ')}</b></p>}
      </div>
      {err && <div class="notice danger" role="alert">{err}</div>}
      <div class="v-bar">
        <button class="btn lg" disabled={busy} onClick={() => history.back()}>수정</button>
        <button class="btn primary lg" style="flex:1" disabled={busy || st !== 'open'} aria-busy={busy} onClick={doSubmit}>
          {busy ? <><span class="spinner" /> 제출 중…</> : '투표 제출'}
        </button>
      </div>
      {busy && <div class="v-overlay" role="status" aria-live="assertive"><div class="v-card v-center"><span class="spinner" /> 제출 중입니다. 화면을 닫지 마세요.</div></div>}
    </div>
  );
}

function closedText(st: string, r: Round) {
  if (st === 'scheduled') return `투표 시작 전입니다. 시작 예정: ${fmtDateTime(tsMs(r.startsAt))}`;
  if (st === 'paused') return '투표가 일시중지되었습니다. 잠시 후 다시 시도하세요.';
  if (st === 'draft') return '아직 시작되지 않은 투표입니다.';
  return '투표가 종료되었습니다. 참여해 주셔서 감사합니다.';
}

function Msg({ ico, title, text, action, back }: { ico: string; title: string; text: string; action?: preact.ComponentChildren; back?: () => void }) {
  return (
    <div class="stack">
      <div class="v-card v-msg" role="status"><div class="v-ico" aria-hidden="true">{ico}</div><h1>{title}</h1><p>{text}</p>{action}</div>
      {back && <button class="btn ghost block" onClick={back}>← 투표 목록</button>}
    </div>
  );
}

function Done({ title, already, others, onBack }: { title: string; already?: boolean; others: Ballot[]; onBack: () => void }) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  return (
    <div class="stack">
      <div class="v-card v-msg v-done" role="status">
        <div class="v-check" aria-hidden="true">✓</div>
        <h1 ref={ref} tabIndex={-1}>{already ? '이미 참여한 투표입니다' : '투표가 완료되었습니다'}</h1>
        <p><b>{title}</b><br />{already ? '이 브라우저에서 이미 제출되었습니다.' : '제출이 서버에 정상 저장되었습니다.'}<br />재제출은 할 수 없습니다. 결과는 행사에서 발표됩니다.</p>
      </div>
      {others.length > 0 && (
        <div class="v-card stack">
          <h2 class="v-h2">참여 가능한 다른 투표</h2>
          <button class="btn primary lg block" onClick={onBack}>다른 투표 참여하기 ({others.length})</button>
        </div>
      )}
    </div>
  );
}

render(<App />, document.getElementById('app')!);
