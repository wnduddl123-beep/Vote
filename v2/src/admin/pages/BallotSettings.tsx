import { useEffect, useState } from 'preact/hooks';
import type { Ballot, Candidate, CandidateType, ClassItem, Project, Team } from '../../lib/types';
import { saveBallot } from '../data';
import { Field, Seg, toast } from '../../lib/ui';
import { CAND_TYPE_LABEL, selectionBounds, uid, buildRoundRules, ConfigError } from '../../lib/domain';
import { defaultBoard } from '../../lib/domain';

export function BallotSettings({ b, p, classes, teams }: { b: Ballot; p: Project; classes: ClassItem[]; teams: Team[] }) {
  const [f, setF] = useState<Ballot>(b);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!dirty) setF(b); }, [b]);
  const locked = !!b.currentRoundId && b.currentStatus !== 'draft';
  const up = (patch: Partial<Ballot>) => { setF({ ...f, ...patch }); setDirty(true); };
  const cs = [...classes].sort((a, c) => a.order - c.order);
  const bounds = selectionBounds(f, f.candidates.length || 1);

  let configErr: string | null = null;
  try { if (f.candidates.length) buildRoundRules({ ballot: f, useClasses: p.useClasses, classes, teams }); else configErr = '후보를 1명 이상 추가하세요.'; }
  catch (e) { configErr = e instanceof ConfigError ? e.message : String(e); }

  const save = async () => {
    if (!f.title.trim()) { toast('투표 제목을 입력하세요.', 'error'); return; }
    setBusy(true);
    try {
      const { id, createdAt, updatedAt, ...rest } = f;
      const data: Partial<Ballot> = locked
        ? { title: f.title.trim(), description: f.description, expectedParticipants: f.expectedParticipants, winnerCount: f.winnerCount, board: f.board, scheduleStartsAt: f.scheduleStartsAt, scheduleEndsAt: f.scheduleEndsAt }
        : { ...rest, title: f.title.trim(), candidates: f.candidates.map((c, i) => ({ ...c, order: i })) };
      await saveBallot({ id: b.id, projectId: b.projectId, ...data });
      setDirty(false); toast('저장되었습니다.', 'success');
    } catch (e: any) { toast('저장 실패: ' + (e?.code || ''), 'error'); }
    finally { setBusy(false); }
  };

  const numIn = (v: string) => (v === '' ? null : Math.max(0, Number(v)));
  const dtLocal = (ms: number | null) => (ms ? new Date(ms - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
  const fromLocal = (s: string) => (s ? new Date(s).getTime() : null);

  return (
    <div class="stack">
      {locked && <div class="notice warn">현재 회차가 시작되어 <b>핵심 규칙(후보·방식·선택 수·범위·본인 팀 제한)</b>이 잠겨 있습니다. 변경하려면 회차를 종료한 뒤 "운영 → 새 회차"를 준비하세요. 제목·설명·예상 인원·수상 수·현황판 설정은 변경할 수 있습니다.</div>}
      {!locked && b.candidateFilter && <div class="notice info">동점 후보 재투표 준비 중: 다음 회차는 후보 {b.candidateFilter.length}명으로 제한됩니다.</div>}
      <section class="card card-pad stack">
        <h3>기본 정보</h3>
        <Field label="투표 제목 *"><input class="input" maxLength={120} value={f.title} onInput={(e) => up({ title: (e.target as HTMLInputElement).value })} /></Field>
        <Field label="안내 문구 (참여자 화면 표시)"><textarea class="textarea" value={f.description} onInput={(e) => up({ description: (e.target as HTMLTextAreaElement).value })} /></Field>
        <div class="grid c3">
          <Field label="투표 대상"><select class="select" disabled={locked} value={f.targetType} onChange={(e) => up({ targetType: (e.target as HTMLSelectElement).value as CandidateType })}>
            {(Object.keys(CAND_TYPE_LABEL) as CandidateType[]).map((k) => <option value={k}>{CAND_TYPE_LABEL[k]}</option>)}</select></Field>
          <Field label="예상 참여 인원" hint="비우면 프로젝트/반 설정 사용"><input class="input" type="number" min={0} value={f.expectedParticipants ?? ''} onInput={(e) => up({ expectedParticipants: numIn((e.target as HTMLInputElement).value) })} /></Field>
          <Field label="수상 수"><input class="input" type="number" min={1} max={20} value={f.winnerCount} onInput={(e) => up({ winnerCount: Math.max(1, Math.min(20, Number((e.target as HTMLInputElement).value) || 1)) })} /></Field>
        </div>
      </section>

      <section class="card card-pad stack">
        <h3>투표 방식</h3>
        <Seg disabled={locked} label="투표 방식" value={f.votingMode} onChange={(v) => up({ votingMode: v })}
          options={[{ value: 'single', label: '단일 선택' }, { value: 'multi', label: '복수 선택' }, { value: 'rank', label: '순위 투표' }]} />
        {f.votingMode === 'multi' && (
          <div class="grid c3">
            <Field label="선택 규칙"><select class="select" disabled={locked} value={f.selectionRule} onChange={(e) => up({ selectionRule: (e.target as HTMLSelectElement).value as any })}>
              <option value="exact">정확히 N개</option><option value="max">최대 N개</option></select></Field>
            <Field label="N"><input class="input" disabled={locked} type="number" min={1} value={f.maxSelections} onInput={(e) => up({ maxSelections: Math.max(1, Number((e.target as HTMLInputElement).value) || 1) })} /></Field>
          </div>
        )}
        {f.votingMode === 'rank' && (
          <Field label="순위별 배점 (1위부터, 쉼표 구분)" hint="예: 5,3,1 → 1위 5점, 2위 3점, 3위 1점. 순위 개수만큼 선택합니다.">
            <input class="input" disabled={locked} value={f.rankWeights.join(',')} onChange={(e) => up({ rankWeights: (e.target as HTMLInputElement).value.split(/[,\s/]+/).map(Number).filter((x) => x > 0).slice(0, 10) })} />
          </Field>
        )}
        <div class="muted small">참여자 선택 수: {bounds.min === bounds.max ? `${bounds.min}개` : `${bounds.min}~${bounds.max}개`} · 동일 후보 중복 선택 불가</div>
      </section>

      <section class="card card-pad stack">
        <h3>참여 범위</h3>
        {p.useClasses ? (
          <>
            <Seg disabled={locked} label="참여 범위" value={f.scope === 'none' ? 'all' : f.scope} onChange={(v) => up({ scope: v })}
              options={[{ value: 'same', label: '동일 반' }, { value: 'selected', label: '지정 복수 반' }, { value: 'all', label: '전체 반' }]} />
            {f.scope === 'same' && <Field label="대상 반"><select class="select" disabled={locked} value={f.scopeClassId || ''} onChange={(e) => up({ scopeClassId: (e.target as HTMLSelectElement).value || null })}>
              <option value="">선택</option>{cs.map((c) => <option value={c.id}>{c.name}</option>)}</select></Field>}
            {f.scope === 'selected' && <div class="row">{cs.map((c) => (
              <label class="check"><input type="checkbox" disabled={locked} checked={f.eligibleClassIds.includes(c.id)}
                onChange={(e) => up({ eligibleClassIds: (e.target as HTMLInputElement).checked ? [...f.eligibleClassIds, c.id] : f.eligibleClassIds.filter((x) => x !== c.id) })} /> {c.name}</label>))}</div>}
            <p class="muted small">참여자는 소속 반을 직접 선택합니다. 교육생·심사위원은 동일 배점입니다.</p>
          </>
        ) : <p class="muted small">이 프로젝트는 반을 사용하지 않습니다 — 누구나 참여할 수 있습니다.</p>}
        <label class="check"><input type="checkbox" disabled={locked} checked={f.excludeOwnTeam} onChange={(e) => up({ excludeOwnTeam: (e.target as HTMLInputElement).checked })} /> 본인 팀 투표 제한</label>
        {f.excludeOwnTeam && <div class="notice warn small">참여자가 소속 팀을 직접 선택하고, 본인 팀 후보는 비활성화되며 서버에서도 거부됩니다. 단, <b>실제 소속 여부는 검증할 수 없습니다</b>(허위 선택 가능). 후보에 팀을 연결해야 제한이 적용됩니다.</div>}
      </section>

      <Candidates f={f} up={up} locked={locked} p={p} classes={cs} teams={teams} />

      <section class="card card-pad stack">
        <h3>예약 기본값</h3>
        <p class="muted small">"운영" 탭에서 예약 시작 시 기본값으로 사용됩니다. 종료 시각이 지나면 서버에서 제출이 자동 차단됩니다.</p>
        <div class="grid c2">
          <Field label="시작 일시"><input class="input" type="datetime-local" value={dtLocal(f.scheduleStartsAt)} onInput={(e) => up({ scheduleStartsAt: fromLocal((e.target as HTMLInputElement).value) })} /></Field>
          <Field label="종료 일시"><input class="input" type="datetime-local" value={dtLocal(f.scheduleEndsAt)} onInput={(e) => up({ scheduleEndsAt: fromLocal((e.target as HTMLInputElement).value) })} /></Field>
        </div>
      </section>

      <BoardSettings f={f} up={up} />

      <div class="save-bar card">
        {configErr ? <span class="small" style="color:var(--danger)">⚠ {configErr}</span> : <span class="small muted">{dirty ? '저장하지 않은 변경 사항이 있습니다.' : '모든 변경 사항이 저장되었습니다.'}</span>}
        <div class="spacer" />
        <button class="btn" disabled={!dirty || busy} onClick={() => { setF(b); setDirty(false); }}>되돌리기</button>
        <button class="btn primary" disabled={!dirty || busy} onClick={save}>저장</button>
      </div>
    </div>
  );
}

function Candidates({ f, up, locked, p, classes, teams }: { f: Ballot; up: (x: Partial<Ballot>) => void; locked: boolean; p: Project; classes: ClassItem[]; teams: Team[] }) {
  const list = f.candidates;
  const set = (i: number, patch: Partial<Candidate>) => up({ candidates: list.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const add = () => up({ candidates: [...list, { id: uid('c'), name: '', description: '', type: f.targetType, teamId: null, classId: null, order: list.length }] });
  const move = (i: number, d: number) => {
    const j = i + d; if (j < 0 || j >= list.length) return;
    const n = [...list]; [n[i], n[j]] = [n[j], n[i]]; up({ candidates: n });
  };
  const importTeams = () => {
    const existing = new Set(list.map((c) => c.teamId).filter(Boolean));
    const scopeIds = !p.useClasses ? null : f.scope === 'same' ? [f.scopeClassId] : f.scope === 'selected' ? f.eligibleClassIds : null;
    const src = [...teams]
      .filter((t) => !existing.has(t.id))
      .filter((t) => !scopeIds || (t.classId && scopeIds.includes(t.classId)))
      .sort((a, b) => (classes.findIndex((c) => c.id === a.classId) - classes.findIndex((c) => c.id === b.classId)) || a.order - b.order);
    if (!src.length) { toast('불러올 팀이 없습니다.'); return; }
    up({ candidates: [...list, ...src.map((t, i) => ({ id: uid('c'), name: t.name, description: t.description || '', type: 'team' as CandidateType, teamId: t.id, classId: t.classId, order: list.length + i }))] });
    toast(`${src.length}개 팀을 후보로 불러왔습니다.`, 'success');
  };
  const teamLabel = (t: Team) => (p.useClasses ? `${classes.find((c) => c.id === t.classId)?.name || '?'} ${t.name}` : t.name);
  return (
    <section class="card card-pad stack">
      <div class="row"><h3>후보 ({list.length})</h3><div class="spacer" />
        <button class="btn sm" disabled={locked} onClick={importTeams}>팀에서 불러오기</button>
        <button class="btn sm primary" disabled={locked} onClick={add}>＋ 후보 추가</button></div>
      <div>
        {list.length === 0 && <div class="empty">후보가 없습니다.</div>}
        {list.map((c, i) => (
          <div class="cand-row">
            <span class="ord">{i + 1}</span>
            <input class="input" disabled={locked} placeholder="후보명 *" aria-label={`${i + 1}번 후보명`} value={c.name} maxLength={80} onInput={(e) => set(i, { name: (e.target as HTMLInputElement).value })} />
            <input class="input" disabled={locked} placeholder="설명 (선택)" aria-label={`${i + 1}번 설명`} value={c.description} maxLength={200} onInput={(e) => set(i, { description: (e.target as HTMLInputElement).value })} />
            <select class="select" disabled={locked} aria-label={`${i + 1}번 유형`} value={c.type} onChange={(e) => set(i, { type: (e.target as HTMLSelectElement).value as CandidateType })}>
              {(Object.keys(CAND_TYPE_LABEL) as CandidateType[]).map((k) => <option value={k}>{CAND_TYPE_LABEL[k]}</option>)}</select>
            <select class="select" disabled={locked} aria-label={`${i + 1}번 연결 팀`} value={c.teamId || ''} onChange={(e) => {
              const tid = (e.target as HTMLSelectElement).value || null; const t = teams.find((x) => x.id === tid);
              set(i, { teamId: tid, classId: t ? t.classId : c.classId });
            }}>
              <option value="">팀 연결 없음</option>{teams.map((t) => <option value={t.id}>{teamLabel(t)}</option>)}</select>
            <div class="btn-row" style="flex-wrap:nowrap">
              {p.useClasses && !c.teamId && <select class="select" disabled={locked} aria-label={`${i + 1}번 반`} style="width:90px" value={c.classId || ''} onChange={(e) => set(i, { classId: (e.target as HTMLSelectElement).value || null })}>
                <option value="">반 -</option>{classes.map((x) => <option value={x.id}>{x.name}</option>)}</select>}
              <button class="btn ghost sm" disabled={locked || i === 0} aria-label="위로" onClick={() => move(i, -1)}>↑</button>
              <button class="btn ghost sm" disabled={locked || i === list.length - 1} aria-label="아래로" onClick={() => move(i, 1)}>↓</button>
              <button class="btn ghost sm" disabled={locked} aria-label="삭제" onClick={() => up({ candidates: list.filter((_, j) => j !== i) })}>✕</button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function BoardSettings({ f, up }: { f: Ballot; up: (x: Partial<Ballot>) => void }) {
  const bd = { ...defaultBoard(), ...(f.board || {}) };
  const set = (k: keyof typeof bd, v: any) => up({ board: { ...bd, [k]: v } });
  const items: [keyof typeof bd, string][] = [['showEventName', '행사명'], ['showBallotTitle', '투표명'], ['showQr', 'QR'], ['showGuide', '안내 문구'], ['showCount', '참여 인원'], ['showExpected', '예상 인원'], ['showRate', '참여율'], ['showTime', '남은 시간'], ['showStatus', '상태']];
  return (
    <section class="card card-pad stack">
      <h3>QR 현황판 표시 항목</h3>
      <div class="row">{items.map(([k, l]) => <label class="check"><input type="checkbox" checked={!!bd[k]} onChange={(e) => set(k, (e.target as HTMLInputElement).checked)} /> {l}</label>)}</div>
      <Field label="안내 문구"><input class="input" value={bd.guideText} onInput={(e) => set('guideText', (e.target as HTMLInputElement).value)} /></Field>
      <p class="muted small">예상 인원이 없으면 참여율은 자동으로 숨겨집니다. 현황판에는 득표 순위가 표시되지 않습니다.</p>
    </section>
  );
}
