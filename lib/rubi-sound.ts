/**
 * Sonzinhos discretos da Central: WebAudio sintetizado, sem asset.
 * Só após gesto do usuário (AudioContext nasce/resume num pointerdown
 * ou keydown), volume baixo, preferência salva e desligável.
 * Nada toca em evento sem gesto.
 */
const STORAGE_KEY = "rsbuild:rubi-sound";
let ctx: AudioContext | null = null;
let gestured = false;
let lastPlay = 0;

export function readRubiSound(): boolean {
  try { return window.localStorage.getItem(STORAGE_KEY) !== "off"; } catch { return true; }
}

export function writeRubiSound(enabled: boolean): boolean {
  try { window.localStorage.setItem(STORAGE_KEY, enabled ? "on" : "off"); } catch { /* preferência só nesta sessão */ }
  return enabled;
}

/** Chamar num gesto real (pointerdown/keydown): destrava o áudio. */
export function unlockRubiSound() {
  gestured = true;
  try {
    ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    if (ctx.state === "suspended") void ctx.resume();
  } catch { ctx = null; }
}

// Pentatônica suave: cada núcleo tem sua nota, troca soa como instrumento.
const NOTES = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];

export function playNodeTone(index: number, enabled: boolean) {
  if (!enabled || !gestured || !ctx || ctx.state !== "running") return;
  const now = performance.now();
  if (now - lastPlay < 90) return;
  lastPlay = now;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = NOTES[Math.abs(index) % NOTES.length];
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.035, t + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + 0.24);
}
