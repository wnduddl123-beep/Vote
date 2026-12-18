import type { Ballot, Project } from '../../lib/types';
import { ballotStatus, StatusBadge } from './Dashboard';

export function PickBallot({ title, tab, projects, ballots }: { title: string; tab: string; projects: Project[]; ballots: Ballot[] }) {
  const groups = projects
    .filter((p) => ballots.some((b) => b.projectId === p.id))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return (
    <div>
      <div class="page-head"><div><h1>{title}</h1><div class="sub">투표를 선택하세요</div></div></div>
      {groups.length === 0 && <div class="card empty">투표가 없습니다.</div>}
      <div class="stack">
        {groups.map((p) => (
          <section class="card">
            <div class="card-head"><h3>{p.title}</h3><span class="muted small">{p.date}</span></div>
            <div class="list">
              {ballots.filter((b) => b.projectId === p.id).map((b) => (
                <a class="list-item" href={`#/ballots/${b.id}/${tab}`}>
                  <StatusBadge s={ballotStatus(b)} /><span class="t" style="flex:1">{b.title}</span>
                  <span class="muted small">{b.currentRoundNumber || 0}회차</span><span class="muted">›</span>
                </a>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
