// Short synthesised cues, so feedback works without reading and without audio files.
import { store } from './native';

let on = true;
let ctx: AudioContext | null = null;
store.get<boolean>('sound', true).then((v) => (on = v));

export const soundOn = () => on;
export function setSound(v: boolean) {
  on = v;
  store.set('sound', v);
}

const TUNES = {
  stroke: [[660, 0, 0.09]],
  oops: [[220, 0, 0.12], [185, 0.09, 0.16]],
  win: [[523, 0, 0.14], [659, 0.1, 0.14], [784, 0.2, 0.14], [1047, 0.3, 0.3]],
} as const;

export function play(name: keyof typeof TUNES) {
  if (!on) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') ctx.resume();
    const t0 = ctx.currentTime + 0.01;
    for (const [hz, at, len] of TUNES[name]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = name === 'oops' ? 'sine' : 'triangle';
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t0 + at);
      g.gain.exponentialRampToValueAtTime(0.16, t0 + at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + len);
      o.connect(g).connect(ctx.destination);
      o.start(t0 + at);
      o.stop(t0 + at + len + 0.02);
    }
  } catch {
    /* no audio output: stay silent */
  }
}
