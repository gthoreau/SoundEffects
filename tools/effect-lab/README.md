# Effect Lab (experiment)

Small browser tools to hear and see SoundEffects' effects on a sound of your own,
and to design presets for them. An experiment on its own branch; the app
(`native/`) is unchanged.

| Page | Effect |
|---|---|
| `index.html` | home, links to the four labs |
| `flanger.html` | Flanger — with the 9 factory presets of 1995 |
| `sample-hose.html` | Sample Hose — all 27 fields |
| `granular.html` | Granular Synthesis |
| `iir.html` | Low Pass / High Pass / Shelving IIR, with continuous coefficients and a "1995 mode" |

## Open it

Double-click **`Effect Lab.command`**: it starts a small server on this Mac only
(`lab-server.py`, standard Python) and opens the home page. Keep its window open while
you use the lab. Double-clicking `index.html` also works, with everything but the
**Add to SoundEffects** button. No build, no dependencies. Drop a WAV or AIFF on a lab (8/16/24/32-bit PCM or float,
mono or stereo, any rate; AIFF-C `sowt`/`fl32` too). When served over http,
`<page>.html?src=<url>` loads a file directly (used for testing).

<kbd>Space</kbd> play/stop, <kbd>S</kbd> switch original/result while playing,
<kbd>L</kbd> loop; click a waveform or spectrogram to seek; "Save result WAV"
writes what you hear.

## Faithful to the app

`fx-core.js` is a line-for-line port of `native/Source/effects` (Flanger.cpp,
Granular.cpp, SampleHose.cpp, Norris.h, Iir.cpp, Units.h, Rng.h): integer samples at
the file's bit depth, the same truncations, `rand()` starting at 1, the final
clamp. It reproduces the repo's golden vectors (the contract the native port is
tested against) sample for sample:

```
node tools/effect-lab/test-fixtures.mjs
```

Durations are entered in ms and converted to bytes at the loaded file's rate and
depth exactly as the dialogs do (truncate, then snap to a frame). Granular and
Sample Hose read the **first** track only, as the app does; the "Source track"
choice, the random seed and "Avoid clipping" are simulator-only and never part of
a preset.

The IIR lab's default mode is deliberately *not* the app: continuous A/B, B held
inside ±0.999, an auto gain to the filter's peak gain and a post-render
turn-down, so nothing overflows. Its "1995 mode" is the app.

## Presets

**Add to SoundEffects** puts the chosen preset (or the current values, under a name you
give) in that effect's **Setup:** menu. If the app is open, or the plug-in is loaded in a
DAW, it waits and adds it when you quit: both keep their preferences in memory and would
overwrite it. A name already taken asks first. The previous preferences are kept beside
the file as `Preferences.settings.effectlab-backup`. The app reads the IIR filters' A and
B to one decimal; the button says so when that changes a preset. Checked by
`python3 tools/effect-lab/test-server.py`.

The two ways of opening the lab keep separate preset lists (the browser stores them per
address): carry yours over once with **Export mine…** then **Import…**.

Recalling a preset works like the app's Setup popup: each duration lands on the
**nearest** sample (`setupBytes`). A value you type or drag afterwards is truncated,
as in the app's dialog. So a preset sounds the same here and in SoundEffects. The
built-in Flanger and IIR presets are the app's own factory setups, with their exact names
and values.

A preset is `{ module, name, settings }`, `settings` keyed by the app's own setting
names (`flangePercent`, `rate.initialValue`, …) with durations in **milliseconds**
(unit code 3), like the app's starting values in `EffectLayouts.cpp`. Built-in
presets come first in each list; yours are kept in the browser (localStorage) —
use **Export mine…** to keep them in a file, **Import…** to bring them back, **Copy
JSON** for one preset.

The Flanger's 1995 factory presets (`disassembly/Flanger.md`) were stored as byte
counts at 22 254.5 Hz, 8-bit mono; here they are their millisecond values, so they
keep their timing at any rate.

## What each lab shows

- **Flanger** — the delay actually read over time (after the truncation and the
  envelope follower), the untouched head, the processing direction (backward
  without Feedback, so the LFO starts at the end), notch range, spectrograms.
  Clipping is impossible: the dry and wet weights add to 100 %.
- **Sample Hose** — every copy as a bar (by pitch, pan, gain or source position),
  pitch range in semitones, how many copies overlap, clamped samples.
- **Granular Synthesis** — every grain (where it lands vs. what it reads), the
  grain-length and density ramps, the grain envelope at the current Fade Level,
  clamped samples.
- **IIR Filters** — frequency response with cutoff, the app's curve for the same
  A/B, before/after spectrum. Low Pass −3 dB points at 44.1 kHz:

  | B | 0.5 | 0.7 | 0.8 | 0.9 | 0.95 | 0.98 | 0.99 | 0.995 | 0.999 |
  |---|---|---|---|---|---|---|---|---|---|
  | f<sub>c</sub> | 5.07 kHz | 2.53 kHz | 1.57 kHz | 740 Hz | 360 Hz | 142 Hz | 71 Hz | 35 Hz | 7 Hz |
