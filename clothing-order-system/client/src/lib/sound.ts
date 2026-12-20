/**
 * Short sounds made in the browser, so a tap or a scan is noticed without
 * looking.  */
let ctx: AudioContext | null = null;

function context() {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  ctx ||= new Ctx();
  // Phones start audio paused until the first touch.
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

type Note = { freq: number; at: number; length: number; volume: number; type?: OscillatorType };

function play(notes: Note[]) {
  try {
    const c = context();
    if (!c) return;
    for (const n of notes) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      const start = c.currentTime + n.at;
      osc.type = n.type || "sine";
      osc.frequency.value = n.freq;
      gain.gain.setValueAtTime(n.volume, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + n.length);
      osc.connect(gain).connect(c.destination);
      osc.start(start);
      osc.stop(start + n.length);
    }
  } catch {
    /* audio blocked */
  }
}

/** One high beep: the label was read and found. */
export const scanOkSound = () => play([{ freq: 1500, at: 0, length: 0.12, volume: 0.18, type: "square" }]);

/** Two low buzzes: unknown label, or it could not be done. */
export function scanFailSound() {
  play([
    { freq: 220, at: 0, length: 0.16, volume: 0.22, type: "sawtooth" },
    { freq: 180, at: 0.2, length: 0.26, volume: 0.22, type: "sawtooth" }
  ]);
  try {
    navigator.vibrate?.([80, 60, 120]);
  } catch {
    /* unsupported */
  }
}

let lastDone = 0;
/** Two rising notes: the action went through. One chime even when it took two requests. */
export function doneSound() {
  if (Date.now() - lastDone < 700) return;
  lastDone = Date.now();
  play([
    { freq: 880, at: 0, length: 0.09, volume: 0.12 },
    { freq: 1320, at: 0.09, length: 0.16, volume: 0.12 }
  ]);
}

// Browsers keep audio muted until the person has touched the page once; wake it then,
// so a camera scan (which is not a touch) can still be heard.
if (typeof window !== "undefined") {
  for (const e of ["pointerdown", "keydown"]) window.addEventListener(e, () => context(), { capture: true });
}
