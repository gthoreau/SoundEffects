# SoundEffects 0.8.0 — working plan

This file is the durable memory of the 0.8.0 work. **Every session starts by
reading it**, and every sub-step that lands updates it in the same commit.

- What to build: [`specs_v0-8-0.md`](../../specs_v0-8-0.md), a local snapshot of the
  Figma Specs block "To-do v.0.8.0" `998:20646` (file `QmG2Chvizn1QXGPwQVBgnn`).
  Figma stays the source of truth. Re-sync the snapshot whenever Figma changes; read it
  with `use_figma` → `figma.spec.getContent({ specNodeId: '998:20646' })`.
- What it must look like: the nodes in the index below and the design system. Visuals
  are read with `use_figma` + `node.screenshot()` inline.
- Branch: `v0.8.0-dev`, cut from `main` at `5f606f7` (0.7.0 plus the plug-in Read Me and
  manual image updates). `main` stays shippable 0.7.0 and is merged at release.
- Rule: **one sub-step = one green commit**: `native/tests` pass and the standalone
  builds, then the commit is pushed to `origin/v0.8.0-dev` with its checkbox ticked and
  one journal line. **One step per session.** A step is complete only when the author
  has tried it in the dev build.
- Version: **0.8.0**, as the Figma block is titled. `git log v0.7.0..HEAD` holds only
  docs and the packaged Read Me; stereo width, the icon set and the Help menu are new
  capabilities (a minor bump by the usual rule).

## Decisions (settled — don't re-ask)

Answered by the author on 2026-12-08, or following from the spec as written.
**PROVISIONAL** rows are my call where Figma is silent; the author may change them
after trying.

