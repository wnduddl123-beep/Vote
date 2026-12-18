import { useEffect, useMemo, useState } from 'preact/hooks';
import type { Ballot, ClassItem, Project, Team } from '../../lib/types';
import {
  saveProject, emptyProject, duplicateProject, deleteProjectDeep, useClasses, useTeams, addClasses, saveClass,
  deleteClass, addTeams, saveTeam, deleteTeam, saveBallot, emptyBallot, useLogs, audit,
} from '../data';
import { Modal, Field, toast, confirmDialog, safeColor, Seg, downloadBlob, safeFilename } from '../../lib/ui';
import { autoNames, fmtDateTime } from '../../lib/domain';
import { navigate, useRoute, appUrl } from '../router';
import { requireReauth } from '../auth';
import { ballotStatus, StatusBadge } from './Dashboard';
import { qrDataUrl, qrPngBlob } from '../../lib/export';
import { QuickBallotForm } from './Quick';

export function ProjectsPage({ projects, ballots, loading }: { projects: Project[]; ballots: Ballot[]; loading: boolean }) {
  const route = useRoute();
  const [q, setQ] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState<'active' | 'archived' | 'all'>('active');
  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  useEffect(() => { if (route.query.get('new')) { setEditing(emptyProject()); navigate('/projects'); } }, [route.query.get('new')]);
  const years = [...new Set(projects.map((p) => p.year).filter(Boolean))].sort().reverse();
  const list = projects
    .filter((p) => status === 'all' || p.status === status)
    .filter((p) => !year || String(p.year) === year)
    .filter((p) => !q || [p.title, p.courseName, p.eventName, p.cohort, p.session, p.description].join(' ').toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return (
    <div>
      <div class="page-head"><div><h1>프로젝트</h1><div class="sub">교육·행사 단위로 반/팀/투표를 관리합니다</div></div><div class="spacer" />
        <button class="btn primary" onClick={() => setEditing(emptyProject())}>＋ 새 프로젝트</button></div>
      <div class="filters">
        <input class="input" type="search" placeholder="검색" aria-label="프로젝트 검색" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select class="select" aria-label="연도" value={year} onChange={(e) => setYear((e.target as HTMLSelectElement).value)}>
          <option value="">전체 연도</option>{years.map((y) => <option value={String(y)}>{y}</option>)}
        </select>
        <Seg value={status} onChange={setStatus} label="상태" options={[{ value: 'active', label: '운영' }, { value: 'archived', label: '보관' }, { value: 'all', label: '전체' }]} />
      </div>
      <div class="card">
        <div class="table-wrap"><table class="table">
          <thead><tr><th>프로젝트</th><th>연도/과정</th><th>기수·차수</th><th>일자</th><th class="num">투표</th><th class="num">예상 인원</th><th>반</th><th /></tr></thead>
          <tbody>
            {loading && <tr><td colSpan={8} class="empty"><span class="spinner" /></td></tr>}
            {!loading && list.length === 0 && <tr><td colSpan={8} class="empty">프로젝트가 없습니다.</td></tr>}
            {list.map((p) => (
              <tr>
                <td><a href={`#/projects/${p.id}`} style="font-weight:700;color:var(--text);text-decoration:none"><span class="swatch" style={{ background: p.accentColor }} /> {p.title}</a>
                  {p.status === 'archived' && <span class="badge archived" style="margin-left:6px">보관</span>}</td>
                <td>{[p.year, p.courseName].filter(Boolean).join(' · ')}</td>
                <td>{[p.cohort, p.session].filter(Boolean).join(' / ')}</td>
                <td>{p.date}</td>
                <td class="num">{ballots.filter((b) => b.projectId === p.id).length}</td>
                <td class="num">{p.expectedParticipants ?? '-'}</td>
                <td>{p.useClasses ? '사용' : '-'}</td>
                <td><a class="btn sm" href={`#/projects/${p.id}`}>열기</a></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </div>
      {editing && <ProjectForm initial={editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); navigate(`/projects/${id}`); }} />}
    </div>
  );
}

export function ProjectForm({ initial, onClose, onSaved }: { initial: Partial<Project>; onClose: () => void; onSaved: (id: string) => void }) {
  const [p, setP] = useState<Partial<Project>>({ ...emptyProject(), ...initial });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Project) => (e: Event) => {
    const el = e.target as HTMLInputElement;
    const v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? (el.value === '' ? null : Number(el.value)) : el.value;
    setP({ ...p, [k]: v });
  };
  const save = async () => {
    if (!p.title?.trim()) { toast('행사 이름을 입력하세요.', 'error'); return; }
    setBusy(true);
    try {
      const id = await saveProject({ ...p, title: p.title.trim(), accentColor: safeColor(p.accentColor) });
      toast('저장되었습니다.', 'success'); onSaved(id);
    } catch (e: any) { toast('저장 실패: ' + (e?.code || ''), 'error'); }
    finally { setBusy(false); }
  };
  return (
    <Modal title={initial.id ? '행사 정보 수정' : '새 행사'} wide onClose={onClose}
      footer={<><button class="btn" onClick={onClose}>취소</button><button class="btn primary" disabled={busy} onClick={save}>저장</button></>}>
      <div class="stack">
        <Field label="행사 이름 *"><input class="input" value={p.title} maxLength={120} onInput={set('title')} placeholder="예: 2026 신입사원 입문교육 경진대회" /></Field>
        <div class="grid c3">
          <Field label="연도"><input class="input" type="number" value={p.year ?? ''} onInput={set('year')} /></Field>
          <Field label="과정명"><input class="input" value={p.courseName} onInput={set('courseName')} /></Field>
          <Field label="시상식·현황판 표시 이름"><input class="input" value={p.eventName} onInput={set('eventName')} /></Field>
          <Field label="기수"><input class="input" value={p.cohort} onInput={set('cohort')} placeholder="예: 12기" /></Field>
          <Field label="차수"><input class="input" value={p.session} onInput={set('session')} placeholder="예: 2차" /></Field>
          <Field label="일자"><input class="input" type="date" value={p.date} onInput={set('date')} /></Field>
        </div>
        <Field label="설명"><textarea class="textarea" value={p.description} onInput={set('description')} /></Field>
        <div class="grid c3">
          <Field label="예상 인원" hint="현황판 참여율 계산에 사용"><input class="input" type="number" min={0} value={p.expectedParticipants ?? ''} onInput={set('expectedParticipants')} /></Field>
          <Field label="참여자 화면 테마">
            <select class="select" value={p.theme} onChange={set('theme')}>
              <option value="corporate">Corporate (안정적 기업형)</option><option value="minimal">Minimal (화이트 중심)</option><option value="event">Event (컬러 포인트)</option>
            </select>
          </Field>
          <Field label="포인트 색상"><div class="row"><input type="color" value={safeColor(p.accentColor)} onInput={set('accentColor')} aria-label="포인트 색상" style="width:48px;height:40px;border:0;background:none" /><span class="mono small">{p.accentColor}</span></div></Field>
        </div>
        <label class="check"><input type="checkbox" checked={!!p.useClasses} onChange={set('useClasses')} /> 반(班) 구분 사용 — 반별 참여 범위·집계</label>
        {initial.id && <p class="muted small">반 사용 여부 변경은 이후 시작하는 회차부터 적용됩니다.</p>}
      </div>
    </Modal>
  );
}

export function ProjectDetail({ id, tab = 'ballots', projects, ballots }: { id: string; tab?: string; projects: Project[]; ballots: Ballot[] }) {
  const p = projects.find((x) => x.id === id);
  const classes = useClasses(id);
  const teams = useTeams(id);
  const [edit, setEdit] = useState(false);
  if (!p) return <div class="empty">{projects.length ? '행사를 찾을 수 없습니다.' : <span class="spinner" />}</div>;
  const pb = ballots.filter((b) => b.projectId === id).sort((a, b) => (a.order || 0) - (b.order || 0));
  const tabs = [['ballots', `투표 (${pb.length})`], ['classes', p.useClasses ? '반·팀·주제' : '팀·주제'], ['qr', '공통 QR'], ['overview', '행사 정보'], ['history', '이력']];

  const dup = async () => {
    if (!(await confirmDialog({ title: '행사 복제', message: '설정(반·팀·투표 구성)만 복제합니다. 회차·제출·결과는 복제되지 않습니다.' }))) return;
    try { const nid = await duplicateProject(p); toast('복제되었습니다.', 'success'); navigate(`/projects/${nid}`); }
    catch (e: any) { toast('복제 실패: ' + (e?.code || e?.message), 'error'); }
  };
  const archive = async () => {
    const to = p.status === 'archived' ? 'active' : 'archived';
    await saveProject({ id: p.id, status: to });
    await audit(to === 'archived' ? 'project.archive' : 'project.unarchive', p.id, `${p.title} ${to === 'archived' ? '보관' : '보관 해제'}`, p.id);
    toast(to === 'archived' ? '보관되었습니다.' : '보관 해제되었습니다.', 'success');
  };
  const del = async () => {
    const ok = await confirmDialog({ title: '행사 삭제', danger: true, ok: '영구 삭제', typeToConfirm: p.title,
      message: <div class="stack"><div class="notice danger">행사와 소속 반·팀·투표 {pb.length}개·모든 회차·제출 기록·확정 결과가 <b>영구 삭제</b>됩니다. 복구할 수 없습니다. 필요한 경우 먼저 XLSX로 백업하세요.</div></div> });
    if (!ok) return;
    if (!(await requireReauth('행사 삭제'))) return;
    try { await deleteProjectDeep(p); toast('삭제되었습니다.', 'success'); navigate('/'); }
    catch (e: any) { toast('삭제 실패: ' + (e?.code || e?.message), 'error'); }
  };

  return (
    <div>
      <div class="crumbs"><a href="#/">행사</a> › {p.title}</div>
      <div class="page-head"><div><h1><span class="swatch" style={{ background: p.accentColor, width: '18px', height: '18px' }} /> {p.title}</h1>
        <div class="sub">{[p.year, p.courseName, p.eventName, p.cohort, p.session, p.date].filter(Boolean).join(' · ')}</div></div>
        <div class="spacer" />
        <div class="btn-row">
          <button class="btn" onClick={() => setEdit(true)}>수정</button>
          <button class="btn" onClick={dup}>복제</button>
          <button class="btn" onClick={archive}>{p.status === 'archived' ? '보관 해제' : '보관'}</button>
          <button class="btn danger" onClick={del}>삭제</button>
        </div>
      </div>
      <nav class="tabs">{tabs.map(([k, l]) => <a href={`#/projects/${id}/${k}`} class={tab === k ? 'active' : ''}>{l}</a>)}</nav>
      {tab === 'overview' && <Overview p={p} classes={classes.data} teams={teams.data} ballots={pb} />}
      {tab === 'classes' && <ClassesTeams p={p} classes={classes.data} teams={teams.data} />}
      {tab === 'ballots' && <ProjectBallots p={p} ballots={pb} classes={classes.data} teams={teams.data} />}
      {tab === 'qr' && <ProjectQr p={p} ballots={pb} />}
      {tab === 'history' && <History projectId={p.id} />}
      {edit && <ProjectForm initial={p} onClose={() => setEdit(false)} onSaved={() => setEdit(false)} />}
    </div>
  );
}

function Overview({ p, classes, teams, ballots }: { p: Project; classes: ClassItem[]; teams: Team[]; ballots: Ballot[] }) {
  const expected = p.useClasses && classes.some((c) => c.expectedParticipants) ? classes.reduce((s, c) => s + (c.expectedParticipants || 0), 0) : p.expectedParticipants;
  return (
    <div class="grid c2" style="align-items:start">
      <section class="card card-pad">
        <dl class="kv">
          <dt>설명</dt><dd>{p.description || '-'}</dd>
          <dt>예상 인원</dt><dd>{expected ?? '-'}{p.useClasses && classes.some((c) => c.expectedParticipants) ? ' (반별 합계)' : ''}</dd>
          <dt>반 사용</dt><dd>{p.useClasses ? `사용 (${classes.length}개 반)` : '미사용'}</dd>
          <dt>팀</dt><dd>{teams.length}개</dd>
          <dt>참여자 테마</dt><dd>{{ corporate: 'Corporate', minimal: 'Minimal', event: 'Event' }[p.theme]} <span class="swatch" style={{ background: p.accentColor }} /> <span class="mono small">{p.accentColor}</span></dd>
          <dt>상태</dt><dd>{p.status === 'archived' ? '보관' : '운영'}</dd>
        </dl>
      </section>
      <section class="card">
        <div class="card-head"><h3>투표</h3><a class="btn sm" href={`#/projects/${p.id}/ballots`}>관리</a></div>
        <div class="list">
          {ballots.length === 0 && <div class="empty">투표가 없습니다.</div>}
          {ballots.map((b) => <a class="list-item" href={`#/ballots/${b.id}`}><StatusBadge s={ballotStatus(b)} /><span class="t" style="flex:1">{b.title}</span><span class="muted small">{b.currentRoundNumber || 0}회차</span></a>)}
        </div>
      </section>
    </div>
  );
}

function ClassesTeams({ p, classes, teams }: { p: Project; classes: ClassItem[]; teams: Team[] }) {
  const cs = [...classes].sort((a, b) => a.order - b.order);
  const [autoC, setAutoC] = useState({ count: 3, pattern: '{A}반', expected: '' as string });
  const [autoT, setAutoT] = useState({ count: 5, pattern: '{n}조', classId: '__all' });
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>, msg: string) => {
    if (busy) return; setBusy(true);
    try { await f(); toast(msg, 'success'); } catch (e: any) { toast('실패: ' + (e?.code || e?.message), 'error'); } finally { setBusy(false); }
  };
  const genClasses = () => run(() => addClasses(p.id, autoNames(autoC.count, autoC.pattern), cs.length, autoC.expected ? Number(autoC.expected) : null), `${autoC.count}개 반을 생성했습니다.`);
  const genTeams = () => run(async () => {
    const names = autoNames(autoT.count, autoT.pattern);
    if (!p.useClasses) await addTeams(p.id, null, names, teams.length);
    else {
      const targets = autoT.classId === '__all' ? cs : cs.filter((c) => c.id === autoT.classId);
      if (!targets.length) throw new Error('반을 먼저 만드세요');
      for (const c of targets) await addTeams(p.id, c.id, names, teams.filter((t) => t.classId === c.id).length);
    }
  }, '팀을 생성했습니다.');
  const groups: { cls: ClassItem | null; teams: Team[] }[] = p.useClasses
    ? [...cs.map((c) => ({ cls: c, teams: teams.filter((t) => t.classId === c.id) })), ...(teams.some((t) => !t.classId || !cs.find((c) => c.id === t.classId)) ? [{ cls: null, teams: teams.filter((t) => !t.classId || !cs.find((c) => c.id === t.classId)) }] : [])]
    : [{ cls: null, teams }];

  return (
    <div class="stack">
      {!p.useClasses && <div class="notice info small">이 행사는 반을 사용하지 않습니다. 반이 필요하면 [행사 정보] 탭에서 수정을 눌러 "반 구분 사용"을 켜세요.</div>}
      <div class="notice info small">팀 이름과 <b>주제</b>를 적으면 투표 화면에서 후보 아래에 주제가 함께 보입니다. 입력 칸을 벗어나면 자동 저장됩니다.</div>
      <details class="gen-box" open={teams.length === 0}>
        <summary>{teams.length === 0 ? '반·팀 자동으로 만들기' : '＋ 반·팀 더 만들기 (자동 생성)'}</summary>
      <div class="grid c2" style="margin-top:12px">
        {p.useClasses && (
          <section class="card card-pad stack">
            <h3>반 자동 생성</h3>
            <div class="grid c3">
              <Field label="개수"><input class="input" type="number" min={1} max={50} value={autoC.count} onInput={(e) => setAutoC({ ...autoC, count: Math.max(1, Math.min(50, Number((e.target as HTMLInputElement).value) || 1)) })} /></Field>
              <Field label="이름 형식" hint="{n}=숫자, {A}=알파벳"><input class="input" value={autoC.pattern} onInput={(e) => setAutoC({ ...autoC, pattern: (e.target as HTMLInputElement).value })} /></Field>
              <Field label="반별 예상 인원"><input class="input" type="number" min={0} value={autoC.expected} onInput={(e) => setAutoC({ ...autoC, expected: (e.target as HTMLInputElement).value })} /></Field>
            </div>
            <div class="muted small">미리보기: {autoNames(Math.min(autoC.count, 6), autoC.pattern).join(', ')}{autoC.count > 6 ? ' …' : ''}</div>
            <div class="btn-row"><button class="btn primary" disabled={busy} onClick={genClasses}>반 생성</button>
              <button class="btn" disabled={busy} onClick={() => run(() => addClasses(p.id, ['새 반'], cs.length, null), '반을 추가했습니다.')}>＋ 개별 추가</button></div>
          </section>
        )}
        <section class="card card-pad stack">
          <h3>팀 자동 생성</h3>
          <div class="grid c3">
            <Field label="팀 개수"><input class="input" type="number" min={1} max={60} value={autoT.count} onInput={(e) => setAutoT({ ...autoT, count: Math.max(1, Math.min(60, Number((e.target as HTMLInputElement).value) || 1)) })} /></Field>
            <Field label="이름 형식"><input class="input" value={autoT.pattern} onInput={(e) => setAutoT({ ...autoT, pattern: (e.target as HTMLInputElement).value })} /></Field>
            {p.useClasses && <Field label="대상 반"><select class="select" value={autoT.classId} onChange={(e) => setAutoT({ ...autoT, classId: (e.target as HTMLSelectElement).value })}>
              <option value="__all">모든 반에 각각</option>{cs.map((c) => <option value={c.id}>{c.name}</option>)}</select></Field>}
          </div>
          <div class="muted small">동일한 팀 이름이 여러 반에 있어도 각 팀은 고유 ID로 독립 관리됩니다.</div>
          <div class="btn-row"><button class="btn primary" disabled={busy} onClick={genTeams}>팀 생성</button></div>
        </section>
      </div>
      </details>
      {groups.map((g) => (
        <section class="card">
          <div class="card-head">
            {g.cls ? <ClassHeader p={p} c={g.cls} teams={teams} /> : <h3>{p.useClasses ? '반 미지정 팀' : '팀 목록'}</h3>}
            <button class="btn sm" disabled={busy} onClick={() => run(() => addTeams(p.id, g.cls?.id ?? null, [`${g.teams.length + 1}조`], g.teams.length), '팀을 추가했습니다.')}>＋ 팀 추가</button>
          </div>
          <div class="table-wrap"><table class="table team-table">
            <thead><tr><th style="width:170px">팀 이름</th><th>주제</th>{p.useClasses && <th style="width:130px">반 이동</th>}<th style="width:70px" /></tr></thead>
            <tbody>
              {g.teams.length === 0 && <tr><td colSpan={4} class="muted">팀이 없습니다.</td></tr>}
              {[...g.teams].sort((a, b) => a.order - b.order).map((t) => <TeamRow p={p} t={t} classes={cs} />)}
            </tbody>
          </table></div>
        </section>
      ))}
    </div>
  );
}

