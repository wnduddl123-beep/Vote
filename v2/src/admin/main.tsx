import { render } from 'preact';
import { useEffect, useState, useMemo } from 'preact/hooks';
import type { User } from 'firebase/auth';
import '../styles/base.css';
import '../styles/admin.css';
import { watchAuth, logout, isRegisteredAdmin, authTimeMs, SESSION_MAX_MS, displayId } from './auth';
import { Login } from './Login';
import { getSettings, useProjects, useBallots } from './data';
import { applyColorScheme, toast } from '../lib/ui';
import { Dashboard } from './pages/Dashboard';
import { ProjectDetail } from './pages/Projects';
import { BallotsPage } from './pages/Ballots';
import { BallotDetail } from './pages/BallotDetail';
import { PickBallot } from './pages/PickBallot';
import { EventsHome, LivePage, QuickEventForm } from './pages/Quick';
import { LogsPage } from './pages/Logs';
import { SettingsPage } from './pages/Settings';
import { useRoute, navigate } from './router';
import { APP_VERSION, USE_EMULATOR } from '../lib/config';

type Scheme = 'light' | 'dark' | 'system';
const getScheme = (): Scheme => (localStorage.getItem('v2.scheme') as Scheme) || 'system';
applyColorScheme(getScheme());

function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => watchAuth(async (u) => {
    if (u && !u.isAnonymous && (await isRegisteredAdmin(u.uid))) {
      const at = await authTimeMs();
      if (Date.now() - at > SESSION_MAX_MS) { await logout('세션이 만료되었습니다. 다시 로그인하세요.'); return; }
      setIsAdmin(true); setUser(u);
    } else { setIsAdmin(false); setUser(u ? u : null); }
  }), []);
  if (user === undefined) return <div class="center-screen"><span class="spinner" /></div>;
  if (!user || !isAdmin) return <Login />;
  return <Shell user={user} />;
}

const MENU = [
  { path: '/', label: '행사', icon: '▤' },
  { path: '/live', label: '진행 중', icon: '●' },
  { path: '/settings', label: '설정', icon: '⚙' },
];

