import { useEffect, useState } from 'preact/hooks';
import { collection, getCountFromServer } from 'firebase/firestore';
import { db } from '../../lib/fb-full';
import type { Ballot, ClassItem, Project, Round, Team } from '../../lib/types';
import { startRound, setRoundStatus, prepareNewRound, updateRoundTimes, useSubmissions, tsMs } from '../data';
import { effectiveStatus, fmtDateTime, fmtRemain, STATUS_LABEL, ConfigError, pct } from '../../lib/domain';
import { Modal, Field, toast, confirmDialog, useNow } from '../../lib/ui';
import { requireReauth } from '../auth';
import { appUrl, navigate } from '../router';
import { QrPanel } from './Projects';
import { StatusBadge } from './Dashboard';

export function expectedFor(b: Ballot, p: Project, classes: ClassItem[], round?: Round | null): number | null {
  if (b.expectedParticipants) return b.expectedParticipants;
  if (p.useClasses && classes.some((c) => c.expectedParticipants)) {
    const ids = round?.rules?.eligibleClassIds?.length ? round.rules.eligibleClassIds : classes.map((c) => c.id);
    const s = classes.filter((c) => ids.includes(c.id)).reduce((a, c) => a + (c.expectedParticipants || 0), 0);
    if (s) return s;
  }
  return p.expectedParticipants || null;
}

