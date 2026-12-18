import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { Ballot, ClassItem, FinalResult, Project, ResultRow, Round, Team, TieDecision, TieMethod } from '../../lib/types';
import { useSubmissions, useFinal, saveFinal, prepareNewRound, tsMs, setRoundStatus } from '../data';
import {
  tally, findTieGroups, applyTieDecisions, assignAwards, lotteryOrder, effectiveStatus, pct, fmtDateTime, MODE_LABEL, defaultCeremony,
} from '../../lib/domain';
import { toast, confirmDialog, downloadBlob, safeFilename, Seg } from '../../lib/ui';
import { requireReauth } from '../auth';
import { useRoute, navigate } from '../router';
import { buildXlsx, nodeToPng, type Cell } from '../../lib/export';
import { StatusBadge } from './Dashboard';
import { expectedFor } from './Operate';

const TIE_LABEL: Record<TieMethod, string> = { joint: '공동 수상', admin: '관리자 결정', lottery: '추첨', revote: '동점 후보 재투표' };

export function Results({ b, p, classes, teams, rounds }: { b: Ballot; p: Project; classes: ClassItem[]; teams: Team[]; rounds: Round[] }) {
  const route = useRoute();
  const sorted = [...rounds].sort((a, c) => c.roundNumber - a.roundNumber);
  const rid = route.query.get('r') || b.currentRoundId || sorted[0]?.id || null;
  const round = rounds.find((r) => r.id === rid) || null;
  if (!round) return <div class="card empty">아직 시작한 회차가 없습니다. <a href={`#/ballots/${b.id}/operate`}>운영 탭</a>에서 투표를 시작하세요.</div>;
  return (
    <div class="stack">
      <div class="row">
        <label class="small muted" for="round-sel">회차</label>
        <select id="round-sel" class="select" style="width:auto" value={round.id} onChange={(e) => navigate(`/ballots/${b.id}/results?r=${(e.target as HTMLSelectElement).value}`)}>
          {sorted.map((r) => <option value={r.id}>{r.roundNumber}회차{r.id === b.currentRoundId ? ' (현재)' : ''}</option>)}
        </select>
      </div>
      <RoundResults key={round.id} b={b} p={p} classes={classes} teams={teams} round={round} />
    </div>
  );
}

