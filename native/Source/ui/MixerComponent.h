// MixerComponent — the Mixer side panel's content ("Type=Mixer" 636:10485): the
// New Sound / Open Sound bar, then one channel strip per Window, each seated in a
// static, numbered slot.
//
// A strip ("Mixer-channel" 509:9257) is two rows beside a numbered handle:
//   [#] | Name ......................... [M][S]
//       | L (--pan--) R   [=====VU====|=fader=]
// It wears its Window's theme colour (636:11566). The sliders' troughs are MULTIPLY
// layers, so on a tinted strip they come out as a darker shade of it. A muted strip
// lays a white veil over itself and greys its text; a strip silenced by somebody
// else's solo looks the same, because "you will hear nothing from this" is the fact
// that matters. Hover outlines the strip in black; the strip whose Window is
// selected on the canvas is the Active one: heavier frame, drag bars on its handle,
// and 2 px taller, as in the design.
//
// Slots are the panel's own order, independent of the canvas: a new Sound takes
// the lowest free slot (Engine::addWindow), Close frees it, and the gaps between
// used slots show as empty numbered rows. Dragging a strip by its handle or its
// name lifts it out of the list (Reorder.h): the strips below or above slide out of
// its way, its gap follows it, and letting go settles it into the gap — the only
// moment the slots change. The canvas is left alone. The slot is saved in the .sefx
// (state blob v2).
//
// The panel's head (New Sound / Open Sound, "new-open" 636:10150) and foot (Main
// Level, "main-level" 1083:14659) are fixed; only the list of strips between them
// scrolls. The foot is the master fader over the whole mix, with the stereo VU of
// the final output on the same trough: the engine's Main Level (Engine::setMasterGain),
// saved with the canvas. It never stops a transport.
//
// Clicking anywhere on a strip focuses its Window on the canvas: the panel is a
// list OF the Windows, not a parallel set of nameplates that happen to match.
//
// Writes go to the per-Window atomics (gain / balance / muted / soloed), so it is
// safe to drive while audio runs; the VU reads Window::meterLeft / meterRight,
// published by the audio thread.

#pragma once

#include <juce_audio_utils/juce_audio_utils.h>

#include "Os8Widgets.h"
#include "Reorder.h"
#include "ShiftClickLayer.h"
#include "engine/Engine.h"

#include <algorithm>
#include <functional>
#include <memory>
#include <vector>

/** One mixer channel: handle, name, M/S, balance and the fader with its stereo VU. */
class MixerStrip : public juce::Component
{
public:
    MixerStrip (se::Engine& engine, uint64_t windowId);
    ~MixerStrip() override;

    uint64_t windowId() const noexcept { return id; }

    /** Sample what this channel looks like now — VU, name (edited over on the
        Window, with nothing else to announce it), theme, mixer atomics changed from
        elsewhere (a menu, a loaded canvas), and whether the desktop-wide solo filter
        is on. Repaints only when something changed. */
    void refreshState (bool soloFilterOn);

    /** The canvas's selected Windows (the multi-selection included) are Active
        strips here. */
    void setSelected (bool shouldBeSelected);
    bool isSelected() const noexcept { return selected; }
    /** A multi-selection exists and this Sound is outside it: the strip wears white. */
    void setOutsideGroup (bool outside);

    /** Clicked anywhere but on Volume, Balance or M — the panel asks the canvas to
        focus this Window (select, raise, reveal). */
    std::function<void (uint64_t)> onFocusRequested;
    /** Volume, Balance or M pressed: not a selection click (0.8.0). The canvas only
        raises the Window, in Free Canvas, and neither selects nor pans. */
    std::function<void (uint64_t)> onRaiseRequested;
    /** The Windows a click on this strip's M or S box reaches (the multi-selection). */
    std::function<std::vector<uint64_t> (uint64_t)> shareTargets;
    /** Dragged by the handle or the name: lifted once the pointer has travelled
        (with where in the strip it was grabbed), every move after that, and the
        release. The panel works out where the strip goes from the pointer. */
    std::function<void (MixerStrip&, juce::Point<int> grab)> onDragStart;
    std::function<void (MixerStrip&)> onDragMove;
    std::function<void (MixerStrip&)> onDragEnd;

