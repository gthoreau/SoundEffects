#include "KeyboardVoice.h"

#include <algorithm>
#include <cmath>

namespace se {

static double pitch (int note, const SoundDocument& d, double bendSemitones)
{
    return std::pow (2.0, (note - d.baseFreq + bendSemitones) / 12.0);
}

void KeyboardVoice::setTargets (const std::vector<uint64_t>& windowIds)
{
    targetSet = true;
    targets = windowIds;
    if (voices.empty() && midiHeld.empty()) return;

    // A Window no longer aimed at is let go: its note does not carry over. The ones
    // that stay keep sounding, and one that joins waits for the next key.
    const Engine::Batch together (engine);
    for (size_t i = voices.size(); i-- > 0;)
        if (std::find (targets.begin(), targets.end(), voices[i].id) == targets.end())
        {
            letGo (voices[i]);
            voices.erase (voices.begin() + static_cast<std::ptrdiff_t> (i));
        }
    if (voices.empty())
    {
        held = -1;
        midiHeld.clear();
    }
}

uint64_t KeyboardVoice::target() const
{
    const auto all = reach();
    return all.empty() ? 0 : all.front();
}

std::vector<uint64_t> KeyboardVoice::reach() const
{
    if (targetSet) return targets;
    // No editor has aimed the keys yet: the first Window stands in.
    const auto& ids = engine.windowIds();
    return ids.empty() ? std::vector<uint64_t> {} : std::vector<uint64_t> { ids.front() };
}

const SoundDocument* KeyboardVoice::doc (uint64_t id) const
{
    auto* w = id != 0 ? engine.windowById (id) : nullptr;
    return w != nullptr ? w->uiDoc.get() : nullptr;
}

int KeyboardVoice::baseNote() const
{
    const auto* d = doc (target());
    return d != nullptr ? d->baseFreq : 60;
}

bool KeyboardVoice::hasTarget() const
{
    const auto* d = doc (target());
    return d != nullptr && d->maxTrackSize() > 0;
}

void KeyboardVoice::strike (int note, double bendSemitones)
{
    if (note < kLowNote || note > kHighNote) return;

    const Engine::Batch together (engine);   // every member in the same block
    bool struck = false;
    for (const uint64_t id : reach())
    {
        const auto* d = doc (id);
        if (d == nullptr || d->maxTrackSize() == 0) continue;
        struck = true;

        const double rateScale = pitch (note, *d, bendSemitones);
        auto mine = std::find_if (voices.begin(), voices.end(), [id] (const Voice& v) { return v.id == id; });

        // A Sound another hand has taken since this voice last acted on it (a
        // button, a menu, a mapped pad) is not ours any more: this key meets it as it
        // is now, like any new key would.
        if (mine != voices.end() && engine.rollGeneration (id) != mine->gen)
        {
            voices.erase (mine);
            mine = voices.end();
        }

        // ORDER MATTERS: our own note is tested first (once we have started one the
        // transport is rolling too, and "is it rolling?" would call it borrowed).
        const auto state = engine.rollState (id);
        if (mine != voices.end())
        {
            engine.setRateScale (id, rateScale);              // a glissando, not a stutter
        }
        else if (state == TransportState::playing)
        {
            // BORROW a Window the user set playing: re-pitch where it stands.
            engine.setRateScale (id, rateScale);
            voices.push_back ({ id, Took::borrowed, engine.rollGeneration (id) });
        }
        else if (state == TransportState::paused)
        {
            // RESUME a paused Window at the key's pitch, from where it was paused;
            // the release pauses it again ([NATIVE] 0.6.1).
            engine.setRateScale (id, rateScale);
            engine.pause (id);                                 // toggles back to playing
            voices.push_back ({ id, Took::resumed, engine.rollGeneration (id) });
        }
        else
        {
            PlayOptions opts;
            opts.rateScale = rateScale;
            opts.loop = true;           // a held key sustains; every selected track plays
            engine.play (id, opts);
            voices.push_back ({ id, Took::started, engine.rollGeneration (id) });
        }
    }
    if (! struck) return;
    held = note;
    last = note;
    sounding = bendSemitones;
}

void KeyboardVoice::release()
{
    if (held < 0) return;
    held = -1;
    allNotesOff();
}

void KeyboardVoice::letGo (const Voice& v)
{
    // The last hand on a Sound's transport owns it (0.6.1). If a button, a menu or
    // a mapped pad has played, paused or stopped it since this voice took it, the
    // key only hands back the pitch. Otherwise it undoes what it did: a Window it
    // STARTED is stopped, one it RESUMED is paused again, one it BORROWED is handed
    // back still rolling. Nothing else on the canvas is touched.
    const bool stillOurs = engine.rollGeneration (v.id) == v.gen;
    if (stillOurs && v.took == Took::started)
    {
        engine.stop (v.id);
        return;
    }
    if (stillOurs && v.took == Took::resumed && engine.isRolling (v.id))
        engine.pause (v.id);
    engine.setRateScale (v.id, 1.0);
}

void KeyboardVoice::allNotesOff()
{
    const Engine::Batch together (engine);
    for (const auto& v : voices) letGo (v);
    voices.clear();
    held = -1;
}

void KeyboardVoice::holdPitch()
{
    if (held < 0) return;
    const Engine::Batch together (engine);
    for (const uint64_t id : reach())
        if (const auto* d = doc (id); d != nullptr && engine.isRolling (id))
            engine.setRateScale (id, pitch (held, *d, sounding));
}

double KeyboardVoice::soundingBend() const
{
    const int id = midiHeld.topId();
    return midiHeld.topBend() + (id >= 0 && id < 1000 ? plainBend : 0.0);
}

void KeyboardVoice::retune()
{
    if (voices.empty() || midiHeld.empty()) return;
    sounding = soundingBend();
    const auto aimed = reach();
    const Engine::Batch together (engine);
    for (const auto& v : voices)
    {
        const auto* d = doc (v.id);
        if (d != nullptr && std::find (aimed.begin(), aimed.end(), v.id) != aimed.end())
            engine.setRateScale (v.id, pitch (midiHeld.top(), *d, sounding));
    }
}

void KeyboardVoice::midiNoteOn (int id, int note, double bendSemitones)
{
    if (note < kLowNote || note > kHighNote) return;
    midiHeld.press (id, note, bendSemitones);
    strike (note, soundingBend());
}

void KeyboardVoice::midiNoteOff (int id)
{
    const bool wasTop = midiHeld.topId() == id;
    const int now = midiHeld.lift (id);
    if (! wasTop) return;                              // under the sounding key: nothing changes
    if (now >= 0) strike (now, soundingBend());        // the key before it takes over
    else          release();
}

void KeyboardVoice::midiBend (int id, double bendSemitones)
{
    midiHeld.setBend (id, bendSemitones);
    if (midiHeld.topId() == id) retune();
}

void KeyboardVoice::midiPlainBend (double semitones)
{
    plainBend = semitones;
    const int id = midiHeld.topId();
    if (id >= 0 && id < 1000) retune();
}

void KeyboardVoice::midiAllOff()
{
    midiHeld.clear();
    release();
}

} // namespace se
