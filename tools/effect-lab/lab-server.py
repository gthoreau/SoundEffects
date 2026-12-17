#!/usr/bin/env python3
"""Effect Lab server: serves the labs on this Mac only, and adds a lab's preset to
SoundEffects' own setups (the "Setup:" popup) when the page asks.

A web page cannot write the app's preferences; this can. Standard library only.

  Preferences.settings   <VALUE name="setups.<signature>"><setups module="..."><setup name="...">
                         <value key="..." seconds|int|real|text="..."/>   (EffectsPanel.cpp, storeSetups)

The app and the plug-in hold the whole file in memory and write it back, so it is only
changed while neither is loaded: until then a preset waits in effectlab-pending.json.
"""
import argparse, functools, http.server, json, math, os, shutil, subprocess, sys, threading, time, webbrowser
import xml.etree.ElementTree as ET

HERE = os.path.dirname(os.path.abspath(__file__))
RATE22K = 22254.5454

FLANGER_KEYS = {"flangePercent": "int", "feedback": "bool", "delay": "ms", "width": "ms", "period": "ms", "delayUnits": "int",
                "modulation": "int", "envelopeFollower": "bool", "depth": "ms", "depthUnits": "int", "louderMeans": "int"}
GRANULAR_KEYS = {"newLength": "ms", "units": "int", "initialGrainLength": "ms", "finalGrainLength": "ms", "variance": "ms",
                 "curvature": "int", "initialDensity": "int", "finalDensity": "int", "densityCurvature": "int", "fadeLevel": "int"}
HOSE_KEYS = {"newLength": "ms", "units": "int", "stereo": "bool"}
for _g in ("rate", "gain", "pan", "bite", "period"):
    HOSE_KEYS[_g + ".on"] = "bool"
    HOSE_KEYS[_g + ".curvature"] = "int"
    for _f in ("initialValue", "initialVariance", "finalValue", "finalVariance"):
        HOSE_KEYS[f"{_g}.{_f}"] = "ms" if _g in ("bite", "period") else "int"
IIR_KEYS = {"a": "real", "b": "real"}

# module name -> (signature, its setup keys)
MODULES = {
    "Flanger": ("Flanger", FLANGER_KEYS),
    "Granular Synthesis": ("GranularSynthesis", GRANULAR_KEYS),
    "Sample Hose": ("SampleHose", HOSE_KEYS),
    "Low Pass IIR": ("LowPassIIR", IIR_KEYS),
    "High Pass IIR": ("HighPassIIR", IIR_KEYS),
    "Shelving": ("Shelving", IIR_KEYS),
}


def factory(module):
    """Setups.h factorySetups. The app shows these only while no list is stored, so the
    first list stored for a module has to start with them."""
    if module == "Flanger":
        rows = [("Plain Flange - Fast", 50, 134, 67, 17804, 0, 0), ("Plain Flange - Medium", 50, 245, 45, 22255, 0, 0),
                ("Plain Flange - Slow", 50, 245, 45, 50073, 0, 0), ("Plain Flange - Slower", 50, 245, 45, 77891, 0, 0),
                ("Plain Flange - Slowest", 50, 245, 45, 105710, 0, 0), ("Soft Flange", 50, 245, 45, 44510, 0, 0),
                ("Distorto - High", 100, 111, 89, 6676, 1, 445), ("Distorto - Medium", 70, 110, 88, 11127, 1, 88),
                ("Distorto - Low", 70, 111, 66, 13352, 1, 44)]
        ms = lambda b: b / RATE22K * 1000
        return [(n, {"flangePercent": pc, "feedback": False, "delay": ms(d), "width": ms(w), "period": ms(p), "delayUnits": 3,
                     "modulation": 1, "envelopeFollower": bool(env), "depth": ms(dep), "depthUnits": 3, "louderMeans": 1})
                for n, pc, d, w, p, env, dep in rows]
    if module in ("Low Pass IIR", "High Pass IIR"):
        return [("Medium", {"a": .5, "b": .5}), ("Low", {"a": .4, "b": .6}), ("Lower", {"a": .2, "b": .7})]
    return []


