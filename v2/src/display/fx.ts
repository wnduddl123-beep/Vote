// 효과음(WebAudio 합성, 외부 파일 없음) + 콘페티(캔버스). 소리는 사용자 조작 후에만 재생.
let ctx: AudioContext | null = null;

export function unlockAudio() {
  try {
    if (!ctx) ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { ctx = null; }
  return !!ctx;
}
export const audioReady = () => !!ctx && ctx.state === 'running';

function tone(freq: number, start: number, dur: number, type: OscillatorType = 'triangle', gain = 0.18) {
  if (!ctx) return;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(0, ctx.currentTime + start);
  g.gain.linearRampToValueAtTime(gain, ctx.currentTime + start + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
  o.connect(g).connect(ctx.destination);
  o.start(ctx.currentTime + start); o.stop(ctx.currentTime + start + dur + 0.05);
}

export function drumroll(seconds = 2.2) {
  if (!ctx) return;
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  const hit = Math.floor(ctx.sampleRate / 22);
  for (let i = 0; i < len; i++) {
    const env = Math.exp(-((i % hit) / hit) * 6) * (0.35 + 0.65 * (i / len));
    d[i] = (Math.random() * 2 - 1) * env * 0.5;
  }
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7;
  const g = ctx.createGain(); g.gain.value = 0.6;
  src.connect(f).connect(g).connect(ctx.destination); src.start();
}

export function fanfare() {
  if (!ctx) return;
  const notes = [523.25, 659.25, 783.99, 1046.5];
  notes.forEach((n, i) => tone(n, i * 0.12, 0.35, 'triangle', 0.16));
  [523.25, 659.25, 783.99, 1046.5].forEach((n) => tone(n, 0.55, 1.4, 'sawtooth', 0.05));
  tone(261.63, 0.55, 1.4, 'sine', 0.2);
}

export function chime() {
  if (!ctx) return;
  tone(880, 0, 0.5, 'sine', 0.12); tone(1318.5, 0.08, 0.6, 'sine', 0.08);
}

/* ───────── 콘페티 ───────── */
interface P { x: number; y: number; vx: number; vy: number; r: number; c: string; rot: number; vr: number; shape: number; life: number }
let raf = 0;
let parts: P[] = [];

export function confetti(canvas: HTMLCanvasElement, palette: string[], amount = 180) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = canvas.clientWidth, H = canvas.clientHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  const g = canvas.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  for (let i = 0; i < amount; i++) {
    const fromLeft = i % 2 === 0;
    parts.push({
      x: fromLeft ? W * 0.05 : W * 0.95, y: H * 0.85,
      vx: (fromLeft ? 1 : -1) * (4 + Math.random() * 9), vy: -(10 + Math.random() * 12),
      r: 5 + Math.random() * 7, c: palette[i % palette.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
      shape: Math.random() < 0.5 ? 0 : 1, life: 0,
    });
  }
  cancelAnimationFrame(raf);
  const step = () => {
    g.clearRect(0, 0, W, H);
    parts = parts.filter((p) => p.y < H + 40 && p.life < 600);
    for (const p of parts) {
      p.life++; p.vy += 0.28; p.vx *= 0.985; p.vy *= 0.985; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.rot); g.fillStyle = p.c;
      if (p.shape === 0) g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
      else { g.beginPath(); g.arc(0, 0, p.r / 2.6, 0, Math.PI * 2); g.fill(); }
      g.restore();
    }
    if (parts.length) raf = requestAnimationFrame(step); else g.clearRect(0, 0, W, H);
  };
  raf = requestAnimationFrame(step);
}