function ClassHeader({ p, c, teams }: { p: Project; c: ClassItem; teams: Team[] }) {
  const [name, setName] = useState(c.name);
  const [exp, setExp] = useState(c.expectedParticipants == null ? '' : String(c.expectedParticipants));
  useEffect(() => { setName(c.name); setExp(c.expectedParticipants == null ? '' : String(c.expectedParticipants)); }, [c.name, c.expectedParticipants]);
  const save = async () => {
    if (!name.trim()) { setName(c.name); return; }
    const e = exp === '' ? null : Number(exp);
    if (name === c.name && e === c.expectedParticipants) return;
    try { await saveClass(p.id, { ...c, name: name.trim(), expectedParticipants: e }); toast('반 정보가 저장되었습니다.', 'success'); }
    catch (x: any) { toast('저장 실패: ' + (x?.code || ''), 'error'); }
  };
  const del = async () => {
    const n = teams.filter((t) => t.classId === c.id).length;
    if (!(await confirmDialog({ title: '반 삭제', danger: true, message: `"${c.name}"과 소속 팀 ${n}개를 삭제합니다. 이미 시작된 회차의 기록에는 영향이 없습니다.` }))) return;
    try { await deleteClass(p.id, c, teams); toast('삭제되었습니다.'); } catch (x: any) { toast('삭제 실패: ' + (x?.code || ''), 'error'); }
  };
  return (
    <div class="row" style="flex:1">
      <input class="input" style="max-width:200px;font-weight:700" aria-label="반 이름" value={name} maxLength={60} onInput={(e) => setName((e.target as HTMLInputElement).value)} onBlur={save} />
      <label class="row small muted">예상 인원 <input class="input" style="width:90px" type="number" min={0} aria-label="반 예상 인원" value={exp} onInput={(e) => setExp((e.target as HTMLInputElement).value)} onBlur={save} /></label>
      <button class="btn ghost sm" onClick={del} aria-label={`${c.name} 삭제`}>삭제</button>
    </div>
  );
}

