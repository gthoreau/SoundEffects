# SoundEffects — Architecture

A map of the code as of 0.6.1. The diagrams are [Mermaid](https://mermaid.js.org):
GitHub, VS Code's Markdown preview and <https://mermaid.live> all render them.

## 1. The repository at a glance

The repo holds two codebases. The **TypeScript root** is the byte-accurate
reference spec recovered from the 1995 original; **`native/`** is the app that
ships. The two meet through golden vectors: the TS effects generate fixtures that
the C++ effects must reproduce exactly.

```mermaid
flowchart LR
    subgraph orig["The 1995 original"]
        sit["soundeffects-092.sit<br/>resource forks"]
        dis["disassembly/<br/>68k code"]
    end

    subgraph ref["TypeScript reference (repo root)"]
        spec["SoundEffects-0.9.2-SPEC.md<br/>specs_v0-*.md"]
        src["src/<br/>document · effects · formats · runtime"]
        tsTests["tests/ (vitest)"]
    end

    subgraph tools["tools/"]
        rez["rez.py · uidump.py<br/>fpu68881.py"]
        gen["gen-effect-fixtures.ts"]
    end

    subgraph native["native/ — the shipping app (C++17 + JUCE 8)"]
        app["Source/<br/>engine · effects · ui"]
        fixtures["tests/fixtures/effects<br/>golden vectors"]
        nTests["tests/<br/>run_fixtures · run_engine<br/>run_state · run_declick"]
        pkg["packaging/<br/>package.sh · DocumentTypes.plist"]
    end

    docs["docs/<br/>manual · per-version plans"]

    sit --> rez --> spec
    dis --> spec
    spec --> src --> tsTests
    src --> gen --> fixtures --> nTests
    app --> nTests
    app --> pkg
    spec -. ported to .-> app
```

## 2. Layers inside `native/Source`

One JUCE target builds the **Standalone app, the VST3 and the AU** from the same
sources. JUCE stops at the edges: `engine/` and `effects/` include no JUCE at all,
which is what lets `native/tests` run them without a host.

```mermaid
flowchart TB
    subgraph hosts["Hosts (JUCE)"]
        standalone["StandaloneApp.cpp<br/>MainWindow · menus · file dialogs"]
        daw["DAW host<br/>VST3 / AU"]
    end

    subgraph boundary["Host boundary (JUCE)"]
        proc["PluginProcessor<br/>processBlock · MIDI in · 30 Hz timer"]
        editor["PluginEditor<br/>lays out the canvas and panels"]
    end

    subgraph ui["ui/ (JUCE components)"]
        canvas["CanvasComponent<br/>infinite canvas, grid"]
        window["WindowComponent<br/>one Sound: tracks, selection, transport"]
        panels["SidePanel · EffectsPanel · MixerComponent<br/>MagnetophonComponent · KeyboardPalette<br/>MidiMapPanel · ViewPalette"]
        os8["Os8* widgets<br/>Mac OS 8 look, Classic Chicago"]
        appUi["AppCommands · AppMenuBar · AppPrefs<br/>*Popups"]
    end

    subgraph effects["effects/ (no JUCE)"]
        runner["EffectRunner<br/>bridge to the Engine"]
        host["Host · Skeleton · Registry"]
        modules["modules/<br/>Amplify · Fir · Iir · Flanger · Granular …"]
    end

    subgraph engine["engine/ (no JUCE, pure C++17)"]
        eng["Engine<br/>Windows · mixer · command queue"]
        transport["Transport · Mixer · Declick"]
        doc["SoundDocument · Track · Edit"]
        rec["Recorder · TapeDeck/Tape<br/>KeyboardVoice · MidiMapRouter"]
        io["Project · EngineState<br/>Wav · Import · Export · Resample"]
    end

    standalone --> proc
    standalone --> editor
    daw --> proc
    daw --> editor
    editor --> ui
    proc --> eng
    proc --> rec
    ui --> eng
    ui --> runner
    ui --> os8
    runner --> host --> modules
    runner --> eng
    host --> doc
    eng --> transport --> doc
    rec --> eng
    io --> eng
```

## 3. Threads and how they talk

Three threads touch the engine. The rule: **the audio thread never allocates,
never locks and never waits.** Everything that crosses into it goes through a
lock-free queue, an atomic, or a pointer swap.

```mermaid
flowchart LR
    subgraph msg["Message thread (UI)"]
        uiDoc["Window.uiDoc<br/>drawn and edited freely"]
        cmds["addWindow · removeWindow<br/>play / stop · commitEdit"]
        timer["30 Hz timer<br/>collectRetired · Recorder.service<br/>TapeDeck.service · pumpMidi"]
    end

    subgraph audio["Audio thread"]
        render["Engine.render()"]
        audioDoc["Window.audioDoc<br/>immutable while played"]
    end

    cmdQ[["SPSC command queue"]]
    retireQ[["Retirement queue"]]
    midiQ[["SPSC MIDI queue"]]
    ring[["CaptureRing<br/>(Recorder + tape)"]]
    atomics(["Atomics<br/>gain · balance · mute · solo<br/>meters · rollApplied"])

    cmds --> cmdQ --> render
    render --> audioDoc
    render -- "old docs, removed Windows" --> retireQ --> timer
    render -- "MIDI from processBlock" --> midiQ --> timer
    render -- "captured frames" --> ring --> timer
    timer -- "writes recordings into" --> uiDoc
    uiDoc <--> atomics
    atomics <--> render
```

### Editing while playing (RCU)

Every destructive edit — a cut, a paste, an effect, the end of a recording — takes
the same path, so a Sound can be edited while it plays without a glitch.

```mermaid
sequenceDiagram
    participant UI as Message thread
    participant Q as Command queue
    participant A as Audio thread
    participant R as Retirement queue

    UI->>UI: engine.editDoc(id) — mutate uiDoc
    UI->>UI: engine.commitEdit(id) — clone uiDoc
    UI->>Q: SwapDoc(id, clone)
    A->>Q: drain at the top of render()
    A->>A: audioDoc = clone (O(1) pointer swap)
    A->>R: push the old audioDoc
    UI->>R: timer: collectRetired()
    UI->>UI: delete the old doc
```

## 4. One audio block

What `PluginProcessor::processBlock` does with every block the device or the DAW
hands it. Playback is global and additive: every open Window sounds at once.

```mermaid
flowchart TB
    block["processBlock(buffer, midi)"]
    midi["MIDI → MidiEvent → SPSC MIDI queue<br/>(handled on the message thread)"]
    inCopy["copy device / host input aside"]
    drain["Engine.render: drain the command queue"]

    subgraph perWindow["for each Window"]
        tr["Transport<br/>each Track loops over its own length"]
        mx["Mixer<br/>Track volume · output channel L / R / L+R"]
        fader["gain · balance ramps<br/>→ capture tap for one Sound"]
        gate["mute / solo gate<br/>(an unheard Window still renders, in phase)"]
    end

    sum["Σ of every Window"]
    tape["tape playback"]
    main["Main Level · Main Mute"]
    out["output buffer L / R"]
    cap["CaptureRing<br/>external · canvas · DAW input"]

    block --> midi
    block --> inCopy --> drain --> tr --> mx --> fader --> gate --> sum
    sum --> main
    tape --> main
    main --> out
    fader -. one Sound .-> cap
    main -. Main mix .-> cap
    inCopy -. external / DAW .-> cap
```

## 5. The data model

```mermaid
classDiagram
    direction LR

    class Engine {
        Windows (max 256)
        mainLevel, mainMute
        render(left, right, n, inputs)
        addWindow() removeWindow()
        editDoc() commitEdit()
    }
    class Window {
        id, assetId
        gain, balance, muted, soloed
        x, y, width, height
        gridCol, gridRow, tint, slot
    }
    class SoundDocument {
        sampleRate, bitDepth
        selection (time × tracks)
    }
    class Track {
        samples (own length)
        volume 8.8 fixed
        output channel L / R / L+R
    }
    class Transport {
        position (monotonic)
        direction, loop, state
    }
    class EngineState {
        snapshot for save / restore
    }
    class WindowState
    class Project {
        writeProject()  .sefx + Assets/
        readSefx()
        writeMixdown() writeStems()
    }
    class TapeDeck
    class Tape {
        takes, position
    }
    class Recorder

    Engine "1" *-- "0..256" Window
    Window *-- "1" SoundDocument : uiDoc
    Window o-- "1" SoundDocument : audioDoc
    Window *-- "1" Transport
    SoundDocument *-- "1..*" Track
    EngineState *-- "*" WindowState
    Project ..> EngineState : reads / writes
    EngineState ..> Engine : captured from / applied to
    TapeDeck *-- Tape
    TapeDeck ..> Engine : tape capture / playback
    Recorder ..> Engine : capture → uiDoc
```

Tracks of one Sound are **independent buffers of unequal length**; nothing pads
or aligns them (SPEC §5). See `engine/Track.h`.

## 6. Effects

An effect only knows a `SoundDocument`. `EffectRunner` is the one place that
knows about Windows: it resolves the scope (the selection, or the whole Window),
runs the module through the `Host`, and commits through the RCU path above. An
effect can also spawn new documents, which become new Windows.

```mermaid
flowchart LR
    panel["EffectsPanel<br/>EffectLayouts"] --> runner["EffectRunner<br/>scope · canRun"]
    runner -->|editDoc| doc["uiDoc"]
    runner --> reg["Registry"] --> mod["EffectModule<br/>Schema · Settings · Requirements"]
    mod --> host["Host<br/>Skeleton · Rng · Units"]
    host -->|process| doc
    runner -->|commitEdit| eng["Engine"]
    runner -->|spawned docs| eng

    ts["src/effects/*.ts"] -->|gen-effect-fixtures| gold["golden vectors"] -->|run_fixtures| mod
```
