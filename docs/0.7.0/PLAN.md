# SoundEffects 0.7.0 — working plan

This file is the durable memory of the 0.7.0 work. **Every session starts by
reading it**, and every sub-step that lands updates it in the same commit.

- What to build: [`specs_v0-7-0.md`](../../specs_v0-7-0.md), a local snapshot of the
  Figma Specs block "To-do v.0.6.2" `998:20646` (file `QmG2Chvizn1QXGPwQVBgnn`).
  Figma stays the source of truth. Re-sync the snapshot whenever Figma changes; read it
  with `use_figma` → `figma.spec.getContent({ specNodeId: '998:20646' })`.
- What it must look like: the multi-selection example `1536:10340` and the design
  system. Visuals are read with `use_figma` + `node.screenshot()` inline.
- Branch: `v0.7.0-dev`, cut from `v0.6.1-dev` at `cc36613` = `main` (0.6.1) plus two
  docs commits (architecture overview, web prototype removed), which reach `main` at
  release. `main` stays shippable 0.6.1 and is merged at release.
- Rule: **one sub-step = one green commit**: `native/tests` pass and the standalone
  builds, then the commit is pushed to `origin/v0.7.0-dev` with its checkbox ticked and
  one journal line. **One step per session.** A step is complete only when the author
  has tried it in the dev build.
- Version: **0.7.0**, the author's choice (2026-11-30), though the Figma block is titled
  0.6.2: `git log v0.6.1..HEAD` holds only docs commits, and the marquee selection is a
  new capability (a minor bump by the usual rule), with three fixes and a revision of
  the 0.6.0 multi-selection.

## Decisions (settled — don't re-ask)

Answered by the author on 2026-11-30, or following from the spec as written.