function TeamRow({ p, t, classes }: { p: Project; t: Team; classes: ClassItem[] }) {
  const [v, setV] = useState(t);
  useEffect(() => setV(t), [t.name, t.description, t.classId, t.order]);
  const save = async (next: Team) => {
    if (!next.name.trim()) { setV(t); return; }
    if (next.name === t.name && next.description === t.description && next.classId === t.classId && next.order === t.order) return;
    try { await saveTeam(p.id, next); } catch (x: any) { toast('저장 실패: ' + (x?.code || ''), 'error'); }
  };
  return (
    <tr>
      <td><input class="input" aria-label="팀 이름" value={v.name} maxLength={60} onInput={(e) => setV({ ...v, name: (e.target as HTMLInputElement).value })} onBlur={() => save(v)} /></td>
      <td><input class="input" aria-label="팀 주제" placeholder="예: 업무 자동화 아이디어" maxLength={200} value={v.description} onInput={(e) => setV({ ...v, description: (e.target as HTMLInputElement).value })} onBlur={() => save(v)} /></td>
      {p.useClasses && <td><select class="select" aria-label="소속 반" value={v.classId || ''} onChange={(e) => { const n = { ...v, classId: (e.target as HTMLSelectElement).value || null }; setV(n); save(n); }}>
        <option value="">-</option>{classes.map((c) => <option value={c.id}>{c.name}</option>)}</select></td>}
      <td><button class="btn ghost sm" aria-label={`${t.name} 삭제`} onClick={async () => {
        if (await confirmDialog({ title: '팀 삭제', message: `"${t.name}" 팀을 삭제합니다.`, danger: true })) deleteTeam(p.id, t).catch(() => toast('삭제 실패', 'error'));
      }}>삭제</button></td>
    </tr>
  );
}

