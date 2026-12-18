import { useMemo, useState } from 'preact/hooks';
import type { Ballot, Project, RoundStatus } from '../../lib/types';
import { effectiveStatus, STATUS_LABEL, fmtDateTime } from '../../lib/domain';
import { navigate } from '../router';
import { useNow } from '../../lib/ui';

export function ballotStatus(b: Ballot, now = Date.now()): RoundStatus {
  return b.currentRoundId ? effectiveStatus(b.currentStatus, b.currentStartsAt, b.currentEndsAt, now) : 'draft';
}

export function StatusBadge({ s }: { s: RoundStatus }) {
  return <span class={`badge ${s}`}>{STATUS_LABEL[s]}</span>;
}

export function Dashboard({ projects, ballots }: { projects: Project[]; ballots: Ballot[] }) {
  const now = useNow(5000);
  const [filter, setFilter] = useState<'all' | RoundStatus>('all');
  const counts = useMemo(() => {
    const c = { total: ballots.length, scheduled: 0, open: 0, ended: 0, draft: 0, paused: 0 };
    for (const b of ballots) {
      const s = ballotStatus(b, now);
      if (s === 'scheduled') c.scheduled++;
      else if (s === 'open') c.open++;
      else if (s === 'paused') c.paused++;
      else if (s === 'closed' || s === 'finalized') c.ended++;
      else c.draft++;
    }
    return c;
  }, [ballots, now]);
  const recent = [...projects].sort((a, b) => (b.updatedAt?.toMillis?.() || 0) - (a.updatedAt?.toMillis?.() || 0)).slice(0, 6);
  const live = ballots
    .map((b) => ({ b, s: ballotStatus(b, now) }))
    .filter((x) => (filter === 'all' ? x.s !== 'draft' : x.s === filter))
    .sort((a, b) => order(a.s) - order(b.s));
  const pname = (id: string) => projects.find((p) => p.id === id)?.title || '-';

  return (
    <div>
      <div class="page-head"><div><h1>대시보드</h1><div class="sub">전체 투표 현황과 최근 프로젝트</div></div><div class="spacer" />
        <div class="btn-row">
          <button class="btn primary" onClick={() => navigate('/projects?new=1')}>＋ 새 프로젝트</button>
          <button class="btn" onClick={() => navigate('/ballots')}>투표 관리</button>
        </div>
      </div>
      <div class="stats">
        <div class="card stat"><div class="k">전체 투표</div><div class="v">{counts.total}</div></div>
        <div class="card stat"><div class="k">예정</div><div class="v" style="color:var(--warn)">{counts.scheduled}</div></div>
        <div class="card stat"><div class="k">진행 중</div><div class="v" style="color:var(--success)">{counts.open + counts.paused}</div></div>
        <div class="card stat"><div class="k">종료·확정</div><div class="v" style="color:var(--danger)">{counts.ended}</div></div>
      </div>
      <div class="grid c2" style="align-items:start">
        <section class="card">
          <div class="card-head"><h3>운영 중인 투표</h3>
            <select class="select" style="width:auto" aria-label="상태 필터" value={filter} onChange={(e) => setFilter((e.target as HTMLSelectElement).value as any)}>
              <option value="all">작성 제외 전체</option>
              {(['scheduled', 'open', 'paused', 'closed', 'finalized', 'draft'] as RoundStatus[]).map((s) => <option value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </div>
          <div class="list">
            {live.length === 0 && <div class="empty">해당하는 투표가 없습니다.</div>}
            {live.slice(0, 12).map(({ b, s }) => (
              <a class="list-item" href={`#/ballots/${b.id}/operate`}>
                <StatusBadge s={s} />
                <div style="min-width:0;flex:1"><div class="t">{b.title}</div><div class="muted small">{pname(b.projectId)} · {b.currentRoundNumber || 0}회차{b.currentEndsAt ? ` · 종료 ${fmtDateTime(b.currentEndsAt)}` : ''}</div></div>
                <span class="muted">›</span>
              </a>
            ))}
          </div>
        </section>
        <section class="card">
          <div class="card-head"><h3>최근 프로젝트</h3><a class="btn sm" href="#/projects">전체 보기</a></div>
          <div class="list">
            {recent.length === 0 && <div class="empty">프로젝트가 없습니다. <a href="#/projects?new=1">새 프로젝트 만들기</a></div>}
            {recent.map((p) => (
              <a class="list-item" href={`#/projects/${p.id}`}>
                <span class="swatch" style={{ background: p.accentColor }} />
                <div style="min-width:0;flex:1"><div class="t">{p.title}</div>
                  <div class="muted small">{[p.year, p.courseName, p.cohort, p.date].filter(Boolean).join(' · ')} · 투표 {ballots.filter((b) => b.projectId === p.id).length}개</div></div>
                {p.status === 'archived' && <span class="badge archived">보관</span>}
              </a>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

function order(s: RoundStatus) {
  return ({ open: 0, paused: 1, scheduled: 2, closed: 3, finalized: 4, draft: 5 } as const)[s];
}