function RoundResults({ b, p, classes, round }: { b: Ballot; p: Project; classes: ClassItem[]; teams: Team[]; round: Round }) {
  const subs = useSubmissions(b.id, round.id);
  const final = useFinal(b.id, round.id);
  const [view, setView] = useState<'all' | 'candClass' | 'voterClass'>('all');
  const [decisions, setDecisions] = useState<Record<number, TieDecision>>({});
  const [busy, setBusy] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const st = effectiveStatus(round.status, tsMs(round.startsAt), tsMs(round.endsAt));
  const rules = round.rules;
  const winnerCount = rules.winnerCount || b.winnerCount;
  const t = useMemo(() => tally(rules, subs.data), [subs.data, rules]);
  const ties = useMemo(() => findTieGroups(t.rows, winnerCount), [t.rows, winnerCount]);
  const cer = { ...defaultCeremony(), ...(b.ceremony || {}) };
  const decided = ties.map((g) => decisions[g.rank]).filter(Boolean) as TieDecision[];
  const allDecided = ties.every((g) => decisions[g.rank] && decisions[g.rank].method !== 'revote');
  const preview = useMemo(() => assignAwards(applyTieDecisions(t.rows, decided), cer.awards, winnerCount), [t.rows, decisions, cer.awards, winnerCount]);
  const expected = expectedFor(b, p, classes, round);
  const clsName = (id: string | null) => (id ? rules.classes.find((c) => c.id === id)?.name || classes.find((c) => c.id === id)?.name || '?' : '-');
  const teamName = (id: string | null) => (id ? rules.teams.find((x) => x.id === id)?.name || '' : '');
  const isFinal = !!final.data;
  const canFinalize = st === 'closed' || st === 'finalized';
  const showRows: ResultRow[] = isFinal ? final.data!.rows : preview.rows;
  const voterClassKeys = Object.keys(t.byClassParticipants).sort((a, c) => clsName(a).localeCompare(clsName(c)));

  useEffect(() => {
    if (final.data) setDecisions(Object.fromEntries(final.data.tieDecisions.map((d) => [d.rank, d])));
  }, [final.data?.version]);

  const setDecision = (rank: number, ids: string[], method: TieMethod, order?: string[]) => {
    setDecisions({ ...decisions, [rank]: { rank, candidateIds: ids, method, order: order || (method === 'joint' ? [] : ids), note: '', decidedAt: Date.now() } });
  };

  const doFinalize = async () => {
    if (!allDecided) { toast('모든 동점 처리 방법을 결정하세요.', 'error'); return; }
    if (subs.data.length === 0 && !(await confirmDialog({ title: '제출 없음', message: '제출이 0건입니다. 그래도 확정할까요?' }))) return;
    if (isFinal) {
      if (!(await confirmDialog({ title: '확정 결과 변경', danger: true, message: '이미 확정된 결과를 변경합니다. 재인증이 필요하며 변경 내역이 이력에 기록됩니다.' }))) return;
      if (!(await requireReauth('확정 결과 변경'))) return;
    } else if (!(await confirmDialog({ title: '결과 확정', message: <div class="stack"><div>{round.roundNumber}회차 결과를 확정합니다. 확정 후 시상식에 사용됩니다.</div>
      <ul class="small">{preview.winners.map((w) => <li><b>{w.awardName}</b>: {w.candidateIds.map((id) => t.rows.find((r) => r.candidateId === id)?.name).join(', ')}</li>)}</ul></div> }))) return;
    setBusy(true);
    try {
      if (round.status !== 'closed' && round.status !== 'finalized') await setRoundStatus(b, round, 'closed');
      await saveFinal(b, round, {
        ballotId: b.id, roundId: round.id, projectId: b.projectId, rows: preview.rows.map((r) => ({ ...r, className: r.classId && p.useClasses ? clsName(r.classId) : null })), winners: preview.winners,
        tieDecisions: decided, participants: t.participants, selectionsCount: t.selectionsCount,
        denominatorNote: '득표율 = 후보 득표 수 ÷ 제출 인원(투표 참여자 수)',
      }, final.data);
      toast('결과가 확정되었습니다.', 'success');
    } catch (e: any) { toast(e?.code === 'permission-denied' ? '권한 없음 또는 재인증 필요' : '확정 실패: ' + (e?.code || e?.message), 'error'); }
    finally { setBusy(false); }
  };

  const revote = async (ids: string[]) => {
    if (!(await confirmDialog({ title: '동점 후보 재투표', message: `동점 후보 ${ids.length}명으로 새 회차를 준비합니다. 현재 회차 기록은 보존되며 동일 QR로 진행됩니다.` }))) return;
    try {
      if (round.status !== 'closed' && round.status !== 'finalized') await setRoundStatus(b, round, 'closed');
      await prepareNewRound(b, ids, `동점 재투표: ${ids.map((id) => t.rows.find((r) => r.candidateId === id)?.name).join(', ')}`);
      toast('재투표 회차가 준비되었습니다. 운영 탭에서 시작하세요.', 'success');
      navigate(`/ballots/${b.id}/operate`);
    } catch (e: any) { toast('실패: ' + (e?.code || ''), 'error'); }
  };

  const xlsx = () => {
    const fin = final.data;
    const rows = showRows;
    const meta: Cell[][] = [
      ['항목', '값'], ['프로젝트', p.title], ['연도/과정', [p.year, p.courseName].filter(Boolean).join(' ')], ['기수/차수', [p.cohort, p.session].filter(Boolean).join(' ')],
      ['투표', b.title], ['회차', round.roundNumber], ['투표 방식', MODE_LABEL[rules.votingMode] + (rules.votingMode === 'rank' ? ` (배점 ${rules.rankWeights.join('/')})` : '')],
      ['선택 수', rules.minSel === rules.maxSel ? rules.minSel : `${rules.minSel}~${rules.maxSel}`],
      ['참여 범위', rules.useClasses ? rules.classes.map((c) => c.name).join(', ') : '반 미사용'],
      ['참여 인원(제출 수)', t.participants], ['선택 건수', t.selectionsCount], ['예상 인원', expected ?? ''],
      ['참여율', expected ? +(t.participants / expected * 100).toFixed(1) + '%' : ''],
      ['득표율 분모', '제출 인원(참여 인원)'], ['상태', st], ['확정 일시', fin ? fmtDateTime(tsMs(fin.finalizedAt)) : '미확정'], ['확정자', fin?.finalizedBy || ''],
      ['다운로드 일시', fmtDateTime(Date.now())],
    ];
    const res: Cell[][] = [['순위', '최종 순위', '수상', '후보', '설명', '반', '팀', '득표 수', '득표율(%)', '점수', ...voterClassKeys.map((k) => `득표(${clsName(k === '_' ? null : k)})`)]];
    rows.forEach((r) => res.push([r.rank, r.finalRank, r.awardName || '', r.name, r.description, clsName(r.classId), teamName(r.teamId), r.votes, +(r.rate * 100).toFixed(2), r.score, ...voterClassKeys.map((k) => r.byClass[k] || 0)]));
    const ties: Cell[][] = [['순위', '동점 후보', '처리 방법', '결정 순서', '결정 일시']];
    (fin?.tieDecisions || decided).forEach((d) => ties.push([d.rank, d.candidateIds.map((id) => rows.find((r) => r.candidateId === id)?.name).join(', '), TIE_LABEL[d.method], d.order.map((id) => rows.find((r) => r.candidateId === id)?.name).join(' > '), fmtDateTime(d.decidedAt)]));
    const byClass: Cell[][] = [['반(투표자)', '참여 인원']];
    voterClassKeys.forEach((k) => byClass.push([clsName(k === '_' ? null : k), t.byClassParticipants[k]]));
    const sub: Cell[][] = [['번호', '제출 시각', '투표자 반', '투표자 팀', ...Array.from({ length: rules.maxSel }, (_, i) => (rules.votingMode === 'rank' ? `${i + 1}순위` : `선택 ${i + 1}`))]];
    [...subs.data].sort((a, c) => (tsMs(a.submittedAt) || 0) - (tsMs(c.submittedAt) || 0)).forEach((s, i) =>
      sub.push([i + 1, fmtDateTime(tsMs(s.submittedAt)), clsName(s.voterClassId), teamName(s.voterTeamId), ...s.selections.map((id) => rules.candidates.find((c) => c.id === id)?.name || id)]));
    const blob = buildXlsx([
      { name: '요약', rows: meta, widths: [20, 50] },
      { name: '결과', rows: res, widths: [6, 8, 12, 28, 30, 10, 10, 8, 10, 8] },
      { name: '반별 참여', rows: byClass, widths: [16, 10] },
      { name: '동점 처리', rows: ties, widths: [6, 30, 14, 30, 18] },
      { name: '제출 기록(익명)', rows: sub, widths: [6, 18, 10, 10, 20, 20, 20] },
    ]);
    downloadBlob(blob, safeFilename(`${p.title}_${b.title}_${round.roundNumber}회차_결과`) + '.xlsx');
  };
  const png = async () => {
    if (!cardRef.current) return;
    try { downloadBlob(await nodeToPng(cardRef.current, getComputedStyle(document.body).backgroundColor), safeFilename(`${b.title}_${round.roundNumber}회차_결과`) + '.png'); }
    catch { toast('PNG 생성에 실패했습니다.', 'error'); }
  };

  let rowsForView = showRows;
  if (view === 'candClass') rowsForView = [...showRows].sort((a, c) => clsName(a.classId).localeCompare(clsName(c.classId)) || a.finalRank - c.finalRank);
  const classRank = (r: ResultRow) => {
    const same = showRows.filter((x) => x.classId === r.classId);
    return 1 + same.filter((x) => x.score > r.score).length;
  };
  const maxScore = Math.max(1, ...showRows.map((r) => r.score));

  return (
    <div class="stack">
      <div ref={cardRef} class="stack" style="padding:2px">
        <div class="stats" style="margin:0">
          <div class="card stat"><div class="k">참여 인원 (제출 수)</div><div class="v">{subs.loading ? '…' : t.participants}</div></div>
          <div class="card stat"><div class="k">선택 건수</div><div class="v">{t.selectionsCount}</div></div>
          <div class="card stat"><div class="k">예상 인원 / 참여율</div><div class="v" style="font-size:24px">{expected ? `${expected} / ${pct(t.participants / expected, 0)}` : '-'}</div></div>
          <div class="card stat"><div class="k">상태</div><div class="v" style="font-size:20px"><StatusBadge s={st} /> {isFinal && <span class="small muted">v{final.data!.version}</span>}</div></div>
        </div>
        <section class="card">
          <div class="card-head">
            <h3>{b.title} · {round.roundNumber}회차 {isFinal ? '확정 결과' : st === 'open' ? '실시간 집계' : '집계'}</h3>
            <span class="muted small">득표율 = 득표 수 ÷ 제출 인원({t.participants}명){rules.votingMode === 'rank' ? ` · 점수 = 순위 배점(${rules.rankWeights.join('/')}) 합` : ''}</span>
          </div>
          {p.useClasses && <div class="card-pad" style="padding-bottom:0"><Seg value={view} onChange={setView} label="보기" options={[{ value: 'all', label: '통합' }, { value: 'candClass', label: '반별(후보 소속)' }, { value: 'voterClass', label: '반별(투표자)' }]} /></div>}
          <div class="table-wrap"><table class="table">
            <thead><tr><th>순위</th>{view === 'candClass' && <th>반 내 순위</th>}<th>후보</th>{p.useClasses && <th>반</th>}<th class="num">득표</th><th class="num">득표율</th>{rules.votingMode === 'rank' && <th class="num">점수</th>}<th style="min-width:120px" />
              {view === 'voterClass' && voterClassKeys.map((k) => <th class="num">{clsName(k === '_' ? null : k)}</th>)}<th>수상</th></tr></thead>
            <tbody>
              {rowsForView.map((r) => {
                const tie = ties.some((g) => g.candidateIds.includes(r.candidateId));
                return (
                  <tr class={tie && !isFinal ? 'tie' : ''}>
                    <td><span class={`rank-pill r${r.finalRank}`}>{r.finalRank}</span>{r.rank !== r.finalRank && <span class="muted small"> ({r.rank})</span>}</td>
                    {view === 'candClass' && <td class="num">{classRank(r)}</td>}
                    <td><b>{r.name}</b>{r.description && <div class="muted small">{r.description}</div>}</td>
                    {p.useClasses && <td class="small">{clsName(r.classId)}</td>}
                    <td class="num">{r.votes}</td>
                    <td class="num">{pct(r.rate)}</td>
                    {rules.votingMode === 'rank' && <td class="num"><b>{r.score}</b></td>}
                    <td><div class="bar"><i style={{ width: `${(r.score / maxScore) * 100}%` }} /></div></td>
                    {view === 'voterClass' && voterClassKeys.map((k) => <td class="num">{r.byClass[k] || 0}</td>)}
                    <td>{r.awardName ? <span class="badge finalized">{r.awardName}</span> : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table></div>
        </section>
      </div>

      <div class="btn-row">
        <button class="btn" onClick={xlsx}>⬇ XLSX 다운로드</button>
        <button class="btn" onClick={png}>⬇ 결과 PNG</button>
        {isFinal && <a class="btn primary" href={`#/ballots/${b.id}/ceremony`}>시상식으로 →</a>}
      </div>

      {!canFinalize && <div class="notice info">투표가 종료되면 결과를 검토하고 확정할 수 있습니다. (현재: 진행 중 실시간 집계)</div>}
      {canFinalize && (
        <section class="card card-pad stack">
          <h3>{isFinal ? '확정 정보' : '결과 확정'}</h3>
          {isFinal && <div class="notice info">확정 일시 {fmtDateTime(tsMs(final.data!.finalizedAt))} · 확정자 {final.data!.finalizedBy} · 버전 {final.data!.version}</div>}
          <div class="muted small">수상 수 {winnerCount} · 상 이름은 "시상식" 탭에서 설정합니다 ({cer.awards.map((a) => `${a.rank}위=${a.name}`).join(', ')})</div>
          {ties.length === 0 && <div class="notice">수상 범위 내 동점이 없습니다.</div>}
          {ties.map((g) => {
            const d = decisions[g.rank];
            const names = (ids: string[]) => ids.map((id) => t.rows.find((r) => r.candidateId === id)?.name);
            return (
              <div class="card card-pad stack tie">
                <div><b>{g.rank}위 동점</b>: {names(g.candidateIds).join(', ')}</div>
                <div class="btn-row">
                  <button class={`btn sm${d?.method === 'joint' ? ' primary' : ''}`} onClick={() => setDecision(g.rank, g.candidateIds, 'joint')}>공동 수상</button>
                  <button class={`btn sm${d?.method === 'admin' ? ' primary' : ''}`} onClick={() => setDecision(g.rank, g.candidateIds, 'admin', g.candidateIds)}>관리자 결정</button>
                  <button class={`btn sm${d?.method === 'lottery' ? ' primary' : ''}`} onClick={() => setDecision(g.rank, g.candidateIds, 'lottery', lotteryOrder(g.candidateIds))}>추첨</button>
                  <button class="btn sm" onClick={() => revote(g.candidateIds)}>동점 후보 재투표</button>
                </div>
                {d && d.method !== 'joint' && (
                  <div class="stack">
                    <div class="small muted">{d.method === 'lottery' ? `추첨 결과 (${fmtDateTime(d.decidedAt)})` : '순서를 지정하세요'}:</div>
                    {d.order.map((id, i) => (
                      <div class="row"><span class="rank-pill">{g.rank + i}</span><b>{names([id])[0]}</b>
                        {d.method === 'admin' && <><button class="btn ghost sm" disabled={i === 0} aria-label="위로" onClick={() => { const o = [...d.order]; [o[i - 1], o[i]] = [o[i], o[i - 1]]; setDecision(g.rank, g.candidateIds, 'admin', o); }}>↑</button>
                          <button class="btn ghost sm" disabled={i === d.order.length - 1} aria-label="아래로" onClick={() => { const o = [...d.order]; [o[i + 1], o[i]] = [o[i], o[i + 1]]; setDecision(g.rank, g.candidateIds, 'admin', o); }}>↓</button></>}
                      </div>
                    ))}
                    {d.method === 'lottery' && <button class="btn sm" onClick={() => setDecision(g.rank, g.candidateIds, 'lottery', lotteryOrder(g.candidateIds))}>다시 추첨</button>}
                  </div>
                )}
              </div>
            );
          })}
          <div>
            <div class="label" style="margin-bottom:6px">수상 미리보기</div>
            {preview.winners.length === 0 && <div class="muted small">수상자가 없습니다 (득표 0 후보는 수상 대상에서 제외).</div>}
            <ul style="margin:0;padding-left:18px">{preview.winners.map((w) => <li><b>{w.awardName}</b> ({w.rank}위): {w.candidateIds.map((id) => t.rows.find((r) => r.candidateId === id)?.name).join(', ')}{w.candidateIds.length > 1 ? ' (공동)' : ''}</li>)}</ul>
          </div>
          <div class="btn-row"><button class="btn primary lg" disabled={busy || !allDecided} onClick={doFinalize}>{isFinal ? '확정 결과 변경 (재인증)' : '결과 확정'}</button></div>
        </section>
      )}
    </div>
  );
}
