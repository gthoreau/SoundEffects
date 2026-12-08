<!--
  Local snapshot of one Figma Specs block (file QmG2Chvizn1QXGPwQVBgnn):
    - "To-do v.0.8.0"   node 998:20646  (the same block that held the 0.5.0–0.7.0 to-dos)
  Read with use_figma: figma.spec.getContent({ specNodeId: '998:20646' }).
  Figma is the source of truth; re-sync this file whenever the Figma spec changes.
  Snapshot taken 2026-12-08. Embedded links rewritten as node ids.
-->

# To-do v.0.8.0

### UX - Sound selection

- Clicking on **Volume**, **Balance** or **Mute** on a channel strip or a sound window does not count as a Sound selection event
- Clicking anywhere else on a sound window or channel strip counts as a Sound selection event
- Additionnally, **in Free Canvas view mode**, clicking anywhere on a sound window or channel strip puts the Sound window in front (currently only a click on a Sound window's title bar can bring a Sound window in front)

### NEW - Mixer: Option + Pan fader acts as a stereo width parameter

The layout of channel strips has been slightly updated to host the new feature (Design System › Side Panels › `Mixer-channel-strip` `870:16438`) and the visual feedback provided when user operate the Volume and Balance sliders (`Channel-strips visual feedback` `1665:14054`)

About the Width parameter:

- Accessible with Option + Click and Drag on the Balance slider
- Dynamically reduce the stereo width of the channel's output from 100% (default) to 0% (mono)

### NEW - SoundEffects Icon set: page "Icons" `1561:7937`

### NEW - Help menu

- Main app menu: `App-top-bar` `700:14311`
- Menu content: `Application-menu / Type=Help` `1665:14068`
