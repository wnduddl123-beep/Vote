// 간편 화면: 행사 목록(홈), 빠른 행사 만들기, 빠른 투표 만들기, 진행 중 투표
import { useMemo, useState } from 'preact/hooks';
import type { Ballot, Candidate, ClassItem, Project, Team } from '../../lib/types';
import { saveProject, emptyProject, addClasses, addTeams, saveBallot, emptyBallot, uid } from '../data';
import { Modal, Field, Seg, toast, useNow } from '../../lib/ui';
import { autoNames, defaultCeremony } from '../../lib/domain';
import { navigate } from '../router';
import { ballotStatus, StatusBadge } from './Dashboard';
import { ProjectForm } from './Projects';

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);

// ───────────────────────── 홈: 행사 목록
export function EventsHome({ projects, ballots, loading }: { projects: Project[]; ballots: Ballot[]; loading: boolean }) {
  const [q, setQ] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [creating, setCreating] = useState(false);
  const now = useNow(5000);
  const list = projects
    .filter((p) => (showArchived ? p.status === 'archived' : p.status !== 'archived'))
    .filter((p) => !q || [p.title, p.eventName, p.courseName, p.cohort].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
  return (
    <div>
      <div class="page-head"><div><h1>행사</h1><div class="sub">행사를 만들고, 그 안에서 투표를 만들어 진행합니다</div></div><div class="spacer" />
        <button class="btn primary" onClick={() => setCreating(true)}>＋ 새 행사</button></div>
      <div class="filters">
        <input class="input" type="search" placeholder="행사 검색" aria-label="행사 검색" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <Seg value={showArchived ? 'a' : 'o'} onChange={(v) => setShowArchived(v === 'a')} label="보관 여부" options={[{ value: 'o', label: '운영 중' }, { value: 'a', label: '보관함' }]} />
      </div>
      {loading && <div class="empty"><span class="spinner" /></div>}
      {!loading && list.length === 0 && (
        <div class="card card-pad empty stack" style="align-items:center">
          <div>{showArchived ? '보관된 행사가 없습니다.' : '아직 행사가 없습니다.'}</div>
          {!showArchived && <button class="btn primary" onClick={() => setCreating(true)}>＋ 첫 행사 만들기</button>}
        </div>
      )}
      <div class="event-grid">
        {list.map((p) => {
          const pb = ballots.filter((b) => b.projectId === p.id);
          const live = pb.filter((b) => ['open', 'paused'].includes(ballotStatus(b, now))).length;
          return (
            <a class="card event-card" href={`#/projects/${p.id}`}>
              <div class="row"><span class="swatch" style={{ background: p.accentColor }} /><b class="t">{p.title}</b></div>
              <div class="muted small">{p.date || '날짜 미정'}</div>
              <div class="row small">
                <span>투표 {pb.length}개</span>
                {live > 0 && <span class="badge open">진행 중 {live}</span>}
              </div>
            </a>
          );
        })}
      </div>
      {creating && <QuickEventForm onClose={() => setCreating(false)} />}
    </div>
  );
}

// ───────────────────────── 빠른 행사 만들기
export function QuickEventForm({ onClose }: { onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<'teams' | 'classes'>('teams');
  const [classCount, setClassCount] = useState(2);
  const [teamCount, setTeamCount] = useState(4);
  const [more, setMore] = useState(false);
  const [date, setDate] = useState(today());
  const [expected, setExpected] = useState('');
  const [busy, setBusy] = useState(false);
  const clamp = (v: string, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.floor(Number(v) || 0)));
  const classNames = autoNames(classCount, '{A}반');
  const teamNames = autoNames(teamCount, '{n}조');
  const preview = mode === 'classes'
    ? `${classNames.slice(0, 3).join(', ')}${classCount > 3 ? ' …' : ''} — 반마다 ${teamNames.slice(0, 3).join(', ')}${teamCount > 3 ? ' …' : ''} (총 ${classCount * teamCount}팀)`
    : teamCount ? `${teamNames.slice(0, 4).join(', ')}${teamCount > 4 ? ' …' : ''} (총 ${teamCount}팀)` : '팀 없이 만들기';
  const save = async () => {
    if (!title.trim()) { toast('행사 이름을 입력하세요.', 'error'); return; }
    setBusy(true);
    try {
      const id = await saveProject({
        ...emptyProject(), title: title.trim(), eventName: title.trim(), date, year: Number(date.slice(0, 4)) || null,
        useClasses: mode === 'classes', expectedParticipants: expected === '' ? null : Number(expected),
      });
      if (mode === 'classes') {
        const cids = await addClasses(id, classNames, 0, null);
        for (const cid of cids) if (teamCount) await addTeams(id, cid, teamNames, 0);
      } else if (teamCount) await addTeams(id, null, teamNames, 0);
      toast(teamCount ? '행사를 만들었습니다. 팀별 주제를 입력하세요.' : '행사를 만들었습니다.', 'success');
      onClose();
      navigate(`/projects/${id}/${teamCount ? 'classes' : 'ballots'}`);
    } catch (e: any) { toast('저장 실패: ' + (e?.code || e?.message || ''), 'error'); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="새 행사" onClose={onClose}
      footer={<><button class="btn" onClick={onClose}>취소</button><button class="btn primary" disabled={busy} onClick={save}>만들기</button></>}>
      <div class="stack">
        <Field label="행사 이름 *"><input class="input" id="qe-title" value={title} maxLength={120} placeholder="예: 2026 신입사원 아이디어 경진대회"
          onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></Field>
        <Field label="팀 구성">
          <Seg value={mode} onChange={setMode} label="팀 구성" options={[{ value: 'teams', label: '팀만 있음' }, { value: 'classes', label: '반 안에 팀이 있음' }]} />
        </Field>
        <div class="grid c2">
          {mode === 'classes' && <Field label="반 개수"><input class="input" type="number" min={1} max={20} value={classCount} onInput={(e) => setClassCount(clamp((e.target as HTMLInputElement).value, 1, 20))} /></Field>}
          <Field label={mode === 'classes' ? '반마다 팀 개수' : '팀 개수'}><input class="input" type="number" min={0} max={40} value={teamCount} onInput={(e) => setTeamCount(clamp((e.target as HTMLInputElement).value, 0, 40))} /></Field>
        </div>
        <div class="notice info small">자동으로 만들어집니다: {preview}<br />이름과 주제는 다음 화면에서 바로 고칠 수 있습니다.</div>
        <button type="button" class="btn ghost sm" style="align-self:flex-start" aria-expanded={more} onClick={() => setMore(!more)}>{more ? '▾ 간단히' : '▸ 날짜·인원 (선택)'}</button>
        {more && (
          <div class="grid c2">
            <Field label="날짜"><input class="input" type="date" value={date} onInput={(e) => setDate((e.target as HTMLInputElement).value)} /></Field>
            <Field label="예상 인원" hint="현황판 참여율에 사용"><input class="input" type="number" min={0} value={expected} onInput={(e) => setExpected((e.target as HTMLInputElement).value)} /></Field>
          </div>
        )}
      </div>
    </Modal>
  );
}

// ───────────────────────── 빠른 투표 만들기
const RANK_PRESET: Record<number, number[]> = { 2: [3, 1], 3: [5, 3, 1], 4: [7, 5, 3, 1], 5: [9, 7, 5, 3, 1] };

export function QuickBallotForm({ p, classes, teams, order, onClose }: { p: Project; classes: ClassItem[]; teams: Team[]; order: number; onClose: () => void }) {
  const cs = useMemo(() => [...classes].sort((a, b) => a.order - b.order), [classes]);
  const useCls = p.useClasses && cs.length > 0;
  const [title, setTitle] = useState('인기상');
  const [who, setWho] = useState<'all' | 'same'>(useCls ? 'same' : 'all');
  const [pick, setPick] = useState(1);
  const [rank, setRank] = useState(false);
  const [excludeOwn, setExcludeOwn] = useState(true);
  const [busy, setBusy] = useState(false);
  const [adv, setAdv] = useState(false);

  const sortTeams = (ts: Team[]) => [...ts].sort((a, b) => (cs.findIndex((c) => c.id === a.classId) - cs.findIndex((c) => c.id === b.classId)) || a.order - b.order);
  // 만들어질 투표 목록
  const plans = useMemo(() => {
    if (useCls && who === 'same') return cs.map((c) => ({ cls: c, teams: sortTeams(teams.filter((t) => t.classId === c.id)) }));
    return [{ cls: null as ClassItem | null, teams: sortTeams(useCls ? teams.filter((t) => cs.some((c) => c.id === t.classId)) : teams) }];
  }, [useCls, who, cs, teams]);
  const minTeams = Math.min(...plans.map((x) => x.teams.length));
  const selectable = minTeams - (excludeOwn ? 1 : 0); // 본인 팀 제외 시 선택 가능한 후보 수
  const maxPick = Math.max(1, Math.min(5, selectable));
  const problem = teams.length === 0 ? '팀이 없습니다. [반·팀·주제] 탭에서 팀을 먼저 만들거나, 아래 "세부 설정으로 만들기"로 후보를 직접 입력하세요.'
    : minTeams === 0 ? '팀이 없는 반이 있습니다. 반마다 팀을 만들어 주세요.'
      : pick > selectable ? `후보가 부족합니다. ${excludeOwn ? '본인 팀을 빼면 ' : ''}고를 수 있는 팀이 ${Math.max(0, selectable)}개뿐입니다.` : '';

  const create = async () => {
    if (!title.trim()) { toast('투표 이름을 입력하세요.', 'error'); return; }
    if (problem) { toast(problem, 'error'); return; }
    setBusy(true);
    try {
      const ids: string[] = [];
      for (let k = 0; k < plans.length; k++) {
        const pl = plans[k];
        const name = pl.cls ? `${pl.cls.name} ${title.trim()}` : title.trim();
        const candidates: Candidate[] = pl.teams.map((t, i) => ({
          id: uid('c'), name: t.name, description: t.description || '',
          type: 'team', teamId: t.id, classId: t.classId, order: i,
        }));
        const mode = pick === 1 ? 'single' : rank ? 'rank' : 'multi';
        const ceremony = { ...defaultCeremony(), title: `${name} 시상식`, eventName: p.eventName || p.title };
        ids.push(await saveBallot({
          ...emptyBallot(p.id, order + k), projectId: p.id, title: name, candidates,
          votingMode: mode, selectionRule: 'exact', maxSelections: pick, rankWeights: mode === 'rank' ? RANK_PRESET[pick] : [5, 3, 1],
          scope: !useCls ? 'none' : pl.cls ? 'same' : 'all', scopeClassId: pl.cls?.id || null, eligibleClassIds: [],
          excludeOwnTeam: excludeOwn, winnerCount: Math.min(3, candidates.length), ceremony,
        }));
      }
      toast(ids.length > 1 ? `투표 ${ids.length}개를 만들었습니다.` : '투표를 만들었습니다. [▶ 지금 시작]을 누르면 진행됩니다.', 'success');
      onClose();
      navigate(ids.length === 1 ? `/ballots/${ids[0]}/operate` : `/projects/${p.id}/ballots`);
    } catch (e: any) { toast('생성 실패: ' + (e?.code || e?.message || ''), 'error'); }
    finally { setBusy(false); }
  };
  const createAdvanced = async () => {
    setBusy(true);
    try {
      const id = await saveBallot({ ...emptyBallot(p.id, order), projectId: p.id, title: title.trim() || `새 투표 ${order + 1}`, ceremony: { ...defaultCeremony(), eventName: p.eventName || p.title } });
      onClose(); navigate(`/ballots/${id}/settings`);
    } catch (e: any) { toast('생성 실패: ' + (e?.code || ''), 'error'); } finally { setBusy(false); }
  };

  const pickOpts = Array.from({ length: maxPick }, (_, i) => ({ value: String(i + 1), label: `${i + 1}개` }));
  return (
    <Modal title="새 투표" onClose={onClose}
      footer={<><button class="btn ghost" disabled={busy} onClick={createAdvanced}>세부 설정으로 만들기</button><div class="spacer" /><button class="btn" onClick={onClose}>취소</button><button class="btn primary" disabled={busy || !!problem} onClick={create}>만들기</button></>}>
      <div class="stack">
        <Field label="투표 이름"><input class="input" id="qb-title" value={title} maxLength={80} placeholder="예: 인기상, 우수 아이디어상" onInput={(e) => setTitle((e.target as HTMLInputElement).value)} /></Field>
        {useCls && (
          <Field label="1. 누가 투표하나요?">
            <Seg value={who} onChange={setWho} label="투표 범위" options={[{ value: 'same', label: '같은 반끼리 (반마다 따로)' }, { value: 'all', label: '전체 함께' }]} />
          </Field>
        )}
        <Field label={`${useCls ? '2' : '1'}. 한 사람이 몇 개 고르나요?`}>
          <Seg value={String(Math.min(pick, maxPick))} onChange={(v) => setPick(Number(v))} label="선택 개수" options={pickOpts} />
        </Field>
        {pick > 1 && (
          <label class="check"><input type="checkbox" checked={rank} onChange={(e) => setRank((e.target as HTMLInputElement).checked)} />
            순위로 점수 주기 — 고른 순서대로 {RANK_PRESET[pick].map((w, i) => `${i + 1}위 ${w}점`).join(', ')}</label>
        )}
        {teams.length > 0 && (
          <label class="check"><input type="checkbox" checked={excludeOwn} onChange={(e) => setExcludeOwn((e.target as HTMLInputElement).checked)} />
            {useCls ? '3' : '2'}. 본인 팀에는 투표할 수 없게 하기 (참여자가 자기 팀을 고르면 그 팀은 선택 불가)</label>
        )}
        {problem ? <div class="notice warn small">{problem}</div> : (
          <div class="notice info small">
            {plans.length > 1 ? `투표 ${plans.length}개가 만들어집니다: ${plans.map((x) => `${x.cls?.name} ${title}`).join(', ')}` : `후보 ${plans[0].teams.length}팀이 자동으로 들어갑니다 (팀 주제 포함).`}
            {' '}수상은 상위 3팀(대상·최우수상·우수상)으로 설정되며 나중에 바꿀 수 있습니다.
          </div>
        )}
        <button type="button" class="btn ghost sm" style="align-self:flex-start" aria-expanded={adv} onClick={() => setAdv(!adv)}>{adv ? '▾ 닫기' : '▸ 다른 방식이 필요하면?'}</button>
        {adv && <p class="muted small">"최대 N개까지 선택", 특정 반만 참여, 직접 입력한 후보(개인·아이디어 등), 예약 시작·종료, 배점 변경은 <b>세부 설정으로 만들기</b>에서 할 수 있습니다.</p>}
      </div>
    </Modal>
  );
}

// ───────────────────────── 진행 중
export function LivePage({ projects, ballots }: { projects: Project[]; ballots: Ballot[] }) {
  const now = useNow(5000);
  const pname = (id: string) => projects.find((p) => p.id === id)?.title || '';
  const live = ballots.filter((b) => ['open', 'paused', 'scheduled'].includes(ballotStatus(b, now)));
  const waiting = ballots.filter((b) => ballotStatus(b, now) === 'closed');
  const Row = ({ b }: { b: Ballot }) => (
    <div class="list-item live-row">
      <StatusBadge s={ballotStatus(b, now)} />
      <div style="flex:1;min-width:0"><a href={`#/ballots/${b.id}/operate`} class="t" style="color:var(--text);text-decoration:none">{b.title}</a><div class="muted small">{pname(b.projectId)}</div></div>
      <div class="btn-row">
        <a class="btn sm" href={`#/ballots/${b.id}/operate`}>진행·QR</a>
        <a class="btn sm" href={`#/ballots/${b.id}/results`}>결과</a>
        <a class="btn sm" href={`#/ballots/${b.id}/ceremony`}>시상식</a>
      </div>
    </div>
  );
  return (
    <div class="stack">
      <div class="page-head"><div><h1>진행 중</h1><div class="sub">지금 열려 있는 투표와 결과 확정이 남은 투표</div></div></div>
      <section class="card">
        <div class="card-head"><h3>진행 중·예정 ({live.length})</h3></div>
        <div class="list">{live.length === 0 ? <div class="empty">진행 중인 투표가 없습니다. [행사]에서 투표를 만들고 시작하세요.</div> : live.map((b) => <Row b={b} />)}</div>
      </section>
      <section class="card">
        <div class="card-head"><h3>종료됨 · 결과 확정 전 ({waiting.length})</h3></div>
        <div class="list">{waiting.length === 0 ? <div class="empty">없습니다.</div> : waiting.map((b) => <Row b={b} />)}</div>
      </section>
    </div>
  );
}

export { ProjectForm };
