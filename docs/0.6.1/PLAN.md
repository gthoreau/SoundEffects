# SoundEffects 0.6.1 — working plan

This file is the durable memory of the 0.6.1 work. **Every session starts by
reading it**, and every sub-step that lands updates it in the same commit.

- What to build: [`specs_v0-6-1.md`](../../specs_v0-6-1.md), a local snapshot of the
  Figma Specs block "To-do v.0.6.1" `998:20646` (file `QmG2Chvizn1QXGPwQVBgnn`).
  Figma stays the source of truth. Re-sync the snapshot whenever Figma changes; read it
  with `use_figma` → `figma.spec.getContent({ specNodeId: '998:20646' })`.
- What it must look like: the Figma design system (node index below). Visuals are read
  with `use_figma` + `node.screenshot()` inline.
- Branch: `v0.6.1-dev`, cut from `v0.6.0-dev` at `917a0d9` = `main` (0.6.0) plus two
  manual-screenshot commits of the author's, which reach `main` at release. `main` stays
  shippable 0.6.0 and is merged at release.
- Rule: **one sub-step = one green commit**: `native/tests` pass and the standalone
  builds, then the commit is pushed to `origin/v0.6.1-dev` with its checkbox ticked and
  one journal line. **One step per session.** A step is complete only when the author
  has tried it in the dev build.
- Version: **0.6.1**, the author's choice (2026-11-28). `git log v0.6.0..HEAD` holds only
  manual commits; the content is two bug fixes, two drawing fixes and a revision of the
  MIDI Mapping shipped in 0.6.0 (Push to All and the pad → Sound model included).

## Decisions (settled — don't re-ask)

Agreed with the author on 2026-11-28 ("Oui, ouvre la 0.6.1"): every row below as
proposed in the 0.6.1 analysis.

