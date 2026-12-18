import { useState } from 'preact/hooks';
import type { Project } from '../../lib/types';
import { useLogs } from '../data';
import { fmtDateTime } from '../../lib/domain';
import { buildXlsx } from '../../lib/export';
import { downloadBlob } from '../../lib/ui';

export function LogsPage({ projects }: { projects: Project[] }) {
  const logs = useLogs(1000);
  const [q, setQ] = useState('');
  const [pid, setPid] = useState('');
  const list = logs.data.filter((l) => (!pid || l.projectId === pid) && (!q || `${l.action} ${l.changeSummary} ${l.administratorEmail}`.toLowerCase().includes(q.toLowerCase())));
  const pname = (id: string | null) => (id ? projects.find((p) => p.id === id)?.title || '(삭제됨)' : '-');
  const exportX = () => downloadBlob(buildXlsx([{ name: '작업 이력', widths: [18, 22, 24, 60, 24], rows: [['일시', '작업', '프로젝트', '내용', '관리자'], ...list.map((l) => [fmtDateTime(l.timestamp?.toMillis?.()), l.action, pname(l.projectId), l.changeSummary, l.administratorEmail])] }]), `작업이력_${new Date().toISOString().slice(0, 10)}.xlsx`);
  return (
    <div>
      <div class="page-head"><div><h2>작업 이력</h2><div class="sub">모든 관리자 작업 기록 (수정·삭제 불가)</div></div><div class="spacer" /><button class="btn" onClick={exportX}>⬇ XLSX</button></div>
      <div class="filters">
        <input class="input" type="search" placeholder="작업·내용 검색" aria-label="이력 검색" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
        <select class="select" aria-label="프로젝트" value={pid} onChange={(e) => setPid((e.target as HTMLSelectElement).value)}>
          <option value="">전체 프로젝트</option>{projects.map((p) => <option value={p.id}>{p.title}</option>)}
        </select>
      </div>
      <div class="card"><div class="table-wrap"><table class="table">
        <thead><tr><th>일시</th><th>작업</th><th>프로젝트</th><th>내용</th><th>관리자</th></tr></thead>
        <tbody>
          {logs.loading && <tr><td colSpan={5} class="empty"><span class="spinner" /></td></tr>}
          {!logs.loading && list.length === 0 && <tr><td colSpan={5} class="empty">기록이 없습니다.</td></tr>}
          {list.map((l) => <tr><td class="small" style="white-space:nowrap">{fmtDateTime(l.timestamp?.toMillis?.())}</td><td class="mono small">{l.action}</td><td class="small">{pname(l.projectId)}</td><td>{l.changeSummary}</td><td class="small">{l.administratorEmail}</td></tr>)}
        </tbody>
      </table></div></div>
    </div>
  );
}
