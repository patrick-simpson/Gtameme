# Step 1 of 2: speak every line with Kokoro-82M (offline; nothing at runtime). Writes the raw 24 kHz takes to
# scratch/voices-raw/<pack>/<id>.wav, skipping any whose voice, speed and words are unchanged (manifest.json).
# Step 2 is tools/voices/build.py (dressing, levelling, sprite files). Run from anywhere:
#   C:\Users\User\kokoro\venv\Scripts\python.exe -I tools/voices/gen.py [packs...]
# Needs kokoro-onnx 0.4.7 and the v1.0 model files in C:\Users\User\kokoro\models (see tools/licenses/voices.md).
import os, sys, json, wave
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lines as L, cast as C
from kokoro_onnx import Kokoro

MODELS = r'C:\Users\User\kokoro\models'
RAW = os.path.join(L.ROOT, 'scratch', 'voices-raw')
k = Kokoro(os.path.join(MODELS, 'kokoro-v1.0.onnx'), os.path.join(MODELS, 'voices-v1.0.bin'))
packs_bin = np.load(os.path.join(MODELS, 'voices-v1.0.bin'))

def style(v):
    if isinstance(v, str): return v
    return sum(packs_bin[n] * w for n, w in v.items()).astype(np.float32) / sum(v.values())

def safe(cid): return cid.replace('#', '_')

man_path = os.path.join(RAW, 'manifest.json')
man = json.load(open(man_path)) if os.path.exists(man_path) else {}
done = 0
for pack in (sys.argv[1:] or L.PACKS):
    os.makedirs(os.path.join(RAW, pack), exist_ok=True)
    for i, (cid, kind, g, text) in enumerate(L.clips(pack)):
        spec = C.voice(pack, cid, kind, g, i)
        say = L.spoken(pack, cid, text)
        key = json.dumps([spec['v'], spec.get('speed', 1.0), say], sort_keys=True)
        out = os.path.join(RAW, pack, safe(cid) + '.wav')
        if man.get(pack + '/' + cid) == key and os.path.exists(out): continue
        a, sr = k.create(say, voice=style(spec['v']), speed=spec.get('speed', 1.0), lang='en-us')
        with wave.open(out, 'wb') as w:
            w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr)
            w.writeframes((np.clip(a, -1, 1) * 32767).astype(np.int16).tobytes())
        man[pack + '/' + cid] = key; done += 1
        print(pack, cid, round(len(a) / sr, 2), flush=True)
    json.dump(man, open(man_path, 'w'), indent=0)
print('synthesised', done)
