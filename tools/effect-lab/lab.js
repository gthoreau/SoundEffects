// Effect Lab — shared machinery for the SoundEffects effect simulators.
// Loader (WAV/AIFF), A/B transport, waveforms, spectrum, spectrogram, a form
// builder, the preset store, and the app's own arithmetic helpers (units, tween,
// rand(), grain envelope) ported from native/Source/effects.
"use strict";

const Lab = (() => {
  const $ = (id) => document.getElementById(id);
  const css = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const TOOLS = [
    ["index.html", "home", "Home"],
    ["iir.html", "iir", "IIR Filters"],
    ["flanger.html", "flanger", "Flanger"],
    ["sample-hose.html", "hose", "Sample Hose"],
    ["granular.html", "granular", "Granular Synthesis"],
  ];

  // ───────────────────────── formatting ─────────────────────────
  const dB = (g) => 20 * Math.log10(Math.max(Math.abs(g), 1e-12));
  const fmtDb = (g) => { const v = dB(g); return (v > 0.05 ? "+" : "") + v.toFixed(1) + " dB"; };
  const fmtHz = (f) => (f >= 1000 ? (f / 1000).toFixed(f >= 10000 ? 1 : 2) + " kHz" : Math.round(f) + " Hz");
  const fmtS = (s) => (s < 1 ? (s * 1000).toFixed(s < 0.01 ? 2 : 1) + " ms" : s.toFixed(2) + " s");
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ───────────────────────── the app's arithmetic ─────────────────────────
  // The app's arithmetic lives in fx-core.js (load it before this file).
  const { frameSizeFor, limitsFor, msToBytes, bytesToMs, tween, grainEnvelope, AnsiCRandom } = FX;
  // Like the app: a duration recalled from a preset (the Setup popup) is rounded to
  // the nearest sample; one typed or dragged afterwards is truncated. Keys recalled
  // and not edited since:
  let recalled = new Set();
  const durBytes = (key, ms, rate, bits) => (recalled.has(key) ? FX.setupBytes(ms, rate, bits) : msToBytes(ms, rate, bits));
  const markEdited = (key) => recalled.delete(key);
  /** Float channel → the app's integer samples at a bit depth. */
  function toInts(ch, bits) {
    const lim = 2 ** (bits - 1), out = new Int32Array(ch.length);
    for (let i = 0; i < ch.length; i++) out[i] = Math.max(-lim, Math.min(lim - 1, Math.round(ch[i] * lim)));
    return out;
  }
  function fromInts(ints, bits) {
    const lim = 2 ** (bits - 1), out = new Float32Array(ints.length);
    for (let i = 0; i < ints.length; i++) out[i] = ints[i] / lim;
    return out;
  }
  /**
   * The Norris modules' final write: trunc and clamp a float accumulator. With
   * `protect`, scale everything down to fit instead (not what the app does).
   */
  function finishAcc(accs, bits, protect) {
    const { min, max } = limitsFor(bits);
    let peak = 0;
    for (const a of accs) for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > peak) peak = v; }
    const scale = protect && peak > max ? max / peak : 1;
    let clipped = 0, total = 0;
    const out = accs.map((a) => {
      const o = new Int32Array(a.length); total += a.length;
      for (let i = 0; i < a.length; i++) {
        let v = Math.trunc(a[i] * scale);
        if (v < min) { v = min; clipped++; } else if (v > max) { v = max; clipped++; }
        o[i] = v;
      }
      return fromInts(o, bits);
    });
    return { out, clipped, total, scale, peakOver: peak / max };
  }

  // ───────────────────────── file loading ─────────────────────────
  function parseWav(dv) {
    if (dv.getUint32(0) !== 0x52494646 || dv.getUint32(8) !== 0x57415645) return null;
    let p = 12, fmt = null, data = null;
    while (p + 8 <= dv.byteLength) {
      const id = dv.getUint32(p), sz = dv.getUint32(p + 4, true), body = p + 8;
      if (id === 0x666d7420) {
        let tag = dv.getUint16(body, true);
        if (tag === 0xfffe && sz >= 40) tag = dv.getUint16(body + 24, true);
        fmt = { tag, nch: dv.getUint16(body + 2, true), rate: dv.getUint32(body + 4, true), bits: dv.getUint16(body + 14, true) };
      } else if (id === 0x64617461) data = { off: body, len: Math.min(sz, dv.byteLength - body) };
      p = body + sz + (sz & 1);
    }
    if (!fmt || !data) throw new Error("WAV without fmt/data chunk");
    const { tag, nch, bits } = fmt, bps = bits / 8, frames = Math.floor(data.len / (bps * nch));
    if (tag !== 1 && tag !== 3) throw new Error(`WAV format ${tag} not supported (PCM or float only)`);
    return deinterleave(dv, data.off, frames, nch, bps, reader(dv, tag === 3 ? "float" : "int", bits, true), fmt.rate, tag === 3 ? 16 : bits);
  }
  function parseAiff(dv) {
    if (dv.getUint32(0) !== 0x464f524d) return null;
    const form = dv.getUint32(8); if (form !== 0x41494646 && form !== 0x41494643) return null;
    let p = 12, comm = null, ssnd = null;
    while (p + 8 <= dv.byteLength) {
      const id = dv.getUint32(p), sz = dv.getUint32(p + 4), body = p + 8;
      if (id === 0x434f4d4d) {
        const exp = dv.getUint16(body + 8) & 0x7fff, hi = dv.getUint32(body + 10), lo = dv.getUint32(body + 14);
        const rate = (hi * 2 ** 32 + lo) * 2 ** (exp - 16383 - 63);
        let comp = "NONE"; if (form === 0x41494643 && sz >= 22) comp = String.fromCharCode(dv.getUint8(body + 18), dv.getUint8(body + 19), dv.getUint8(body + 20), dv.getUint8(body + 21));
        comm = { nch: dv.getInt16(body), frames: dv.getUint32(body + 2), bits: dv.getInt16(body + 6), rate: Math.round(rate), comp };
      } else if (id === 0x53534e44) ssnd = body + 8 + dv.getUint32(body);
      p = body + sz + (sz & 1);
    }
    if (!comm || ssnd == null) throw new Error("AIFF without COMM/SSND chunk");
    const c = comm.comp.toLowerCase();
    let kind = "int", le = false, bits = comm.bits;
    if (c === "sowt") le = true;
    else if (c === "fl32") { kind = "float"; bits = 32; } else if (c === "fl64") { kind = "float"; bits = 64; }
    else if (c !== "none" && c !== "twos") throw new Error(`AIFF-C compression '${comm.comp}' not supported`);
    const bps = Math.ceil(bits / 8), frames = Math.min(comm.frames, Math.floor((dv.byteLength - ssnd) / (bps * comm.nch)));
    return deinterleave(dv, ssnd, frames, comm.nch, bps, reader(dv, kind, bits, le, true), comm.rate, kind === "float" ? 16 : bits);
  }
  function reader(dv, kind, bits, le, signed8 = false) {
    if (kind === "float") return bits === 64 ? (o) => dv.getFloat64(o, le) : (o) => dv.getFloat32(o, le);
    if (bits <= 8) return signed8 ? (o) => dv.getInt8(o) / 128 : (o) => (dv.getUint8(o) - 128) / 128;
    if (bits <= 16) return (o) => dv.getInt16(o, le) / 32768;
    if (bits <= 24) return le ? (o) => (dv.getUint8(o) | dv.getUint8(o + 1) << 8 | dv.getInt8(o + 2) << 16) / 8388608
                              : (o) => (dv.getInt8(o) << 16 | dv.getUint8(o + 1) << 8 | dv.getUint8(o + 2)) / 8388608;
    return (o) => dv.getInt32(o, le) / 2147483648;
  }
  function deinterleave(dv, off, frames, nch, bps, read, rate, bits) {
    const ch = Array.from({ length: nch }, () => new Float32Array(frames));
    for (let f = 0, o = off; f < frames; f++) for (let c = 0; c < nch; c++, o += bps) ch[c][f] = read(o);
    return { rate, bits: bits <= 8 ? 8 : bits <= 16 ? 16 : 24, ch, len: frames };
  }

  // ───────────────────────── page chrome ─────────────────────────
  let page = null;           // { id, onSound, exportName }
  let snd = null, result = null;
  function chrome(id, title) {
    const h = document.createElement("header");
    h.innerHTML = `<h1>${esc(title)}</h1><nav class="lab">${TOOLS.map(([href, k, name]) => `<a href="${href}" class="${k === id ? "on" : ""}">${name}</a>`).join("")}</nav>` +
      (id === "home" ? "" : `<div id="drop" tabindex="0"><b>Drop a WAV or AIFF here</b> or click to choose. <span id="fileinfo"></span></div><input id="file" type="file" accept=".wav,.wave,.aif,.aiff,.aifc,audio/*" hidden>`);
    document.body.prepend(h);
    if (id === "home") return;
    const t = document.createElement("div"); t.id = "transport";
    t.innerHTML = `<button class="btn" id="play" disabled>▶ Play</button>
      <div class="seg" id="ab"><button data-s="o">Original</button><button data-s="f" class="on">Result</button></div>
      <label class="check" style="margin:0"><input type="checkbox" id="loop" checked><span>Loop</span></label>
      <span>Volume <input id="vol" type="range" min="0" max="1" step="0.01" value="0.8" style="width:100px;vertical-align:middle"></span>
      <span id="pos"></span><span id="status"></span>
      <button class="btn" id="export" disabled>Save result WAV</button>
      <span class="hint"><kbd>Space</kbd> play/stop · <kbd>S</kbd> original/result · <kbd>L</kbd> loop</span>`;
    document.body.append(t);
    wireTransport(); wireLoader();
  }
  function wireLoader() {
    $("drop").onclick = () => $("file").click();
    $("drop").onkeydown = (e) => { if (e.key === "Enter") $("file").click(); };
    $("file").onchange = () => { if ($("file").files[0]) loadFile($("file").files[0]); };
    for (const ev of ["dragenter", "dragover"]) document.addEventListener(ev, (e) => { e.preventDefault(); $("drop").classList.add("over"); });
    for (const ev of ["dragleave", "drop"]) document.addEventListener(ev, (e) => { e.preventDefault(); $("drop").classList.remove("over"); });
    document.addEventListener("drop", (e) => { const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
    const src = new URLSearchParams(location.search).get("src");
    if (src) fetch(src).then((r) => r.arrayBuffer()).then((b) => loadBuffer(b, decodeURIComponent(src.split("/").pop()))).catch((e) => console.warn(e));
  }
  async function loadFile(f) { try { await loadBuffer(await f.arrayBuffer(), f.name); } catch (e) { alert(`Could not read ${f.name}: ${e.message}`); } }
  async function loadBuffer(buf, name) {
    const dv = new DataView(buf);
    let s = null;
    try { s = parseWav(dv) || parseAiff(dv); } catch (e) { console.warn(e); }
    if (!s) {
      const ab = await ensureCtx().decodeAudioData(buf.slice(0));
      s = { rate: ab.sampleRate, bits: 16, ch: Array.from({ length: ab.numberOfChannels }, (_, i) => ab.getChannelData(i)), len: ab.length };
    }
    if (!s.len) throw new Error("the file holds no samples");
    s.name = name; stop(); snd = s; result = null; resultBuf = null; off0 = 0;
    origBuf = toBuffer(s.ch, s.rate);
    $("fileinfo").innerHTML = `— <b>${esc(name)}</b> · ${s.ch.length === 1 ? "mono" : s.ch.length === 2 ? "stereo" : s.ch.length + " ch"} · ${s.rate} Hz · ${s.bits}-bit · ${(s.len / s.rate).toFixed(2)} s`;
    $("play").disabled = false;
    page.onSound(s);
    drawViews();
  }

  // ───────────────────────── result + render scheduling ─────────────────────────
  let renderTimer = 0;
  /** Debounced call of the page's render (heavy effects take a moment). */
  function schedule(fn, delay = Math.min(600, Math.max(60, (Lab.lastRenderMs || 0) * 1.5))) {   // heavier renders wait for the slider to settle
    clearTimeout(renderTimer);
    if (snd) $("status").textContent = "rendering…";
    renderTimer = setTimeout(() => {
      const t = performance.now(); fn();
      $("status").textContent = ""; Lab.lastRenderMs = performance.now() - t;
    }, delay);
  }
  function setResult(chs) {
    result = chs; resultBuf = chs ? toBuffer(chs, snd.rate) : null;
    $("export").disabled = !chs;
    if (playing) restartResult();
    drawViews();
  }

  // ───────────────────────── playback ─────────────────────────
  let ctx = null, master = null, gO = null, gF = null, origBuf = null, resultBuf = null;
  let srcO = null, srcF = null, t0 = 0, off0 = 0, playing = false, listen = "f", loop = true;
  function ensureCtx() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = +$("vol").value; master.connect(ctx.destination);
      gO = ctx.createGain(); gF = ctx.createGain(); gO.connect(master); gF.connect(master); listenGains(true);
    }
    return ctx;
  }
  function toBuffer(chs, rate) {
    const c = ensureCtx(), b = c.createBuffer(chs.length, Math.max(1, chs[0].length), rate);
    chs.forEach((d, i) => b.copyToChannel(d, i)); return b;
  }
  const durOf = (b) => (b ? b.duration : 0);
  const axisDur = () => Math.max(durOf(origBuf), durOf(resultBuf));
  function elapsed() { return playing ? Math.max(0, ctx.currentTime - t0) : 0; }
  /** Position in seconds within the buffer being listened to. */
  function position() {
    const d = durOf(listen === "o" ? origBuf : resultBuf) || durOf(origBuf);
    const p = off0 + elapsed();
    return loop && d ? p % d : Math.min(p, d);
  }
  function startSrc(buf, gain, when, at) {
    if (!buf) return null;
    const d = buf.duration; let o = at;
    if (o >= d) { if (!loop) return null; o = o % d; }
    const s = ctx.createBufferSource(); s.buffer = buf; s.loop = loop; s.connect(gain); s.start(when, o);
    return s;
  }
  function play(from = off0) {
    if (!snd || !resultBuf) return;
    ensureCtx(); ctx.resume(); stopSources();
    if (!loop && from >= axisDur() - 0.01) from = 0;
    const when = ctx.currentTime + 0.03;
    srcO = startSrc(origBuf, gO, when, from); srcF = startSrc(resultBuf, gF, when, from);
    t0 = when; off0 = from; playing = true; syncPlay(); tick();
  }
  function restartResult() {
    const when = Math.max(ctx.currentTime + 0.02, t0), at = off0 + (when - t0);
    const old = srcF; srcF = startSrc(resultBuf, gF, when, at);
    if (old) { try { old.stop(when); } catch {} }
  }
  function stopSources() { for (const s of [srcO, srcF]) if (s) { try { s.stop(); } catch {} s.disconnect(); } srcO = srcF = null; }
  function stop() {
    if (!playing) return;
    off0 = loop ? (off0 + elapsed()) % (axisDur() || 1) : Math.min(off0 + elapsed(), axisDur());
    stopSources(); playing = false; syncPlay(); drawViews();
  }
  function listenGains(now) {
    if (!ctx) return; const t = ctx.currentTime, o = listen === "o" ? 1 : 0;
    for (const [g, v] of [[gO, o], [gF, 1 - o]]) { g.gain.cancelScheduledValues(t); if (now) g.gain.value = v; else { g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(v, t + 0.006); } }
  }
  function setListen(w) { listen = w; for (const b of $("ab").children) b.classList.toggle("on", b.dataset.s === w); listenGains(false); drawViews(); }
  function syncPlay() { $("play").textContent = playing ? "■ Stop" : "▶ Play"; }
  function tick() {
    if (!snd) return;
    if (playing && !loop && off0 + elapsed() >= axisDur()) { stopSources(); playing = false; off0 = 0; syncPlay(); }
    const d = durOf(listen === "o" ? origBuf : resultBuf);
    $("pos").textContent = `${position().toFixed(2)} / ${d.toFixed(2)} s`;
    drawPlayheads();
    if (playing) requestAnimationFrame(tick);
  }
  function seek(sec, which) {
    if (which) setListen(which);
    if (playing) play(sec); else { off0 = sec; tick(); }
  }
  function wireTransport() {
    $("play").onclick = () => (playing ? stop() : play());
    $("ab").onclick = (e) => { const s = e.target.dataset.s; if (s) setListen(s); };
    $("loop").onchange = () => { const p = playing ? off0 + elapsed() : off0; loop = $("loop").checked; if (playing) play(loop ? p : Math.min(p, axisDur())); };
    $("vol").oninput = () => { if (master) master.gain.value = +$("vol").value; };
    $("export").onclick = exportWav;
    document.addEventListener("keydown", (e) => {
      const t = e.target;
      if ((t.tagName === "INPUT" && !["checkbox", "range", "radio"].includes(t.type)) || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return;
      if (e.code === "Space") { e.preventDefault(); if (snd) $("play").click(); }
      else if (e.key === "s" || e.key === "S") setListen(listen === "o" ? "f" : "o");
      else if (e.key === "l" || e.key === "L") { $("loop").checked = !$("loop").checked; $("loop").onchange(); }
    });
  }
  function exportWav() {
    if (!result) return;
    const chs = result, n = chs[0].length, nc = chs.length, bits = snd.bits > 16 ? 24 : snd.bits === 8 ? 8 : 16, bps = bits / 8;
    const buf = new ArrayBuffer(44 + n * nc * bps), dv = new DataView(buf);
    const w4 = (o, s) => [...s].forEach((c, i) => dv.setUint8(o + i, c.charCodeAt(0)));
    w4(0, "RIFF"); dv.setUint32(4, 36 + n * nc * bps, true); w4(8, "WAVE"); w4(12, "fmt "); dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true); dv.setUint16(22, nc, true); dv.setUint32(24, snd.rate, true); dv.setUint32(28, snd.rate * nc * bps, true);
    dv.setUint16(32, nc * bps, true); dv.setUint16(34, bits, true); w4(36, "data"); dv.setUint32(40, n * nc * bps, true);
    const full = 2 ** (bits - 1);
    for (let i = 0, o = 44; i < n; i++) for (let c = 0; c < nc; c++, o += bps) {
      const v = Math.max(-full, Math.min(full - 1, Math.round(chs[c][i] * full)));
      if (bits === 8) dv.setUint8(o, v + 128); else if (bits === 16) dv.setInt16(o, v, true);
      else { dv.setUint8(o, v & 255); dv.setUint8(o + 1, (v >> 8) & 255); dv.setInt8(o + 2, v >> 16); }
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([buf], { type: "audio/wav" }));
    a.download = `${snd.name.replace(/\.[^.]+$/, "")} — ${page.exportName ? page.exportName() : page.id}.wav`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ───────────────────────── drawing ─────────────────────────
  function prep(cv) {
    const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1;
    if (cv.width !== Math.round(r.width * d) || cv.height !== Math.round(r.height * d)) { cv.width = Math.round(r.width * d); cv.height = Math.round(r.height * d); }
    const g = cv.getContext("2d"); g.setTransform(d, 0, 0, d, 0, 0); g.clearRect(0, 0, r.width, r.height);
    return { g, w: r.width, h: r.height };
  }
  const peakOf = (chs) => { let p = 0; for (const c of chs) for (let i = 0; i < c.length; i++) { const a = Math.abs(c[i]); if (a > p) p = a; } return p; };
  // Static layers are cached as bitmaps so the playhead can redraw at 60 fps.
  const layers = new Map();
  function layer(cv, key, paint) {
    const r = cv.getBoundingClientRect(), d = devicePixelRatio || 1, W = Math.round(r.width * d), H = Math.round(r.height * d);
    if (!W || !H) return { g: cv.getContext("2d"), w: 0, h: 0 };   // not laid out yet
    let L = layers.get(cv);
    if (!L || L.key !== key || L.c.width !== W || L.c.height !== H) {
      const c = document.createElement("canvas"); c.width = W; c.height = H;
      const g = c.getContext("2d"); g.scale(d, d); paint(g, r.width, r.height);
      L = { key, c }; layers.set(cv, L);
    }
    const { g, w, h } = prep(cv); g.drawImage(L.c, 0, 0, w, h);
    return { g, w, h };
  }
  const ids = new WeakMap(); let nid = 0;
  const oid = (o) => (o ? (ids.get(o) ?? (ids.set(o, ++nid), nid)) : 0);
  function wave(cv, chs, color, which) {
    const dur = axisDur();
    const { g, w, h } = layer(cv, `${oid(chs)}|${which}|${dur}`, (g, w, h) => {
      g.fillStyle = css("--bg"); g.fillRect(0, 0, w, h);
      if (!chs) return;
      const lane = h / chs.length, rate = snd.rate, px = Math.max(1, Math.floor(w * (chs[0].length / rate) / dur));
      chs.forEach((c, ci) => {
        const mid = lane * ci + lane / 2, amp = lane / 2 - 2, per = c.length / px;
        g.strokeStyle = css("--grid"); g.beginPath(); g.moveTo(0, mid + .5); g.lineTo(w, mid + .5); g.stroke();
        g.fillStyle = color;
        for (let x = 0; x < px; x++) {
          let a = 1, b = -1; const s = Math.floor(x * per), e = Math.max(s + 1, Math.floor((x + 1) * per));
          for (let i = s; i < e && i < c.length; i++) { const v = c[i]; if (v < a) a = v; if (v > b) b = v; }
          if (b < a) continue;
          const y0 = mid - Math.min(1, b) * amp, y1 = mid - Math.max(-1, a) * amp;
          g.fillRect(x, y0, 1, Math.max(1, y1 - y0));
          if (b >= 0.9999 || a <= -1) { g.fillStyle = css("--bad"); g.fillRect(x, b >= 0.9999 ? mid - amp - 1 : mid + amp, 1, 2); g.fillStyle = color; }
        }
      });
    });
    return { g, w, h };
  }
  function spectrogram(cv, chs, which) {
    const dur = axisDur();
    return layer(cv, `${oid(chs)}|${which}|${dur}|sg`, (g, w, h) => {
      g.fillStyle = "#0b0c10"; g.fillRect(0, 0, w, h);
      if (!chs) return;
      const rate = snd.rate, N = Math.round(((page && page.sgramN) || 1024) * (rate > 60000 ? 2 : rate < 30000 ? 0.5 : 1)), len = chs[0].length;
      const cols = Math.max(1, Math.floor(w * (len / rate) / dur)), rows = Math.floor(h);
      const fMin = 40, l0 = Math.log10(fMin), l1 = Math.log10(rate / 2);
      const bin = new Float64Array(rows); for (let y = 0; y < rows; y++) bin[y] = 10 ** (l1 - (y / (rows - 1)) * (l1 - l0)) / rate * N;
      const img = g.createImageData(cols, rows), re = new Float64Array(N), im = new Float64Array(N), mag = new Float64Array(N / 2 + 1);
      const win = hann(N), norm = 4 / (N * N * 0.25);
      for (let x = 0; x < cols; x++) {
        const centre = Math.floor((x + 0.5) / cols * len), off = centre - N / 2;
        re.fill(0); im.fill(0);
        for (const c of chs) for (let i = 0; i < N; i++) { const j = off + i; if (j >= 0 && j < len) re[i] += c[j] * win[i] / chs.length; }
        fft(re, im);
        for (let k = 0; k <= N / 2; k++) mag[k] = 10 * Math.log10((re[k] * re[k] + im[k] * im[k]) * norm + 1e-14);
        for (let y = 0; y < rows; y++) {
          const kf = bin[y], k = Math.min(N / 2 - 1, Math.floor(kf));
          const v = mag[k] + (mag[k + 1] - mag[k]) * (kf - k);
          const t = Math.max(0, Math.min(1, (v + 96) / 90));
          const o = (y * cols + x) * 4; const [r, gg, b] = heat(t);
          img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = b; img.data[o + 3] = 255;
        }
      }
      const tmp = document.createElement("canvas"); tmp.width = cols; tmp.height = rows; tmp.getContext("2d").putImageData(img, 0, 0);
      g.imageSmoothingEnabled = true; g.drawImage(tmp, 0, 0, cols, h);
      g.fillStyle = "rgba(255,255,255,.55)"; g.font = "10px -apple-system, sans-serif";
      for (const f of [100, 1000, 10000]) { if (f > rate / 2) continue; const y = (l1 - Math.log10(f)) / (l1 - l0) * h; g.fillRect(0, y, 4, 1); g.fillText(f >= 1000 ? f / 1000 + "k" : f, 6, y + 3); }
    });
  }
  function heat(t) { // black → blue → magenta → orange → white
    const stops = [[11, 12, 16], [34, 40, 120], [150, 40, 140], [240, 120, 40], [255, 245, 220]];
    const s = t * (stops.length - 1), i = Math.min(stops.length - 2, Math.floor(s)), f = s - i;
    return stops[i].map((v, k) => Math.round(v + (stops[i + 1][k] - v) * f));
  }
  let hannCache = {};
  function hann(N) { return hannCache[N] || (hannCache[N] = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N))); }
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang), half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < half; k++) {
          const a = i + k, b = a + half, tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
          const ncr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = ncr;
        }
      }
    }
  }
  /** Averaged power spectrum (dB, full-scale sine ≈ 0 dB). */
  function spectrum(chs, N = 4096) {
    const len = chs[0].length, acc = new Float64Array(N / 2 + 1), win = hann(N);
    const frames = Math.max(1, Math.min(160, Math.floor(len / (N / 2))));
    const hop = frames > 1 ? (len - N) / (frames - 1) : 0;
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let f = 0; f < frames; f++) {
      const off = Math.max(0, Math.floor(f * hop)); re.fill(0); im.fill(0);
      for (const c of chs) for (let i = 0; i < N && off + i < len; i++) re[i] += c[off + i] * win[i] / chs.length;
      fft(re, im);
      for (let k = 0; k <= N / 2; k++) acc[k] += re[k] * re[k] + im[k] * im[k];
    }
    const norm = 4 / (frames * N * N * 0.25);
    for (let k = 0; k <= N / 2; k++) acc[k] = 10 * Math.log10(acc[k] * norm + 1e-14);
    return acc;
  }
  /** Shared view: waveforms wO/wF and spectrograms sO/sF when the page has them. */
  function drawViews() {
    drawPlayheads();
    for (const [id, which] of [["hO", "o"], ["hF", "f"]]) { const el = $(id); if (el) el.classList.toggle("active", listen === which); }
    if ($("pkO")) $("pkO").textContent = snd ? `${(snd.len / snd.rate).toFixed(2)} s · peak ${fmtDb(peakOf(snd.ch))} FS` : "";
    if ($("pkF")) $("pkF").textContent = result ? `${(result[0].length / snd.rate).toFixed(2)} s · peak ${fmtDb(peakOf(result))} FS` : "";
    if (page && page.onViews) page.onViews();
  }
  function drawPlayheads() {
    const items = [["wO", snd && snd.ch, css("--orig"), "o", wave], ["wF", result, css("--filt"), "f", wave], ["sO", snd && snd.ch, null, "o", spectrogram], ["sF", result, null, "f", spectrogram]];
    const dur = axisDur(), p = snd ? position() : null;
    for (const [id, chs, color, which, fn] of items) {
      const cv = $(id); if (!cv) continue;
      const { g, w, h } = fn === wave ? wave(cv, chs, color, which) : spectrogram(cv, chs, which);
      if (p != null && dur && which === listen) { g.fillStyle = css("--play"); g.fillRect(p / dur * w, 0, 1.5, h); }
    }
    if (page && page.onPlayhead) page.onPlayhead(p, dur);
  }
  function wireSeek() {
    for (const [id, which] of [["wO", "o"], ["wF", "f"], ["sO", "o"], ["sF", "f"]]) {
      const cv = $(id); if (!cv) continue;
      cv.onclick = (e) => { if (!snd) return; const r = cv.getBoundingClientRect(); seek((e.clientX - r.left) / r.width * axisDur(), which); };
    }
  }
  /** Log-frequency axis + dB grid helpers for response/spectrum plots. */
  function freqAxis(g, w, h, rate, { padL = 38, padR = 8, top = 8, bot = h - 18, lo, hi, step }) {
    const fMax = rate / 2, l0 = Math.log10(20), l1 = Math.log10(fMax);
    const x = (f) => padL + (Math.log10(Math.max(f, 20)) - l0) / (l1 - l0) * (w - padL - padR);
    const f = (px) => 10 ** (l0 + (px - padL) / (w - padL - padR) * (l1 - l0));
    const y = (v) => top + (hi - Math.max(lo - 5, Math.min(hi + 5, v))) / (hi - lo) * (bot - top);
    g.lineWidth = 1; g.font = "10px -apple-system, sans-serif"; g.fillStyle = css("--muted"); g.textAlign = "center";
    for (const fr of [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 40000]) {
      if (fr > fMax) continue; const xx = Math.round(x(fr)) + .5;
      g.strokeStyle = css("--grid"); g.beginPath(); g.moveTo(xx, top); g.lineTo(xx, bot); g.stroke();
      g.fillText(fr >= 1000 ? fr / 1000 + "k" : String(fr), xx, bot + 12);
    }
    g.textAlign = "right";
    for (let v = lo; v <= hi; v += step) {
      const yy = Math.round(y(v)) + .5; g.strokeStyle = v === 0 ? css("--line") : css("--grid");
      g.beginPath(); g.moveTo(padL, yy); g.lineTo(w - padR, yy); g.stroke(); g.fillText((v > 0 ? "+" : "") + v, padL - 4, yy + 3);
    }
    return { x, f, y, padL, padR, top, bot };
  }

  // ───────────────────────── form builder ─────────────────────────
  /**
   * fields: { key, label, type: "num"|"bool"|"choice"|"head", min, max, step, unit,
   *           log, options: [[value,label]], gate: key, hint, int }
   * `state` holds the values; `onChange(key)` fires on edits.
   */
  function form(container, fields, state, onChange0) {
    const onChange = (k) => { markEdited(k); onChange0(k); };
    const rows = [];
    for (const f of fields) {
      if (f.type === "head") {
        const d = document.createElement("div"); d.className = "fhead";
        d.innerHTML = f.gateKey ? `<input type="checkbox" data-k="${f.gateKey}"><span>${f.label}</span>` : `<span>${f.label}</span>`;
        if (f.hint) d.innerHTML += ` <span class="hint">${f.hint}</span>`;
        container.append(d);
        if (f.gateKey) { const cb = d.querySelector("input"); cb.onchange = () => { state[f.gateKey] = cb.checked; sync(); onChange(f.gateKey); }; rows.push({ f: { key: f.gateKey, type: "bool" }, el: d, cb }); }
        continue;
      }
      const d = document.createElement("div");
      if (f.type === "bool") {
        d.className = "frow wide";
        d.innerHTML = `<span></span><label class="check" style="margin:0"><input type="checkbox"><span>${f.label}${f.hint ? `<small>${f.hint}</small>` : ""}</span></label>`;
        const cb = d.querySelector("input"); cb.onchange = () => { state[f.key] = cb.checked; sync(); onChange(f.key); };
        rows.push({ f, el: d, cb });
      } else if (f.type === "choice") {
        d.className = "frow wide";
        d.innerHTML = `<label>${f.label}</label><div class="seg">${f.options.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join("")}</div>`;
        d.querySelector(".seg").onclick = (e) => { const v = e.target.dataset.v; if (v != null) { state[f.key] = +v; sync(); onChange(f.key); } };
        rows.push({ f, el: d });
      } else {
        d.className = "frow";
        d.innerHTML = `<label title="${f.hint || ""}">${f.label}</label><input type="range" min="0" max="1000" step="1"><input type="number" step="${f.step ?? 1}"><span class="unit">${f.unit || ""}</span>`;
        const [r, n] = d.querySelectorAll("input");
        // log sliders: with `zero`, the leftmost notch is exactly 0 (e.g. "no variance").
        const toSlider = (v) => f.log ? (f.zero && v <= 0 ? 0 : Math.max(f.zero ? 1 : 0, Math.round(1000 * Math.log(Math.max(v, f.min) / f.min) / Math.log(f.max / f.min))))
                                      : Math.round(1000 * (v - f.min) / (f.max - f.min));
        const fromSlider = (s) => { if (f.zero && s <= 0) return 0; let v = f.log ? f.min * (f.max / f.min) ** (s / 1000) : f.min + (f.max - f.min) * s / 1000; const st = f.step ?? 1; v = Math.round(v / st) * st; return +v.toFixed(6); };
        r.oninput = () => { state[f.key] = fromSlider(+r.value); n.value = state[f.key]; onChange(f.key); };
        n.oninput = () => { const v = parseFloat(n.value); if (Number.isFinite(v)) { state[f.key] = f.int ? Math.trunc(v) : v; r.value = toSlider(state[f.key]); onChange(f.key); } };
        n.onblur = () => { n.value = state[f.key]; };
        rows.push({ f, el: d, r, n, toSlider });
      }
      container.append(d);
    }
    function sync() {
      for (const row of rows) {
        const { f } = row, v = state[f.key];
        if (row.cb) row.cb.checked = !!v;
        else if (f.type === "choice") for (const b of row.el.querySelectorAll("button")) b.classList.toggle("on", +b.dataset.v === v);
        else if (row.r) { row.r.value = row.toSlider(v); if (document.activeElement !== row.n) row.n.value = +(+v).toFixed(4); }   // display only: the state keeps full precision
        if (f.gate) row.el.classList.toggle("off", !state[f.gate]);
      }
    }
    sync();
    return { sync };
  }

  // ───────────────────────── presets ─────────────────────────
  /**
   * A preset is { module, name, settings } — `settings` uses the app's own keys,
   * durations in milliseconds (the dialogs' unit code 3).
   * opts: { container, module, factory: [{name, settings}], get(), set(settings) }
   */
  function presets(opts) {
    const key = `effectlab.presets.${opts.module}`;
    const load = () => { try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch { return []; } };
    const save = (list) => { try { localStorage.setItem(key, JSON.stringify(list)); } catch (e) { alert("Could not save in this browser: " + e.message); } };
    const box = opts.container; box.classList.add("pbox");
    box.innerHTML = `<select></select>
      <div class="btnrow"><button class="btn" data-a="app">Add to SoundEffects</button></div><div class="hint appmsg" role="status"></div>
      <div class="btnrow"><button class="btn" data-a="save">Save as…</button><button class="btn" data-a="del">Delete</button>
      <button class="btn" data-a="copy">Copy JSON</button><button class="btn" data-a="export">Export mine…</button><button class="btn" data-a="import">Import…</button></div>
      <textarea class="pjson" readonly></textarea><input type="file" accept=".json,application/json" hidden>
      <div class="hint" style="margin-top:6px">Saved in this browser. Durations are in ms, keys are the app's setting names.</div>`;
    const sel = box.querySelector("select"), ta = box.querySelector("textarea"), file = box.querySelector("input[type=file]");
    function refresh(selectName) {
      const mine = load();
      sel.innerHTML = `<option value="">— choose a preset —</option>` +
        (opts.factory.length ? `<optgroup label="Built in">${opts.factory.map((p, i) => `<option value="f${i}">${esc(p.name)}</option>`).join("")}</optgroup>` : "") +
        (mine.length ? `<optgroup label="Mine">${mine.map((p, i) => `<option value="m${i}">${esc(p.name)}</option>`).join("")}</optgroup>` : "");
      if (selectName != null) { const i = mine.findIndex((p) => p.name === selectName); if (i >= 0) sel.value = "m" + i; }
    }
    const current = () => { const v = sel.value; if (!v) return null; return v[0] === "f" ? opts.factory[+v.slice(1)] : load()[+v.slice(1)]; };
    sel.onchange = () => { const p = current(); if (p) { recalled = new Set(Object.keys(p.settings)); opts.set(structuredClone(p.settings), p); } };
    const asPreset = (name) => ({ module: opts.module, name, settings: opts.get() });
    const say = (t) => { box.querySelector(".appmsg").textContent = t; };
    // Into the app's Setup popup, through lab-server.py (a page cannot write files itself).
    async function addToApp() {
      if (location.protocol === "file:") { say("To use this button, open the lab with “Effect Lab.command” (same folder). Presets saved in this page stay here: carry them over with Export mine… then Import…"); return; }
      const cur = current();
      const name = (cur ? cur.name : prompt("Name in SoundEffects:", "") || "").trim(); if (!name) return;
      let preset = cur ? { module: opts.module, name, settings: cur.settings } : asPreset(name);
      if (opts.toApp) preset = opts.toApp(preset);
      const send = async (replace) => {
        const r = await fetch("/api/setups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ preset, replace }) });
        const j = await r.json().catch(() => ({ error: "this page is not served by Effect Lab.command" })); if (!r.ok) throw new Error(j.error); return j;
      };
      try {
        let r = await send(false);
        if (r.status === "exists") { if (!confirm(`${preset.module} already has a setup called “${preset.name}” in SoundEffects. Replace it?`)) return; r = await send(true); }
        const note = preset.note ? " " + preset.note : "";
        if (r.status === "added") { say(`“${preset.name}” is in ${preset.module}'s Setup menu.${note}`); return; }
        const where = r.holder === "SoundEffects" ? "SoundEffects is open" : `SoundEffects is loaded in ${r.holder}`;
        say(`${where}: “${preset.name}” will be added when you quit it. Then reopen it.${note}`);
        const t = setInterval(async () => {
          try {
            const s = await (await fetch("/api/status")).json();
            if (s.error) { say("Not added yet: " + s.error); return; }
            if (!s.waiting.some(([m, n]) => m === preset.module && n === preset.name)) { clearInterval(t); say(`“${preset.name}” is in ${preset.module}'s Setup menu. You can reopen SoundEffects.${note}`); }
          } catch { clearInterval(t); say(`The lab's window was closed: “${preset.name}” will be added next time you open Effect Lab.command with SoundEffects closed.`); }
        }, 1500);
      } catch (e) { say("Not added: " + (e instanceof TypeError ? "Effect Lab.command is not running." : e.message)); }
    }
    box.onclick = (e) => {
      const a = e.target.closest("button")?.dataset.a; if (!a) return;
      if (a === "app") addToApp();
      else if (a === "save") {
        const cur = current(); const name = prompt("Preset name:", cur && sel.value[0] === "m" ? cur.name : ""); if (!name) return;
        const list = load(), i = list.findIndex((p) => p.name === name);
        if (i >= 0 && !confirm(`Replace “${name}”?`)) return;
        if (i >= 0) list[i] = asPreset(name); else list.push(asPreset(name));
        save(list); refresh(name);
      } else if (a === "del") {
        if (sel.value[0] !== "m") { alert("Only your own presets can be deleted."); return; }
        const list = load(), i = +sel.value.slice(1); if (!confirm(`Delete “${list[i].name}”?`)) return;
        list.splice(i, 1); save(list); refresh();
      } else if (a === "copy") {
        const cur = current();
        const text = JSON.stringify(asPreset(cur ? cur.name : "Untitled"), null, 2);
        ta.style.display = "block"; ta.value = text; ta.select();
        navigator.clipboard?.writeText(text).catch(() => {});
      } else if (a === "export") {
        const blob = new Blob([JSON.stringify(load(), null, 2)], { type: "application/json" });
        const l = document.createElement("a"); l.href = URL.createObjectURL(blob); l.download = `${opts.module} presets.json`; l.click();
      } else if (a === "import") file.click();
    };
    file.onchange = async () => {
      try {
        let data = JSON.parse(await file.files[0].text()); if (!Array.isArray(data)) data = [data];
        const list = load(); let n = 0;
        for (const p of data) if (p && p.settings && p.name && (!p.module || p.module === opts.module)) { const i = list.findIndex((q) => q.name === p.name); if (i >= 0) list[i] = p; else list.push(p); n++; }
        save(list); refresh(); alert(`${n} preset(s) imported.`);
      } catch (e) { alert("Not a preset file: " + e.message); }
      file.value = "";
    };
    refresh();
    return { refresh, clearSelection: () => { sel.value = ""; } };
  }

  // ───────────────────────── readout ─────────────────────────
  function readout(table, rows) { table.innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join(""); }

  // ───────────────────────── boot ─────────────────────────
  function init(p) {
    page = p; chrome(p.id, p.title); wireSeek();
    addEventListener("resize", () => drawViews());
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { layers.clear(); drawViews(); });
    drawViews();
  }

  return {
    $, css, init, schedule, setResult, drawViews, prep, freqAxis, form, presets, readout, spectrum, fft,
    get snd() { return snd; }, get result() { return result; }, get listen() { return listen; }, axisDur, position, seek,
    dB, fmtDb, fmtHz, fmtS, esc, frameSizeFor, limitsFor, msToBytes, bytesToMs, tween, grainEnvelope, AnsiCRandom,
    toInts, fromInts, finishAcc, peakOf, durBytes, markEdited, lastRenderMs: 0,
  };
})();
