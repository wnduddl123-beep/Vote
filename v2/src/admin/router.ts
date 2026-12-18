import { useEffect, useState } from 'preact/hooks';

export interface Route { path: string; segments: string[]; query: URLSearchParams }

function parse(): Route {
  const h = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = h.split('?');
  return { path, segments: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(qs || '') };
}

export function useRoute(): Route {
  const [r, setR] = useState(parse());
  useEffect(() => {
    const f = () => { setR(parse()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    return () => window.removeEventListener('hashchange', f);
  }, []);
  return r;
}

export function navigate(path: string) { location.hash = path; }

/** 참여자/발표 화면 URL (재배포·회차 변경 후에도 동일: 프로젝트/투표 ID 기반) */
export function appUrl(page: 'vote.html' | 'display.html', params: Record<string, string>) {
  const base = new URL('.', location.href);
  const u = new URL(page, base);
  Object.entries(params).forEach(([k, v]) => u.searchParams.set(k, v));
  return u.toString();
}
