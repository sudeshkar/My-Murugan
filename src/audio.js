// Small WebAudio synthesiser: every sound is generated, nothing is loaded.
// The context is created on the first sound and suspended when idle, so it costs nothing at rest.

const LEVEL = 0.25, STORE = 'murugan.muted';
const rand = (a, b) => a + Math.random() * (b - a);

function loadMuted() { try { return localStorage.getItem(STORE) === '1'; } catch { return false; } }
function saveMuted(m) { try { localStorage.setItem(STORE, m ? '1' : '0'); } catch { /* storage unavailable */ } }

// `options.context` lets a caller supply its own (for example offline) context.
export function createAudio(options = {}) {
  let ctx = null, bus = null, wet = null, master = null, noise = null;
  let muted = loadMuted(), busyUntil = 0, idleTimer = 0;
  const lastPlayed = {}, lastStopped = {};
  // Long pieces run through their own gain so that stop(name) can end them early.
  const STOPPABLE = new Set(['newyear']), pieces = {};
  let piece = null;

  function open() {
    if (ctx) return true;
    try { ctx = options.context || new AudioContext({ latencyHint: 'playback' }); } catch { return false; }
    bus = ctx.createGain();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.knee.value = 12; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.25;
    master = ctx.createGain(); master.gain.value = muted ? 0 : LEVEL;
    bus.connect(comp).connect(master).connect(ctx.destination);

    const rate = ctx.sampleRate;
    noise = ctx.createBuffer(1, rate * 2, rate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // short temple-hall reverb
    const ir = ctx.createBuffer(2, Math.floor(rate * 1.6), rate);
    for (let c = 0; c < 2; c++) {
      const s = ir.getChannelData(c); let low = 0;
      for (let i = 0; i < s.length; i++) { low += (Math.random() * 2 - 1 - low) * 0.35; s[i] = low * (1 - i / s.length) ** 3; }
    }
    const verb = ctx.createConvolver(); verb.buffer = ir;
    const ret = ctx.createGain(); ret.gain.value = 0.35;
    wet = ctx.createGain(); wet.connect(verb).connect(ret).connect(bus);
    return true;
  }

  // Gain with a click-free envelope: linear attack, exponential decay, linear run-out to zero.
  function env(t, attack, peak, dur, send = 0) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(peak * 0.002, t + dur);
    g.gain.linearRampToValueAtTime(0, t + dur + 0.02);
    g.connect(bus);
    if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(wet); }
    return g;
  }
  // Gain that swells, holds and releases, for voices and beds.
  function swell(t, attack, peak, dur, release, send = 0) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.setValueAtTime(peak, t + dur - release);
    g.gain.linearRampToValueAtTime(0, t + dur);
    g.connect(bus);
    if (send) { const s = ctx.createGain(); s.gain.value = send; g.connect(s).connect(wet); }
    return g;
  }
  function osc(type, freq, t, dur, out) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    o.connect(out); o.start(t); o.stop(t + dur + 0.05);
    if (piece) piece.sources.push(o);
    return o;
  }
  function hiss(t, dur, out) {
    const n = ctx.createBufferSource(); n.buffer = noise; n.loop = true;
    n.connect(out); n.start(t, Math.random() * 1.5); n.stop(t + dur + 0.05);
    if (piece) piece.sources.push(n);
    return n;
  }
  function filter(type, freq, q, out) {
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    f.connect(out); return f;
  }

  // Bird voice: a gliding reedy tone through two formants.
  // points = [[time offset, pitch], ...]
  function cry(t, points, dur, peak, formants, send) {
    const g = swell(t, 0.035, peak, dur, Math.min(0.14, dur * 0.45), send);
    const a = filter('bandpass', formants[0], 2.2, g), b = filter('bandpass', formants[1], 4, g);
    const tone = ctx.createGain(); tone.connect(a); tone.connect(b);
    for (const [type, detune, level] of [['sawtooth', 0, 0.8], ['triangle', 9, 0.6]]) {
      const l = ctx.createGain(); l.gain.value = level; l.connect(tone);
      const o = osc(type, points[0][1], t, dur, l); o.detune.value = detune;
      for (let i = 1; i < points.length; i++) o.frequency.exponentialRampToValueAtTime(points[i][1], t + points[i][0]);
    }
  }

  // Each sound schedules itself at t and returns its length in seconds.
  const SOUNDS = {
    bell(t) {
      const f = 587;
      // [ratio, level, decay]: hum, prime, minor third, fifth, octave and upper partials
      for (const [r, l, d] of [[0.5, 0.16, 5.2], [1, 0.3, 4.4], [1.2, 0.17, 3.4], [1.506, 0.1, 2.6], [2, 0.2, 2.4], [2.52, 0.09, 1.5], [3.01, 0.07, 1.1], [4.17, 0.06, 0.7], [5.43, 0.04, 0.4]]) {
        const g = env(t, 0.004, l * 0.5, d, 0.4);
        osc('sine', f * r - 0.6, t, d, g); osc('sine', f * r + 0.7, t, d, g); // slow beating
      }
      hiss(t, 0.05, filter('bandpass', 3400, 1.2, env(t, 0.002, 0.12, 0.05)));
      return 5.4;
    },
    chime(t) {
      // Mohanam: Sa Ri2 Ga3 Pa Da2 Sa'
      [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2].forEach((r, i) => {
        const at = t + i * 0.115, f = 523.25 * r, d = 1.3 + i * 0.12;
        osc('sine', f, at, d, env(at, 0.008, 0.2, d, 0.5));
        osc('sine', f * 2, at, d * 0.6, env(at, 0.006, 0.05, d * 0.6, 0.4));
        osc('sine', f * 3.98, at, 0.25, env(at, 0.004, 0.022, 0.25));
      });
      return 2.6;
    },
    vel(t) {
      const w = swell(t, 0.28, 0.42, 1.15, 0.8, 0.3);
      const f = filter('bandpass', 700, 1.6, w);
      f.frequency.setValueAtTime(700, t); f.frequency.exponentialRampToValueAtTime(5200, t + 0.42); f.frequency.exponentialRampToValueAtTime(1500, t + 1.15);
      hiss(t, 1.15, f);
      [1244, 1661, 2217, 2793, 3729].forEach((p, i) => {
        const at = t + 0.16 + i * 0.045, d = 1.7 - i * 0.18;
        const g = env(at, 0.02, 0.085 / (1 + i * 0.35), d, 0.6);
        const trem = ctx.createGain(); trem.gain.value = 0.7; trem.connect(g);
        const depth = ctx.createGain(); depth.gain.value = 0.3; depth.connect(trem.gain);
        osc('sine', 7 + i * 1.7, at, d, depth);
        const o = osc('sine', p * 0.94, at, d, trem); o.frequency.exponentialRampToValueAtTime(p, at + 0.2);
        osc('sine', p * 1.004, at, d, trem);
      });
      return 2.2;
    },
    unfold(t) {
      // a warm open chord on Re swells upward; its notes are partials of the bell that follows
      [146.8, 293.7, 440, 587.3, 740].forEach((f, i) => {
        const at = t + i * 0.16, d = 1.75 - i * 0.16, g = swell(at, d * 0.62, 0.15 / (1 + i * 0.25), d, d * 0.36, 0.5);
        for (const cents of [-5, 5]) { const o = osc('sine', f * 0.985, at, d, g); o.detune.value = cents; o.frequency.exponentialRampToValueAtTime(f, at + 0.5); }
      });
      const f = filter('bandpass', 600, 1.4, swell(t, 1.0, 0.09, 1.6, 0.55, 0.4));
      f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(4200, t + 1.4);
      hiss(t, 1.6, f);
      // rising Mohanam glints
      [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3].forEach((r, i) => {
        const at = t + 0.3 + i * 0.125 - i * i * 0.003, p = 587.3 * r;
        osc('sine', p, at, 0.6, env(at, 0.012, 0.05 + i * 0.006, 0.6, 0.7));
        osc('sine', p * 2.005, at, 0.3, env(at, 0.01, 0.014, 0.3, 0.5));
      });
      return 1.9;
    },
    call(t) {
      cry(t, [[0, 520], [0.13, 900], [0.3, 820], [0.52, 560]], 0.54, 0.5, [1050, 2300], 0.5);
      cry(t + 0.68, [[0, 500], [0.12, 840], [0.3, 760], [0.6, 500]], 0.62, 0.36, [1000, 2200], 0.6);
      return 1.6;
    },
    flutter(t) {
      let at = t;
      for (let i = 0; i < 7; i++) {
        const l = 0.95 * (1 - i * 0.09), g = env(at, 0.022, l, 0.13);
        const f = filter('bandpass', 420, 0.8, g);
        f.frequency.setValueAtTime(760, at); f.frequency.exponentialRampToValueAtTime(260, at + 0.12);
        hiss(at, 0.13, f);
        at += 0.105 + i * 0.008;
      }
      return at - t + 0.1;
    },
    crow(t) {
      cry(t, [[0, 520], [0.1, 640]], 0.14, 0.36, [1100, 2500], 0.25);
      cry(t + 0.17, [[0, 640], [0.08, 700]], 0.12, 0.34, [1200, 2600], 0.25);
      cry(t + 0.32, [[0, 700], [0.1, 860], [0.2, 820]], 0.22, 0.4, [1250, 2700], 0.25);
      cry(t + 0.57, [[0, 780], [0.12, 960], [0.45, 860], [0.8, 520]], 0.82, 0.42, [1200, 2600], 0.4);
      return 1.6;
    },
    drop(t) {
      const o = osc('sine', 880, t, 0.42, env(t, 0.004, 0.42, 0.42, 0.25)); o.frequency.exponentialRampToValueAtTime(587, t + 0.07);
      const h = osc('triangle', 1760, t, 0.14, env(t, 0.003, 0.1, 0.14)); h.frequency.exponentialRampToValueAtTime(1174, t + 0.06);
      return 0.6;
    },
    rain(t) {
      const dur = 5.2;
      hiss(t, dur, filter('highpass', 700, 0.4, filter('lowpass', 5200, 0.4, swell(t, 0.9, 0.15, dur, 1.5))));
      hiss(t, dur, filter('lowpass', 420, 0.5, swell(t, 1.1, 0.16, dur, 1.6)));
      for (let i = 0; i < 46; i++) {
        const at = t + 0.3 + (i / 46) * (dur - 1.1) + rand(0, 0.12), f = rand(1100, 2900);
        const o = osc('sine', f, at, 0.06, env(at, 0.003, rand(0.02, 0.06), 0.06, 0.4)); o.frequency.exponentialRampToValueAtTime(f * 1.35, at + 0.05);
      }
      return dur + 0.2;
    },
    drum(t) {
      // one hand-drum beat: a tuned low stroke, the ringing head and a soft slap; no two are quite alike
      const v = rand(0.82, 1), p = rand(0.985, 1.015);
      const low = osc('sine', 215 * p, t, 0.34, env(t, 0.003, 0.4 * v, 0.34, 0.1)); low.frequency.exponentialRampToValueAtTime(146.8 * p, t + 0.06);
      const mid = osc('triangle', 350 * p, t, 0.2, env(t, 0.002, 0.42 * v, 0.2, 0.15)); mid.frequency.exponentialRampToValueAtTime(293.7 * p, t + 0.04);
      osc('sine', 587.3 * p, t, 0.15, env(t, 0.002, 0.26 * v, 0.15, 0.15));
      hiss(t, 0.05, filter('bandpass', rand(1300, 1700), 0.9, env(t, 0.002, 0.3 * v, 0.05)));
      return 0.4;
    },
    anklet(t) {
      // a handful of tiny bells that never fall exactly together
      for (let i = 0; i < 8; i++) {
        const at = t + (i ? rand(0, 0.06) : 0), f = rand(3100, 6200), d = rand(0.09, 0.22);
        osc('sine', f, at, d, env(at, 0.003, rand(0.03, 0.065), d, 0.25));
        osc('sine', f * 1.51, at, d * 0.5, env(at, 0.003, 0.014, d * 0.5));
      }
      return 0.35;
    },
    lamp(t) {
      // a wick catching, and one quiet note of Mohanam, different for each lamp
      const f = filter('bandpass', 420, 0.9, swell(t, 0.07, 0.3, 0.32, 0.22, 0.2));
      f.frequency.setValueAtTime(420, t); f.frequency.exponentialRampToValueAtTime(1300, t + 0.12); f.frequency.exponentialRampToValueAtTime(500, t + 0.32);
      hiss(t, 0.32, f);
      const p = 587.3 * [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3][Math.floor(Math.random() * 5)], at = t + 0.09;
      osc('sine', p, at, 1.3, env(at, 0.012, 0.14, 1.3, 0.6)); osc('sine', p * 2.003, at, 0.7, env(at, 0.01, 0.035, 0.7, 0.5));
      return 1.5;
    },
    rocket(t) {
      const d = rand(0.85, 1), p = rand(0.92, 1.08);
      const f = filter('bandpass', 800, 1.8, swell(t, 0.12, 0.34, d, 0.5, 0.25));
      f.frequency.setValueAtTime(800, t); f.frequency.exponentialRampToValueAtTime(3000 * p, t + d);
      hiss(t, d, f);
      const w = osc('sine', 620 * p, t, d, swell(t, 0.15, 0.05, d, 0.6, 0.4)); w.frequency.exponentialRampToValueAtTime(1750 * p, t + d);
      return d;
    },
    burst(t) {
      // a round, far-away boom, then falling crackle
      const p = rand(0.9, 1.1);
      const a = osc('sine', 150 * p, t, 0.7, env(t, 0.006, 0.5, 0.7, 0.4)); a.frequency.exponentialRampToValueAtTime(62 * p, t + 0.25);
      const b = osc('triangle', 420 * p, t, 0.32, env(t, 0.005, 0.34, 0.32, 0.4)); b.frequency.exponentialRampToValueAtTime(140 * p, t + 0.2);
      const f = filter('lowpass', 2400, 0.5, env(t, 0.005, 0.6, 0.8, 0.5));
      f.frequency.setValueAtTime(2400, t); f.frequency.exponentialRampToValueAtTime(350, t + 0.6);
      hiss(t, 0.8, f);
      for (let i = 0; i < 16; i++) {
        const at = t + 0.22 + i * 0.06 + rand(0, 0.05);
        hiss(at, 0.03, filter('bandpass', rand(2600, 5600), 2.5, env(at, 0.002, 0.2 * (1 - i / 18) * rand(0.5, 1), 0.03, 0.4)));
      }
      return 1.4;
    },
    wind(t) {
      const dur = 3.4;
      for (const [f0, f1, f2, q, l] of [[320, 760, 380, 1.3, 0.42], [700, 1500, 800, 3, 0.17]]) {
        const f = filter('bandpass', f0, q, swell(t, 1.2, l, dur, 1.7, 0.2));
        f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1 * rand(0.85, 1.15), t + 1.4); f.frequency.exponentialRampToValueAtTime(f2, t + dur);
        hiss(t, dur, f);
      }
      return dur;
    },
    boil(t) {
      // bubbles crowd together until the pot foams over
      const dur = 3;
      for (let i = 0; i < 34; i++) {
        const at = t + (i / 34) ** 0.7 * 2.6 + rand(0, 0.06), f = rand(260, 560) * (1 + i / 60), d = rand(0.06, 0.12);
        const o = osc('sine', f, at, d, env(at, 0.006, rand(0.1, 0.24), d, 0.15)); o.frequency.exponentialRampToValueAtTime(f * rand(1.4, 1.9), at + d);
      }
      hiss(t, dur, filter('highpass', 1800, 0.4, filter('lowpass', 6000, 0.4, swell(t, 2, 0.07, dur, 0.9))));
      return dur;
    },
    thunder(t) {
      // distant and soft: weather, not a threat
      for (const [d, l, len] of [[0, 0.55, 1.5], [0.45, 0.4, 1.6], [1.05, 0.28, 2]]) {
        const at = t + d, f = filter('lowpass', 420, 0.6, swell(at, 0.14, l, len, len - 0.2, 0.4));
        f.frequency.setValueAtTime(420, at); f.frequency.exponentialRampToValueAtTime(110, at + len);
        hiss(at, len, f);
      }
      hiss(t, 1.2, filter('bandpass', 520, 0.7, swell(t, 0.1, 0.14, 1.2, 1, 0.4)));
      return 3.1;
    },
    strike(t) {
      // the vel lands as light: a rush, a warm thump, a bright ring on the partials of the bell
      const f = filter('bandpass', 5200, 0.9, env(t, 0.004, 0.34, 0.55, 0.5));
      f.frequency.setValueAtTime(5200, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.4);
      hiss(t, 0.55, f);
      const o = osc('sine', 220, t, 0.5, env(t, 0.004, 0.45, 0.5, 0.3)); o.frequency.exponentialRampToValueAtTime(73.4, t + 0.16);
      [587.3, 1174.7, 1762, 2349.3, 2936.7].forEach((p, i) => {
        const d = 2 - i * 0.28, g = env(t, 0.004, 0.13 / (1 + i * 0.4), d, 0.6);
        osc('sine', p * 0.999, t, d, g); osc('sine', p * 1.0015, t, d, g);
      });
      return 2.1;
    },
    conch(t) {
      // a long breath into the shell: it leans up into the note, holds and lets go
      const dur = 2.9, g = swell(t, 0.4, 0.23, dur, 0.9, 0.6), body = filter('lowpass', 500, 0.8, g);
      body.frequency.setValueAtTime(500, t); body.frequency.linearRampToValueAtTime(1500, t + 0.9); body.frequency.linearRampToValueAtTime(600, t + dur);
      const vib = ctx.createGain(); vib.gain.value = 7; osc('sine', 4.6, t, dur, vib);
      for (const [type, detune, level] of [['sawtooth', -4, 0.34], ['triangle', 5, 0.7]]) {
        const l = ctx.createGain(); l.gain.value = level; l.connect(body);
        const o = osc(type, 272, t, dur, l); o.detune.value = detune; vib.connect(o.detune);
        o.frequency.exponentialRampToValueAtTime(293.7, t + 0.38); o.frequency.setValueAtTime(293.7, t + dur - 0.5); o.frequency.exponentialRampToValueAtTime(284, t + dur);
      }
      hiss(t, dur, filter('bandpass', 880, 1, swell(t, 0.25, 0.05, dur, 1, 0.3)));
      return dur;
    },
    tick(t) {
      // temple woodblock with a small bell inside it, one for each second
      const v = rand(0.92, 1);
      const w = osc('sine', 930, t, 0.09, env(t, 0.002, 0.65 * v, 0.09, 0.2)); w.frequency.exponentialRampToValueAtTime(880, t + 0.03);
      osc('sine', 2330, t, 0.04, env(t, 0.002, 0.14 * v, 0.04));
      hiss(t, 0.02, filter('bandpass', 2000, 1.2, env(t, 0.001, 0.2 * v, 0.02)));
      osc('sine', 1174.7, t, 0.55, env(t, 0.004, 0.2 * v, 0.55, 0.5)); osc('sine', 1762, t, 0.35, env(t, 0.004, 0.045 * v, 0.35, 0.4));
      return 0.6;
    },
    gift(t) {
      // a light box touches down, its ribbon settles, something inside chimes
      const o = osc('sine', 230, t, 0.3, env(t, 0.004, 0.42, 0.3, 0.15)); o.frequency.exponentialRampToValueAtTime(120, t + 0.09);
      const b = osc('triangle', 460, t, 0.12, env(t, 0.003, 0.22, 0.12, 0.15)); b.frequency.exponentialRampToValueAtTime(330, t + 0.05);
      hiss(t, 0.06, filter('bandpass', 900, 0.8, env(t, 0.002, 0.3, 0.06)));
      for (let i = 0; i < 9; i++) {
        const at = t + 0.07 + i * 0.045 + rand(0, 0.025);
        hiss(at, 0.07, filter('bandpass', rand(2600, 4800), 1, env(at, 0.012, 0.13 * (1 - i / 12) * rand(0.6, 1), 0.07, 0.2)));
      }
      [1174.7, 1468.4, 1762].forEach((p, i) => { const at = t + 0.34 + i * 0.1; osc('sine', p, at, 1, env(at, 0.006, 0.1, 1, 0.6)); osc('sine', p * 2.003, at, 0.4, env(at, 0.005, 0.02, 0.4, 0.4)); });
      return 1.6;
    },
    open(t) {
      // the lid flies up and light pours out
      const f = filter('bandpass', 700, 0.9, env(t, 0.03, 0.42, 0.8, 0.5));
      f.frequency.setValueAtTime(700, t); f.frequency.exponentialRampToValueAtTime(4800, t + 0.3); f.frequency.exponentialRampToValueAtTime(1800, t + 0.8);
      hiss(t, 0.8, f);
      const o = osc('sine', 150, t, 0.4, env(t, 0.004, 0.34, 0.4, 0.3)); o.frequency.exponentialRampToValueAtTime(294, t + 0.16);
      [587.3, 734.2, 881, 1174.7].forEach((p, i) => { const g = env(t, 0.006, 0.1 / (1 + i * 0.25), 1.7, 0.6); osc('sine', p, t, 1.7, g); osc('sine', p * 1.003, t, 1.7, g); });
      [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3, 2, 9 / 4, 5 / 2, 3, 10 / 3, 4].forEach((r, i) => { const at = t + 0.05 + i * 0.055; osc('sine', 1174.7 * r, at, 0.7, env(at, 0.005, 0.07 / (1 + i * 0.06), 0.7, 0.7)); });
      for (let i = 0; i < 12; i++) { const at = t + 0.5 + i * 0.08 + rand(0, 0.05); osc('sine', 2349.3 * [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3][Math.floor(Math.random() * 5)], at, 0.35, env(at, 0.004, 0.035 * (1 - i / 14), 0.35, 0.7)); }
      return 2;
    },
    newyear(t) {
      // An original fanfare in Mohanam on D: a temple reed over its drone, barrel drum and bells. Sixteen beats and a long last note.
      const beat = 0.5, Sa = 587.3, R = 9 / 8, G = 5 / 4, P = 3 / 2, D = 5 / 3;
      const tune = [[P, 0.5], [D, 0.5], [2, 1], [2 * R, 0.5], [2, 0.5], [D, 1], [P, 0.5], [D, 0.5], [P, 0.5], [G, 0.5], [R, 0.5], [G, 0.5], [P, 1],
        [D, 0.5], [2, 0.25], [2 * R, 0.25], [2 * G, 1], [2 * R, 0.5], [2, 0.5], [D, 0.5], [P, 0.5], [G, 0.5], [P, 0.25], [D, 0.25], [2, 0.5], [D, 0.5], [2, 0.5], [2 * G, 0.5], [2 * R, 1], [2, 3]];
      const len = tune.reduce((s, n) => s + n[1], 0) * beat;

      // reed: one unbroken breath through two formants, the pitch sliding from note to note
      const out = swell(t, 0.05, 0.2, len, 0.9, 0.45), breath = ctx.createGain(); breath.gain.setValueAtTime(0.5, t);
      const soft = filter('lowpass', 4200, 0.4, out);
      breath.connect(filter('bandpass', 1150, 1.1, soft)); breath.connect(filter('bandpass', 2500, 2.2, soft));
      const body = ctx.createGain(); body.gain.value = 0.3; breath.connect(body); body.connect(soft);
      const vib = ctx.createGain(); vib.gain.setValueAtTime(0, t); osc('sine', 5.6, t, len, vib);
      const reeds = [['sawtooth', -5, 0.42], ['sawtooth', 6, 0.34], ['triangle', 0, 0.3]].map(([type, cents, level]) => {
        const l = ctx.createGain(); l.gain.value = level; l.connect(breath);
        const o = osc(type, Sa * P * 0.94, t, len, l); o.detune.value = cents; vib.connect(o.detune); return o;
      });
      let at = t, from = Sa * P * 0.94;
      for (const [r, beats] of tune) {
        const d = beats * beat, f = Sa * r, slide = Math.min(0.07, d * 0.4);
        for (const o of reeds) { o.frequency.setValueAtTime(from, at); o.frequency.exponentialRampToValueAtTime(f, at + slide); }
        breath.gain.setValueAtTime(0.5, at); breath.gain.linearRampToValueAtTime(1, at + 0.035); breath.gain.linearRampToValueAtTime(0.8, at + d * 0.7); breath.gain.linearRampToValueAtTime(0.5, at + d);
        vib.gain.setValueAtTime(0, at); if (d >= 0.45) vib.gain.linearRampToValueAtTime(d > 1 ? 24 : 15, at + d * 0.8);
        from = f; at += d;
      }
      // drone
      const drone = filter('lowpass', 1300, 0.5, swell(t, 0.3, 0.03, len, 1.1, 0.3));
      for (const f of [Sa / 2, Sa / 2 * 1.003, Sa * 0.75]) osc('sawtooth', f, t, len, drone);

      // barrel drum: L low, h high, b both, . rest; four strokes to a beat
      const low = (x, v) => { const o = osc('sine', 220, x, 0.26, env(x, 0.003, 0.36 * v, 0.26, 0.1)); o.frequency.exponentialRampToValueAtTime(146.8, x + 0.05); osc('sine', 440, x, 0.1, env(x, 0.003, 0.13 * v, 0.1)); };
      const high = (x, v) => { osc('triangle', 587.3 * rand(0.99, 1.01), x, 0.12, env(x, 0.002, 0.2 * v, 0.12, 0.15)); hiss(x, 0.04, filter('bandpass', rand(1700, 2300), 0.9, env(x, 0.002, 0.26 * v, 0.04, 0.1))); };
      const strokes = 'b.hhL.h.b.hhLhhh' + 'b.hhL.h.b.hhLhLh' + 'b.hhL.hhb.hhLhhh' + 'b.hhLhhhbhhbhhbh' + 'b...............';
      [...strokes].forEach((c, i) => {
        if (c === '.') return;
        const x = t + i * beat / 4 + (i ? rand(0, 0.006) : 0), v = (i % 4 === 0 ? 1 : i % 2 === 0 ? 0.72 : 0.55) * rand(0.9, 1);
        if (c !== 'h') low(x, v); if (c !== 'L') high(x, v);
      });
      // small cymbals on the beat, bells at the start and the end
      for (let i = 0; i < 16; i++) { const x = t + i * beat, d = i % 4 === 0 ? 0.5 : 0.12; osc('sine', 3524, x, d, env(x, 0.003, 0.035, d, 0.3)); osc('sine', 4699, x, d * 0.7, env(x, 0.003, 0.022, d * 0.7, 0.3)); }
      for (const [x, v] of [[t, 0.7], [t + 16 * beat, 1]]) for (const [r, l, d] of [[1, 0.14, 2], [2, 0.1, 1.6], [2.5, 0.04, 1.1], [3, 0.035, 0.8]]) { const g = env(x, 0.004, l * v, d, 0.5); osc('sine', Sa * r - 0.6, x, d, g); osc('sine', Sa * r + 0.7, x, d, g); }
      return Math.max(len, 16 * beat + 2);
    },
  };

  function sleepWhenIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (ctx.currentTime < busyUntil) sleepWhenIdle();
      else if (ctx.state === 'running') ctx.suspend().catch(() => {});
    }, 4000);
  }

  function schedule(name) {
    const t = ctx.currentTime + 0.02;
    if (!STOPPABLE.has(name)) { busyUntil = Math.max(busyUntil, t + SOUNDS[name](t) + 1.6); return; } // leave room for the reverb tail
    fadeOut(name);
    const dry = bus, send = wet, p = { sources: [], dry: ctx.createGain(), send: ctx.createGain() };
    p.dry.connect(dry); p.send.connect(send);
    piece = p; bus = p.dry; wet = p.send;
    try { busyUntil = Math.max(busyUntil, t + SOUNDS[name](t) + 1.6); } finally { piece = null; bus = dry; wet = send; }
    pieces[name] = p;
    let left = p.sources.length;
    for (const s of p.sources) s.onended = () => { if (--left) return; p.dry.disconnect(); p.send.disconnect(); if (pieces[name] === p) delete pieces[name]; };
  }

  function fadeOut(name) {
    const p = pieces[name]; if (!p) return;
    delete pieces[name];
    const now = ctx.currentTime;
    for (const g of [p.dry, p.send]) { g.gain.setValueAtTime(1, now); g.gain.linearRampToValueAtTime(0, now + 0.2); }
    for (const s of p.sources) s.stop(now + 0.22);
  }
  // Ends a long piece within 0.2 s. Harmless when it is not playing; short sounds simply ring out.
  function stop(name) { lastStopped[name] = performance.now(); fadeOut(name); }

  function play(name) {
    if (muted || !Object.hasOwn(SOUNDS, name)) return;
    const now = performance.now();
    if (now - (lastPlayed[name] ?? -1e9) < 90) return; // a double trigger would only get louder
    lastPlayed[name] = now;
    if (!open()) return;
    if (options.context) { schedule(name); return; }
    if (ctx.state === 'running') schedule(name);
    else ctx.resume().then(() => {
      // a blocked context can wake much later: drop stale sounds instead of playing them all at once
      if (!muted && performance.now() - now < 600 && !(lastStopped[name] >= now)) schedule(name);
    }).catch(() => {});
    sleepWhenIdle();
  }

  return {
    play,
    stop,
    setMuted(on) {
      muted = !!on; saveMuted(muted);
      if (master) master.gain.setTargetAtTime(muted ? 0 : LEVEL, ctx.currentTime, 0.03);
    },
    get muted() { return muted; },
  };
}
