<!--
  Local snapshot of one Figma Specs block (file QmG2Chvizn1QXGPwQVBgnn):
    - "To-do v.0.6.2"   node 998:20646  (the same block that held the 0.5.0–0.6.1 to-dos)
  Released as 0.7.0: the author's choice (2026-11-30), the marquee being a new capability.
  Read with use_figma: figma.spec.getContent({ specNodeId: '998:20646' }).
  Figma is the source of truth; re-sync this file whenever the Figma spec changes.
  Snapshot taken 2026-11-30.
-->

# To-do v.0.6.2

### UX - Multi-selection

After using it, the multi-selection proved fun and useful but requires some UX improvements:

  - Visual feedback, see example here [multi-selection example](https://www.figma.com/design/QmG2Chvizn1QXGPwQVBgnn/SoundEffects?node-id=1536-10340) (node `1536:10340`):
    - sounds **outside** the multi-selection (and the associated channel strips) swap their theme color to 'white'
    - Sounds **inside** the multi-selection keep their theme
  - All the other rules defined in 0.6.0 for multi-selection remain, except:
    - restore the '**Color (...)'** and **'Rename...'** features in the Sound menu and windows (because user can select individual windows within the multi-selection, AND clicking a window outside the multi-selection exits the multi-selection, so there's no logical rationale behind disabling these 2 features)
  - NEW - User can select windows in the canvas by clicking and dragging a marquee from an empty area in the canvas (à la Figma, photoshop, etc.) - Follow commonly accepted marquee selection rules.

### Misc

- FIX - The .sefx format stores the caret position for each sound, and it proves to be annoying over time. Plus it highlights some other small irritants when handling the caret position:
  - .sefx format must store the caret's position at zero, OR at the start point of a selection
  - Double-click STOP sends the caret at zero, EXCEPT when there is a selection: then double-click STOP sends the caret at the start point of the selection (and does not de-select)
- FIX - When theme colors are visible, change the default canvas background color to 'windows-theme/macos8-lavender' (instead of white) when no sound is selected