| Topic | Decision |
|---|---|
| Order of work | Drawing fixes (dropdowns, separator) → MIDI pipeline bug → MIDI Mapping rework → release. The bug fix comes before the panel so the panel is tested on a sound pipeline. |
| Pause → Stop bug: cause | Found by reading, to be confirmed by a failing test first (2.1). Not in the MIDI Mapping: `KeyboardVoice` (notes ≥ C1) stops on release any Sound it started, **without looking at whether anything else changed its transport since**. (a) Key first: the key starts the Sound, the pad retriggers it, its note end pauses it, the key's release `letGo` → `engine.stop`. (b) Key after the pause: `Engine::isRolling` is false on a paused Sound, so the key plays it afresh from the caret (pause position lost) and stops it on release. A Pause clicked with the mouse under a held key has the same fate. |
| Ownership rule | **The last hand on a Sound's transport owns it.** The engine keeps one counter per Sound, bumped by every transport command that does not come from the Keyboard voice (buttons, menus, transport shortcuts, MIDI Mapping, a group's shared press; the Keyboard palette's mouse and computer keys are the voice). The voice notes the counter when it strikes; on release it stops the Sound only if the counter has not moved, otherwise it only hands back the rate (×1, if still rolling). No added latency, no new thread hop. |
| Key on a paused Sound | The key **resumes** it at the key's pitch, from where it was paused, and on release **pauses it again** (same position as the key leaves it), unless another hand touched it in between (ownership rule). Replaces 0.6.0's "restart from the caret, stop on release". |
| Pipeline review (2.3) | Check the order between mapped notes and keys (they share one queue today, split before the Keyboard), user controls under held notes, and the MIDI pump's latency under load (the 0.6.0 measure). Change something only if a problem shows; report either way. The mapping stays on the message thread unless drift is heard (0.6.0 decision unchanged). |
| Pad note end (2.3) | A mapped note's end acts only if its Sound is still in the state the note's start left it: a Stop or Pause pressed meanwhile (button, menu, another pad) is not undone. A key that resumed it and paused it again on release leaves that state, so the note's end still acts. Same spirit as the Keyboard's ownership rule. |
| Held key = pitch (2.3) | While a key is down, a mapped pad's Play that restarts a Sound the Keyboard aims at keeps the key's pitch (`MidiMapRouter::afterCommand` → `KeyboardVoice::holdPitch`, same engine batch). |
| One pump, one block (2.3) | Each MIDI pump tick posts everything it handled in one `Engine::Batch`, so a pad and a key a sequencer sends together land in the same audio block. |
| Pad → Sound | A pad is assigned to a **Sound**, whatever its Mixer slot; reordering the Mixer no longer changes what a pad plays. The pad shows the Sound's current slot number. Closing a Sound unassigns its pads. Import Sound leaves the map alone. |
| Persistence | The .sefx has no Sound ids (Windows are saved in order), so **v7** stores each pad's Sound as its index in the saved Window list (none = −1). A **v6** file converts at load: each pad's slot → the Sound in that slot then (none if empty). Older files open with an empty map. Plug-in state alike. |
| Pads | Latching push-on / push-off; one down at a time; a click on the down pad releases it. With none down the settings area shows "Select a MIDI note to assign a Sound" (`1507:27476` first variant). The panel opens with **no pad down**; which pad is down is not saved. A MIDI note never selects a pad. |
| Pad looks | Per `1450:10209`: up / down × assigned / not × triggered / not. Assigned: fill = the Sound's theme colour (`macos8-gray` hidden-theme rule). Triggered assigned: gray-600 fill, letter, number and its box in the theme colour; triggered unassigned: gray-500 fill, white text. This **replaces** 0.6.0's `[NATIVE]` dark flash; the 150 ms minimum stays. |
| Settings area | Sound dropdown: "No Sound" then "N - name" per Sound in Mixer order. Note start / Note End dropdowns (Play / Stop / Pause), disabled while the pad has no Sound; the 0.6.0 start/end constraint stays (start Stop or Pause forces end Play; start Play allows Stop or Pause). |
| Push to All | Enabled as soon as Note start or Note End is changed on the down pad; a click copies that pad's start and end to every **assigned** pad, then it greys again. Selecting another pad (or releasing it) greys it too. |
| Figma inconsistencies | The first variant of `1507:27476` is 220 px high and reads "Registers notes…"; the other three are 218 px and read "Registers **MIDI** notes C0 to B0 (Ableton C-1 to B-1)". Follow the three. |
| Separator | `560:6713`: three whole-pixel rows, gray-200 / gray-400 / white (3 px; no more half pixels, no gray-500). **One shared painter** replaces the five copies in code: dropdown menus (`Os8Widgets.cpp`), menu bar (`AppMenuBar.cpp`), Source/Record groove (`WindowComponent.cpp`), Audio/MIDI Setup (`AudioSetupPopup.cpp`), MIDI Mapping (`MidiMapPanel.cpp`). Row heights around it re-checked against Figma. |
| Dropdown overflow | `Os8LookAndFeel::drawPopupMenuItemWithOptions` lays the hovered row and the separator over JUCE's full window width while the frame stops 3 px short. Lay rows out on the frame's width, as `Os8AppMenuLookAndFeel` already does. |
| Source → Record groove | **Settled (author, 2026-11-28): stays 8 px** (3 whole-pixel rows 18–20 of the transport area, centred on Source); the transport stays 228 px. Figma's `Transport-controls` 589:8301 instance at 26 × 3, y 11.5 (246 px transport) is not followed — it took the reworked component's width. |

## Figma node index

| What | Node |
|---|---|
| Spec | To-do `998:20646` |
| MIDI Mapping panel (4 variants: pad-clicked × sound-assigned × applied-to-all) | `1507:27476` |
| Note pads (8 states) | `1450:10209` |
| Menu separator | `560:6713` |
| Dropdown menus | `339:11140` |
| Application menu | `543:6437` |

Where `menu_separator` is used in Figma (45 instances): Application-menu `543:6437`,
Sound-window `135:4722`, channel-midi-mapping `1507:27476`, App-layout `700:14314`,
Transport-controls `589:8301`, dropdown-menus `339:11140`, popups `1447:9163`.
The 0.6.0, 0.5.0 and 0.4.0 indexes still hold for everything else.

## Where things are (found 2026-11-28)

