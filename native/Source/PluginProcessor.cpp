#include "PluginProcessor.h"

#include "PluginEditor.h"

#include <algorithm>

SoundEffectsAudioProcessor::SoundEffectsAudioProcessor()
    : juce::AudioProcessor (BusesProperties()
          .withOutput ("Output", juce::AudioChannelSet::stereo(), true)
          .withInput  ("Input",  juce::AudioChannelSet::stereo(), true))
{
    // Mapped notes with no editor open: the group the Keyboard was last aimed at
    // shares them, and a take in progress is left alone.
    midiMapImpl.reach = [this] (uint64_t id)
    {
        const auto& group = keyboardVoiceImpl.aimedAt();
        if (std::find (group.begin(), group.end(), id) == group.end()) return std::vector<uint64_t> { id };
        return group;
    };
    midiMapImpl.busy = [this] (uint64_t id) { return recorder().active() && recorder().window() == id; };
    // A key held while a pad restarts its Sound is a pitch alteration: keep it.
    midiMapImpl.afterCommand = [this] { keyboardVoiceImpl.holdPitch(); };

    // A new canvas is empty, no Sound at all (0.6.0); File ▸ New Sound makes one.

    // Reclaim Windows the audio thread retires (deletes happen here, msg thread).
    startTimerHz (30);   // retired Windows, and the recorder drains the capture ring
}

SoundEffectsAudioProcessor::~SoundEffectsAudioProcessor()
{
    stopTimer();
    cancelPendingUpdate();   // no restore may land on a half-destroyed engine
}

// ================================ state =====================================

void SoundEffectsAudioProcessor::getStateInformation (juce::MemoryBlock& destData)
{
    // Reads each Window's UI document, which the message thread owns — so this
    // expects to be called there, as both the standalone (save / quit) and every
    // host we target do. There is no marshalling escape on this side: the host
    // wants the bytes before the call returns.
    const auto blob = se::serializeEngine (engineImpl);
    destData.setSize (0);
    destData.append (blob.data(), blob.size());
}

void SoundEffectsAudioProcessor::setStateInformation (const void* data, int sizeInBytes)
{
    if (data == nullptr || sizeInBytes <= 0) return;

    se::EngineState state;
    if (! se::parseEngineState (data, static_cast<size_t> (sizeInBytes), state))
        return;   // not ours, or damaged: keep the canvas the user already has

    loadState (std::move (state));
}

void SoundEffectsAudioProcessor::loadState (se::EngineState state)
{
    {
        const std::lock_guard<std::mutex> lock (pendingStateLock);
        pendingState = std::move (state);
    }

    if (juce::MessageManager::existsAndIsCurrentThread())
    {
        // Already where the engine wants us. Apply now rather than next message,
        // so a host that loads state and immediately asks what we contain — or the
        // standalone, whose editor is built right after — sees the restored canvas.
        cancelPendingUpdate();
        handleAsyncUpdate();
    }
    else
    {
        triggerAsyncUpdate();
    }
}

se::EngineState SoundEffectsAudioProcessor::captureState()
{
    return se::captureEngineState (engineImpl);
}

bool SoundEffectsAudioProcessor::importState (const se::EngineState& state)
{
    return se::importEngineState (engineImpl, state);
}

void SoundEffectsAudioProcessor::handleAsyncUpdate()
{
    se::EngineState state;
    {
        const std::lock_guard<std::mutex> lock (pendingStateLock);
        state = std::move (pendingState);
        pendingState = {};
    }

    se::applyEngineState (engineImpl, state);
}

void SoundEffectsAudioProcessor::pumpMidi()
{
    // Everything that came in since the last tick reaches the audio thread in one
    // block (0.6.1): a pad and a key a sequencer sends together act together.
    const se::Engine::Batch together (engineImpl);
    se::MidiEvent e;
    while (midiQueue.pop (e))
        midiInput.handle (e);
}

void SoundEffectsAudioProcessor::timerCallback()
{
    engineImpl.collectRetired();
    recorderImpl.service();
    tapeDeckImpl.service();
}

void SoundEffectsAudioProcessor::prepareToPlay (double sampleRate, int samplesPerBlock)
{
    engineImpl.prepare (sampleRate, samplesPerBlock);
    inputCopy.setSize (std::max (1, getTotalNumInputChannels()), std::max (1, samplesPerBlock), false, true, false);
}

