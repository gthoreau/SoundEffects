#include "MidiMapPanel.h"

namespace {
const char* const kNames[se::MidiMap::kPads] = { "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B" };
constexpr uint32_t kFlashMs = 150;   // a note shorter than a tick still shows

// Where things sit in the content (1507:27476 less its 1 px frame and title bar).
constexpr int kInfoY = 94;                         // "Registers MIDI notes ..."
constexpr int kNotchRuleY = 111;                   // the rule with its notch
constexpr int kNotchX = 129;                       // the notch, 10 px wide, centred
constexpr int kSettingsX = 8, kSettingsY = 120, kSettingsW = 252, kSettingsH = 67;
constexpr int kSoundY = kSettingsY + 4;            // the Sound dropdown
constexpr int kSettingsRuleY = kSettingsY + 29;    // the rule under it
constexpr int kLabelsY = kSettingsY + 36;          // "Note start:" / "Note End:"
constexpr int kActionsY = kSettingsY + 50;         // their dropdowns
constexpr int kEndX = kSettingsX + 90, kActionW = 76;
constexpr int kPushX = kSettingsX + 180, kPushY = kSettingsY + 47, kPushW = 72, kPushH = 20;

// The menus, in the design's order: the start's Play, Stop, Pause; the end's
// Stop, Pause, Play.
const se::MapAction kStarts[] = { se::MapAction::play, se::MapAction::stop, se::MapAction::pause };
const se::MapAction kEnds[]   = { se::MapAction::stop, se::MapAction::pause, se::MapAction::play };
const char* const kActionNames[] = { "Play", "Stop", "Pause" };   // by MapAction value

int indexOf (const se::MapAction (&list)[3], se::MapAction a)
{
    for (int i = 0; i < 3; ++i) if (list[i] == a) return i;
    return 0;
}

/** The V the rule makes under the pads (Frame 5 of 1507:27476): three-pixel
    diagonals in the separator's colours, from (0, 0) down to (4, 4) and up to (9, 0). */
void paintNotch (juce::Graphics& g, juce::Point<int> o)
{
    using namespace os8::colour;
    const juce::Colour rows[] = { gray200, gray400, white };
    const int xs[] = { 0, 1, 2, 3, 4, 6, 7, 8, 9 };
    const int ys[] = { 0, 1, 2, 3, 4, 3, 2, 1, 0 };
    for (int k = 0; k < 9; ++k)
        for (int r = 0; r < 3; ++r)
        {
            g.setColour (rows[r]);
            g.fillRect (o.x + xs[k], o.y + ys[k] + r, 1, 1);
        }
}
} // namespace

MidiMapPanel::MidiMapPanel (se::Engine& e, se::MidiMapRouter& r) : engine (e), router (r)
{
    for (auto* c : { &sound, &start, &end })
    {
        addChildComponent (*c);
        c->setWantsKeyboardFocus (false);
        c->setMouseClickGrabsKeyboardFocus (false);
    }
    addChildComponent (pushToAll);
    pushToAll.setTextStyle (os8::TextStyle::smallLabel);
    pushToAll.setWantsKeyboardFocus (false);
    pushToAll.setEnabled (false);   // until Note start or Note End is changed
    pushToAll.onClick = [this]
    {
        if (selected < 0) return;
        engine.midiMap().pushToAll (selected);
        edited = false;                 // back to its disabled state
        refresh();
        showSelected();
    };

    sound.onChange = [this] (int i)
    {
        // Item 0 is no Sound; item k the Sound in slot k-1 (the pad keeps that Sound
        // wherever it moves in the Mixer).
        if (selected < 0) return;
        engine.midiMap().setSound (selected, i > 0 ? engine.windowInSlot (i - 1) : 0);
        refresh();
        showSelected();
    };
    start.setItems ({ kActionNames[0], kActionNames[1], kActionNames[2] });
    start.onChange = [this] (int i)
    {
        if (selected < 0) return;
        const auto was = engine.midiMap().pad (selected);
        engine.midiMap().setStart (selected, kStarts[i]);   // the end follows if it must
        edited = edited || engine.midiMap().pad (selected) != was;
        refresh();
        showSelected();
    };
    end.setItems ({ "Stop", "Pause", "Play" });
    end.onChange = [this] (int i)
    {
        if (selected < 0) return;
        const auto was = engine.midiMap().pad (selected);
        engine.midiMap().setEnd (selected, kEnds[i]);
        edited = edited || engine.midiMap().pad (selected) != was;
        refresh();
        showSelected();
    };

    sound.setBounds (kSettingsX, kSoundY, kSettingsW, os8::kDropdownHeight);
    start.setBounds (kSettingsX, kActionsY, kActionW, os8::kDropdownHeight);
    end.setBounds (kEndX, kActionsY, kActionW, os8::kDropdownHeight);
    pushToAll.setBounds (kPushX, kPushY, kPushW, kPushH);

    slots.fill (-1);
    refresh();
    showSelected();
}