- **Keyboard voice:** `engine/KeyboardVoice.cpp` — `strike` (own / borrowed / started), `letGo` (stops what it started), `midiNoteOff`; `Engine::isRolling` = playing only (`Engine.h` ~256).
- **Mapping:** `engine/MidiMap.h` (`MapPad::slot`, `MidiMapPlayer`), `engine/MidiMapRouter.h` (resolves the slot at note-on via `engine.windowInSlot`; `apply` without an editor), `CanvasComponent::performMapped` (with an editor).
- **Panel:** `ui/MidiMapPanel.{h,cpp}` (radios today, `kContentHeight = 238`).
- **State:** `engine/EngineState.cpp` — Windows saved in order with `slot`; the map after Main Level (v6, ~255 write, ~388 read).
- **Dropdown rows:** `ui/Os8Widgets.cpp` ~108–170; the fixed menu bar rows: `ui/AppMenuBar.cpp` ~115.

## Steps

### 0. Set-up
- [x] 0.1 Branch `v0.6.1-dev`, `specs_v0-6-1.md`, this plan with the decisions agreed

### 1. Drawing fixes
- [x] 1.1 **Dropdown menus**: rows and separator on the frame's width; every dropdown in the app opened and compared with `339:11140` (1× and 2×)
- [x] 1.2 **Separator** `560:6713`: one shared painter at the five sites; menu bar, dropdowns, Sound window, Audio/MIDI Setup and MIDI panel compared with Figma. Includes the dropdown separator's row: 3 px rule + 1 px gap (Figma's next row starts 4 px down) where `Os8LookAndFeel::kSeparatorHeight` is 6, which makes each dropdown 2 px taller per separator than `339:11140` (seen in 1.1's renders)

### 2. MIDI pipeline
- [x] 2.1 **Reproduce**: engine tests that fail today — pad Play → Pause with a key held (key first, key after), mouse Pause under a held key, key on a paused Sound
- [x] 2.2 **Ownership rule** and key-on-paused behaviour; the 2.1 tests pass; declick scenarios unchanged; TSan
- [x] 2.3 **Review**: mapped notes vs keys order, user controls under held notes, pump latency under load; report in the journal, fix only what shows

### 3. MIDI Mapping rework
- [x] 3.1 **Model**: pads hold a Sound, closing a Sound unassigns; .sefx / plug-in state v7, v6 converted at load; state and engine tests (reordered Mixer, closed Sound, round trip, v6 file)
- [x] 3.2 **Panel** per `1507:27476` / `1450:10209`: latching pads, placeholder, notched separator, Sound / Note start / Note End dropdowns, the eight pad states, theme colour
- [x] 3.3 **Push to All**

### 4. Release
- [x] 4.1 Re-sync the spec snapshot, version 0.6.1, README and manual (MIDI Mapping chapter), `package.sh`; tag, GitHub release and merge into `main`, each on the author's go-ahead

## Verification per sub-step
- Tests: `cmake -S native/tests -B native/tests/build -G Ninja && cmake --build native/tests/build`, then **from `native/tests`** run `./build/effect-fixtures`, `./build/engine-tests` and `./build/state-tests`. TSan / ASan for engine changes (2.2, 3.1).
- Standalone build: `cmake --build native/build --target SoundEffects_Standalone`.
- UI: capture the running standalone at 1× and compare with the Figma node (method in `docs/0.4.0/PLAN.md`, "How to compare with Figma"); drive-test every interaction in the app.
- MIDI: a virtual MIDI source (method in the 0.6.0 journal, 8.3), then the author's KeyStep / Push 3.

## Open questions (for the author)

None open. Answered 2026-11-28 and moved into Decisions: the Source → Record groove (8 px).

## Journal
One line per finished sub-step: date · sub-step · what was verified · commit.

- 2026-11-28 · 0.1 · Read the Specs block `998:20646` ("To-do v.0.6.1") and its three nodes (`1507:27476`, `1450:10209`, `560:6713`) with `use_figma`; listed the separator's 45 Figma uses; found the Pause → Stop cause in `KeyboardVoice` by reading (not yet reproduced) and the dropdown overflow in `Os8LookAndFeel`. `specs_v0-6-1.md` snapshot; this plan; decisions agreed with the author. Branch `v0.6.1-dev`. · 4a66aba
- 2026-11-28 · 1.1 · Cause: JUCE gives each item component the popup window's full width, while `Os8LookAndFeel` draws the frame 3 px short of it (shadow room); the row used the item's width, so the hover bar ran 4 px past the frame's inside (over the black edge) and the separator 3 px. Rows and separator now span `rowWidthIn()` = frame less 1 px each side, as Figma's rows (x 1, frame width − 2); text box measured from the row's right edge. New `--dropdown-snapshot <dir>` renders sample-rates, setups and curvature as a live popup lays them, at Figma's frame widths, 1× and 2×: frame 111 / 150 / 110 px, hover bar x 1–109 / 1–148 / 1–108 (before: to 113 / 152 / 112, past the frame). Drive-tested in a test copy of the dev build: Setup menu (hover under a separator) and Wave menu stay inside the frame, labels whole. Heights still 2 px over Figma per separator: 1.2. Tests pass, standalone builds. · b203ab3
- 2026-11-28 · 1.2 · `os8::paintSeparator` (Os8.h): three whole-pixel rows, gray-200 / gray-400 / white, `kSeparatorRule` = 3; it replaces the five half-pixel copies (dropdowns, menu bar, Source/Record groove, Audio/MIDI Setup, MIDI panel). Slots per Figma: dropdown rule at the top of a 4 px slot (`kSeparatorHeight` 6 → 4), menu-bar rule at the top of a 5 px slot (`kSeparator` 4 → 5). Measured in `--dropdown-snapshot` and `--app-snapshot` renders: dropdown frames 111×160, 150×147, 110×75 with rules at y 19 / 108, as `339:11140`; File, Edit, Selection and Sound menus' rules at the same y as `543:6437` (each was 1 px early per separator before). Drive-tested in a test copy: File menu (hover between separators), Audio/MIDI Setup, MIDI Mapping panel, Source/Record groove in a render. Figma's 26 px groove not followed (the author: keep 8 px, now in Decisions). Tests pass, standalone builds. · a9556ad
- 2026-11-28 · 1.2 · The author: keep the Source → Record groove at 8 px (Decisions). · 4a2b832
- 2026-11-28 · 1 · The author tried step 1 in the dev build: "tout est beau"; they set the groove back to 8 px in Figma. Step 1 complete; next is 2. · 5d9fb38
- 2026-11-28 · 2.1 · `keyboardOwnershipTests` (engine-tests) on a 1 s ramp Sound, no declick, pad C0 = Play / Pause through `MidiMapRouter`, keys through `KeyboardVoice` at the Sound's own pitch. New `knownBug()`: a wanted behaviour reported as BUG and not counted while false, a failure once it holds (2.2 must turn each into `check()`). Five BUG lines, each failing for the diagnosed reason: key first then the pad's Pause, Pause button under a held key, Stop + Play under a held key: the release leaves the Sound *stopped at 0* (`letGo` → `engine.stop`); a key on a Sound paused at 512 plays *from the caret* (64 a block later), then its release stops it. Controls pass: pad first then key (borrowed, stays paused), untouched key stops what it started. All suites pass. · 5d9fb38
- 2026-11-28 · 2.2 · No new counter: `Window::rollSent` already counts every Play / Stop / Pause posted (buttons, menus, mapped pads, a group's press; checked that nothing in the UI posts one on its own), exposed as `Engine::rollGeneration`. `KeyboardVoice::Voice` keeps how the key took the Sound (`started` / `resumed` / `borrowed`) and the generation after its own command. Release: if the generation moved, only the pitch is handed back (rate 1); otherwise a started Sound is stopped, a resumed one paused again, a borrowed one re-pitched. Strike: a Sound taken from this voice meanwhile is met afresh; a paused one is resumed at the key's pitch from where it was (`[NATIVE]`). The five 2.1 BUG lines are checks now and pass, plus two: the pitch handed back after a taken Sound, a second key after the pad's Pause (resumes; the last release pauses). Engine, state, fixtures pass; declick scenarios unchanged; TSan and ASan clean; standalone builds. In the app (test copy, Main Mute, virtual CoreMIDI source): pad C0 = Play / Pause, key C3 then pad on / off then key off → paused, playhead kept; a key on that paused Sound resumes it, its release pauses it. For 2.3: a pad's Play restarting a Sound under a held key starts it at its own pitch (the pad's PlayOptions); the key's pitch only comes back with the next key. · 9b5eb14
- 2026-11-28 · 2.3 · Review of the path `processBlock` → `MidiQueue` (SPSC, 256) → 5 ms pump → `MidiKeyboardInput` (C0–B0 to the map, the rest to the Keyboard, in arrival order; one queue, so order is kept). Found and fixed, each first shown failing by an engine test: (1) a pad's Play restarting a Sound under a held key dropped the key's pitch (128 frames in 2 blocks instead of 256) → `holdPitch` after each mapped command; (2) a pad held on Pause / Play, Stop pressed meanwhile: its note end started the Sound again → (3) and a Play / Stop pad, Pause pressed meanwhile, ended on Stop → a note's end acts only if the Sound is as its start left it (control: a key resuming and re-pausing under the held pad does not block the resume). The pump now posts each tick in one batch. Measured with temporary uncommitted instrumentation in a Debug test copy: idle ~164 ticks/s, worst gap 8–9 ms; a Sound looping (repaints) plus 12 s of 16ths at 120 BPM on keys and pad C0: ~163 ticks/s, worst gap 15–23 ms, one over 20 ms in 13 s. Left on the message thread as decided (moving MIDI to the audio thread only if the author hears drift); not measured in Release. Queue overflow (256 events) would drop events silently, out of reach at these rates. Tests, TSan, ASan pass; standalone builds. · e9d877e
- 2026-11-28 · 3.1 · Step 2 not yet tried by the author with their controllers; 3.1 started at their request. `MapPad::sound` (Window id, 0 none) replaces `slot`; `MidiMap::setSound` / `forget`; `Engine::removeWindow` forgets the closed Sound's pads (actions kept); `MidiMapPlayer::noteOn` reads the pad's Sound directly. State **v7**: same bytes as v6, the i32 is the Sound's index in the saved Window list (`EngineState::SavedPad`, −1 none), mapped back to the new ids after the Windows are added (`addFromState` now returns the id); v6 slots read as the Window seated in that slot, none if empty; v5 and older empty; an index past the list reads as none. Plug-in state and project files use the same blob. Panel (minimal until 3.2): the Sound menu assigns the Sound in the chosen strip, a pad shows its Sound's current slot. Tests: map (reassign, forget), router (reordered Mixer plays the pad's Sound, closing unassigns), state (saved as index whatever the strip, v7 round trip byte for byte, closed Sound before save, v6 conversion, junk index, Import leaves the map alone). Engine, state, fixtures pass; ASan (engine, state) and TSan (engine) clean; standalone builds. In a test copy: pad C0 on Sound 2, Sound 1 closed → the pad shows 1 and the menu “1 - untitled sound”. Not tried in the app: a reordered Mixer by drag, a v6 file opened, the plug-in. · b4b1900
- 2026-11-28 · 2, 3.1 · The author tried them in the dev build: "à première vue ça marche super". Steps 2 and 3.1 accepted on a first look. · 5459f6a
- 2026-11-28 · 3.2 · `MidiMapPanel` rewritten per `1507:27476` / `1450:10209`: content 195 px (218 px panel), pads at (9, 4) pitch 42; latching (a click on the down pad releases it), none down at open, the grey-200 box "Select a MIDI note / to assign a Sound" when none is down; info line in grey-500; the rule under the pads with its 10 px notch drawn pixel by pixel from Frame 5 (`paintNotch`, the Figma 129.5 offset rounded to a centred 129); Sound dropdown ("No Sound", "N - name" by strip), rule, Note start (Play / Stop / Pause) and Note End (Stop / Pause / Play, the ends the start forbids greyed) dropdowns, disabled with no Sound; Push to All placed, greyed until 3.3. `paintPad` draws the eight states: assigned in the Sound's theme colour, unassigned grey-000; triggered grey-600 with ink in the theme colour, or grey-500 with white; the number box only on an assigned pad. Fixed on the way: an unassigned pad's note lit for 150 ms only, even held → `MidiMapRouter::isDown` (any pad whose note is down; engine test). New `--midimap-snapshot <dir>`: three panel variants and the eight pads at 1× / 2×, Color Theme hidden, compared by eye with the Figma nodes: same layout. Drive-tested in a test copy (Main Mute, virtual MIDI): push / release, assign Sound 2 (green, "2"), Start Stop → End Play with Stop / Pause greyed, release → prompt, notes D#0 (assigned) and F#0 (not) held → both Triggered as designed, Sound 2 closed under the down pad → "--", "No Sound", menus greyed. Tests, TSan pass; standalone builds. · 5459f6a
- 2026-11-28 · 3.2 · The author tried the panel in the dev build: "tout marche". · 0921608
- 2026-11-28 · 3.3 · `MidiMap::pushToAll (from)`: the pad's start and end on every pad with a Sound (itself included), unassigned pads untouched; engine test. Panel: `edited` set when Note start or Note End actually changes the down pad; Push to All enabled while the pad has a Sound and `edited`; a click pushes, clears it (button greys); another pad going down, or the pad released, clears it too. A change of Sound does not enable it (the spec names Start and End only). Drive-tested in a test copy: C0 → Sound 1, D0 → Sound 2, E0 none; D0's End to Pause enables it; click → greyed; C0 now Play / Pause, E0 still Play / Stop. Tests pass; standalone builds. Note: starting the test copy also closed the author's running dev build (the same `pkill` pattern) without a save. · 0921608
- 2026-11-28 · 3.3 · The author tried Push to All in the dev build: "c'est top". Step 3 complete. · 8b35e24
- 2026-11-28 · 4.1 (part) · Specs block `998:20646` re-read: unchanged. Version 0.6.1 (CMake); README (download names, MIDI Mapping paragraph, plan link) and the manual's text (version, chapter 13: latching pads, pads follow their Sound, Push to All, keys and pads together) updated; the manual's screenshots are the author's and still show the 0.6.0 panel (`img/midi-mapping.png`, likely `img/app.png`). `effect-fixtures` (215/215), `engine-tests`, `state-tests` pass; dev standalone builds; `package.sh`: app, VST3 and AU universal, all 0.6.1, `native/dist/SoundEffects-0.6.1-macOS.dmg` (sha256 f845632b…) and `.zip` (fc7128ee…). The author's 0.6.0 plug-ins are in `/Library/Audio/Plug-Ins` (not `~/Library`): installing 0.6.1 in `~/Library` would leave two copies with the same ids. Tag, merge and release wait for the author's go-ahead. · 8b35e24
- 2026-11-28 · 4.1 (part) · The author installed the packaged 0.6.1 VST3 and AU over the 0.6.0 ones in `/Library/Audio/Plug-Ins` (`sudo ditto` from the zip); both read 0.6.1, no copy in `~/Library`, `auval -v aumf Sfx1 Snde` succeeds. On the author's go-ahead ("Tag + merge"): `origin/main` had nothing new; `main` fast-forwarded to `8b35e24` and pushed, lightweight tag `v0.6.1` on the same commit and pushed. The dmg and zip in `native/dist` are that commit's (built from its working tree). GitHub release not made: it waits for the author's go-ahead. · faec543
- 2026-11-28 · 4.1 · On the author's go-ahead ("Oui, publie"): **GitHub release 0.6.1** published as latest, https://github.com/gthoreau/SoundEffects/releases/tag/v0.6.1, on tag `v0.6.1`, with `SoundEffects-0.6.1-macOS.dmg` (sha256 f845632b…) and `.zip` (fc7128ee…); notes in the 0.6.0 release's shape (upgrading, Changed, Fixed, Not yet). 0.6.1 is released. Open for later: the manual's screenshots of the MIDI Mapping panel (the author's). · 50b6d4b
- 2026-11-28 · after 4.1 · Asked by the author: `docs/manual/img/midi-mapping.png` replaced by a `--midimap-snapshot` render (`panel-manual@2x.png`, 540 × 436 shown at 270: Color Theme shown, Drums / Bass / Voice on C0 / D0 / E0, C0 down); the manual's `<img>` size and alt text follow. `img/app.png` left to the author. · (this commit)
