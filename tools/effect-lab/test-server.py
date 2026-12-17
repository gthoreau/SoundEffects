"""python3 tools/effect-lab/test-server.py — the installer, on throwaway folders."""
import importlib.util, json, os, sys, tempfile, unittest
import xml.etree.ElementTree as ET
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("lab", os.path.join(os.path.dirname(os.path.abspath(__file__)), "lab-server.py"))
lab = importlib.util.module_from_spec(spec); spec.loader.exec_module(lab)

IIR = {"module": "Low Pass IIR", "name": "Étouffé", "settings": {"a": 0.3, "b": 0.7}}
HOSE = {"module": "Sample Hose", "name": "Test & <co>", "settings": {k: (True if t == "bool" else 3 if k == "units" else 0.7) for k, t in lab.HOSE_KEYS.items()}}
PREFS = '''<?xml version="1.0" encoding="UTF-8"?>

<PROPERTIES>
  <VALUE name="autoApply" val="1"/>
  <VALUE name="setups.SampleHose">
    <setups module="Sample Hose"><setup name="Zobo"><value key="newLength" seconds="5"/></setup></setups>
  </VALUE>
</PROPERTIES>
'''

class T(unittest.TestCase):
    def setUp(self):
        self.d = tempfile.TemporaryDirectory(); self.s = lab.Store(self.d.name, check_running=False)
        with open(self.s.prefs, "w") as f: f.write(PREFS)
    def tearDown(self): self.d.cleanup()
    def read(self, suffix=""):
        with open(self.s.prefs + suffix, encoding="utf-8") as f: return f.read()

    def test_adds_beside_existing(self):
        self.assertEqual(self.s.add(HOSE, False), {"status": "added"})
        self.assertEqual(self.s.names("Sample Hose"), ["Zobo", "Test & <co>"])
        root = ET.fromstring(self.read().split("?>", 1)[1])
        self.assertEqual(root.find("VALUE[@name='autoApply']").get("val"), "1")
        v = {e.get("key"): e for e in root.findall(".//setup")[1]}
        self.assertEqual(v["period.initialValue"].get("seconds"), repr(0.7 / 1000))
        self.assertEqual(v["bite.on"].get("int"), "1"); self.assertEqual(v["units"].get("int"), "3")
        self.assertEqual(self.read(".effectlab-backup"), PREFS)

    def test_first_list_keeps_factory(self):
        self.s.add(IIR, False)
        self.assertEqual(self.s.names("Low Pass IIR"), ["Medium", "Low", "Lower", "Étouffé"])
        self.assertEqual(len(self.s.names("Flanger")), 9)

    def test_same_name_asks_then_replaces(self):
        self.s.add(IIR, False); before = self.read()
        self.assertEqual(self.s.add(IIR, False), {"status": "exists"}); self.assertEqual(self.read(), before)
        self.s.add({**IIR, "settings": {"a": 0.1, "b": 0.7}}, True)
        self.assertEqual(self.s.names("Low Pass IIR").count("Étouffé"), 1); self.assertIn('real="0.1"', self.read())

    def test_waits_while_open(self):
        self.s.holder = lambda: "SoundEffects"
        self.assertEqual(self.s.add(HOSE, False), {"status": "waiting", "holder": "SoundEffects"})
        self.assertEqual(self.read(), PREFS)
        # the app saved the same name meanwhile: both are kept
        with open(self.s.prefs, "w") as f: f.write(PREFS.replace("Zobo", "Test &amp; &lt;co&gt;"))
        later = lab.Store(self.d.name, check_running=False); later.flush()
        self.assertEqual(later.names("Sample Hose"), ["Test & <co>", "Test & <co> 2"]); self.assertEqual(later.pending(), [])

    def test_refuses_bad_input_and_damaged_file(self):
        for bad in ({}, {**IIR, "name": " "}, {**IIR, "settings": {"a": 1}}, {**IIR, "settings": {"a": float("nan"), "b": 0}}):
            with self.assertRaises(ValueError): self.s.add(bad, False)
        with open(self.s.prefs, "w") as f: f.write("<PROPERTIES><oops")
        with self.assertRaises(Exception): self.s.add(IIR, False)
        self.assertEqual(self.read(), "<PROPERTIES><oops")

    def test_no_file_yet(self):
        os.remove(self.s.prefs); self.s.add(HOSE, False); self.assertEqual(self.s.names("Sample Hose"), [HOSE["name"]])

unittest.main()