function Shell({ user }: { user: User }) {
  const route = useRoute();
  const [scheme, setScheme] = useState<Scheme>(getScheme());
  const [navOpen, setNavOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [newEvent, setNewEvent] = useState(false);
  const projects = useProjects();
  const ballots = useBallots();
  useIdleLogout();

  useEffect(() => { setNavOpen(false); }, [route.path]);
  const toggleScheme = () => {
    const next: Scheme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    localStorage.setItem('v2.scheme', next); applyColorScheme(next); setScheme(next);
  };
  const results = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return [];
    const ps = projects.data.filter((p) => [p.title, p.courseName, p.eventName, p.cohort].join(' ').toLowerCase().includes(q)).slice(0, 5)
      .map((p) => ({ label: p.title, sub: '행사', href: `/projects/${p.id}` }));
    const bs = ballots.data.filter((b) => b.title.toLowerCase().includes(q)).slice(0, 6)
      .map((b) => ({ label: b.title, sub: '투표 · ' + (projects.data.find((p) => p.id === b.projectId)?.title || ''), href: `/ballots/${b.id}` }));
    return [...ps, ...bs];
  }, [search, projects.data, ballots.data]);

  const seg = route.segments;
  let page;
  if (route.path === '/') page = <EventsHome projects={projects.data} ballots={ballots.data} loading={projects.loading} />;
  else if (seg[0] === 'live') page = <LivePage projects={projects.data} ballots={ballots.data} />;
  else if (seg[0] === 'dashboard') page = <Dashboard projects={projects.data} ballots={ballots.data} />;
  else if (seg[0] === 'projects' && seg[1]) page = <ProjectDetail id={seg[1]} tab={seg[2]} projects={projects.data} ballots={ballots.data} />;
  else if (seg[0] === 'projects') page = <EventsHome projects={projects.data} ballots={ballots.data} loading={projects.loading} />;
  else if (seg[0] === 'ballots' && seg[1]) page = <BallotDetail id={seg[1]} tab={seg[2]} projects={projects.data} />;
  else if (seg[0] === 'ballots') page = <BallotsPage projects={projects.data} ballots={ballots.data} />;
  else if (seg[0] === 'results') page = <PickBallot title="결과" tab="results" projects={projects.data} ballots={ballots.data} />;
  else if (seg[0] === 'ceremony') page = <PickBallot title="시상식" tab="ceremony" projects={projects.data} ballots={ballots.data} />;
  else if (seg[0] === 'logs') page = <LogsPage projects={projects.data} />;
  else if (seg[0] === 'settings') page = <div class="stack"><SettingsPage user={user} /><LogsPage projects={projects.data} /></div>;
  else page = <div class="empty">페이지를 찾을 수 없습니다.</div>;

  const active = (p: string) => (p === '/' ? (route.path === '/' || ['projects', 'ballots'].includes(seg[0])) : route.path.startsWith(p));
  return (
    <div class={`shell${navOpen ? ' nav-open' : ''}`}>
      <a class="skip" href="#main">본문 바로가기</a>
      <aside class="sidebar" aria-label="주 메뉴">
        <div class="sb-brand"><span class="brand-mark sm">V2</span><div><b>VOTE SYSTEM</b><div class="muted small">투표·시상 관리</div></div></div>
        <nav>
          {MENU.map((m) => (
            <a href={`#${m.path}`} class={active(m.path) ? 'active' : ''} aria-current={active(m.path) ? 'page' : undefined}>
              <span class="ico" aria-hidden="true">{m.icon}</span>{m.label}
            </a>
          ))}
        </nav>
        <div class="sb-foot muted small">v{APP_VERSION}{USE_EMULATOR ? ' · 에뮬레이터' : ''}</div>
      </aside>
      <div class="nav-scrim" onClick={() => setNavOpen(false)} />
      <div class="main-col">
        <header class="topbar">
          <button class="btn ghost sm menu-btn" aria-label="메뉴 열기" onClick={() => setNavOpen(!navOpen)}>☰</button>
          <div class="search">
            <input class="input" type="search" placeholder="행사·투표 검색" aria-label="검색" value={search}
              onInput={(e) => setSearch((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && results[0]) { navigate(results[0].href); setSearch(''); } }} />
            {results.length > 0 && (
              <div class="search-pop card" role="listbox">
                {results.map((r) => <a href={`#${r.href}`} onClick={() => setSearch('')}><b>{r.label}</b><span class="muted small">{r.sub}</span></a>)}
              </div>
            )}
          </div>
          <div class="spacer" />
          <button class="btn sm topbar-new" onClick={() => setNewEvent(true)}>＋ 새 행사</button>
          <button class="btn ghost sm" aria-label="라이트/다크 모드 전환" title="라이트/다크 모드" onClick={toggleScheme}>{scheme === 'dark' || document.documentElement.dataset.theme === 'dark' ? '☀' : '☾'}</button>
          <span class="muted small user-email">{displayId(user.email)}</span>
          <button class="btn sm" onClick={() => logout()}>로그아웃</button>
        </header>
        <main id="main" tabIndex={-1}>{page}</main>
        {newEvent && <QuickEventForm onClose={() => setNewEvent(false)} />}
      </div>
    </div>
  );
}

/** 자동 로그아웃: 미사용 N분 + 세션 최대 12시간 */
function useIdleLogout() {
  useEffect(() => {
    let idleMs = 30 * 60_000;
    let last = Date.now();
    let warned = false;
    getSettings().then((s) => { idleMs = Math.max(5, s.idleMinutes || 30) * 60_000; });
    const bump = () => { last = Date.now(); warned = false; };
    const evs = ['pointerdown', 'keydown', 'wheel', 'touchstart'];
    evs.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(async () => {
      const idle = Date.now() - last;
      if (idle > idleMs) { await logout('장시간 사용하지 않아 자동 로그아웃되었습니다.'); return; }
      if (!warned && idle > idleMs - 60_000) { warned = true; toast('1분 후 자동 로그아웃됩니다. 계속하려면 화면을 조작하세요.', 'info', 6000); }
      const at = await authTimeMs();
      if (at && Date.now() - at > SESSION_MAX_MS) await logout('세션이 만료되었습니다(최대 12시간). 다시 로그인하세요.');
    }, 15_000);
    return () => { clearInterval(t); evs.forEach((e) => window.removeEventListener(e, bump)); };
  }, []);
}

render(<App />, document.getElementById('app')!);
