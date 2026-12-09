// fx-core — the app's DSP, ported line for line from native/Source/effects.
// No DOM: the pages use it, and test-fixtures.mjs replays the repo's golden
// vectors (native/tests/fixtures/effects/*.fx) through it.
//
// Conventions, as in the app: samples are integers at the document's bit depth
// (8-bit signed −128..127); durations in settings are BYTES (the dialogs' units
// are a display choice); indices below are in samples (frames of one track).
"use strict";

const FX = (() => {
  // ───────────────────────── arithmetic shared by every module ─────────────────────────
  /** SampleFormat.h: bytes per sample. */
  const frameSizeFor = (bits) => Math.ceil(bits / 8);
  const limitsFor = (bits) => ({ min: -(2 ** (bits - 1)), max: 2 ** (bits - 1) - 1 });
  /** Units.h unitToBytes (milliseconds): float, truncate, snap down to a frame. */
  function msToBytes(ms, rate, bits) {
    const fs = frameSizeFor(bits), b = Math.trunc((ms / 1000) * rate * fs);
    return Math.max(0, b - (b % fs));
  }
  /** Setups.h setupBytes: a duration recalled from a setup lands on the NEAREST
      sample (a typed one truncates, see msToBytes). Setups store seconds. */
  function setupBytes(ms, rate, bits) {
    return Math.max(0, Math.round((ms / 1000) * rate)) * frameSizeFor(bits);
  }
  /** Units.h bytesToUnit (milliseconds): byte→sample division is integer, first. */
  const bytesToMs = (bytes, rate, bits) => (Math.trunc(bytes / frameSizeFor(bits)) / rate) * 1000;
  /** Norris.h tween — curvature 100 linear, 0 convex, 200 concave. */
  function tween(n, length, vi, vf, c) {
    if (length <= 0) return vi;
    return Math.pow(n / length, c / 100) * (vf - vi) + vi;
  }
  /** Norris.h grain envelope: Roads' truncated Gaussian, blended toward 1 by Fade Level. */
  function grainEnvelope(x, n, f) {
    if (n <= 0) return 1;
    const t = (5 * x) / n - 2.5;
    const P = Math.pow(1 - Math.exp(-(t * t)), 3);
    return 1 - P + P * f;
  }
  /** Rng.h AnsiCRandom — the Norris modules' rand(). */
  class AnsiCRandom {
    constructor(seed = 1) { this.s = seed >>> 0; }
    next() { this.s = (Math.imul(this.s, 0x41c64e6d) + 0x3039) >>> 0; return (this.s >>> 16) & 0x7fff; }
  }
  const RAND_MAX = 0x7fff;
  const num = (s, k, d = 0) => (s[k] === undefined ? d : +s[k]);
  const bool = (s, k, d = false) => (s[k] === undefined ? d : !!s[k]);
  /** Trunc and clamp a float accumulator, as the Norris modules write. */
  function finish(acc, bits) {
    const { min, max } = limitsFor(bits), o = new Int32Array(acc.length);
    let clipped = 0;
    for (let i = 0; i < acc.length; i++) {
      let v = Math.trunc(acc[i]);
      if (v < min) { v = min; clipped++; } else if (v > max) { v = max; clipped++; }
      o[i] = v;
    }
    return { ints: o, clipped };
  }

  // ───────────────────────── Flanger (Flanger.cpp) ─────────────────────────
  const SIN = 1, TRI = 2, SAW = 3, LONGER = 1, BLOCK = 1024;
  class FlangerLFO {
    constructor(mod, delay, width, period) {
      this.mod = mod; this.delay = delay; this.width = width; this.period = period;
      this.acc = mod === SAW ? delay - width : delay; this.dir = 1;
    }
    next(n) {
      if (this.mod === SIN) return this.delay + this.width * Math.sin((2 * Math.PI * n) / this.period);
      if (this.mod === TRI) {
        const v = this.acc; this.acc += this.dir * (4 * this.width) / this.period;
        if (this.acc > this.delay + this.width) { this.acc = this.delay + this.width; this.dir = -1; }
        else if (this.acc < this.delay - this.width) { this.acc = this.delay - this.width; this.dir = 1; }
        return v;
      }
      if (this.mod === SAW) {
        const v = this.acc; this.acc += (2 * this.width) / this.period;
        if (this.acc > this.delay + this.width) this.acc = this.delay - this.width;
        return v;
      }
      return this.delay;
    }
  }
  /**
   * One track, in place. `x` is the whole track (history before the selection is
   * readable), [selStart, selEnd) the selected samples. `trace`, if given,
   * receives the delay used (in samples) at each written index.
   */
  function flangerTrack(x, s, bits, selStart = 0, selEnd = x.length, trace = null) {
    const fs = frameSizeFor(bits), lim = limitsFor(bits), N = x.length;
    const wet = Math.max(0, Math.min(100, num(s, "flangePercent"))), dry = 100 - wet;
    const delayB = num(s, "delay"), widthB = num(s, "width"), depth = num(s, "depth");
    const mod = num(s, "modulation"), louder = num(s, "louderMeans"), fwd = bool(s, "feedback"), env = bool(s, "envelopeFollower");
    const periodSamples = Math.max(1, num(s, "period") / fs);
    // The first Delay+Width bytes of the selection only seed the delay line.
    let startB = selStart * fs + delayB + widthB; startB -= startB % fs;
    const s0 = startB / fs;
    if (s0 >= selEnd) return;
    const peak = (from, to) => { let m = 0; for (let i = Math.max(0, from); i < Math.min(to, N); i++) { const v = Math.abs(x[i]); if (v > m) m = v; } return m; };
    const refPeak = env ? peak(Math.max(s0, selEnd - BLOCK), selEnd) : 0;
    const lfo = new FlangerLFO(mod, delayB, widthB, periodSamples);
    const frames = selEnd - s0;
    let chunkPeak = refPeak, curBlock = -1;
    for (let n = 0; n < frames; n++) {
      const c = fwd ? s0 + n : selEnd - 1 - n;      // feedback on: forward; off: backward
      const d = x[c];
      let d3 = Math.trunc(lfo.next(n));               // bytes, truncated (fintrz)
      if (env) {
        const block = Math.floor(n / BLOCK);
        if (block !== curBlock) { curBlock = block; const from = fwd ? s0 + block * BLOCK : selEnd - (block + 1) * BLOCK; chunkPeak = peak(from, from + BLOCK); }
        const interp = refPeak + ((chunkPeak - refPeak) * (n % BLOCK)) / BLOCK;
        const adj = Math.trunc((interp * depth) / lim.max);
        d3 += louder === LONGER ? adj : -adj;
      }
      if (d3 < 0) d3 = 0;
      d3 -= d3 % fs;
      const src = c - d3 / fs;
      const w = src >= 0 && src < N ? x[src] : 0;
      let out = Math.trunc((d * dry) / 100) + Math.trunc((w * wet) / 100);
      if (out < lim.min) out = lim.min; else if (out > lim.max) out = lim.max;
      x[c] = out;
      if (trace) trace[c] = d3 / fs;
    }
  }

  // ───────────────────────── Granular Synthesis (Granular.cpp) ─────────────────────────
  /** Returns { acc: Float64Array, grains: [{at, frames, src}] } for one source track. */
  function granular(src, s, bits, seed = 1, maxGrains = 50000) {
    const fs = frameSizeFor(bits), rng = new AnsiCRandom(seed);
    const f = Math.trunc(num(s, "fadeLevel")) / 100;
    const gi = Math.trunc(num(s, "initialGrainLength")), gf = Math.trunc(num(s, "finalGrainLength"));
    const variance = Math.trunc(num(s, "variance")), curv = Math.trunc(num(s, "curvature"));
    const di = Math.trunc(num(s, "initialDensity")), df = Math.trunc(num(s, "finalDensity")), dc = Math.trunc(num(s, "densityCurvature"));
    const srcFrames = src.length, outFrames = Math.trunc(Math.trunc(num(s, "newLength")) / fs);
    const acc = new Float64Array(Math.max(0, outFrames)), grains = [];
    if (srcFrames < 1 || outFrames < 1) return { acc, grains };
    let outPos = 0, guard = 0;
    while (outPos < outFrames && guard++ < outFrames * 4) {
      let grainBytes = tween(outPos, outFrames, gi, gf, curv);
      if (variance > 0) grainBytes += ((rng.next() / RAND_MAX) * 2 - 1) * variance;
      const grainFrames = Math.max(1, Math.trunc(grainBytes / fs));
      const srcStart = Math.trunc((outPos / outFrames) * srcFrames);
      for (let x = 0; x < grainFrames; x++) {
        const o = outPos + x; if (o >= outFrames) break;
        const si = srcStart + x; if (si >= srcFrames) break;
        acc[o] += src[si] * grainEnvelope(x, grainFrames, f);
      }
      const density = Math.max(1, tween(outPos, outFrames, di, df, dc));
      const hop = Math.max(1, Math.trunc((grainFrames * 100) / density));
      if (grains.length < maxGrains) grains.push({ at: outPos, frames: grainFrames, src: srcStart, density });
      outPos += hop;
    }
    return { acc, grains };
  }

  // ───────────────────────── Sample Hose (SampleHose.cpp) ─────────────────────────
  const HOSE_REST = { rate: 100, gain: 100, pan: 50, bite: 0, period: 10000 };
  function hoseParam(s, key) {
    if (!bool(s, key + ".on", true)) return { iv: HOSE_REST[key], ivar: 0, fv: HOSE_REST[key], fvar: 0, c: 100 };
    return { iv: num(s, key + ".initialValue"), ivar: num(s, key + ".initialVariance"), fv: num(s, key + ".finalValue"),
             fvar: num(s, key + ".finalVariance"), c: num(s, key + ".curvature", 100) };
  }
  function paramAt(p, n, len, rng) {
    const base = tween(n, len, p.iv, p.fv, p.c), v = tween(n, len, p.ivar, p.fvar, p.c);
    if (v === 0) return base;                       // no draw: the shared generator stays in step
    return base + ((rng.next() / RAND_MAX) * 2 - 1) * v;
  }
  /** Returns { accs: Float64Array[1|2], sprays: [{at, end, rate, gain, pan, biteStart, biteFrames}] }. */
  function hose(src, s, bits, seed = 1, maxSprays = 50000) {
    const fs = frameSizeFor(bits), rng = new AnsiCRandom(seed);
    const P = Object.fromEntries(["rate", "gain", "pan", "bite", "period"].map((k) => [k, hoseParam(s, k)]));
    const stereo = bool(s, "stereo");
    const srcFrames = src.length, outFrames = Math.trunc(Math.trunc(num(s, "newLength")) / fs);
    const chans = stereo ? 2 : 1, accs = Array.from({ length: chans }, () => new Float64Array(Math.max(0, outFrames))), sprays = [];
    if (srcFrames < 2 || outFrames < 1) return { accs, sprays, cancelled: true };
    const read = (i) => (i < 0 || i >= srcFrames ? 0 : src[i]);
    let outPos = 0, guard = 0;
    while (outPos < outFrames && guard++ < outFrames * 4) {
      const rate = paramAt(P.rate, outPos, outFrames, rng) / 100;
      const gain = paramAt(P.gain, outPos, outFrames, rng) / 100;
      const pan = Math.max(0, Math.min(100, paramAt(P.pan, outPos, outFrames, rng)));
      const biteB = paramAt(P.bite, outPos, outFrames, rng);
      const periodB = paramAt(P.period, outPos, outFrames, rng);
      const biteFrames = biteB > 0 ? Math.max(1, Math.trunc(biteB / fs)) : srcFrames;
      const biteStart = biteB > 0 && srcFrames > biteFrames ? Math.trunc((rng.next() / RAND_MAX) * (srcFrames - biteFrames)) : 0;
      const right = stereo ? pan / 100 : 1, left = stereo ? 1 - right : 1;
      let pos = 0, o = outPos;
      for (; o < outFrames; o++) {
        const idx = Math.trunc(pos);
        if (idx >= biteFrames - 1) break;
        const frac = pos - idx, a = read(biteStart + idx), b = read(biteStart + idx + 1);
        const v = (a + frac * (b - a)) * gain;       // THE interpolation
        if (chans === 2) { accs[0][o] += v * left; accs[1][o] += v * right; } else accs[0][o] += v;
        pos += rate;
      }
      if (sprays.length < maxSprays) sprays.push({ at: outPos, end: o, rate, gain, pan, biteStart, biteFrames });
      outPos += Math.max(1, Math.trunc(periodB / fs));
    }
    return { accs, sprays };
  }

  // ───────────────────────── IIR filters (Iir.cpp) ─────────────────────────
  /** kind "lp" | "hp" | "sh"; a, b as typed (quantised here, as settings() stores them). */
  function iir1995(x, kind, a, b, bits) {
    const A = Math.trunc(a * 10), B = Math.trunc(b * 10), { min, max } = limitsFor(bits);
    const td = (v) => Math.trunc(v / 10);
    let clipped = 0;
    if (!x.length) return clipped;
    let yp = x[0], xp = x[0];
    for (let n = 1; n < x.length; n++) {
      const xi = x[n];
      let y = kind === "lp" ? td(A * xi) + td(B * yp) : kind === "hp" ? td(A * xi) - td(B * yp) : xi + td(A * xp) + td(B * yp);
      if (y < min) { y = min; clipped++; } else if (y > max) { y = max; clipped++; }
      x[n] = y; yp = y; xp = xi;
    }
    return clipped;
  }

  return { frameSizeFor, limitsFor, msToBytes, setupBytes, bytesToMs, tween, grainEnvelope, AnsiCRandom, RAND_MAX, finish,
           flangerTrack, granular, hose, iir1995, HOSE_REST };
})();
if (typeof module !== "undefined") module.exports = FX;