export function Operate({ b, p, classes, teams, rounds }: { b: Ballot; p: Project; classes: ClassItem[]; teams: Team[]; rounds: Round[] }) {
  const now = useNow(1000);
  const round = rounds.find((r) => r.id === b.currentRoundId) || null;
  const subs = useSubmissions(b.id, round?.id || null);
  const [modal, setModal] = useState<null | 'start' | 'schedule' | 'times' | 'reopen'>(null);
  const [busy, setBusy] = useState(false);
  const st = round ? effectiveStatus(round.status, tsMs(round.startsAt), tsMs(round.endsAt), now) : 'draft';

  // 종료 시각 경과 시 저장 상태를 '종료'로 동기화 (서버는 이미 시간 기준으로 제출 차단 중)
  useEffect(() => {
    if (round && st === 'closed' && (round.status === 'open' || round.status === 'scheduled')) {
      setRoundStatus(b, round, 'closed').catch(() => undefined);
    }
  }, [st, round?.status]);

  const act = async (f: () => Promise<unknown>, msg: string) => {
    if (busy) return; setBusy(true);
    try { await f(); toast(msg, 'success'); }
    catch (e: any) {
      if (e instanceof ConfigError) toast(e.message, 'error');
      else if (e?.code === 'permission-denied') toast('권한이 없거나 재인증이 필요합니다.', 'error');
      else toast('실패: ' + (e?.code || e?.message), 'error');
    } finally { setBusy(false); }
  };
  const expected = expectedFor(b, p, classes, round);
  const count = subs.data.length;
  const voteUrl = appUrl('vote.html', { b: b.id });
  const boardUrl = appUrl('display.html', { mode: 'board', b: b.id });
  const flow: string[] = ['draft', 'scheduled', 'open', 'paused', 'closed', 'finalized'];

  const close = async () => {
    if (!round) return;
    if (!(await confirmDialog({ title: '투표 종료', message: `"${b.title}" ${round.roundNumber}회차를 종료합니다. 종료 후에는 제출이 차단됩니다.`, ok: '종료', danger: true }))) return;
    act(() => setRoundStatus(b, round, 'closed'), '투표가 종료되었습니다.');
  };
  const newRound = async () => {
    if (!(await confirmDialog({ title: '새 회차 준비', message: <div class="stack"><div>기존 회차의 기록과 결과는 그대로 보존됩니다. QR/URL은 동일하게 유지되며, 다음 시작 시 {b.currentRoundNumber + 1}회차가 생성됩니다.</div><div class="notice">새 회차 시작 전에 설정·후보를 수정할 수 있습니다.</div></div>, ok: '새 회차 준비' }))) return;
    act(() => prepareNewRound(b, null, '재투표'), '새 회차를 준비했습니다. 설정 확인 후 시작하세요.');
  };

  return (
    <div class="stack">
      <section class="card">
        <div class="card-head"><h3>현재 회차 {round ? `· ${round.roundNumber}회차` : ''}</h3><StatusBadge s={st} /></div>
        <div class="card-pad stack">
          <div class="status-flow" aria-label="상태 흐름">{flow.map((s) => <span class={`step${s === st ? ' on' : ''}`}>{STATUS_LABEL[s as keyof typeof STATUS_LABEL]}</span>)}</div>
          {round && (
            <div class="stats" style="margin:0">
              <div class="card stat"><div class="k">참여 인원</div><div class="v">{subs.loading ? '…' : count}</div></div>
              <div class="card stat"><div class="k">예상 인원</div><div class="v">{expected ?? '-'}</div></div>
              <div class="card stat"><div class="k">참여율</div><div class="v">{expected ? pct(count / expected, 0) : '-'}</div></div>
              <div class="card stat"><div class="k">{st === 'scheduled' ? '시작까지' : '남은 시간'}</div><div class="v" style="font-size:22px">
                {st === 'scheduled' && tsMs(round.startsAt) ? fmtRemain(tsMs(round.startsAt)! - now) : st === 'open' && tsMs(round.endsAt) ? fmtRemain(tsMs(round.endsAt)! - now) : '-'}</div></div>
            </div>
          )}
          {round && <div class="muted small">시작 {fmtDateTime(tsMs(round.startsAt) ?? tsMs(round.createdAt))} · 종료 {fmtDateTime(tsMs(round.endsAt))} · 후보 {round.rules.candidateIds.length}명 · 선택 {round.rules.minSel === round.rules.maxSel ? round.rules.minSel : `${round.rules.minSel}~${round.rules.maxSel}`}개</div>}
          {!round && b.currentRoundNumber > 0 && <div class="notice info">새 회차({b.currentRoundNumber + 1}회차) 준비 상태입니다. 이전 회차 기록은 아래 회차 이력에서 확인할 수 있습니다.</div>}
          <div class="btn-row">
            {!round && <>
              <button class="btn primary lg" disabled={busy} onClick={() => setModal('start')}>▶ 지금 시작</button>
              <button class="btn lg" disabled={busy} onClick={() => setModal('schedule')}>⏱ 예약 시작</button>
              <a class="btn" href={`#/ballots/${b.id}/settings`}>설정 확인</a>
            </>}
            {round && st === 'scheduled' && <>
              <button class="btn primary" disabled={busy} onClick={() => act(() => setRoundStatus(b, round, 'open', { endsAt: tsMs(round.endsAt) }), '투표를 시작했습니다.')}>▶ 지금 시작</button>
              <button class="btn" onClick={() => setModal('times')}>예약 시간 변경</button>
              <button class="btn" disabled={busy} onClick={() => act(() => setRoundStatus(b, round, 'paused'), '일시중지했습니다.')}>일시중지</button>
            </>}
            {round && st === 'open' && <>
              <button class="btn" disabled={busy} onClick={() => act(() => setRoundStatus(b, round, 'paused'), '일시중지했습니다.')}>⏸ 일시중지</button>
              <button class="btn danger" disabled={busy} onClick={close}>■ 종료</button>
              <button class="btn" onClick={() => setModal('times')}>종료 시각 변경</button>
            </>}
            {round && st === 'paused' && <>
              <button class="btn primary" disabled={busy} onClick={() => act(() => setRoundStatus(b, round, round.startsAt && tsMs(round.startsAt)! > now ? 'scheduled' : 'open'), '재개했습니다.')}>▶ 재개</button>
              <button class="btn danger" disabled={busy} onClick={close}>■ 종료</button>
            </>}
            {round && st === 'closed' && <>
              <button class="btn primary" onClick={() => navigate(`/ballots/${b.id}/results`)}>결과 검토·확정</button>
              <button class="btn" disabled={busy} onClick={() => setModal('reopen')}>종료 후 재개</button>
              <button class="btn" disabled={busy} onClick={newRound}>새 회차(재투표)</button>
            </>}
            {round && st === 'finalized' && <>
              <button class="btn primary" onClick={() => navigate(`/ballots/${b.id}/ceremony`)}>시상식</button>
              <button class="btn" onClick={() => navigate(`/ballots/${b.id}/results`)}>확정 결과</button>
              <button class="btn" disabled={busy} onClick={newRound}>새 회차(재투표)</button>
            </>}
          </div>
        </div>
      </section>

      <section class="card card-pad stack">
        <h3>개별 투표 QR</h3>
        <QrPanel url={voteUrl} caption={b.title} filename={b.title} />
        <div class="btn-row">
          <a class="btn primary" href={boardUrl} target="_blank" rel="noopener">QR 현황판(16:9 전체 화면) 열기</a>
          <a class="btn" href={appUrl('vote.html', { p: p.id })} target="_blank" rel="noopener">프로젝트 공통 참여 화면</a>
        </div>
      </section>

      <RoundHistory b={b} rounds={rounds} />

      {(modal === 'start' || modal === 'schedule') && (
        <StartModal b={b} scheduled={modal === 'schedule'} onClose={() => setModal(null)}
          onStart={(s, e) => act(async () => { await startRound(b, p, classes, teams, { startsAt: s, endsAt: e }); setModal(null); }, modal === 'schedule' ? '예약되었습니다.' : '투표를 시작했습니다.')} />
      )}
      {modal === 'times' && round && (
        <TimesModal round={round} onClose={() => setModal(null)} onSave={(s, e) => act(async () => { await updateRoundTimes(b, round, s, e); setModal(null); }, '시간이 변경되었습니다.')} />
      )}
      {modal === 'reopen' && round && (
        <ReopenModal onClose={() => setModal(null)} onOk={async (endsAt) => {
          if (!(await requireReauth('종료된 투표 재개'))) return;
          await act(async () => { await setRoundStatus(b, round, 'open', { endsAt }); setModal(null); }, '투표를 재개했습니다.');
        }} />
      )}
    </div>
  );
}

