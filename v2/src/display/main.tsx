import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import type { User } from 'firebase/auth';
import '../styles/base.css';
import '../styles/admin.css';
import '../styles/display.css';
import { db } from '../lib/fb-full';
import { watchAuth, isRegisteredAdmin } from '../admin/auth';
import { Login } from '../admin/Login';
import type { Ballot, Project, Round, FinalResult, ClassItem, AwardWinner, ResultRow } from '../lib/types';
import { effectiveStatus, fmtRemain, pct, STATUS_LABEL, defaultBoard, defaultCeremony } from '../lib/domain';
import { qrDataUrl, nodeToPng } from '../lib/export';
import { safeColor, useNow, downloadBlob, safeFilename } from '../lib/ui';
import { unlockAudio, drumroll, fanfare, chime, confetti } from './fx';

const q = new URLSearchParams(location.search);
const MODE = q.get('mode') || 'board';
const tsMs = (t: any): number | null => (t && typeof t.toMillis === 'function' ? t.toMillis() : null);

function useLive<T>(path: string | null): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (!path) { setV(null); return; }
    return onSnapshot(doc(db, path), (s) => setV(s.exists() ? ({ id: s.id, ...s.data() } as T) : null), () => setV(null));
  }, [path]);
  return v;
}
function useCount(path: string | null): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!path) { setN(null); return; }
    return onSnapshot(collection(db, path), (s) => setN(s.size), () => setN(null));
  }, [path]);
  return n;
}

function voteUrl(params: Record<string, string>) {
  const u = new URL('vote.html', new URL('.', location.href));
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  return u.toString();
}

function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => watchAuth(async (u) => setUser(u && (await isRegisteredAdmin(u.uid)) ? u : null)), []);
  if (user === undefined) return <div class="center-screen"><span class="spinner" /></div>;
  if (!user) return <Login title="발표 화면 — 관리자 로그인" />;
  if (MODE === 'ceremony') return <Ceremony />;
  return q.get('p') && !q.get('b') ? <ProjectBoard pid={q.get('p')!} /> : <Board bid={q.get('b')!} />;
}

function useFullscreen() {
  const [fs, setFs] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    const k = (e: KeyboardEvent) => { if (e.key === 'f' || e.key === 'F') toggleFs(); };
    window.addEventListener('keydown', k);
    return () => { document.removeEventListener('fullscreenchange', f); window.removeEventListener('keydown', k); };
  }, []);
  return fs;
}
function toggleFs() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else (document.documentElement.requestFullscreen || (document.documentElement as any).webkitRequestFullscreen)?.call(document.documentElement);
}

function Stage({ cls, children, style }: { cls: string; children: preact.ComponentChildren; style?: Record<string, string> }) {
  const fs = useFullscreen();
  const [hideUi, setHideUi] = useState(false);
  useEffect(() => {
    let t: any;
    const show = () => { setHideUi(false); clearTimeout(t); t = setTimeout(() => setHideUi(true), 2500); };
    show(); window.addEventListener('mousemove', show);
    return () => { window.removeEventListener('mousemove', show); clearTimeout(t); };
  }, []);
  return (
    <div class={`viewport ${cls}`} style={style}>
      <div class="stage">{children}</div>
      <button class={`fs-btn${hideUi ? ' hide' : ''}`} onClick={(e) => { e.stopPropagation(); toggleFs(); }} aria-label={fs ? '전체 화면 종료' : '전체 화면'}>{fs ? '⤡' : '⤢'} {fs ? '종료' : '전체 화면 (F)'}</button>
    </div>
  );
}