| Topic | Decision |
|---|---|
| Order of work | Misc fixes (canvas colour, caret, double-click Stop) → multi-selection look → Color / Rename restored → marquee → release. The look comes before the marquee so the marquee is tried with its feedback. |
| Canvas with nothing selected | Color Theme shown: `macos8-lavender` (#CCCCFF) instead of white, in `os8::canvasColourFor` (also for a Window the canvas has not painted yet). Hidden theme: lavender as today. A selected Sound still lends its colour; in a multi-selection, the primary's (as `1536:10340` shows). |
| Caret in the .sefx | **Selection dropped (author):** only a caret is saved, at the selection's start if there was one, else at 0 (`selEnd = selSt`); the tracks it was in are kept. The running app's caret and selection are not touched by a save. Plug-in state and project files go through the same capture. No format version bump: same bytes, other values; old files open as saved. |
| Double-click Stop | No selection: caret to 0, as today. With a selection: the caret goes to the selection's start and the selection stays — i.e. nothing changes but the play position the first click's Stop already reset. |
| Multi-selection look | Per `1536:10340`: while a multi-selection exists (two members or more), every Sound **outside** it shows white instead of its theme colour — the Window's body, speaker buttons and its Mixer strip (troughs in the strip's darker shade of white, as for any theme). Members keep their theme. **Hidden Color Theme too (author):** members stay macos8-gray, the others turn white. Only Windows and strips change: the Effects header, Keyboard palette and MIDI pads keep each Sound's own colour (the spec names Sounds and strips). Title bars as in 0.6.0 (members active). |
| Color and Rename | Restored in a multi-selection: Sound menu → Color, ⌘T, the Window's title-bar Rename (double-click) and Sound → Rename act on **one Sound**, the primary (the menu) or the Window clicked (the title bar) — never shared across the group. Color stays greyed with the theme hidden, as since 0.5.0. |
| Marquee: what joins | **Touched (author):** any Window the rectangle touches, as in Figma and the Finder. The selection follows the rectangle live while dragging (Windows join and leave as it grows and shrinks). |
| Marquee: gestures | Starts with a press on the empty canvas (not in pan mode, not on a Window or a panel). A press with no drag still deselects (0.6.0). Plain drag **replaces** the selection; ⇧-drag **adds** to the selection held at the press (members stay; touched ones join). Primary: the frontmost touched Window that was not already selected, else the primary held at the press; none touched with a plain drag = nothing selected. Escape during the drag puts back the selection held at the press (synthetic Escape is unverifiable here: ask the author). The canvas scrolls when the pointer goes past its edge while dragging (as Figma). |
| Select All with no Sound (author, 2026-11-30) | Selection → Select All (⌘A) with no Sound selected selects every Sound on the canvas, the frontmost primary (as a marquee over the whole board). With a Sound selected it selects that Sound's audio, as before. |
| Open several Sounds (author, 2026-11-30) | Open Sound (⌘O and the Mixer's button) accepts several files: each opens as its own Sound in the panel's order, the last one selected. Files that can't be read are skipped and named in one alert at the end; if the canvas fills up, the rest are skipped with "The canvas has no room for them all." |
| Marquee look | No Figma node: **PROVISIONAL** 1 px dotted black outline, no fill (Mac OS 8 Finder style), drawn in canvas coordinates above the Windows. The author may design it later. |

## Figma node index

| What | Node |
|---|---|
| Spec | To-do `998:20646` |
| Multi-selection example (members themed, others white, canvas = primary's colour) | `1536:10340` |
| Theme colours (`Window-themes/*`, `macos8-lavender` #CCCCFF) | paint styles |

The 0.6.1, 0.6.0, 0.5.0 and 0.4.0 indexes still hold for everything else.

## Where things are (found 2026-11-30)

- **Canvas colour:** `ui/Os8.cpp` `canvasColourFor` (white with none today); `CanvasComponent::updateBackground`.
- **Caret saved:** `engine/EngineState.cpp` ~438 (`selSt` / `selEnd` captured from the document) and ~509 (restored); written ~198, read ~299.
- **Double-click Stop:** `WindowComponent::StopDoubleClick` (`WindowComponent.h` ~439) → `caretToStart` (`WindowComponent.cpp` ~1331).
- **Theme colour of a Window / strip:** `os8::themeColourFor`; Window tint set in `CanvasComponent.cpp` ~121 and ~216; strip in `MixerComponent.cpp` ~164. Group state: `CanvasComponent::selectionChanged` → `WindowComponent::setSelection (primary, inGroup)`.
- **Color / Rename gated on the group:** `PluginEditor.cpp` ~281 (`cmd::soundColour`), ~622 (Color row), ~636 (`showColourMenu`); `WindowComponent.cpp` ~1792 (title-bar rename), ~1919 (`Action::rename`).
- **Marquee:** `CanvasComponent::mouseDown / mouseDrag / mouseUp` (~790; a press on the empty canvas deselects, pan mode drags the view); model rules in `engine/SoundGroup.h` (pure, unit-testable).

## Steps

### 0. Set-up
- [x] 0.1 Branch `v0.7.0-dev`, `specs_v0-7-0.md`, this plan with the decisions agreed

### 1. Misc fixes
- [x] 1.1 **Canvas colour**: lavender with nothing selected, theme shown
- [x] 1.2 **Caret saved** at 0 or at the selection's start, selection dropped; state tests (caret, selection, round trip, live document untouched)
- [x] 1.3 **Double-click Stop**: with a selection, keeps it

### 2. Multi-selection
- [x] 2.1 **Look** per `1536:10340`: non-members white (Windows, speaker buttons, strips), theme shown and hidden; compared with Figma
- [x] 2.2 **Color and Rename** restored in a multi-selection, on one Sound
- [x] 2.3 **Marquee**: model in `SoundGroup` with unit tests (touched, replace, ⇧-add, primary, cancel), then the canvas gesture, outline and edge scroll
- [x] 2.4 **Select All Sounds**: ⌘A with no Sound selected selects them all (asked by the author after trying 2.3)
- [x] 2.5 **Open several Sounds** at once (asked by the author before the release)

### 3. Release
- [x] 3.1 Re-sync the spec snapshot, version 0.7.0, README and manual (multi-selection, caret), `package.sh`; tag, GitHub release and merge into `main`, each on the author's go-ahead

## Verification per sub-step
- Tests: `cmake -S native/tests -B native/tests/build -G Ninja && cmake --build native/tests/build`, then **from `native/tests`** run `./build/effect-fixtures`, `./build/engine-tests` and `./build/state-tests`.
- Standalone build: `cmake --build native/build --target SoundEffects_Standalone`.
- UI: capture the running standalone at 1× and compare with the Figma node (method in `docs/0.4.0/PLAN.md`, "How to compare with Figma"); drive-test every interaction in the app.

## Open questions (for the author)

None open. Answered 2026-11-30 and moved into Decisions: marquee picks touched Windows; white outside the group with the theme hidden too; the .sefx drops the selection; version 0.7.0.

## Journal
One line per finished sub-step: date · sub-step · what was verified · commit.

- 2026-11-30 · 0.1 · Read the Specs block `998:20646` ("To-do v.0.6.2") and the example `1536:10340` with `use_figma`; located the canvas colour, caret capture, double-click Stop, theme colour sites, the Color / Rename group gates and the canvas mouse handlers. `specs_v0-7-0.md` snapshot; this plan; four questions answered by the author (touched, white when hidden, selection dropped, 0.7.0). Branch `v0.7.0-dev`. · (this commit)
- 2026-11-30 · 1.1–1.3 · `os8::canvasColourFor`: macos8-lavender with no Sound selected, theme shown or hidden (also a Window not yet painted). `captureWindowState` saves only a caret: the selection's start, else 0, tracks kept; the live document untouched — one capture for the canvas save, plug-in state, project files and Export Sound (.sefx; mixdown and stems don't read the selection). New `caretTests` (bare caret → 0, selection → its start, open document unchanged, canvas save); the round-trip test now expects a caret at 16. `caretToStart` returns early with a selection. Tests pass (fixtures 215, engine, state); standalone builds. Drive-tested in a test copy (own bundle id, scratch home): empty canvas lavender, and lavender again after deselecting a Sound; Waveform Generator Sound, selection 187.78–591.54 kept by double-click Stop; caret at 683 → 0; selection 251.16–591.54, quit, relaunch → caret at 251.16, no selection. Waiting for the author to try step 1. · (this commit)
- 2026-11-30 · 2.1 · The author tried step 1: "C'est bon". `os8::soundColourFor (window, outsideGroup)`: white outside a multi-selection, else `themeColourFor`; the canvas paints each Window with it at creation, on every tick and on every selection change (`CanvasComponent::soundColour`); `MixerStrip::setOutsideGroup`, set from `setSelectedWindows` (the members). Effects header, Keyboard palette and MIDI pads untouched. Drive-tested in a test copy with four Sounds: a group of two keeps its colours, the two others and strips 1–2 turn white, the canvas wears the primary's colour; Color Theme hidden: members macos8-gray, others white; group ended → every colour back. Tests pass; standalone builds. · (this commit)
- 2026-11-30 · 2.2 · The group gates removed: `cmd::soundColour`, the Sound menu's Color row and ⌘T (`PluginEditor.cpp`), the title-bar rename and `Action::rename` (`WindowComponent.cpp`). Both already act on one Sound (Color on the primary, the title bar on its own Window). Drive-tested in the test copy, group of two: Sound menu shows Color and Rename enabled; ⌘T → Glacier recolours the primary alone, the group stays; a double-click on the other member's title bar renames it "drums" (it becomes primary, the group stays). Tests pass; standalone builds. · (this commit)
- 2026-11-30 · 2.3 · `SoundGroup::marquee (atPress, touched back-to-front, add)` with `marqueeTests` (replace, frontmost primary, shrink lets go, nothing touched, ⇧ adds, only members touched keeps the primary, cancel, id 0). Canvas: a left press on the empty board deselects (a ⇧-press keeps the selection) and arms the marquee; after 3 px it draws (PROVISIONAL 1 px dotted black, `paintOverChildren`) and reselects at every move from the Windows whose bounds it meets; anchor kept in world coordinates; past the canvas edge a 60 Hz timer pans (½ px per px of overshoot, capped at 15 px a tick); Escape puts back the selection held at the press. Drive-tested in the test copy: a drag over the lower two of four Sounds selects them live (outline seen mid-drag), the others white; a second plain drag replaces it; a drag past the left edge scrolls the board and stops on release, nothing touched → nothing selected, lavender. **Not verified here:** ⇧-drag (the test tool's modifier did not reach the app: the drag replaced) and Escape (synthetic Escape never reaches the app) — both covered by the model tests only; the author to try them. Tests pass; standalone builds. · (this commit)
- 2026-11-30 · 2 · The author tried step 2 in the dev build, ⇧-drag and Escape included: "Tout marche nickel". Step 2 accepted. · (this commit)
- 2026-11-30 · 2.4 · Asked by the author. `CanvasComponent::selectAllSounds` (every visible Window, back to front through `SoundGroup::marquee`, so the frontmost is primary); `cmd::selectAll` is enabled with no Sound selected while the canvas has one, and performs it then; with a Sound selected it is the Sound's own Select All as before. Drive-tested in the test copy, four Sounds: click on the empty board, Selection menu shows Select All enabled, ⌘A → all four selected (active title bars and strips, #4 primary). Tests pass; standalone builds. · (this commit)
- 2026-11-30 · 2.4 · The author tried it in the dev build: "Ça marche". · (this commit)
- 2026-11-30 · 3.1 (part) · Specs block `998:20646` re-read at the start of the release: unchanged. · (this commit)
- 2026-11-30 · 2.5 · Asked by the author as the release began (not in the Figma spec). `openFile` sets `canSelectMultipleItems` and walks `getResults()`; the per-file reading moved to `openAudioFile`, which returns opened / unreadable / canvas full (`addWindow` returned 0); one `os8alert` at the end names what was skipped. Drive-tested in the test copy: a ⇧-click range of four files (three WAVs and a 4-byte junk `broken.wav`) → hat, kick, snare opened as three Sounds, snare selected, then one alert "Couldn't open broken.wav". The canvas-full branch was not reached in the app. Tests pass; standalone builds. · (this commit)
- 2026-11-30 · 2.5 · The author tried it in the dev build: "Ça marche". Step 2 complete. · (this commit)
- 2026-11-30 · 3.1 (part) · Version 0.7.0 (CMake); README (download names, the group paragraph: marquee, ⌘A, white outside the group; Open Sound takes several files; plan links) and the manual (version; lavender empty canvas; Open Sound with several files; double-click Stop; the caret saved, not the selection; chapter 7: white outside the group, the marquee, ⇧-drag, Esc, ⌘A, Colour and Rename on one sound; Select All and Open Sound rows). The manual's multi-selection screenshot shows only two members and stays true. `effect-fixtures` (215/215), `engine-tests`, `state-tests` pass; `package.sh`: app, VST3 and AU universal, all 0.7.0, `native/dist/SoundEffects-0.7.0-macOS.dmg` (sha256 90841ca9…) and `.zip` (66cff9b6…). Tag, merge and release wait for the author's go-ahead. · (this commit)
- 2026-11-30 · 3.1 (part) · On the author's go-ahead ("Tag + merge"): `origin/main` had nothing new; `main` fast-forwarded to `650870f` and pushed, lightweight tag `v0.7.0` on the same commit and pushed. The dmg and zip in `native/dist` are that commit's. GitHub release not made: it waits for the author's go-ahead. · (this commit)
- 2026-11-30 · 3.1 · On the author's go-ahead ("Yes, publish"): **GitHub release 0.7.0** published as latest, https://github.com/gthoreau/SoundEffects/releases/tag/v0.7.0, on tag `v0.7.0`, with `SoundEffects-0.7.0-macOS.dmg` (sha256 90841ca9…) and `.zip` (66cff9b6…), the uploaded digests matching the local files; notes in the 0.6.1 release's shape (upgrading, New, Changed, Fixed, Not yet). 0.7.0 is released. · (this commit)
- 2026-11-30 · after 3.1 · Asked by the author: the plug-in install docs named only `~/Library`, so the quarantine command missed copies in the computer-wide `/Library` (where the author installs them). README, manual and the packaged `Read Me.txt` now name both folders, keep one copy of each, and give the `sudo xattr` command for `/Library` (444107f, merged into `main`). Then the release's dmg and zip were **replaced** with copies carrying the new Read Me: unpacked from the published zip, Read Me rewritten from `package.sh`'s text, dmg and zip rebuilt with `package.sh`'s own `hdiutil` / `ditto` commands; nothing recompiled. Checked: app, VST3 and AU byte-identical to the published ones (only the Read Me differs, in both archives), signatures valid, volume still "SoundEffects 0.7.0". New sha256: dmg 65eb2211…, zip 009383dc…; uploaded with `--clobber`, digests match, still the latest release. The tag `v0.7.0` stays on `650870f`: the Read Me text comes from `444107f`. · (this commit)
