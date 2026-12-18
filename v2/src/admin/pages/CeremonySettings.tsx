import { useEffect, useState } from 'preact/hooks';
import type { Ballot, CeremonyConfig, Project, Round } from '../../lib/types';
import { saveBallot, useFinal, tsMs } from '../data';
import { defaultCeremony, uid, fmtDateTime } from '../../lib/domain';
import { Field, Seg, toast, safeColor } from '../../lib/ui';
import { appUrl } from '../router';

export function CeremonySettings({ b, p, rounds }: { b: Ballot; p: Project; rounds: Round[] }) {
  const finalized = [...rounds].filter((r) => r.status === 'finalized').sort((a, c) => c.roundNumber - a.roundNumber);
  const [rid, setRid] = useState(finalized[0]?.id || '');
  useEffect(() => { if (!rid && finalized[0]) setRid(finalized[0].id); }, [finalized.length]);
  const final = useFinal(b.id, rid || null);
  const [c, setC] = useState<CeremonyConfig>({ ...defaultCeremony(), ...(b.ceremony || {}), eventName: b.ceremony?.eventName || p.eventName || p.title });
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (!dirty) setC({ ...defaultCeremony(), ...(b.ceremony || {}), eventName: b.ceremony?.eventName || p.eventName || p.title }); }, [b.ceremony]);
  const up = (patch: Partial<CeremonyConfig>) => { setC({ ...c, ...patch }); setDirty(true); };
  const save = async () => {
    try { await saveBallot({ id: b.id, projectId: b.projectId, ceremony: { ...c, accentColor: safeColor(c.accentColor, '#d4af37') } }); setDirty(false); toast('시상식 설정이 저장되었습니다.', 'success'); }
    catch (e: any) { toast('저장 실패: ' + (e?.code || ''), 'error'); }
  };
  const url = rid ? appUrl('display.html', { mode: 'ceremony', b: b.id, r: rid }) : '';
  const awards = [...c.awards].sort((a, z) => a.rank - z.rank);
  const setAward = (id: string, patch: Partial<{ name: string; rank: number }>) => up({ awards: c.awards.map((a) => (a.id === id ? { ...a, ...patch } : a)) });

  return (
    <div class="stack">
      <section class="card card-pad stack">
        <h3>시상식 실행</h3>
        {finalized.length === 0
          ? <div class="notice warn">확정된 결과가 없습니다. "결과·확정" 탭에서 결과를 확정한 뒤 시상식을 진행할 수 있습니다.</div>
          : <>
            <div class="row">
              <label class="small muted" for="cer-round">회차</label>
              <select id="cer-round" class="select" style="width:auto" value={rid} onChange={(e) => setRid((e.target as HTMLSelectElement).value)}>
                {finalized.map((r) => <option value={r.id}>{r.roundNumber}회차 (확정 {fmtDateTime(tsMs(r.finalizedAt))})</option>)}</select>
              {final.data && <span class="muted small">수상 {final.data.winners.length}개 · 버전 {final.data.version}</span>}
            </div>
            <div class="btn-row">
              <a class="btn primary lg" href={url} target="_blank" rel="noopener" onClick={() => { if (dirty) toast('저장하지 않은 설정은 반영되지 않습니다. 먼저 저장하세요.', 'error'); }}>★ 시상식 화면 열기 (새 창)</a>
            </div>
            <p class="muted small">발표 화면에서 F 키 또는 전체 화면 버튼으로 16:9 전체 화면 전환. 다음 단계: → / Space / Enter / PageDown / 클릭(프레젠터 리모컨 호환), 이전: ← / PageUp. 소리는 화면을 한 번 클릭한 뒤 재생됩니다.</p>
          </>}
      </section>

      <section class="card card-pad stack">
        <h3>테마</h3>
        <Seg value={c.theme} onChange={(v) => up({ theme: v, accentColor: v === 'A' ? '#d4af37' : v === 'B' ? '#8b5cf6' : '#2f5bea' })} label="테마 빠른 선택"
          options={[{ value: 'A', label: 'A 블랙골드' }, { value: 'B', label: 'B 퍼플블루' }, { value: 'C', label: 'C 화이트 기업형' }]} />
        <p class="muted small">기본: 상 이름 먼저 공개 → 3위부터 1위 순서 → 시상대 화면, 효과음·콘페티 켜짐. 바꾸려면 아래 세부 설정을 여세요.</p>
      </section>

      <details class="gen-box" id="cer-adv">
        <summary>세부 설정 (문구 · 상 이름 · 발표 방식 · 표시 항목)</summary>
        <div class="stack" style="margin-top:12px">
      <section class="card card-pad stack">
        <h3>표시 문구</h3>
        <div class="grid c2">
          <Field label="제목"><input class="input" value={c.title} onInput={(e) => up({ title: (e.target as HTMLInputElement).value })} /></Field>
          <Field label="부제"><input class="input" value={c.subtitle} onInput={(e) => up({ subtitle: (e.target as HTMLInputElement).value })} /></Field>
          <Field label="행사명"><input class="input" value={c.eventName} onInput={(e) => up({ eventName: (e.target as HTMLInputElement).value })} /></Field>
          <Field label="축하 문구"><input class="input" value={c.congratsText} onInput={(e) => up({ congratsText: (e.target as HTMLInputElement).value })} /></Field>
        </div>
      </section>

      <section class="card card-pad stack">
        <div class="row"><h3>상 구성</h3><div class="spacer" /><button class="btn sm" onClick={() => up({ awards: [...c.awards, { id: uid('aw'), name: `${c.awards.length + 1}위 상`, rank: c.awards.length + 1 }] })}>＋ 상 추가</button></div>
        <p class="muted small">각 상은 최종 순위에 연결됩니다. 공동 수상 시 해당 순위의 후보가 모두 수상합니다. 투표의 "수상 수"({b.winnerCount}) 범위 밖의 상은 표시되지 않습니다.</p>
        {awards.map((a) => (
          <div class="row">
            <input class="input" style="max-width:240px" aria-label="상 이름" value={a.name} onInput={(e) => setAward(a.id, { name: (e.target as HTMLInputElement).value })} />
            <label class="row small">순위 <input class="input" style="width:80px" type="number" min={1} aria-label="연결 순위" value={a.rank} onInput={(e) => setAward(a.id, { rank: Math.max(1, Number((e.target as HTMLInputElement).value) || 1) })} /></label>
            <button class="btn ghost sm" onClick={() => up({ awards: c.awards.filter((x) => x.id !== a.id) })}>삭제</button>
          </div>
        ))}
      </section>

      <section class="card card-pad stack">
        <h3>색상 · 발표 방식</h3>
        <div class="grid c2">
          <Field label="포인트 색상"><div class="row"><input type="color" aria-label="포인트 색상" value={safeColor(c.accentColor, '#d4af37')} onInput={(e) => up({ accentColor: (e.target as HTMLInputElement).value })} style="width:48px;height:40px;border:0;background:none" /><span class="mono small">{c.accentColor}</span></div></Field>
          <Field label="발표 방식"><Seg value={c.revealMode} onChange={(v) => up({ revealMode: v })} label="발표 방식"
            options={[{ value: 'nameFirst', label: '상 이름 먼저 → 수상자' }, { value: 'sequential', label: '순차 공개' }, { value: 'simultaneous', label: '동시 공개' }]} /></Field>
          <Field label="발표 순서"><Seg value={c.revealOrder} onChange={(v) => up({ revealOrder: v })} label="발표 순서"
            options={[{ value: 'ascending', label: '하위 → 1위 (예: 3위→2위→1위)' }, { value: 'descending', label: '1위 → 하위' }]} /></Field>
          <Field label="최종 화면"><Seg value={c.finalLayout} onChange={(v) => up({ finalLayout: v })} label="최종 화면"
            options={[{ value: 'podium', label: '시상대형' }, { value: 'cards', label: '카드형' }]} /></Field>
        </div>
        <div class="row">
          <label class="check"><input type="checkbox" checked={c.showScore} onChange={(e) => up({ showScore: (e.target as HTMLInputElement).checked })} /> 점수 표시</label>
          <label class="check"><input type="checkbox" checked={c.showPercent} onChange={(e) => up({ showPercent: (e.target as HTMLInputElement).checked })} /> 득표율 표시</label>
          <label class="check"><input type="checkbox" checked={c.showVotes} onChange={(e) => up({ showVotes: (e.target as HTMLInputElement).checked })} /> 득표 수 표시</label>
          <label class="check"><input type="checkbox" checked={c.sound} onChange={(e) => up({ sound: (e.target as HTMLInputElement).checked })} /> 효과음</label>
          <label class="check"><input type="checkbox" checked={c.animation} onChange={(e) => up({ animation: (e.target as HTMLInputElement).checked })} /> 애니메이션·콘페티</label>
          <label class="check"><input type="checkbox" checked={c.showAllResults} onChange={(e) => up({ showAllResults: (e.target as HTMLInputElement).checked })} /> 마지막에 전체 결과 표시</label>
        </div>
        <p class="muted small">시스템 "동작 줄이기(모션 감소)" 설정이 켜진 기기에서는 애니메이션이 자동으로 최소화됩니다.</p>
      </section>
        </div>
      </details>
      <div class="save-bar card"><span class="small muted">{dirty ? '저장하지 않은 변경 사항이 있습니다.' : '저장됨'}</span><div class="spacer" />
        <button class="btn primary" disabled={!dirty} onClick={save}>저장</button></div>
    </div>
  );
}