const dtLocal = (ms: number | null) => (ms ? new Date(ms - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
const fromLocal = (s: string) => (s ? new Date(s).getTime() : null);

function StartModal({ b, scheduled, onClose, onStart }: { b: Ballot; scheduled: boolean; onClose: () => void; onStart: (s: number | null, e: number | null) => void }) {
  const [s, setS] = useState<number | null>(scheduled ? (b.scheduleStartsAt && b.scheduleStartsAt > Date.now() ? b.scheduleStartsAt : Date.now() + 10 * 60_000) : null);
  const [e, setE] = useState<number | null>(b.scheduleEndsAt && b.scheduleEndsAt > Date.now() ? b.scheduleEndsAt : null);
  const [mins, setMins] = useState('');
  const err = scheduled && (!s || s <= Date.now()) ? '시작 일시는 현재 이후여야 합니다.' : e && e <= (s || Date.now()) ? '종료 일시는 시작 이후여야 합니다.' : null;
  return (
    <Modal title={scheduled ? '예약 시작' : '지금 시작'} onClose={onClose} footer={<><button class="btn" onClick={onClose}>취소</button><button class="btn primary" disabled={!!err} onClick={() => onStart(s, e)}>{scheduled ? '예약' : '시작'}</button></>}>
      <div class="stack">
        <div class="notice warn">시작(예약) 시점의 후보·방식·선택 수·범위가 <b>회차 규칙으로 잠깁니다</b>.</div>
        {scheduled && <Field label="시작 일시"><input class="input" type="datetime-local" value={dtLocal(s)} onInput={(x) => setS(fromLocal((x.target as HTMLInputElement).value))} /></Field>}
        <Field label="종료 일시 (선택)" hint="비우면 수동 종료"><input class="input" type="datetime-local" value={dtLocal(e)} onInput={(x) => setE(fromLocal((x.target as HTMLInputElement).value))} /></Field>
        {!scheduled && <div class="row"><span class="small muted">빠른 설정:</span>{[5, 10, 15, 30].map((m) => <button class="btn sm" onClick={() => { setE(Date.now() + m * 60_000); setMins(String(m)); }}>{m}분</button>)}{mins && <span class="small muted">{mins}분 후 종료</span>}</div>}
        {err && <div class="notice danger">{err}</div>}
      </div>
    </Modal>
  );
}

function TimesModal({ round, onClose, onSave }: { round: Round; onClose: () => void; onSave: (s: number | null, e: number | null) => void }) {
  const [s, setS] = useState<number | null>(tsMs(round.startsAt));
  const [e, setE] = useState<number | null>(tsMs(round.endsAt));
  const err = e && s && e <= s ? '종료 일시는 시작 이후여야 합니다.' : null;
  return (
    <Modal title="시간 변경" onClose={onClose} footer={<><button class="btn" onClick={onClose}>취소</button><button class="btn primary" disabled={!!err} onClick={() => onSave(s, e)}>저장</button></>}>
      <div class="stack">
        {round.status === 'scheduled' && <Field label="시작 일시"><input class="input" type="datetime-local" value={dtLocal(s)} onInput={(x) => setS(fromLocal((x.target as HTMLInputElement).value))} /></Field>}
        <Field label="종료 일시" hint="비우면 수동 종료"><input class="input" type="datetime-local" value={dtLocal(e)} onInput={(x) => setE(fromLocal((x.target as HTMLInputElement).value))} /></Field>
        {err && <div class="notice danger">{err}</div>}
      </div>
    </Modal>
  );
}

function ReopenModal({ onClose, onOk }: { onClose: () => void; onOk: (e: number | null) => void }) {
  const [e, setE] = useState<number | null>(null);
  return (
    <Modal title="종료된 투표 재개" onClose={onClose} footer={<><button class="btn" onClick={onClose}>취소</button><button class="btn danger" onClick={() => onOk(e)}>재인증 후 재개</button></>}>
      <div class="stack">
        <div class="notice warn">종료된 회차를 다시 엽니다. 이미 제출한 참여자는 다시 제출할 수 없으며, 새 제출이 같은 회차에 추가됩니다. 재개 내역은 이력에 기록됩니다.</div>
        <Field label="새 종료 일시 (선택)"><input class="input" type="datetime-local" value={dtLocal(e)} onInput={(x) => setE(fromLocal((x.target as HTMLInputElement).value))} /></Field>
      </div>
    </Modal>
  );
}

function RoundHistory({ b, rounds }: { b: Ballot; rounds: Round[] }) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const sorted = [...rounds].sort((a, c) => c.roundNumber - a.roundNumber);
  useEffect(() => {
    sorted.forEach((r) => {
      getCountFromServer(collection(db, `ballots/${b.id}/rounds/${r.id}/submissions`)).then((s) => setCounts((c) => ({ ...c, [r.id]: s.data().count }))).catch(() => undefined);
    });
  }, [rounds.length, b.currentStatus]);
  return (
    <section class="card">
      <div class="card-head"><h3>회차 이력</h3><span class="muted small">모든 회차 기록이 보존됩니다</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>회차</th><th>상태</th><th>시작</th><th>종료</th><th class="num">후보</th><th class="num">참여</th><th>비고</th><th /></tr></thead>
        <tbody>
          {sorted.length === 0 && <tr><td colSpan={8} class="empty">아직 시작한 회차가 없습니다.</td></tr>}
          {sorted.map((r) => (
            <tr>
              <td><b>{r.roundNumber}회차</b>{r.id === b.currentRoundId && <span class="badge" style="margin-left:6px">현재</span>}</td>
              <td><StatusBadge s={effectiveStatus(r.status, tsMs(r.startsAt), tsMs(r.endsAt))} /></td>
              <td class="small">{fmtDateTime(tsMs(r.startsAt) ?? tsMs(r.createdAt))}</td>
              <td class="small">{fmtDateTime(tsMs(r.endsAt) ?? tsMs(r.closedAt))}</td>
              <td class="num">{r.rules.candidateIds.length}</td>
              <td class="num">{counts[r.id] ?? '…'}</td>
              <td class="small">{r.parentRoundId && r.rules.candidateIds.length < (b.candidates.length || 0) ? '동점 재투표' : ''}</td>
              <td><a class="btn sm" href={`#/ballots/${b.id}/results?r=${r.id}`}>결과</a></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}
