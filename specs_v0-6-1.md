<!--
  Local snapshot of one Figma Specs block (file QmG2Chvizn1QXGPwQVBgnn):
    - "To-do v.0.6.1"   node 998:20646  (the same block that held the 0.5.0 and 0.6.0 to-dos)
  Read with use_figma: figma.spec.getContent({ specNodeId: '998:20646' }).
  Figma is the source of truth; re-sync this file whenever the Figma spec changes.
  Last sync: 2026-11-28. Decisions that resolve gaps or contradictions in this text
  live in docs/0.6.1/PLAN.md ("Decisions").
  Embedded links are kept as node ids: open them as
  https://www.figma.com/design/QmG2Chvizn1QXGPwQVBgnn/SoundEffects?node-id=<id with "-">
-->

# To-do v.0.6.1

- BUG - MIDI mapping: when the parameter 'at note end' is set to **PAUSE** it tends to be derailed back to **STOP** when the sound receives simultaneously an activation through a MIDI note between C0 and B0, AND a pitch alteration from MIDI note(s) from C1 and above.
  - It might be worth having a global second look at the MIDI pipeline so that it does not conflict with user operated controls, while remaining as fast & responsive as possible.
- UPDATE - I reworked the MIDI mapping panel [1507:27476] and the Pads' states [1450:10209]. A few notes:
  - Pads behaves like latching push-on/push-off buttons. Only one can be pushed-on at a time
  - CHANGE - In 0.6.0 the Sound assignment is in reality an assignement to a channel number (not the sound itself). After some use it proved to be annoying: **in this revision the pad is assigned to a sound, independantly of its channel number**.
  - The new button "Push to All" activates whenever any of 'Note Start' and 'Note End' parameter is modified. Clicking it push the same values to all assigned pads. Once clicked the button returns to its disabled state.
  - As always the color 'window-themes/macos8-gray' is replaced by the appropriate color when color theme is visible.
- FIX - updated the component 'menu-separator' for more acurate rendering (no more half-pixels) [560:6713] - fix wherever this component appear
- BUG Dropdown menus have some alignement problems (hovered item and separator bleed out of the menu frame on the right side - see image)

  (image in the Figma block: a dropdown menu whose hovered row and separator run past the menu frame's right edge)