def check_preset(p):
    """The preset as this writes it, or ValueError. Only the module's own keys are kept."""
    if not isinstance(p, dict) or p.get("module") not in MODULES:
        raise ValueError("Unknown effect.")
    name = p.get("name")
    if not isinstance(name, str) or not name.strip() or len(name) > 200 or any(ord(c) < 32 for c in name):
        raise ValueError("The preset needs a name.")
    settings = p.get("settings")
    if not isinstance(settings, dict):
        raise ValueError("The preset has no settings.")
    out = {}
    for key, kind in MODULES[p["module"]][1].items():
        if key not in settings:
            raise ValueError(f"Missing setting: {key}")
        v = settings[key]
        if not isinstance(v, (bool, int, float)) or not math.isfinite(v):
            raise ValueError(f"Not a number: {key}")
        if kind == "ms" and v < 0:
            raise ValueError(f"Negative duration: {key}")
        out[key] = v
    return {"module": p["module"], "name": name.strip(), "settings": out}


def setup_element(module, name, settings):
    e = ET.Element("setup", {"name": name})
    for key in sorted(settings):
        kind, v = MODULES[module][1][key], settings[key]
        if kind == "ms":
            attr, text = "seconds", repr(v / 1000)
        elif kind == "real" or (kind == "int" and v != int(v)):
            attr, text = "real", repr(float(v))
        else:
            attr, text = "int", str(int(v))
        ET.SubElement(e, "value", {"key": key, attr: text})
    return e


class Store:
    def __init__(self, folder, check_running=True):
        self.folder, self.check_running = folder, check_running
        self.prefs = os.path.join(folder, "Preferences.settings")
        self.pending_file = os.path.join(folder, "effectlab-pending.json")
        self.lock = threading.RLock()
        self.error = None

    def holder(self):
        """What has the app or its plug-in loaded now (a process name), or None."""
        if not self.check_running:
            return None
        r = subprocess.run(["/usr/sbin/lsof", "-n", "-d", "txt", "-Fcn"], capture_output=True, text=True, errors="replace")
        if not r.stdout:
            raise OSError("Could not check whether SoundEffects is running.")
        who = None
        for line in r.stdout.splitlines():
            if line[:1] == "c":
                who = line[1:]
            elif line[:1] == "n" and any(f"/SoundEffects{x}/Contents/MacOS/" in line for x in (".app", ".component", ".vst3")):
                return who
        return None

    def pending(self):
        try:
            with open(self.pending_file, encoding="utf-8") as f:
                return json.load(f)
        except FileNotFoundError:
            return []

    def _write(self, path, data):
        tmp = path + ".effectlab-tmp"
        with open(tmp, "wb") as f:
            f.write(data); f.flush(); os.fsync(f.fileno())
        os.replace(tmp, path)

    def set_pending(self, items):
        if items:
            os.makedirs(self.folder, exist_ok=True)
            self._write(self.pending_file, json.dumps(items, ensure_ascii=False, indent=2).encode())
        elif os.path.exists(self.pending_file):
            os.remove(self.pending_file)

    def _root(self):
        if not os.path.exists(self.prefs):
            return ET.Element("PROPERTIES")
        root = ET.parse(self.prefs).getroot()      # a damaged file raises: never overwrite it
        if root.tag != "PROPERTIES":
            raise ValueError("Preferences.settings is not in the expected format.")
        return root

    def _find(self, root, module):
        want = "setups." + MODULES[module][0]
        value = next((v for v in root.findall("VALUE") if v.get("name") == want), None)
        return value, (value.find("setups") if value is not None else None)

    def names(self, module):
        _, setups = self._find(self._root(), module)
        return [n for n, _ in factory(module)] if setups is None else [s.get("name") for s in setups.findall("setup")]

    def add(self, preset, replace):
        with self.lock:
            p = check_preset(preset)
            same = lambda q: (q["module"], q["name"]) == (p["module"], p["name"])
            waiting = self.pending()
            if not replace and (p["name"] in self.names(p["module"]) or any(map(same, waiting))):
                return {"status": "exists"}
            p["replace"] = bool(replace)
            self.set_pending([q for q in waiting if not same(q)] + [p])
            who = self.flush()
            return {"status": "waiting", "holder": who} if who else {"status": "added"}

    def flush(self):
        """Write what is waiting. Returns who is holding the file, if it has to wait."""
        with self.lock:
            items = self.pending()
            if not items:
                return None
            who = self.holder()
            if who:
                return who
            root = self._root()
            for p in items:
                value, setups = self._find(root, p["module"])
                if value is None:
                    value = ET.SubElement(root, "VALUE", {"name": "setups." + MODULES[p["module"]][0]})
                if setups is None:
                    setups = ET.SubElement(value, "setups", {"module": p["module"]})
                    for name, s in factory(p["module"]):
                        setups.append(setup_element(p["module"], name, s))
                have = {s.get("name"): s for s in setups.findall("setup")}
                name = p["name"]
                if name in have and not p.get("replace"):      # saved in the app meanwhile: keep both
                    n = 2
                    while f"{name} {n}" in have: n += 1
                    name = f"{name} {n}"
                new = setup_element(p["module"], name, p["settings"])
                if name in have:
                    i = list(setups).index(have[name]); setups.remove(have[name]); setups.insert(i, new)
                else:
                    setups.append(new)
            ET.indent(root, "  ")
            os.makedirs(self.folder, exist_ok=True)
            if os.path.exists(self.prefs):
                shutil.copy2(self.prefs, self.prefs + ".effectlab-backup")
            self._write(self.prefs, b'<?xml version="1.0" encoding="UTF-8"?>\n\n' + ET.tostring(root, encoding="unicode").encode() + b"\n")
            self.set_pending([])
            for p in items:
                print(f"Added “{p['name']}” to {p['module']}.", flush=True)
            return None

    def watch(self):
        while True:
            time.sleep(1)
            try:
                self.flush(); self.error = None
            except Exception as e:
                if str(e) != self.error: print("Could not add the waiting presets:", e, flush=True)
                self.error = str(e)