bool SoundEffectsAudioProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    const auto& out = layouts.getMainOutputChannelSet();
    if (out != juce::AudioChannelSet::mono() && out != juce::AudioChannelSet::stereo())
        return false;

    // As an audio effect the input should match the output; as an instrument the
    // input bus may be disabled by the host.
    const auto& in = layouts.getMainInputChannelSet();
    return in == out || in.isDisabled();
}

void SoundEffectsAudioProcessor::processBlock (juce::AudioBuffer<float>& buffer,
                                              juce::MidiBuffer& midi)
{
    juce::ScopedNoDenormals noDenormals;

    // MIDI in: wait-free, a push to the SPSC queue and nothing else. Channel 1
    // (the MPE master channel, and where a plain keyboard plays) gives plain notes
    // and a plain pitch wheel; every other message goes through raw for the
    // message thread's MPE tracker (per-note pitch bend on the member channels).
    for (const auto meta : midi)
    {
        const auto m = meta.getMessage();
        if (m.getRawDataSize() > 3 || m.getRawDataSize() < 1) continue;
        const uint8_t* d = m.getRawData();

        se::MidiEvent e;
        e.channel = (uint8_t) juce::jlimit (0, 15, m.getChannel() - 1);
        const bool master = (e.channel == 0);

        if (m.isAllNotesOff() || m.isAllSoundOff())
        {
            e.type = se::MidiEvent::allOff;
            midiQueue.push (e);
        }
        else if (master && m.isNoteOn())
        {
            e.type = se::MidiEvent::noteOn;  e.note = (uint8_t) m.getNoteNumber();
            midiQueue.push (e);
        }
        else if (master && m.isNoteOff())
        {
            e.type = se::MidiEvent::noteOff; e.note = (uint8_t) m.getNoteNumber();
            midiQueue.push (e);
        }
        else if (master && m.isPitchWheel())
        {
            e.type = se::MidiEvent::bend;    e.value = (float) m.getPitchWheelValue();
            midiQueue.push (e);
            // The master wheel also bends the MPE notes (+-2 st): the tracker sees it.
        }

        if (! (master && (m.isNoteOn() || m.isNoteOff())) && ! m.isAllNotesOff() && ! m.isAllSoundOff())
        {
            e.type   = se::MidiEvent::raw;
            e.status = d[0];
            e.note   = m.getRawDataSize() > 1 ? d[1] : 0;
            e.d2     = m.getRawDataSize() > 2 ? d[2] : 0;
            midiQueue.push (e);
        }
    }

    const int numFrames = buffer.getNumSamples();
    auto* left  = buffer.getWritePointer (0);
    auto* right = buffer.getNumChannels() > 1 ? buffer.getWritePointer (1) : left;

    // A host may send a block larger than prepareToPlay announced (an offline
    // bounce, some hosts' first block): the engine's scratch and the input copy are
    // sized for the announced one, so a big block is rendered in chunks of it —
    // otherwise everything past the first chunk would come out silent.
    const int chunk = std::max (1, inputCopy.getNumSamples());
    const int numIn = std::min ({ getTotalNumInputChannels(), inputCopy.getNumChannels(), 8 });

    for (int offset = 0; offset < numFrames; offset += chunk)
    {
        const int n = std::min (chunk, numFrames - offset);

        // The device / host input, copied aside first: the buffer is shared with the
        // output, which render() is about to overwrite. Always copied (a few channels
        // by one block), whether or not a recording is running, so the audio thread
        // never branches on UI state here.
        const float* inputs[8] {};
        for (int ch = 0; ch < numIn; ++ch)
        {
            inputCopy.copyFrom (ch, 0, buffer, ch, offset, n);
            inputs[ch] = inputCopy.getReadPointer (ch);
        }

        // The engine sums every open window into the output. (When numChannels == 1,
        // left == right, so the render collapses to mono at the buffer edge.)
        engineImpl.render (left + offset, right + offset, n, inputs, numIn);
    }

    // Clear any extra output channels beyond stereo.
    for (int ch = 2; ch < buffer.getNumChannels(); ++ch)
        buffer.clear (ch, 0, numFrames);
}

juce::AudioProcessorEditor* SoundEffectsAudioProcessor::createEditor()
{
    return new SoundEffectsAudioProcessorEditor (*this);
}

// The plugin/standalone entry point.
juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new SoundEffectsAudioProcessor();
}
