// Replays the repo's golden vectors through fx-core.js and demands identical samples.
//   node tools/effect-lab/test-fixtures.mjs
// The .fx files are written by tools/gen-effect-fixtures.ts from the TypeScript
// reference and are the same contract the native port is tested against.
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
// fx-core.js is a classic browser script (the repo is "type": "module"), so evaluate it as one.
const FX = vm.runInThisContext(readFileSync(join(HERE, "fx-core.js"), "utf8") + "\n;FX");
const DIR = join(HERE, "..", "..", "native", "tests", "fixtures", "effects");

function reader(buf) {
  let p = 0;
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const r = {
    u8: () => buf[p++],
    u32: () => { const v = dv.getUint32(p, true); p += 4; return v; },
    i32: () => { const v = dv.getInt32(p, true); p += 4; return v; },
    i64: () => { const v = Number(dv.getBigInt64(p, true)); p += 8; return v; },
    f64: () => { const v = dv.getFloat64(p, true); p += 8; return v; },
    str: () => { const n = r.u32(); const s = buf.subarray(p, p + n).toString("utf8"); p += n; return s; },
    bytes: (n) => { const b = buf.subarray(p, p + n); p += n; return b; },
    atEnd: () => p === buf.length,
  };
  return r;
}
function readDoc(r) {
  const d = { name: r.str(), rate: r.i64() / 65536, bps: r.i32(), baseFreq: r.i32(), selSt: r.u32(), selEnd: r.u32(),
              firstSelTrack: r.i32(), lastSelTrack: r.i32(), loopSt: r.u32(), loopEnd: r.u32(), tracks: [] };
  const n = r.u32();
  for (let t = 0; t < n; t++) { const size = r.u32(); r.u8(); r.u8(); r.i32(); d.tracks.push(Buffer.from(r.bytes(size))); }
  return d;
}
function readParams(r) {
  const o = {}, n = r.u32();
  for (let i = 0; i < n; i++) { const k = r.str(), kind = r.u8(); o[k] = kind === 0 ? r.i64() : kind === 1 ? r.f64() : r.str(); }
  return o;
}
function load(file) {
  const r = reader(readFileSync(join(DIR, file)));
  if (r.bytes(4).toString() !== "SEFX") throw new Error("bad magic");
  if (r.u32() !== 1) throw new Error("unknown fixture version");
  const f = { module: r.str(), signature: r.str(), cases: [] }, n = r.u32();
  for (let c = 0; c < n; c++) {
    const cs = { name: r.str(), randSeed: r.u32(), doExtend: r.u8(), extendAnswer: r.u8() };
    cs.params = readParams(r); cs.input = readDoc(r); cs.result = r.i32(); cs.expected = readDoc(r);
    const sp = r.u32(); for (let s = 0; s < sp; s++) readDoc(r);
    f.cases.push(cs);
  }
  if (!r.atEnd()) throw new Error("trailing bytes");
  return f;
}

// SampleFormat.h: 8-bit is offset binary; wider is big-endian signed, at most 4 value bytes.
const fsOf = (bps) => FX.frameSizeFor(bps);
function decode(bytes, bps) {
  const fs = fsOf(bps), n = Math.floor(bytes.length / fs), vb = Math.min(fs, 4), out = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * fs;
    if (vb === 1) { out[i] = ((bytes[o] ^ 0x80) << 24) >> 24; continue; }
    let v = 0; for (let b = 0; b < vb; b++) v = v * 256 + bytes[o + b];
    const bitsV = vb * 8; if (v >= 2 ** (bitsV - 1)) v -= 2 ** bitsV;
    out[i] = v;
  }
  return out;
}
const sameInts = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const firstDiff = (a, b) => { for (let i = 0; i < Math.max(a.length, b.length); i++) if (a[i] !== b[i]) return `at sample ${i}: got ${a[i]}, want ${b[i]} (lengths ${a.length}/${b.length})`; return ""; };
function range(doc, t) {
  const fs = fsOf(doc.bps), size = doc.tracks[t].length;
  let st = Math.min(doc.selSt, size), en = Math.min(doc.selEnd, size);
  st -= st % fs; en -= en % fs;
  return [st / fs, en / fs];
}
function expand(doc) {
  if (doc.selSt === doc.selEnd) { doc.selSt = 0; doc.selEnd = Math.max(...doc.tracks.map((t) => t.length)); }
}

const RUNNERS = {
  "flanger.fx": (cs) => {
    const d = cs.input; expand(d);
    const tracks = d.tracks.map((t) => decode(t, d.bps));
    for (let t = d.firstSelTrack - 1; t < d.lastSelTrack; t++) {
      if (t < 0 || t >= tracks.length) continue;
      const [a, b] = range(d, t); if (a === b) continue;
      FX.flangerTrack(tracks[t], cs.params, d.bps, a, b);
    }
    return { got: tracks, want: cs.expected.tracks.map((t) => decode(t, d.bps)) };
  },
  "granular-synthesis.fx": (cs) => newTracks(cs, (src, p, bits) => [FX.granular(src, p, bits, p.seed ?? 1).acc]),
  "sample-hose.fx": (cs) => newTracks(cs, (src, p, bits) => { const r = FX.hose(src, p, bits, p.seed ?? 1); return r.cancelled ? null : r.accs; }),
  "low-pass-iir.fx": (cs) => iirCase(cs, "lp"), "high-pass-iir.fx": (cs) => iirCase(cs, "hp"), "shelving.fx": (cs) => iirCase(cs, "sh"),
};
function newTracks(cs, run) {
  const d = cs.input; expand(d);
  const src = d.firstSelTrack - 1, tracks = d.tracks.map((t) => decode(t, d.bps));
  if (src >= 0 && src < tracks.length) {
    const [a, b] = range(d, src);
    const accs = (b - a) >= 1 ? run(tracks[src].slice(a, b), cs.params, d.bps) : null;
    if (accs && accs[0].length) for (const acc of accs) tracks.push(FX.finish(acc, d.bps).ints);
  }
  return { got: tracks, want: cs.expected.tracks.map((t) => decode(t, d.bps)) };
}
function iirCase(cs, kind) {
  const d = cs.input; expand(d);
  const tracks = d.tracks.map((t) => decode(t, d.bps));
  for (let t = d.firstSelTrack - 1; t < d.lastSelTrack; t++) {
    if (t < 0 || t >= tracks.length) continue;
    const [a, b] = range(d, t); if (a === b) continue;
    const seg = tracks[t].subarray(a, b); FX.iir1995(seg, kind, cs.params.a, cs.params.b, d.bps);
  }
  return { got: tracks, want: cs.expected.tracks.map((t) => decode(t, d.bps)) };
}

let pass = 0, fail = 0;
for (const [file, run] of Object.entries(RUNNERS)) {
  const f = load(file);
  for (const cs of f.cases) {
    const { got, want } = run(cs);
    const ok = got.length === want.length && got.every((t, i) => sameInts(t, want[i]));
    if (ok) pass++;
    else { fail++; const i = got.findIndex((t, k) => !want[k] || !sameInts(t, want[k])); console.log(`FAIL ${f.module} — ${cs.name}: tracks ${got.length}/${want.length}${i >= 0 && want[i] ? ", track " + (i + 1) + " " + firstDiff(got[i], want[i]) : ""}`); }
  }
  console.log(`${f.module}: ${f.cases.length} case(s)`);
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