int MidiMapPanel::slotOf (uint64_t id) const
{
    const auto* w = id != 0 ? engine.windowById (id) : nullptr;
    return w != nullptr ? w->slot : -1;
}

void MidiMapPanel::select (int pad)
{
    const int now = pad >= 0 && pad < se::MidiMap::kPads ? pad : -1;
    if (selected == now) return;
    selected = now;
    edited = false;                     // Push to All belongs to the pad edited
    showSelected();
    repaint();
}

void MidiMapPanel::showSelected()
{
    const bool down = selected >= 0;
    for (juce::Component* c : { (juce::Component*) &sound, (juce::Component*) &start,
                                (juce::Component*) &end, (juce::Component*) &pushToAll })
        c->setVisible (down);
    if (! down) return;

    const auto p = engine.midiMap().pad (selected);
    const bool assigned = slotOf (p.sound) >= 0;
    sound.setSelectedIndex (assigned ? slotOf (p.sound) + 1 : 0);

    start.setSelectedIndex (indexOf (kStarts, p.start));
    end.setSelectedIndex (indexOf (kEnds, p.end));
    juce::Array<int> barred;   // the ends this start does not allow
    for (int i = 0; i < 3; ++i)
        if (! se::MidiMap::endAllowed (p.start, kEnds[i])) barred.add (i);
    end.setDisabledItems (barred);
    start.setEnabled (assigned);
    end.setEnabled (assigned);
    pushToAll.setEnabled (assigned && edited);
}

void MidiMapPanel::refresh()
{
    // The Sounds, by mixer slot.
    juce::StringArray now { "No Sound" };
    for (int slot = 0; slot <= engine.highestSlot(); ++slot)
    {
        auto* w = engine.windowById (engine.windowInSlot (slot));
        const auto name = w != nullptr && w->uiDoc != nullptr ? juce::String::fromUTF8 (w->uiDoc->name.c_str())
                                                              : juce::String ("(no sound)");
        now.add (juce::String (slot + 1) + " - " + name);
    }

    bool changed = false, mapChanged = false;
    if (now != items)
    {
        items = now;
        sound.setItems (items);
        mapChanged = true;
    }
    const auto time = juce::Time::getMillisecondCounter();
    for (int i = 0; i < se::MidiMap::kPads; ++i)
    {
        const auto n = static_cast<size_t> (i);
        if (const auto& p = engine.midiMap().pad (i); p != shown[n])
        {
            shown[n] = p;
            changed = mapChanged = true;
        }
        if (const int slot = slotOf (shown[n].sound); slot != slots[n])
        {
            slots[n] = slot;                 // the pad's Sound moved in the Mixer, or closed
            changed = mapChanged = true;
        }
        if (const auto s = router.strikes (i); s != seenStrikes[n])
        {
            seenStrikes[n] = s;
            flashFrom[n] = time;
        }
        const bool on = router.isDown (i) || (seenStrikes[n] != 0 && time - flashFrom[n] < kFlashMs);
        if (on != lit[n]) { lit[n] = on; changed = true; }

        // The coat of the pad's Sound: it changes with Sound ▸ Color and Hide Color Theme.
        const auto* w = shown[n].sound != 0 ? engine.windowById (shown[n].sound) : nullptr;
        const auto face = w != nullptr ? os8::themeColourFor (w) : os8::colour::macos8Gray;
        if (face != faces[n]) { faces[n] = face; changed = true; }
    }
    if (mapChanged) showSelected();   // a loaded canvas, a renamed, moved or closed Sound
    if (changed) repaint();
}