class Handler(http.server.SimpleHTTPRequestHandler):
    store = None

    def log_message(self, *a): pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store"); super().end_headers()

    def local(self):
        """This page only: another site must not reach the app's preferences through us."""
        me = f"127.0.0.1:{self.server.server_address[1]}"
        origin = self.headers.get("Origin")
        return self.headers.get("Host") == me and origin in (None, f"http://{me}")

    def reply(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data))); self.end_headers(); self.wfile.write(data)

    def do_GET(self):
        if not self.local(): return self.reply(403, {"error": "Not allowed."})
        if self.path == "/api/status":
            try:
                return self.reply(200, {"app": "effect-lab", "waiting": [[p["module"], p["name"]] for p in self.store.pending()], "error": self.store.error})
            except Exception as e:
                return self.reply(500, {"error": str(e)})
        super().do_GET()

    def do_POST(self):
        if not self.local() or self.headers.get("Origin") is None or self.headers.get("Content-Type") != "application/json":
            return self.reply(403, {"error": "Not allowed."})
        if self.path != "/api/setups": return self.reply(404, {"error": "Unknown request."})
        try:
            n = int(self.headers.get("Content-Length", 0))
            if not 0 < n < 100_000: raise ValueError("Bad request.")
            body = json.loads(self.rfile.read(n))
            self.reply(200, self.store.add(body["preset"], body.get("replace") is True))
        except Exception as e:
            self.reply(400, {"error": str(e)})


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8767)
    ap.add_argument("--no-open", action="store_true", help="do not open the browser")
    ap.add_argument("--folder", help="another preferences folder (tests); does not look for a running app")
    a = ap.parse_args()
    url = f"http://127.0.0.1:{a.port}/index.html"
    Handler.store = Store(a.folder or os.path.expanduser("~/Library/Application Support/SoundEffects"), check_running=not a.folder)
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    try:
        server = http.server.ThreadingHTTPServer(("127.0.0.1", a.port), functools.partial(Handler, directory=HERE))
    except OSError:
        print(f"Port {a.port} is in use: the Effect Lab is probably already running.")
        if not a.no_open: webbrowser.open(url)
        return
    threading.Thread(target=Handler.store.watch, daemon=True).start()
    print(f"Effect Lab: {url}\nKeep this window open while you use it. Ctrl-C to stop.", flush=True)
    if not a.no_open: webbrowser.open(url)
    try: server.serve_forever()
    except KeyboardInterrupt: pass


if __name__ == "__main__":
    main()