function ProjectBallots({ p, ballots, classes, teams }: { p: Project; ballots: Ballot[]; classes: ClassItem[]; teams: Team[] }) {
  const [creating, setCreating] = useState(false);
  const create = () => setCreating(true);
  return (
    <section class="card">
      <div class="card-head"><h3>투표 목록</h3><span class="muted small">여러 투표를 동시에 또는 순차로 운영할 수 있습니다</span><div class="spacer" /><button class="btn primary sm" onClick={create}>＋ 새 투표</button></div>
      {creating && <QuickBallotForm p={p} classes={classes} teams={teams} order={ballots.length} onClose={() => setCreating(false)} />}
      <div class="table-wrap"><table class="table">
        <thead><tr><th>상태</th><th>투표</th><th>방식</th><th class="num">후보</th><th class="num">회차</th><th /></tr></thead>
        <tbody>
          {ballots.length === 0 && <tr><td colSpan={6} class="empty">투표가 없습니다. [＋ 새 투표]를 누르세요.</td></tr>}
          {ballots.map((b) => (
            <tr>
              <td><StatusBadge s={ballotStatus(b)} /></td>
              <td><a href={`#/ballots/${b.id}`} style="font-weight:700;color:var(--text);text-decoration:none">{b.title}</a></td>
              <td>{{ single: '단일', multi: b.selectionRule === 'exact' ? `복수(정확히 ${b.maxSelections})` : `복수(최대 ${b.maxSelections})`, rank: `순위(${b.rankWeights.join('/')})` }[b.votingMode]}</td>
              <td class="num">{b.candidates.length}</td>
              <td class="num">{b.currentRoundNumber || 0}</td>
              <td><div class="btn-row"><a class="btn sm" href={`#/ballots/${b.id}/operate`}>진행·QR</a><a class="btn sm" href={`#/ballots/${b.id}/results`}>결과</a></div></td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </section>
  );
}

export function QrPanel({ url, caption, filename }: { url: string; caption: string; filename: string }) {
  const [img, setImg] = useState('');
  useEffect(() => { qrDataUrl(url, 400).then(setImg); }, [url]);
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); toast('URL이 복사되었습니다.', 'success'); }
    catch { toast('복사할 수 없습니다. URL을 길게 눌러 복사하세요.'); }
  };
  const png = async () => downloadBlob(await qrPngBlob(url, 1024, caption), safeFilename(filename) + '_QR.png');
  return (
    <div class="row" style="align-items:flex-start;gap:20px">
      <div class="qr-box">{img ? <img src={img} alt={`${caption} QR 코드`} /> : <div style="width:200px;height:200px" />}</div>
      <div class="stack" style="flex:1;min-width:240px">
        <div class="url-line"><input class="input" readOnly value={url} aria-label="참여 URL" onFocus={(e) => (e.target as HTMLInputElement).select()} /></div>
        <div class="btn-row">
          <button class="btn" onClick={copy}>URL 복사</button>
          <button class="btn" onClick={png}>PNG 다운로드</button>
          <a class="btn" href={url} target="_blank" rel="noopener">참여 화면 열기</a>
        </div>
        <p class="muted small">이 URL은 투표 회차가 바뀌거나 사이트를 재배포해도 변하지 않습니다.</p>
      </div>
    </div>
  );
}