void MidiMapPanel::mouseDown (const juce::MouseEvent& e)
{
    for (int i = 0; i < se::MidiMap::kPads; ++i)
        if (padBounds (i).contains (e.getPosition()))
        {
            select (selected == i ? -1 : i);   // push-on / push-off
            return;
        }
}

void MidiMapPanel::paintPad (juce::Graphics& g, juce::Rectangle<int> r, const juce::String& name, int slot,
                             bool down, bool triggered, juce::Colour face)
{
    using namespace os8::colour;
    const bool assigned = slot >= 0;

    juce::Path shape;
    shape.addRoundedRectangle (r.toFloat(), 3.0f);
    if (! down) os8::dropShadow (g, shape, 1.0f, 1.0f, black.withAlpha (0.25f));
    g.setColour (triggered ? (assigned ? gray600 : gray500) : (assigned ? face : gray000));
    g.fillPath (shape);
    if (down)
    {
        os8::innerShadow (g, shape, -3.0f, -3.0f, 0, juce::Colour (0xfffffdfd).withAlpha (0.6f));
        os8::innerShadow (g, shape,  3.0f,  3.0f, 0, gray600.withAlpha (0.5f));
    }
    else
    {
        os8::innerShadow (g, shape, -3.0f, -3.0f, 0, gray400.withAlpha (0.8f));
        os8::innerShadow (g, shape,  3.0f,  3.0f, 0, juce::Colour (0xfffffdfd).withAlpha (0.8f));
    }
    os8::strokeInside (g, r.toFloat(), 3.0f, 1.0f, black);

    // Triggered: an assigned pad's letter, number and box in its Sound's colour, an
    // empty one's in white.
    const auto ink = ! triggered ? black : assigned ? face : white;
    const auto x = static_cast<float> (r.getX()), y = static_cast<float> (r.getY());
    g.setColour (ink);
    os8::drawText (g, name, os8::TextStyle::largeLabel, { x, y + 5.0f, 40.0f, 14.0f }, juce::Justification::horizontallyCentred);
    if (assigned) g.drawRect (r.getX() + 12, r.getY() + 19, 16, 16, 1);
    os8::drawText (g, assigned ? juce::String (slot + 1) : juce::String ("--"), os8::TextStyle::xSmallLabel,
                   { x + 12.0f, y + 22.5f, 16.0f, 9.0f }, juce::Justification::horizontallyCentred);
}

void MidiMapPanel::paint (juce::Graphics& g)
{
    using namespace os8::colour;

    for (int i = 0; i < se::MidiMap::kPads; ++i)
    {
        const auto n = static_cast<size_t> (i);
        paintPad (g, padBounds (i), kNames[i], slots[n], i == selected, lit[n], faces[n]);
    }

    g.setColour (gray500);
    os8::drawText (g, "Registers MIDI notes C0 to B0 (Ableton C-1 to B-1)", os8::TextStyle::xSmallLabel,
                   { 9.0f, (float) kInfoY, 250.0f, 9.0f });

    // The rule under the pads, with its notch pointing at the settings.
    os8::paintSeparator (g, { 0, kNotchRuleY }, kNotchX);
    paintNotch (g, { kNotchX, kNotchRuleY });
    os8::paintSeparator (g, { kNotchX + 10, kNotchRuleY }, getWidth() - kNotchX - 10);

    if (selected < 0)
    {
        g.setColour (gray200);
        g.fillRect (kSettingsX, kSettingsY, kSettingsW, kSettingsH);
        g.setColour (black);
        const float cx = (float) kSettingsX, top = (float) kSettingsY + 23.5f;
        os8::drawText (g, "Select a MIDI note", os8::TextStyle::smallLabel,
                       { cx, top, (float) kSettingsW, 10.0f }, juce::Justification::horizontallyCentred);
        os8::drawText (g, "to assign a Sound", os8::TextStyle::smallLabel,
                       { cx, top + 9.8f, (float) kSettingsW, 10.0f }, juce::Justification::horizontallyCentred);
        return;
    }

    os8::paintSeparator (g, { kSettingsX, kSettingsRuleY }, kSettingsW);
    g.setColour (black);
    os8::drawText (g, "Note start:", os8::TextStyle::smallLabel, { (float) kSettingsX, (float) kLabelsY, 80.0f, 10.0f });
    os8::drawText (g, "Note End:", os8::TextStyle::smallLabel, { (float) kEndX, (float) kLabelsY, 80.0f, 10.0f });
}
