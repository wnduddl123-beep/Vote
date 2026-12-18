import { useEffect, useState } from 'preact/hooks';
import type { Ballot, Project } from '../../lib/types';
import { useDoc, useClasses, useTeams, useRounds, duplicateBallot, deleteBallotDeep } from '../data';
import { ballotStatus, StatusBadge } from './Dashboard';
import { BallotSettings } from './BallotSettings';
import { Operate } from './Operate';
import { Results } from './Results';
import { CeremonySettings } from './CeremonySettings';
import { History } from './Projects';
import { confirmDialog, toast } from '../../lib/ui';
import { navigate } from '../router';
import { requireReauth } from '../auth';
import { useLogs } from '../data';
import { fmtDateTime } from '../../lib/domain';

export function BallotDetail({ id, tab: tabIn, projects }: { id: string; tab?: string; projects: Project[] }) {
  const { data: b, loading } = useDoc<Ballot>(`ballots/${id}`);
  const p = b ? projects.find((x) => x.id === b.projectId) : undefined;
  const classes = useClasses(b?.projectId || null);
  const teams = useTeams(b?.projectId || null);
  const rounds = useRounds(id);
  if (loading) return <div class="empty"><span class="spinner" /></div>;
  if (!b) return <div class="empty">투표를 찾을 수 없습니다.</div>;
  if (!p) return <div class="empty"><span class="spinner" /></div>;
  const st = ballotStatus(b);
  const tabs = [['settings', '① 준비(설정·후보)'], ['operate', '② 진행·QR'], ['results', '③ 결과·확정'], ['ceremony', '④ 시상식']];
  // 지금 할 단계 안내
  const next = st === 'draft' ? 'operate' : ['open', 'paused', 'scheduled'].includes(st) ? 'operate' : st === 'closed' ? 'results' : 'ceremony';
  const hint: Record<string, string> = {
    operate: st === 'draft' ? '다음 할 일: ② 진행·QR에서 [▶ 지금 시작]을 누르고 QR을 띄우세요.' : '진행 중입니다. 끝나면 ② 진행·QR에서 [■ 종료]를 누르세요.',
    results: '다음 할 일: ③ 결과·확정에서 결과를 확인하고 [결과 확정]을 누르세요.',
    ceremony: '결과가 확정되었습니다. ④ 시상식에서 발표 화면을 여세요.',
  };
  const tab = tabIn || next;

  const dup = async () => {
    try { const nid = await duplicateBallot(b); toast('투표 설정이 복제되었습니다.', 'success'); navigate(`/ballots/${nid}/settings`); }
    catch (e: any) { toast('복제 실패: ' + (e?.code || ''), 'error'); }
  };
  const del = async () => {
    if (!(await confirmDialog({ title: '투표 삭제', danger: true, ok: '영구 삭제', typeToConfirm: b.title,
      message: <div class="notice danger">이 투표의 모든 회차·제출 기록·확정 결과가 영구 삭제됩니다.</div> }))) return;
    if (!(await requireReauth('투표 삭제'))) return;
    try { await deleteBallotDeep(b); toast('삭제되었습니다.', 'success'); navigate(`/projects/${p.id}/ballots`); }
    catch (e: any) { toast('삭제 실패: ' + (e?.code || ''), 'error'); }
  };

  return (
    <div>
      <div class="crumbs"><a href="#/">행사</a> › <a href={`#/projects/${p.id}/ballots`}>{p.title}</a> › {b.title}</div>
      <div class="page-head">
        <div><h1>{b.title} <StatusBadge s={st} /></h1><div class="sub">{b.currentRoundNumber ? `${b.currentRoundNumber}회차` : '시작 전'} · 후보 {b.candidates.length}명</div></div>
        <div class="spacer" />
        <div class="btn-row"><button class="btn" onClick={dup}>복사해서 새 투표</button><button class="btn danger" onClick={del}>삭제</button></div>
      </div>
      <nav class="tabs steps">{tabs.map(([k, l]) => <a href={`#/ballots/${id}/${k}`} class={`${tab === k ? 'active' : ''}${next === k && tab !== k ? ' next' : ''}`}>{l}</a>)}
        <a href={`#/ballots/${id}/history`} class={`muted-tab${tab === 'history' ? ' active' : ''}`}>이력</a></nav>
      {tab !== next && tab !== 'history' && <a class="notice info small next-hint" href={`#/ballots/${id}/${next}`}>{hint[next]} →</a>}
      {tab === 'settings' && <BallotSettings b={b} p={p} classes={classes.data} teams={teams.data} />}
      {tab === 'operate' && <Operate b={b} p={p} classes={classes.data} teams={teams.data} rounds={rounds.data} />}
      {tab === 'results' && <Results b={b} p={p} classes={classes.data} teams={teams.data} rounds={rounds.data} />}
      {tab === 'ceremony' && <CeremonySettings b={b} p={p} rounds={rounds.data} />}
      {tab === 'history' && <BallotHistory b={b} roundIds={rounds.data.map((r) => r.id)} />}
    </div>
  );
}

function BallotHistory({ b, roundIds }: { b: Ballot; roundIds: string[] }) {
  const logs = useLogs(500);
  const ids = new Set([b.id, ...roundIds]);
  const list = logs.data.filter((l) => ids.has(l.targetId));
  return (
    <section class="card"><div class="table-wrap"><table class="table">
      <thead><tr><th>일시</th><th>작업</th><th>내용</th><th>관리자</th></tr></thead>
      <tbody>
        {list.length === 0 && <tr><td colSpan={4} class="empty">기록이 없습니다.</td></tr>}
        {list.map((l) => <tr><td class="small" style="white-space:nowrap">{fmtDateTime(l.timestamp?.toMillis?.())}</td><td class="mono small">{l.action}</td><td>{l.changeSummary}</td><td class="small">{l.administratorEmail}</td></tr>)}
      </tbody>
    </table></div></section>
  );
}
