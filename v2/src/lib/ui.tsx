// 공통 UI 컴포넌트: 모달, 토스트, 확인/입력 대화상자, 이스케이프 처리
import { render, type ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

/* ───────── 토스트 ───────── */
type ToastKind = 'info' | 'error' | 'success';
let toastHost: HTMLElement | null = null;
export function toast(msg: string, kind: ToastKind = 'info', ms = 2800) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toasts';
    toastHost.setAttribute('role', 'status');
    toastHost.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastHost);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg; // textContent → XSS 안전
  toastHost.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

/* ───────── 모달 ───────── */
export function Modal(props: {
  title: string; onClose?: () => void; children: ComponentChildren; footer?: ComponentChildren; wide?: boolean; labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input,select,textarea,button:not([data-close])');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && props.onClose) { e.stopPropagation(); props.onClose(); }
      if (e.key === 'Tab' && ref.current) {
        const f = Array.from(ref.current.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])'));
        if (!f.length) return;
        const a = f[0], z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('keydown', onKey, true); prev?.focus?.(); };
  }, []);
  return (
    <div class="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) props.onClose?.(); }}>
      <div class={`modal${props.wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={props.title} ref={ref}>
        <div class="modal-head">
          <h2>{props.title}</h2>
          {props.onClose && <button class="btn ghost sm" data-close aria-label="닫기" onClick={props.onClose}>✕</button>}
        </div>
        <div class="modal-body">{props.children}</div>
        {props.footer && <div class="modal-foot">{props.footer}</div>}
      </div>
    </div>
  );
}

/* ───────── 명령형 대화상자 ───────── */
function mount<T>(fn: (done: (v: T) => void) => preact.JSX.Element): Promise<T> {
  return new Promise((resolve) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const done = (v: T) => { render(null, host); host.remove(); resolve(v); };
    render(fn(done), host);
  });
}

export function confirmDialog(opts: { title: string; message: ComponentChildren; ok?: string; danger?: boolean; typeToConfirm?: string }): Promise<boolean> {
  return mount<boolean>((done) => <ConfirmBody {...opts} done={done} />);
}
function ConfirmBody(p: { title: string; message: ComponentChildren; ok?: string; danger?: boolean; typeToConfirm?: string; done: (v: boolean) => void }) {
  const [typed, setTyped] = useState('');
  const can = !p.typeToConfirm || typed.trim() === p.typeToConfirm;
  return (
    <Modal title={p.title} onClose={() => p.done(false)} footer={<>
      <button class="btn" onClick={() => p.done(false)}>취소</button>
      <button class={`btn ${p.danger ? 'danger' : 'primary'}`} disabled={!can} onClick={() => p.done(true)}>{p.ok || '확인'}</button>
    </>}>
      <div class="stack">
        <div>{p.message}</div>
        {p.typeToConfirm && (
          <div class="field">
            <label>확인을 위해 <b>{p.typeToConfirm}</b> 를 입력하세요</label>
            <input class="input" value={typed} onInput={(e) => setTyped((e.target as HTMLInputElement).value)} />
          </div>
        )}
      </div>
    </Modal>
  );
}

export function promptDialog(opts: { title: string; label: string; value?: string; type?: string; ok?: string; hint?: string }): Promise<string | null> {
  return mount<string | null>((done) => <PromptBody {...opts} done={done} />);
}
function PromptBody(p: { title: string; label: string; value?: string; type?: string; ok?: string; hint?: string; done: (v: string | null) => void }) {
  const [v, setV] = useState(p.value || '');
  return (
    <Modal title={p.title} onClose={() => p.done(null)} footer={<>
      <button class="btn" onClick={() => p.done(null)}>취소</button>
      <button class="btn primary" onClick={() => p.done(v)}>{p.ok || '확인'}</button>
    </>}>
      <form onSubmit={(e) => { e.preventDefault(); p.done(v); }} class="field">
        <label>{p.label}</label>
        <input class="input" type={(p.type || 'text') as any} value={v} autoComplete={p.type === 'password' ? 'current-password' : 'off'} onInput={(e) => setV((e.target as HTMLInputElement).value)} />
        {p.hint && <span class="hint">{p.hint}</span>}
      </form>
    </Modal>
  );
}

export function Field(p: { label: string; hint?: string; children: ComponentChildren; id?: string }) {
  return (
    <div class="field">
      <label for={p.id}>{p.label}</label>
      {p.children}
      {p.hint && <span class="hint">{p.hint}</span>}
    </div>
  );
}

export function Seg<T extends string>(p: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label?: string; disabled?: boolean }) {
  return (
    <div class="seg" role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button type="button" aria-pressed={p.value === o.value} disabled={p.disabled} onClick={() => p.onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), intervalMs); return () => clearInterval(t); }, [intervalMs]);
  return now;
}

/** 색상 입력값 검증 (#rrggbb 만 허용 — CSS 주입 방지) */
export function safeColor(c: string | undefined | null, fallback = '#3b5bdb'): string {
  return c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : fallback;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFilename(s: string) {
  return s.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 80) || 'file';
}

export function applyColorScheme(mode: 'light' | 'dark' | 'system') {
  const dark = mode === 'dark' || (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