| Topic | Decision |
|---|---|
| Order of work | Selection (small, touches every click) → strip layout and readouts → width (engine, then gesture) → Help menu → icons → release. Width needs the new layout first: the readouts and the 0 / 100 labels live in it. |
| What a selection click is | Everything on a Sound Window or a channel strip selects that Sound (`CanvasComponent::selectWindow`, the same rules as today: a click on a member keeps the group), **except** the strip's Volume and Balance sliders and the M box on both (the Window has no sliders). Today the Window selects on *any* press (M/S included, `WindowComponent::mouseDown` calls `onSelected` first) and the strip selects on any press and on a slider drag start (`onFocusRequested`). Clicks on child components of a Window (transport buttons, dropdowns, fields…) must select too: checked in 1.1, through a nested mouse listener if they don't today. |
| Solo (author) | **S selects**, as today, on the Window and the strip: only M, Volume and Balance are excluded, as the spec is written. |
| Bring to front | Free Canvas (mosaic off): a press anywhere on a Window or its strip raises the Window, the non-selecting controls included (the spec's "anywhere"): M, Volume and Balance raise without selecting. Grid mode: unchanged (no overlap). The strip keeps today's reveal (pans the canvas to the Window) only for selection clicks — **PROVISIONAL**: moving a fader must not scroll the canvas. |
| Strip layout | Per `870:16438`, all six variants (Default / Hover / Active × Mute): the Balance slider is wider and the fader shorter. Exact x / widths taken from Figma in 2.1; strip height unchanged (46). |
| 0 dB tick (author, 2026-12-08) | **Unity stays at 80 % of the fader's throw** (the taper since 0.4.0): the tick sits at 104 px, 2 px left of Figma's, whose tick only follows the slider component's width. |
| Readouts while dragging | Per `1665:14054`: while the Volume fader is held the name line reads `Gain: -10.0dB`; while Balance is held `Pan: C`; while ⌥-Balance is held `Width: 50%` and the slider's end labels read `0` / `100` instead of `L` / `R`. The name comes back on release. Formats where Figma shows one value only: gain one decimal, `+` above 0, `Gain: -inf` at the bottom stop (**PROVISIONAL**: Chicago has no ∞ glyph, checked in the font's cmap); pan keeps the author's 0.4.0 scale `Pan: 50L` … `Pan: C` … `Pan: 50R`; width whole percent. |
| Width — audio | Per-Window `stereoWidth`, 0..1, default 1 (the name `width` is taken: it is the Window's pixel width in `se::Window`). Mid/side: M = (L+R)/2, S = (L−R)/2, out = M ± w·S, applied **before** balance, ramped like the faders (Declick). A mono Sound is unchanged. Applies wherever balance does: the mix, the Window's capture tap, the strip VU, and WAV export (`Export.cpp`). Gain/mute/solo/width never stop a transport. |
| Width — state | Saved in the canvas state and the .sefx: `kEngineStateVersion` 7 → 8; older files open at 100 %. Plug-in state goes through the same code. |
| Width — gesture | ⌥ held at the **press** on Balance puts that drag in width mode until release (⌥ let go mid-drag changes nothing). In width mode the thumb shows the width (0 left … 100 right) from the press, and returns to the pan position on release. Double-click resets pan to C as today; ⌥-double-click resets width to 100 % (**PROVISIONAL**). While the width shows, the slider looks as it does for the balance (author, 2026-12-08: the dark bar was missing; `1665:14054` uses the same Mixer-pan component): centre tick kept; **the dark bar runs from 0 (the trough's left end) to the thumb** (author, 2026-12-08), not from the centre as for the balance. The thumb moves relative to the press (a ⌥-click on the thumb leaves the width as it was). JUCE's ⌥-click reset is off on the fader too, for symmetry. JUCE's own ⌥-click-resets-to-default on that slider must be turned off (today ⌥-click on Balance snaps it to centre). In a multi-selection width follows whatever Balance does there. |
| Width shown at rest | **PROVISIONAL:** nothing outside a ⌥-drag, as Figma shows none. |
| Help menu | A sixth menu "Help" after Canvas (`700:14311`), two rows (`1665:14068`): **User Manual**, **Github Repository** (opens https://github.com/gthoreau/SoundEffects in the default browser). In the standalone and the plug-in alike. |
| User Manual target (author) | **Bundled:** the HTML manual (`docs/manual/`, with `img/` and `fonts/`) copied into the standalone's and the plug-ins' Resources at build time and opened locally in the default browser — offline, and always the manual of the version installed. |
| Icons | From page `1561:7937`: `AppIcon`, `SefxDocument`, `ProjectFolder` components, each with its 10 export settings named for `iconutil`. PNGs exported from Figma (`exportAsync` through `use_figma`; if that can't return the bytes, the author exports and drops the three `.iconset` folders in `native/Resources/icons/`), turned into `.icns` with `iconutil`, committed. App: the standalone's `CFBundleIconFile`. `.sefx`: `CFBundleTypeIconFile` / `UTTypeIconFile` in `DocumentTypes.plist`. Project folder: it is a plain Finder folder, so the app sets a custom folder icon (`NSWorkspace setIcon:forFile:`) each time it writes one; a copy through zip / git loses it, which is only cosmetic. VST3 / AU bundles get no icon (hosts don't show one). The `app-logo` set (`1577:11523`) and the 1995 references are not in the spec: not used. |
| Icons on macOS 26 | To check in 4.1 on this Mac: macOS 26 may draw an `.icns` that doesn't fill Apple's rounded-square grid inside a grey plate. If it does, report with a screenshot and let the author choose (redraw on the grid, or an Icon Composer `.icon`) — no redesign unasked. **It did; the author (2026-12-08): out of the plate.** No Xcode on this Mac, so no `.icon` (`actool`). The drawing is already on Apple's grid (824 px body at 100 px, radius 185); only its 20 px centred outline spills 10 px outside, and that is what gets it plated. Every exported size is clipped to the body by `native/Resources/icons/clip-to-grid.swift` (run after each Figma export, unless the stroke there becomes an inside stroke): the inner half of the outline stays, macOS 26 draws the icon without a plate. |

## Figma node index

| What | Node |
|---|---|
| Spec | To-do `998:20646` |
| Channel strip, 6 variants (new layout) | `Mixer-channel-strip` `870:16438` (Design System › Side Panels) |
| Strip readouts: Gain, Pan, ⌥ + Pan Width | `Channel-strips visual feedback` `1665:14054` |
| App menu bar with Help | `App-top-bar` `700:14311` (Design System › Menus) |
| Help menu content | `Application-menu / Type=Help` `1665:14068` |
| Icons page | `1561:7937`; components `AppIcon.iconset/icon` `1561:7942`, `ProjectFolder.iconset/icon` `1561:8001`, `SefxDocument.iconset/icon` `1561:8095` |

The 0.7.0, 0.6.1, 0.6.0, 0.5.0 and 0.4.0 indexes still hold for everything else.

## Where things are (found 2026-12-08)

- **Window press:** `WindowComponent::mouseDown` (`WindowComponent.cpp` ~1479): `onSelected` first, then grip / close / selection icons / M-S boxes / tracks / title bar; `toFront` only for the grip and the title bar (~1496, ~1601). Selection rules: `engine/SoundGroup.h` `click` / `shiftClick`; canvas side `CanvasComponent::selectWindow`, `focusWindow`, `reveal` (~240–340). Free vs grid: `CanvasComponent::isMosaicMode()`.
- **Strip press:** `MixerStrip::mouseDown` (`MixerComponent.cpp` ~401) calls `onFocusRequested` first; sliders call it from `onDragStart` (~120); wired to `canvas.focusWindow` through `mixer.onChannelClicked` (`PluginEditor.cpp` ~93).
- **Strip layout:** `MixerStrip::resized` (~201), constants `kPanX`, `kPanW`, `kVolumeX`, `kVolumeW`, `kSliderY`; paint in `MixerStrip::paint`; `pan.setDoubleClickReturnValue` (~108, also where JUCE's ⌥-click reset comes from).
- **Balance in the engine:** `se::Window::balance` (`Engine.h` ~99), `Engine::balanceGains` (~434), the mix loop (`Engine.cpp` ~739–800: faders, gate, capture taps, VU peaks); state ~247 / ~354 / ~459 / ~545 in `EngineState.cpp`; export `Export.cpp` ~26.
- **Menus:** `PluginEditor::getMenuBarNames` (~473) and `getMenuForIndex`; commands in `ui/AppCommands.cpp`; the in-window bar `ui/AppMenuBar.cpp`.
- **Bundle plist:** `native/CMakeLists.txt` ~150 splices `packaging/DocumentTypes.plist` into the standalone's Info.plist; packaging in `native/packaging/package.sh`.

## Steps

### 0. Set-up
- [x] 0.1 Branch `v0.8.0-dev`, `specs_v0-8-0.md`, this plan with the decisions agreed

### 1. Sound selection
- [x] 1.1 **Window**: M doesn't select; every other press selects, child components included; Free Canvas: any press raises
- [x] 1.2 **Strip**: Volume, Balance and M don't select or pan; every other press selects and reveals; Free Canvas: any press raises

### 2. Mixer
- [x] 2.1 **Strip layout** per `870:16438` (six variants), compared with Figma at 1×
- [x] 2.2 **Readouts** while dragging Volume and Balance, per `1665:14054`
- [x] 2.3 **Width in the engine**: mid/side before balance, ramped; mix, tap, VU, export; state v8; engine and state tests (mono unchanged, 0 % = mono, 100 % = identity, ramp, round trip, v7 file → 100 %)
- [x] 2.4 **⌥ + Balance** gesture: width mode, `Width: n%`, `0` / `100` labels, ⌥-click reset removed

### 3. Help menu
- [x] 3.1 **Help** menu, User Manual (bundled) and Github Repository, standalone and plug-in

### 4. Icons
- [x] 4.1 **App and .sefx icons**: PNGs from Figma, `.icns`, plist keys; checked in Finder and Dock on macOS 26
- [ ] 4.2 **Project folder icon** set on save

### 5. Release
- [ ] 5.1 Re-sync the spec snapshot, version 0.8.0, README and manual (selection clicks, width, Help, icons, new strip screenshots), `package.sh`; tag, merge into `main` and GitHub release, each on the author's go-ahead

## Verification per sub-step
- Tests: `cmake -S native/tests -B native/tests/build -G Ninja && cmake --build native/tests/build`, then **from `native/tests`** run `./build/effect-fixtures`, `./build/engine-tests` and `./build/state-tests`.
- Standalone build: `cmake --build native/build --target SoundEffects_Standalone`.
- UI: capture the running standalone at 1× and compare with the Figma node (method in `docs/0.4.0/PLAN.md`, "How to compare with Figma"); drive-test every interaction in the app. ⌥-drag and Escape may not reach the app from the test tools (0.7.0): say so and leave them to the author.

## Open questions (for the author)

None open. Answered 2026-12-08 and moved into Decisions: S selects (only M, Volume and Balance are excluded); the manual is bundled.

## Journal
One line per finished sub-step: date · sub-step · what was verified · commit.

- 2026-12-08 · 0.1 · Read the Specs block `998:20646` ("To-do v.0.8.0") and its nodes with `use_figma` (strip `870:16438`, readouts `1665:14054`, menu bar `700:14311`, Help `1665:14068`, icons `1561:7937`: all three icons drawn, export settings in place). Located the Window and strip press handlers, balance in the engine / state / export, the menus and the plist splice; found JUCE's ⌥-click reset on Balance (to turn off) and that the project folder needs a custom folder icon. `specs_v0-8-0.md` snapshot; this plan; two questions answered by the author (S selects; manual bundled). Branch `v0.8.0-dev`. · (this commit)
- 2026-12-08 · 1.1 · `WindowComponent::onPressed`, fired by every press on a Window and on its controls (`ChildClicks`), before anything else; the canvas raises the Window with `toFront (false)` when Free Canvas is on (no keyboard focus: the press decides that). `mouseDown` skips `grabKeyboardFocus` and `onSelected` on the M box; S, the controls (already through `ChildClicks`) and the rest still select. Drive-tested in the dev build, two Sounds: grid, M on the unselected Drums → muted, Jean-Paul Sartre stays selected; Free Canvas with Drums dragged over Jean-Paul Sartre: a click on JPS's visible waveform raises and selects it; M on Drums → Drums raised and muted, JPS still selected (canvas colour, title bar, Effects header); Stop on Drums → raised and selected; Source on JPS → raised and selected (its popup cancelled). Grid restored afterwards; JPS's caret was moved by the test click. Tests pass (fixtures 215, engine, state); standalone builds. Waiting for the author to try it. · (this commit)
- 2026-12-08 · 1.1 · The author tried it in the dev build: "C'est bon". · (this commit)
- 2026-12-08 · 1.2 · `MixerStrip::onRaiseRequested`, fired by the Volume and Balance sliders (`onDragStart`, i.e. any press) and by the M box; `MixerComponent::onChannelRaised` → `CanvasComponent::raiseWindow` (Free Canvas only: `toFront (false)`, no selection, no pan, no keyboard focus). Every other press on a strip (name, number, handle, S) still goes to `focusWindow` (select, raise, reveal). Drive-tested in the dev build, five Sounds: grid, Glockenspiel selected — Balance thumb, Volume thumb and M on the Rattles strip leave Glockenspiel selected (Rattles muted); a click on Rattles' name selects it. Free Canvas, Rattles dragged over the second Drums: a press on that Drums' name selects and raises it; Rattles' Balance raises Rattles, Drums stays selected; M on Drums' strip, then on Rattles' strip, raises each and mutes it, Drums still selected. Mutes undone, grid restored. Tests pass (fixtures 215, engine, state); standalone builds. Waiting for the author to try step 1. · (this commit)
- 2026-12-08 · 1 · The author tried step 1 in the dev build: "C'est bon". Step 1 accepted. · (this commit)
- 2026-12-08 · 2.1 · Geometry read from `870:16438` (Default and Active, same for all six): L at 26, Balance 36–99 (was 34), R at 103 in an 18 px cell (holds "100" for 2.4; was 99, 7 px), fader 125–260, 135 px (was 118, 142); name, M/S, handle unchanged. `MixerComponent.cpp` constants `kRX`, `kRW`, `kPanX`, `kVolumeX`, `kVolumeW`. Compared `--mixer-snapshot` with Figma's 1× exports (`exportAsync`), enlarged 4× side by side (no Pillow on this Mac for a pixel diff): default-off and active-off line up, labels, troughs, thumbs, bevels. One known gap: the 0 dB tick sits at 104 in the app, 106 in Figma. The app puts unity at 80 % of the thumb's throw (the taper, deliberate since 0.4.0); Figma's tick is the end of a centred 79 px frame in the slider component, so it moves with the slider's width and no longer lands on 80 %. Left as is: say if the tick should follow Figma (unity at ~81.6 %). Tests pass (fixtures 215, engine, state); standalone builds. · (this commit)
- 2026-12-08 · 2.1 · The author chose to keep unity at 80 % (tick at 104, not Figma's 106); moved into Decisions. · (this commit)
- 2026-12-08 · 2.2 · The readouts take Figma's form `1665:14054`: `Gain: -10.0dB` (one decimal, `+` above 0, no `-0.0`) and `Pan: C` / `Pan: 25L` (the 0.4.0 scale, 0–50 a side, kept: it was the author's "50L - C - 50R"). **Fix found on the way:** the bottom stop read `-∞ dB`, but ClassicChicago has no U+221E (its cmap read with a small script), so it drew a missing glyph; now `Gain: -inf`. The readout shows from the press (`onDragStart` repaints), not only once the value moves. Drive-tested in the dev build on the Rattles strip, mouse held: `Gain: -9.9dB` on the press, `-2.2dB`, `Gain: -inf` at the bottom, `Gain: +6.0dB` at the top, the name back on release; `Pan: 18R` on the press, `5L`, `50R`; both faders put back where they were. `Pan: C` not seen live (same code path as before). Tests pass (fixtures 215, engine, state); standalone builds. · (this commit)
- 2026-12-08 · 2.2 · The author tried it: go-ahead for 2.3. · (ab004c1)
- 2026-12-08 · 2.3 · `se::Window::stereoWidth` (atomic, 0..1, default 1) and `widthRamp` (declicked like the faders); `Engine::widen` (mid/side, exact no-op at 100 %, clamped, float and double). In `render` the width is applied **in place on the Window's rendered block, right after `transport->render`**, so the mix, the strip VU, the Canvas capture taps, the source meter and the Magnetophon tap all hear it without touching each; skipped entirely at 100 % when not ramping (bit-exact). Mixdown (`Export.cpp`): the clipped sum narrowed, then gain and balance, as the mix does. State **v8**: each Window's width appended after its asset id; captured, applied (clamped); a value we could not have written reads as 100 %. New `stereoWidthTests` (widen maths, 0 / 50 / 100 %, width then balance, then gain, mono Sound unchanged, VU, transport keeps rolling, a jump ramps and settles); state tests: round trip (v8), a v7 file opens at 100 % with the rest intact, odd value, mixdown at 0 %; `asV7()` rebuilds a 0.6.1-0.7.0 blob (drops each record's last 4 bytes) for the v4 / v5 / v6 / v7 checks that cut blobs by offset. Tests pass (fixtures 215, engine, state); standalone builds. In the app: the author's canvas (five Sounds, v7) opens, quits, reopens intact through v8. No UI yet (2.4). **Note:** a canvas saved by this build is v8, and the installed 0.7.0 shares the same settings file and refuses v8. · ab004c1 (code), this commit (plan)
- 2026-12-08 · 2.4 · `Os8Slider` gains `onPress` (before JUCE handles the press), `onDoubleClick` (may take it over) and `setPlain`. On the strip, `pan.onPress` reads ⌥ (not with a popup-menu click): width mode until release; the slider shows `widthToPan (stereoWidth)` (0 % left end, 100 % right), snapping to the pointer off, so the drag is relative; `onValueChange` writes `stereoWidth` instead of `balance`; `onDragEnd` leaves the mode and puts the thumb back on the balance. Readout `Width: 50%` and end labels `0` / `100` while the mode is on; ⌥-double-click = 100 %. `setDoubleClickReturnValue (…, juce::ModifierKeys())` on Balance and the fader: JUCE's default made a ⌥-click a reset. Tests pass (fixtures 215, engine, state); standalone builds. In the app: a plain Balance drag still pans (`Pan: 27R` → `18L` → back to `18R`, the name back on release). **Not verified here:** anything with ⌥ — the test tool's modifier does not reach the app (the ⌥-drag ran as a plain pan), as with ⇧ in 0.7.0. The author to try: ⌥-drag on Balance (readout, 0 / 100, plain trough, thumb back on release, width heard narrowing), ⌥-click on the thumb changes nothing, ⌥-double-click back to 100 %, plain double-click still centres. · (this commit)
- 2026-12-08 · 2.4 · The author tried it: the dark bar was missing in width mode. `Os8Slider::setPlain` removed: width mode now draws the centre tick and the dark bar from the centre to the thumb, as the balance does and as `1665:14054` shows (its Width strip is the same Mixer-pan component). Tests pass; standalone builds. · (this commit)
- 2026-12-08 · 2.4 · The author: in width mode the bar runs from 0 to the thumb. `Os8Slider::setBarFromStart`: the pan's dark bar starts at the trough's left end (clipped to its rounded shape) instead of the centre; set at a ⌥-press, cleared on release. Tests pass; standalone builds; not seen here (⌥ does not reach the app from the test tool). · (this commit)
- 2026-12-08 · 2.4 · The author tried it: "C'est bon". Step 2 accepted. · (this commit)
- 2026-12-08 · 3.1 · Commands `userManual` and `githubRepository` (category Help, no keys); the menu bar gains **Help** after Canvas (`700:14311`) with the two rows of `1665:14068`; both always active (first build had them greyed: `getCommandInfo`'s default greys unknown commands, caught in the drive test). Github Repository launches `https://github.com/gthoreau/SoundEffects`. User Manual opens `Contents/Resources/Manual/index.html` of the bundle the code runs from (`File::currentExecutableFile`, so a plug-in finds its own copy inside a host); missing, an alert says so and points to the repository. `docs/manual` is copied into the Standalone, VST3 and AU bundles by a POST_BUILD step placed before the VST3 re-seal (`codesign --verify --deep --strict` passes), and `package.sh` refreshes it in each staged bundle before signing. Drive-tested in the dev build: Help menu with both rows active; User Manual opened the bundled `index.html` in the browser; Github Repository opened the repository page. Not tried here: the plug-ins in a host. Tests pass (fixtures 215, engine, state); all three formats build. · (this commit)
- 2026-12-08 · 3.1 · The author: "C'est bon". · (this commit)
- 2026-12-08 · 4.1 · `AppIcon` `1561:7942` and `SefxDocument` `1561:8095` exported from Figma at 16-1024 px (`download_assets` with a scale per size: `exportAsync` bytes overrun `use_figma`'s 48 KB return), named for `iconutil` in `native/Resources/icons/*.iconset`, built into `AppIcon.icns` and `SefxDocument.icns` (all committed). Standalone only: a POST_BUILD copy of both `.icns` into its Resources; the plist splice fills JUCE's empty `CFBundleIconFile` with `AppIcon` (fails the configure if JUCE's plist ever stops carrying the empty key); `DocumentTypes.plist` gains `CFBundleTypeIconFile` and `UTTypeIconFile` = `SefxDocument`. VST3 / AU untouched. Checked on macOS 26 with `NSWorkspace iconForFile` (what Finder and Dock draw): **the app icon is shown inside the system's light rounded-square plate**, as feared in Decisions: the Figma drawing is a rounded square with margins, not Apple's full-bleed grid; reported to the author with the render, no redesign unasked. The `.sefx` icon: the author's files still show the generic page, because LaunchServices prefers the installed 0.7.0 in `/Applications` (same bundle id, no icon) as their handler; a throwaway copy of the dev build with its own UTI and extension (`.sefxtest`), registered then unregistered and deleted, drew the Figma document icon, no plate. It will show on the author's files once 0.8.0 replaces 0.7.0. Tests pass (fixtures 215, engine, state); all three formats build. · (this commit)
- 2026-12-08 · 4.1 · The author: get the app icon out of the plate. Experiments with throwaway apps (registered, rendered with `NSWorkspace iconForFile`, unregistered, deleted): a plain full-bleed square and an 824 px rounded square on the grid are both drawn without a plate (macOS masks them itself); the Figma icon clipped to the grid body (outline's outer 10 px gone) too, and so is the same clipped 10 px further in. Kept the first: closest to the drawing, black outline still there. `clip-to-grid.swift` applied to the ten AppIcon PNGs, `AppIcon.icns` rebuilt; the dev build now shows it out of the plate. The `.sefx` icon is unchanged (documents are not plated). `package.sh` copies both `.icns` into the staged app, since CMake copies them only when the app relinks (found here: an icon change alone left the bundle stale). · (this commit)