function ProjectQr({ p, ballots }: { p: Project; ballots: Ballot[] }) {
  const url = appUrl('vote.html', { p: p.id });
  const board = appUrl('display.html', { mode: 'board', p: p.id });
  return (
    <div class="stack">
      <section class="card card-pad stack">
        <h3>행사 공통 QR</h3>
        <p class="muted small">진행 중인 투표가 하나면 바로 투표 화면으로, 여러 개면 목록으로 연결됩니다. 현재 진행 중: {ballots.filter((b) => ballotStatus(b) === 'open').length}개</p>
        <QrPanel url={url} caption={p.title} filename={p.title} />
        <div class="btn-row"><a class="btn primary" href={board} target="_blank" rel="noopener">공통 QR 현황판(전체 화면) 열기</a></div>
      </section>
    </div>
  );
}

export function History({ projectId, targetId }: { projectId?: string; targetId?: string }) {
  const logs = useLogs(500);
  const list = logs.data.filter((l) => (!projectId || l.projectId === projectId) && (!targetId || l.targetId === targetId));
  return (
    <section class="card">
      <div class="table-wrap"><table class="table">
        <thead><tr><th>일시</th><th>작업</th><th>내용</th><th>관리자</th></tr></thead>
        <tbody>
          {logs.loading && <tr><td colSpan={4} class="empty"><span class="spinner" /></td></tr>}
          {!logs.loading && list.length === 0 && <tr><td colSpan={4} class="empty">기록이 없습니다.</td></tr>}
          {list.map((l) => <tr><td class="small" style="white-space:nowrap">{fmtDateTime(l.timestamp?.toMillis?.())}</td><td class="mono small">{l.action}</td><td>{l.changeSummary}</td><td class="small">{l.administratorEmail}</td></tr>)}
        </tbody>
      </table></div>
    </section>
  );
}
