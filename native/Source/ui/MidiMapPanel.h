// MidiMapPanel — the MIDI Mapping side panel's content ("channel-midi-mapping"
// 1507:27476, its note-pads 1450:10209; 0.6.1).
//
// Twelve pads, C0..B0. A pad shows the mixer slot of the Sound it plays (the pad
// follows the Sound, not the slot) and wears that Sound's theme colour (the
// design's macos8-gray, which stays grey with the Color Theme hidden). The pads
// latch: a click pushes one down and releases the one that was, a click on the
// down pad releases it. With none down the settings area asks for a note; with one
// down it holds the pad's Sound and what its note's start and end do, and Push to
// All, which a change of Note start or Note End enables: it copies both to every
// pad that has a Sound, then greys again (as it does when another pad goes down). An incoming note shows the pad Triggered (150 ms at least). The panel
// opens with no pad down, and which one is down is not saved. It edits the canvas's
// map (Engine::midiMap) directly.

#pragma once

#include <juce_audio_utils/juce_audio_utils.h>

#include "Os8Widgets.h"
#include "engine/Engine.h"
#include "engine/MidiMapRouter.h"

#include <array>

class MidiMapPanel : public juce::Component
{
public:
    MidiMapPanel (se::Engine&, se::MidiMapRouter&);

    /** Follow the map, the Mixer's slots and names, and the notes. Editor timer. */
    void refresh();

    void paint (juce::Graphics&) override;
    void mouseDown (const juce::MouseEvent&) override;

    /** The design's 218 px panel less its title bar and frame. */
    static constexpr int kContentHeight = 195;

    /** The pad that is down, -1 for none. */
    int padDown() const noexcept { return selected; }
    /** Push pad `pad` down (-1 releases), as a click would. */
    void select (int pad);

    /** How a pad is drawn, every state of "note-pad" 1450:10209. Public for the
        offline renders. `face` is the assigned pad's theme colour. */
    static void paintPad (juce::Graphics&, juce::Rectangle<int>, const juce::String& name, int slot,
                          bool down, bool triggered, juce::Colour face);

private:
    static juce::Rectangle<int> padBounds (int i) { return { 9 + 42 * (i % 6), 4 + 42 * (i / 6), 40, 40 }; }
    /** The mixer slot of Sound `id` (0-based), -1 for none. */
    int slotOf (uint64_t id) const;
    /** The settings area, from the pad that is down. */
    void showSelected();

    se::Engine& engine;
    se::MidiMapRouter& router;
    int selected = -1;
    /** Note start or Note End changed on the down pad since it went down or since
        Push to All: what enables Push to All. */
    bool edited = false;

    Os8Dropdown sound, start, end;
    Os8Button pushToAll { "Push to All" };

    // What was last drawn, so refresh() repaints only on a change.
    std::array<se::MapPad, se::MidiMap::kPads> shown {};
    std::array<int, se::MidiMap::kPads> slots {};   // each pad's Sound's slot as drawn, -1 none
    std::array<bool, se::MidiMap::kPads> lit {};
    std::array<juce::Colour, se::MidiMap::kPads> faces {};   // of the assigned pads
    std::array<uint32_t, se::MidiMap::kPads> seenStrikes {}, flashFrom {};
    juce::StringArray items;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (MidiMapPanel)
};
