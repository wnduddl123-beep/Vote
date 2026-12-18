import { useState } from 'preact/hooks';
import type { Ballot, Project, RoundStatus } from '../../lib/types';
import { STATUS_LABEL, MODE_LABEL } from '../../lib/domain';
import { ballotStatus, StatusBadge } from './Dashboard';

export function BallotsPage({ projects, ballots }: { projects: Project[]; ballots: Ballot[] }) {
  const [q, setQ] = useState('');
  const [pid, setPid] = useState('');
  const [st, setSt] = useState<'' | RoundStatus>('');
  const list = ballots
    .filter((b) => !pid || b.projectId === pid)
    .filter((b) => !st || ballotStatus(b) === st)
    .filter((b) => !q || b.title.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0));
  const pname = (id: string) => projects.find((p) => p.id === id)?.title || '-';
  return (
    <div>
      <div class="page-head"><div><h1>투표</h1><div class="sub">모든 프로젝트의 투표 — 새 투표는 프로젝트에서 만듭니다</div></div></div>
      <div class="filters">
        <input class="input" type="search" placeholder="투표 검색" aria-label="투표 검색" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select class="select" aria-label="프로젝트" value={pid} onChange={(e) => setPid((e.target as HTMLSelectElement).value)}>
          <option value="">전체 프로젝트</option>{projects.map((p) => <option value={p.id}>{p.title}</option>)}
        </select>
        <select class="select" aria-label="상태" value={st} onChange={(e) => setSt((e.target as HTMLSelectElement).value as any)}>
          <option value="">전체 상태</option>{(Object.keys(STATUS_LABEL) as RoundStatus[]).map((s) => <option value={s}>{STATUS_LABEL[s]}</option>)}
        </select>
      </div>
      <div class="card"><div class="table-wrap"><table class="table">
        <thead><tr><th>상태</th><th>투표</th><th>프로젝트</th><th>방식</th><th class="num">후보</th><th class="num">회차</th><th /></tr></thead>
        <tbody>
          {list.length === 0 && <tr><td colSpan={7} class="empty">투표가 없습니다.</td></tr>}
          {list.map((b) => (
            <tr>
              <td><StatusBadge s={ballotStatus(b)} /></td>
              <td><a href={`#/ballots/${b.id}`} style="font-weight:700;color:var(--text);text-decoration:none">{b.title}</a></td>
              <td class="small">{pname(b.projectId)}</td>
              <td class="small">{MODE_LABEL[b.votingMode]}</td>
              <td class="num">{b.candidates.length}</td>
              <td class="num">{b.currentRoundNumber || 0}</td>
              <td><div class="btn-row"><a class="btn sm" href={`#/ballots/${b.id}/operate`}>운영</a><a class="btn sm" href={`#/ballots/${b.id}/results`}>결과</a></div></td>
            </tr>
          ))}
        </tbody>
      </table></div></div>
    </div>
  );
}