    /** The panel cancelled the drag (Escape, the list changed): ignore the rest of
        this press. */
    void abandonDrag();

    void paint (juce::Graphics&) override;
    void resized() override;

    void mouseEnter (const juce::MouseEvent&) override;
    void mouseMove (const juce::MouseEvent&) override;
    void mouseExit (const juce::MouseEvent&) override;
    void mouseDown (const juce::MouseEvent&) override;
    void mouseDrag (const juce::MouseEvent&) override;
    void mouseUp (const juce::MouseEvent&) override;

    bool isBeingDragged() const noexcept { return draggingStrip; }

    /** Draw the Hover state without a mouse: for the off-screen snapshots. */
    void setForcedHover (bool h) { forcedHover = h; repaint(); }

    // Geometry, from the refined Mixer-channel-strip 870:16438: 268 x 46 in every
    // state (the panel's content width), the content 2 px down.
    static constexpr int kWidth = 268;
    static constexpr int kHeight = 46, kActiveHeight = 46;
    static constexpr int kHandleWidth = 18;

    // The fader's dB scale. Position runs 0..1 across the travel; 0 is silence, not
    // kMinDb, so the fader shuts the channel fully. The travel is NOT divided evenly
    // over the range — see the taper table in the .cpp; unity sits at 80 %, where
    // the design puts the 0 dB tick.
    static constexpr float kMinDb = -60.0f, kMaxDb = 6.0f;
    static float posToDb (float pos) noexcept;
    static float dbToPos (float db) noexcept;

private:
    se::Window* window() const noexcept { return engine.windowById (id); }

    /** Where the content sits: since 870:16438 the same in every state. */
    juce::Point<int> inset() const noexcept { return {}; }
    juce::Rectangle<int> muteBox() const;
    juce::Rectangle<int> soloBox() const;
    bool inDragArea (juce::Point<int>) const;

    juce::Colour themeFill() const;
    bool muted() const;
    /** Will this channel be heard? Muted, or held off by ANOTHER channel's solo. */
    bool silenced() const;

    /** Pushes the look of a muted strip and the colour under the troughs into the
        two sliders. */
    void updateSliderLooks();

    se::Engine& engine;
    uint64_t id = 0;

    Os8Slider pan    { os8::SliderKind::pan };
    /** ⌥ held at the press on Balance (0.8.0): until release the slider is the
        stereo width, 0 % at the left end, 100 % at the right. */
    bool widthMode = false;
    static double widthToPan (float w) noexcept { return 2.0 * (double) w - 1.0; }
    static float  panToWidth (double v) noexcept { return (float) ((v + 1.0) * 0.5); }
    Os8Slider volume { os8::SliderKind::volume };

    /** Hover: the sliders are children, so the strip's own enter/exit is not
        enough to know whether the mouse is over it. */
    struct HoverWatch : juce::MouseListener
    {
        explicit HoverWatch (MixerStrip& s) : strip (s) {}
        void mouseEnter (const juce::MouseEvent&) override { strip.repaint(); }
        void mouseExit (const juce::MouseEvent&) override  { strip.repaint(); }
        MixerStrip& strip;
    } hoverWatch { *this };

    juce::String lastName;
    juce::uint32 lastTint = 0;    // the fill last painted; 0 = never sampled
    bool  lastMuted = false, lastSoloed = false, lastSilenced = false;
    bool  soloFilter = false;     // is ANY channel soloed? (then silence may not be ours)
    bool  selected = false;
    bool  outsideGroup = false;
    bool  pressInDragArea = false;
    bool  draggingStrip = false;
    bool  forcedHover = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (MixerStrip)
};

class MixerComponent : public juce::Component
{
public:
    explicit MixerComponent (se::Engine& engine);
    ~MixerComponent() override;

    /** Sync strips to the current set of Windows, and tick the meters. Editor timer. */
    void refresh();

    void paint (juce::Graphics&) override;
    void resized() override;
    bool keyPressed (const juce::KeyPress&) override;

    /** Mark which Windows the canvas has selected, so their strips are Active. */
    void setSelectedWindows (const std::vector<uint64_t>&);

