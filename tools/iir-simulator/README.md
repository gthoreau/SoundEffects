# IIR filter simulator (experiment)

One HTML page to hear and see SoundEffects' three IIR filters — **Low Pass IIR**,
**High Pass IIR**, **Shelving** — with continuous coefficients and no overflow, next
to the app's 1995 behaviour. An experiment kept on its own branch; the app
(`native/`) is unchanged.

## Open it

Double-click `index.html` (or `open tools/iir-simulator/index.html`). No build, no
server, no dependencies. Drop a WAV or AIFF on the page (or click the drop zone).
8/16/24/32-bit PCM and float, mono or stereo, any sample rate; AIFF-C `sowt`/`fl32`
too. Anything else the browser can decode (MP3…) also loads, treated as 16-bit.

When served over http, `index.html?src=<url>` loads a file directly (used for testing).

## What it does

| Filter | Formula |
|---|---|
| Low Pass | y(n) = A·x(n) + B·y(n−1) |
| High Pass | y(n) = A·x(n) − B·y(n−1) |
| Shelving | y(n) = x(n) + A·x(n−1) + B·y(n−1) |

- **Default mode:** A and B are continuous (3 decimals), maths in floating point.
  - **B is held inside ±0.999** — the pole stays inside the unit circle, so nothing blows up.
  - **Auto gain** (on by default) divides by the filter's peak gain, max(|H(DC)|, |H(Nyquist)|)
    — a first-order response is monotonic, so that *is* its peak. The loudest band
    sits at 0 dB: Low Pass keeps its bass level, High Pass its treble level, Shelving
    its louder shelf. Consequence: for Low/High Pass, A then only sets the polarity
    and **B alone shapes the sound**.
  - **Overflow turn-down** (always on): peak gain does not bound the output for
    every signal (a filter's worst case is the sum of |h(n)|, which for Shelving
    can exceed the peak gain, and phase shifts can make a full-scale input
    overshoot). So after rendering, if the result still peaks above −0.01 dBFS,
    the whole render is scaled down to fit. Nothing is ever clipped; the readout shows
    how many dB each stage applied.
  - The delay line is seeded with the steady state for the first sample
    (y(−1) = H(DC)·x(0)), so there is no start-up click and the first sample is filtered too.
- **1995 mode** reproduces `native/Source/effects/modules/Iir.cpp` exactly:
  `trunc(coef×10)`, integer maths with per-term truncating `/10`, delay line seeded
  with the untouched first sample, clamped to the file's bit depth, no stability check.
  The readout counts the clamped samples.

The response plot shows the curve you hear (gains included) and, dashed, what the app
does today with the same typed A and B. The cutoff marker is the −3 dB point below the
loud end (Low/High Pass) or the dB midpoint of the shelf. Typing a frequency in the
f<sub>c</sub> field sets B for that −3 dB point.

## Low Pass cutoffs (44.1 kHz)

f<sub>c</sub> ≈ −ln(B)·fs/2π (exact −3 dB values below):

| B | 0.5 | 0.7 | 0.8 | 0.9 | 0.95 | 0.98 | 0.99 | 0.995 | 0.999 |
|---|---|---|---|---|---|---|---|---|---|
| f<sub>c</sub> | 5.07 kHz | 2.53 kHz | 1.57 kHz | 740 Hz | 360 Hz | 142 Hz | 71 Hz | 35 Hz | 7 Hz |

The app stops at B = 0.9 (≈ 740 Hz); B ≥ 1.0 is unstable. For High Pass the same B
mirrors the curve around fs/4: its −3 dB point is at fs/2 − f<sub>c</sub>, which is why
it acts as a treble tilt rather than a bass cut.

Controls: <kbd>Space</kbd> play/stop, <kbd>S</kbd> switch original/filtered (both play in
sync, the switch is a 6 ms crossfade), <kbd>L</kbd> loop, click a waveform to seek.
"Save filtered WAV" writes the current result.