/* ───────── QR 현황판 (득표 순위 비공개) ───────── */
function Board({ bid }: { bid: string }) {
  const b = useLive<Ballot>(bid ? `ballots/${bid}` : null);
  const p = useLive<Project>(b ? `projects/${b.projectId}` : null);
  const round = useLive<Round>(b?.currentRoundId ? `ballots/${b.id}/rounds/${b.currentRoundId}` : null);
  const count = useCount(b?.currentRoundId ? `ballots/${b.id}/rounds/${b.currentRoundId}/submissions` : null);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [qr, setQr] = useState('');
  const now = useNow(1000);
  useEffect(() => { if (bid) qrDataUrl(voteUrl({ b: bid }), 800).then(setQr); }, [bid]);
  useEffect(() => {
    if (!p?.useClasses) return;
    return onSnapshot(collection(db, `projects/${p.id}/classes`), (s) => setClasses(s.docs.map((d) => ({ id: d.id, ...d.data() }) as ClassItem)));
  }, [p?.id, p?.useClasses]);
  if (b === undefined) return <div class="center-screen"><span class="spinner" /></div>;
  if (!b) return <div class="center-screen">투표를 찾을 수 없습니다.</div>;
  const cfg = { ...defaultBoard(), ...(b.board || {}) };
  const st = round ? effectiveStatus(round.status, tsMs(round.startsAt), tsMs(round.endsAt), now) : 'draft';
  let expected: number | null = b.expectedParticipants || null;
  if (!expected && p?.useClasses && classes.some((c) => c.expectedParticipants)) {
    const ids = round?.rules.eligibleClassIds?.length ? round.rules.eligibleClassIds : classes.map((c) => c.id);
    expected = classes.filter((c) => ids.includes(c.id)).reduce((s, c) => s + (c.expectedParticipants || 0), 0) || null;
  }
  if (!expected) expected = p?.expectedParticipants || null;
  const endsAt = round ? tsMs(round.endsAt) : null;
  const startsAt = round ? tsMs(round.startsAt) : null;
  const acc = safeColor(p?.accentColor, '#3b5bdb');
  const rate = expected && count != null ? Math.min(1, count / expected) : null;
  return (
    <Stage cls="board" style={{ '--acc': acc }}>
      <div class="board-grid">
        {cfg.showQr && <div class="board-qr"><div class="qr-frame">{qr && <img src={qr} alt="투표 참여 QR 코드" />}</div>
          <div class="board-url">{voteUrl({ b: b.id }).replace(/^https?:\/\//, '')}</div></div>}
        <div class="board-info">
          {cfg.showEventName && <div class="board-event">{p?.eventName || p?.title}</div>}
          {cfg.showBallotTitle && <h1 class="board-title">{b.title}</h1>}
          {cfg.showGuide && cfg.guideText && <p class="board-guide">{cfg.guideText}</p>}
          {cfg.showStatus && <div class={`board-status s-${st}`}>{st === 'open' ? '● 투표 진행 중' : STATUS_LABEL[st]}{round ? ` · ${round.roundNumber}회차` : ''}</div>}
          <div class="board-stats">
            {cfg.showCount && <div class="bs"><div class="bs-k">참여 인원</div><div class="bs-v">{count ?? '–'}<small>명</small></div></div>}
            {cfg.showExpected && expected && <div class="bs"><div class="bs-k">예상 인원</div><div class="bs-v">{expected}<small>명</small></div></div>}
            {cfg.showRate && rate != null && <div class="bs"><div class="bs-k">참여율</div><div class="bs-v">{pct(rate, 0)}</div></div>}
            {cfg.showTime && (st === 'open' && endsAt ? <div class="bs"><div class="bs-k">남은 시간</div><div class="bs-v">{fmtRemain(endsAt - now)}</div></div>
              : st === 'scheduled' && startsAt ? <div class="bs"><div class="bs-k">시작까지</div><div class="bs-v">{fmtRemain(startsAt - now)}</div></div> : null)}
          </div>
          {cfg.showRate && rate != null && <div class="board-bar" role="progressbar" aria-valuenow={Math.round(rate * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${rate * 100}%` }} /></div>}
        </div>
      </div>
    </Stage>
  );
}

function ProjectBoard({ pid }: { pid: string }) {
  const p = useLive<Project>(`projects/${pid}`);
  const [ballots, setBallots] = useState<Ballot[]>([]);
  const [qr, setQr] = useState('');
  const now = useNow(1000);
  useEffect(() => { qrDataUrl(voteUrl({ p: pid }), 800).then(setQr); }, [pid]);
  useEffect(() => onSnapshot(query(collection(db, 'ballots'), where('projectId', '==', pid)), (s) => setBallots(s.docs.map((d) => ({ id: d.id, ...d.data() }) as Ballot))), [pid]);
  const open = ballots.filter((b) => b.currentRoundId && ['open', 'scheduled', 'paused'].includes(effectiveStatus(b.currentStatus, b.currentStartsAt, b.currentEndsAt, now)));
  return (
    <Stage cls="board" style={{ '--acc': safeColor(p?.accentColor, '#3b5bdb') }}>
      <div class="board-grid">
        <div class="board-qr"><div class="qr-frame">{qr && <img src={qr} alt="투표 참여 QR 코드" />}</div><div class="board-url">{voteUrl({ p: pid }).replace(/^https?:\/\//, '')}</div></div>
        <div class="board-info">
          <div class="board-event">{p?.eventName || ''}</div>
          <h1 class="board-title">{p?.title}</h1>
          <p class="board-guide">휴대폰 카메라로 QR 코드를 스캔해 투표에 참여하세요.</p>
          <div class="pb-list">
            {open.length === 0 && <div class="board-guide">진행 중인 투표가 없습니다.</div>}
            {open.map((b) => <ProjectBoardRow b={b} now={now} />)}
          </div>
        </div>
      </div>
    </Stage>
  );
}
function ProjectBoardRow({ b, now }: { b: Ballot; now: number }) {
  const n = useCount(`ballots/${b.id}/rounds/${b.currentRoundId}/submissions`);
  const st = effectiveStatus(b.currentStatus, b.currentStartsAt, b.currentEndsAt, now);
  return <div class="pb-row"><span class={`board-status s-${st}`}>{STATUS_LABEL[st]}</span><b>{b.title}</b><span class="pb-n">{n ?? '–'}명 참여</span>{st === 'open' && b.currentEndsAt ? <span class="pb-t">{fmtRemain(b.currentEndsAt - now)}</span> : null}</div>;
}

/* ───────── 시상식 ───────── */
type Step = { kind: 'title' } | { kind: 'award'; w: AwardWinner; revealed: boolean } | { kind: 'all-at-once' } | { kind: 'final' } | { kind: 'table' };

function Ceremony() {
  const bid = q.get('b')!, rid = q.get('r')!;
  const b = useLive<Ballot>(`ballots/${bid}`);
  const final = useLive<FinalResult>(`ballots/${bid}/rounds/${rid}/results/final`);
  const p = useLive<Project>(b ? `projects/${b.projectId}` : null);
  const [i, setI] = useState(0);
  const [started, setStarted] = useState(false);
  const [black, setBlack] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const cfg = { ...defaultCeremony(), ...(b?.ceremony || {}) };
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const anim = cfg.animation && !reduce;

  const winners = useMemo(() => {
    const ws = [...(final?.winners || [])].sort((a, z) => a.rank - z.rank);
    return cfg.revealOrder === 'ascending' ? [...ws].reverse() : ws;
  }, [final?.winners, cfg.revealOrder]);
  const steps: Step[] = useMemo(() => {
    const s: Step[] = [{ kind: 'title' }];
    if (cfg.revealMode === 'simultaneous') s.push({ kind: 'all-at-once' });
    else for (const w of winners) {
      if (cfg.revealMode === 'nameFirst') s.push({ kind: 'award', w, revealed: false });
      s.push({ kind: 'award', w, revealed: true });
    }
    s.push({ kind: 'final' });
    if (cfg.showAllResults) s.push({ kind: 'table' });
    return s;
  }, [winners, cfg.revealMode, cfg.showAllResults]);
  const step = steps[Math.min(i, steps.length - 1)];

  const palette = cfg.theme === 'A' ? ['#d4af37', '#f5d76e', '#b8860b', '#fff1b8', '#8c6d1f'] : cfg.theme === 'B' ? ['#ff6b6b', '#ffd43b', '#69db7c', '#4dabf7', '#da77f2', '#ffa94d'] : ['#2f5bea', '#91a7ff', '#adb5bd', '#ced4da'];

  // 단계 진입 효과
  useEffect(() => {
    if (!started) return;
    if (step.kind === 'award' && !step.revealed) { if (cfg.sound) drumroll(); }
    else if (step.kind === 'award' || step.kind === 'all-at-once') {
      if (cfg.sound) fanfare();
      if (anim && canvas.current) confetti(canvas.current, palette, step.kind === 'award' && step.w.rank === 1 ? 260 : 160);
    } else if (step.kind === 'final') {
      if (cfg.sound) chime();
      if (anim && canvas.current) confetti(canvas.current, palette, 120);
    }
  }, [i, started]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].includes(e.key)) { e.preventDefault(); next(); }
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) { e.preventDefault(); setI((x) => Math.max(0, x - 1)); }
      else if (e.key === 'b' || e.key === 'B' || e.key === '.') setBlack((v) => !v); // 프레젠터 블랙 화면 버튼
      else if (e.key === 'Home') setI(0);
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  });
  const startedRef = useRef(false);
  const next = () => {
    // 첫 조작: 오디오 활성화 (브라우저 자동재생 정책). ref 사용으로 빠른 연속 입력에도 안전
    if (!startedRef.current) { startedRef.current = true; unlockAudio(); setStarted(true); return; }
    setI((x) => Math.min(steps.length - 1, x + 1));
  };

  if (b === undefined || final === undefined) return <div class="center-screen"><span class="spinner" /></div>;
  if (!b || !final) return <div class="center-screen">확정된 결과가 없습니다. 관리자 화면에서 결과를 확정하세요.</div>;
  const row = (id: string) => final.rows.find((r) => r.candidateId === id);
  const label = (r?: ResultRow) => (r ? (r.className ? `${r.className} ${r.name}` : r.name) : '');
  const meta = (r?: ResultRow) => r && [cfg.showScore ? `${r.score}점` : '', cfg.showVotes ? `${r.votes}표` : '', cfg.showPercent ? pct(r.rate) : ''].filter(Boolean).join(' · ');
  const acc = safeColor(cfg.accentColor, '#d4af37');
  const savePng = async () => { if (stageRef.current) downloadBlob(await nodeToPng(stageRef.current), safeFilename(`${b.title}_시상식`) + '.png'); };

  return (
    <div class={`viewport ceremony theme-${cfg.theme}${anim ? ' anim' : ''}`} style={{ '--acc': acc }} onClick={next}>
      <div class="stage" ref={stageRef}>
        {cfg.theme === 'A' && <div class="drapes" aria-hidden="true"><i class="l" /><i class="r" /><i class="valance" /></div>}
        {cfg.theme === 'B' && <div class="bokeh" aria-hidden="true" />}
        <div class="cer-head">
          {cfg.eventName && <div class="cer-event">{cfg.eventName}</div>}
          {step.kind !== 'title' && <div class="cer-mini">{cfg.title}</div>}
        </div>
        <div class="cer-body" key={i}>
          {step.kind === 'title' && (
            <div class="cer-title-screen">
              {cfg.theme === 'A' && <Crown />}
              <h1 class="cer-title gold">{cfg.title}</h1>
              {cfg.subtitle && <div class="cer-subtitle">{cfg.subtitle}</div>}
              <div class="cer-ballot">{b.title}</div>
              {!started && <div class="cer-start">클릭하거나 → 키를 눌러 시작 {cfg.sound ? '(효과음 활성화)' : ''}</div>}
            </div>
          )}
          {step.kind === 'award' && (
            <div class="cer-award">
              {cfg.theme === 'A' ? <Trophy /> : <div class="cer-medal" aria-hidden="true">{step.w.rank === 1 ? '🏆' : step.w.rank === 2 ? '🥈' : step.w.rank === 3 ? '🥉' : '🎖️'}</div>}
              <div class="cer-award-name gold">{step.w.awardName}</div>
              {!step.revealed
                ? <div class="cer-hidden"><span>?</span><div class="cer-wait">두구두구…</div></div>
                : <div class="cer-winners">{step.w.candidateIds.map((id) => { const r = row(id); return (
                  <div class="cer-winner reveal"><div class="cer-wname">{label(r)}</div>{r?.description && <div class="cer-wdesc">{r.description}</div>}{meta(r) && <div class="cer-wmeta">{meta(r)}</div>}</div>); })}
                  {step.w.candidateIds.length > 1 && <div class="cer-joint">공동 수상</div>}
                  <div class="cer-congrats">{cfg.congratsText}</div></div>}
            </div>
          )}
          {step.kind === 'all-at-once' && <FinalView final={final} cfg={cfg} winners={[...(final.winners || [])].sort((a, z) => a.rank - z.rank)} row={row} meta={meta} reveal />}
          {step.kind === 'final' && <FinalView final={final} cfg={cfg} winners={[...(final.winners || [])].sort((a, z) => a.rank - z.rank)} row={row} meta={meta} reveal />}
          {step.kind === 'table' && (
            <div class="cer-table-wrap">
              <div class="cer-award-name gold" style="font-size:3.2cqw">전체 결과</div>
              <table class="cer-table"><thead><tr><th>순위</th><th>후보</th>{cfg.showVotes && <th>득표</th>}{cfg.showPercent && <th>득표율</th>}{cfg.showScore && <th>점수</th>}<th>수상</th></tr></thead>
                <tbody>{final.rows.slice(0, 12).map((r) => <tr><td>{r.finalRank}</td><td>{label(r)}</td>{cfg.showVotes && <td>{r.votes}</td>}{cfg.showPercent && <td>{pct(r.rate)}</td>}{cfg.showScore && <td>{r.score}</td>}<td>{r.awardName || ''}</td></tr>)}</tbody></table>
              <div class="cer-note">득표율 = 득표 수 ÷ 참여 인원({final.participants}명)</div>
            </div>
          )}
        </div>
        <div class="cer-foot" aria-hidden="true">{i + 1} / {steps.length}</div>
      </div>
      <canvas ref={canvas} class="confetti" aria-hidden="true" />
      {black && <div class="blackout" />}
      <div class="cer-ctrl" onClick={(e) => e.stopPropagation()}>
        <button onClick={() => setI((x) => Math.max(0, x - 1))} aria-label="이전">◀</button>
        <button onClick={next} aria-label="다음">▶</button>
        <button onClick={toggleFs} aria-label="전체 화면">⤢</button>
        <button onClick={savePng} aria-label="현재 화면 PNG 저장">PNG</button>
      </div>
      <div class="sr-only" aria-live="polite">{step.kind === 'award' && step.revealed ? `${step.w.awardName}: ${step.w.candidateIds.map((id) => label(row(id))).join(', ')}` : ''}</div>
    </div>
  );
}

function FinalView({ final, cfg, winners, row, meta, reveal }: { final: FinalResult; cfg: ReturnType<typeof defaultCeremony>; winners: AwardWinner[]; row: (id: string) => ResultRow | undefined; meta: (r?: ResultRow) => string | undefined; reveal: boolean }) {
  const top = (r: number) => winners.find((w) => w.rank === r);
  const extra = winners.filter((w) => w.rank > 3);
  const names = (w?: AwardWinner) => (w ? w.candidateIds.map((id) => { const r = row(id); return r ? (r.className ? `${r.className} ${r.name}` : r.name) : ''; }).filter(Boolean) : []);
  if (cfg.finalLayout === 'cards' || winners.length === 0) {
    return (
      <div class="cer-cards">
        {winners.length === 0 && <div class="cer-subtitle">수상자가 없습니다.</div>}
        {winners.map((w) => (
          <div class={`cer-card r${w.rank}`}>
            <div class="cer-card-award">{w.awardName}</div>
            {names(w).map((n, k) => <div class="cer-card-name">{reveal ? n : '?'}{reveal && meta(row(w.candidateIds[k])) && <div class="cer-wmeta">{meta(row(w.candidateIds[k]))}</div>}</div>)}
          </div>
        ))}
      </div>
    );
  }
  // 2-1-3 평면 직사각형 시상대 (3D 금지)
  const slot = (rank: number, cls: string) => {
    const w = top(rank);
    return (
      <div class={`pod ${cls}`}>
        <div class="pod-names">{w ? names(w).map((n) => <div class="pod-name">{reveal ? n : '?'}</div>) : <div class="pod-name dim">-</div>}</div>
        <div class="pod-block"><div class="pod-rank">{rank}</div><div class="pod-award">{w?.awardName || ''}</div></div>
      </div>
    );
  };
  return (
    <div class="cer-final">
      {cfg.theme === 'A' && <Laurel />}
      <div class="podium">{slot(2, 'silver')}{slot(1, 'gold')}{slot(3, 'bronze')}</div>
      {extra.length > 0 && <div class="cer-extra">{extra.map((w) => <span><b>{w.awardName}</b> {names(w).join(', ')}</span>)}</div>}
      <div class="cer-congrats">{cfg.congratsText}</div>
    </div>
  );
}

const Crown = () => (
  <svg class="crown" viewBox="0 0 120 80" aria-hidden="true"><defs><linearGradient id="gg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff1b8" /><stop offset=".5" stop-color="#d4af37" /><stop offset="1" stop-color="#8c6d1f" /></linearGradient></defs>
    <path d="M10 70 L18 22 L42 48 L60 10 L78 48 L102 22 L110 70 Z" fill="url(#gg)" stroke="#6b5214" stroke-width="2" /><rect x="10" y="66" width="100" height="10" rx="3" fill="url(#gg)" />
    <circle cx="18" cy="20" r="5" fill="#fff1b8" /><circle cx="60" cy="8" r="6" fill="#fff1b8" /><circle cx="102" cy="20" r="5" fill="#fff1b8" /></svg>
);
const Trophy = () => (
  <svg class="trophy" viewBox="0 0 100 110" aria-hidden="true"><defs><linearGradient id="tg" x1="0" x2="1"><stop offset="0" stop-color="#8c6d1f" /><stop offset=".45" stop-color="#f5d76e" /><stop offset="1" stop-color="#9c7a1e" /></linearGradient></defs>
    <path d="M25 8 H75 V35 C75 55 62 66 50 66 C38 66 25 55 25 35 Z" fill="url(#tg)" /><path d="M25 14 H10 C10 34 18 42 28 44 M75 14 H90 C90 34 82 42 72 44" fill="none" stroke="url(#tg)" stroke-width="6" />
    <rect x="44" y="64" width="12" height="18" fill="url(#tg)" /><rect x="30" y="82" width="40" height="8" rx="2" fill="url(#tg)" /><rect x="24" y="90" width="52" height="12" rx="3" fill="url(#tg)" /></svg>
);
const Laurel = () => {
  // 좌우 월계수 가지: 원호를 따라 잎 배치
  const branch = (side: 1 | -1) => Array.from({ length: 9 }).map((_, k) => {
    const a = (Math.PI / 180) * (200 + k * 16);
    const cx = 150 + side * Math.cos(a) * -110, cy = 120 + Math.sin(a) * 100;
    const rot = side * (k * 16 + 20);
    return <g transform={`translate(${cx} ${cy}) rotate(${rot})`}>
      <ellipse cx={-7 * side} cy="0" rx="9" ry="3.6" fill="#d4af37" transform={`rotate(${side * -35})`} />
      <ellipse cx={7 * side} cy="0" rx="9" ry="3.6" fill="#b8932c" transform={`rotate(${side * 35})`} />
    </g>;
  });
  return <svg class="laurel" viewBox="0 0 300 130" aria-hidden="true">{branch(1)}{branch(-1)}</svg>;
};

render(<App />, document.getElementById('app')!);