    std::function<void()> onNew, onOpen;
    /** A channel was clicked: focus its Window on the canvas. */
    std::function<void (uint64_t)> onChannelClicked;
    /** A strip's Volume, Balance or M was pressed: raise its Window (Free Canvas) only. */
    std::function<void (uint64_t)> onChannelRaised;
    /** A strip was ⇧-clicked: add its Window to the multi-selection, or remove it. */
    std::function<void (uint64_t)> onChannelShiftClicked;
    /** The Windows a click on a strip's M or S box reaches (the multi-selection). */
    std::function<std::vector<uint64_t> (uint64_t)> shareTargets;

    /** The New Sound / Open Sound bar ("new-open" 636:10150). */
    static constexpr int kBarHeight = 44;
    /** The Main Level footer ("main-level" 1083:14659). */
    static constexpr int kFooterHeight = 44;

private:
    /** The scrolled list: strips are its children; the open gap is painted under them. */
    struct SlotList : juce::Component
    {
        explicit SlotList (MixerComponent& m) : owner (m) {}
        void paint (juce::Graphics&) override;
        MixerComponent& owner;
    };

    /** Where every strip belongs: its slot's row, or — while a strip is carried —
        the order with the carried one taken out and its gap opened at `gap`. Slides
        there, or jumps when `animate` is false. */
    void layoutRows (bool animate = false);
    MixerStrip* stripInSlot (int slot) const;
    static int rowHeight (const MixerStrip& s) noexcept;

    // --- the carried strip (see Reorder.h) ---
    void beginDrag (MixerStrip&, juce::Point<int> grab);
    /** Follow the pointer: auto-scroll near an edge, move the floating strip, pick
        the gap. Every move and every frame while held. */
    void followPointer();
    /** The strips in slot order, the carried one left out. */
    std::vector<MixerStrip*> othersInOrder() const;
    /** The top of the gap if it opened before the `index`-th of the others. */
    int gapTop (const std::vector<MixerStrip*>& others, int index) const;
    /** Let go (or Escape): glide into the gap, or home when `commit` is false. */
    void land (bool commit);
    /** Settled: restore the strip's look and, if `commit`, move it to its slot. */
    void endDrag (bool commit);
    /** Stop at once, no glide: the strips changed under the drag. */
    void abortDrag();
    bool carrying() const noexcept { return drag.id != 0; }

    struct Drag
    {
        uint64_t id = 0;
        juce::Component::SafePointer<MixerStrip> strip;
        int from = -1;              // its slot when lifted
        int gap = -1;               // the slot it would land in now
        int grabY = 0;              // where in the strip it was taken hold of
        bool landing = false;       // let go: gliding into the gap (or home)
        bool commit = false;        // ...and once there, does the order change?
        size_t count = 0;           // how many strips there were when it began
    } drag;

    se::Engine& engine;
    std::vector<uint64_t> selectedIds;
    bool isSelectedWindow (uint64_t id) const
    { return std::find (selectedIds.begin(), selectedIds.end(), id) != selectedIds.end(); }

    Os8Button newButton  { "New Sound",  os8::ButtonKind::primary };
    Os8Button openButton { "Open Sound", os8::ButtonKind::primary };

    /** The Main Level fader: the same trough as a strip's, carrying the VU of the
        final output. */
    Os8Slider mainLevel { os8::SliderKind::volume };
    juce::Rectangle<int> footerBounds() const;
    /** The footer's M, Main Mute (window-button in 1083:14659). */
    juce::Rectangle<int> mainMuteBox() const { return { 8, footerBounds().getY() + 17, 11, 11 }; }
    bool shownMainMute = false;
    void mouseDown (const juce::MouseEvent&) override;
    void refreshMainLevel();

    juce::Viewport viewport;
    ShiftClickLayer shiftClicks;   // over the viewport
    SlotList       list { *this };
    std::vector<std::unique_ptr<MixerStrip>> strips;

    std::vector<int> rowTops;      // y of each slot's row in `list`, plus the end

    reorder::Slider slider;
    reorder::Lift   lift;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (MixerComponent)
};
