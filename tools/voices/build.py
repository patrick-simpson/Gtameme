# Step 2 of 2: dress, trim and level each Kokoro take from tools/voices/gen.py, then pack them into the game's sprite
# files public/audio/voice/<pack>.{webm,mp3,json} (Opus 40 kbps mono in WebM, MP3 64 kbps mono fallback; index
# [id, start s, length s, kind, (gender)]). Every clip is levelled to -16 LUFS integrated, true peak under -1.5 dBTP (as measured in the encoded file).
# Run with any Python that has numpy + scipy (the faster-whisper venv does):
#   C:\Users\User\fc-work\whisper-venv\Scripts\python.exe -I tools/voices/build.py [packs...]
import os, sys, json, subprocess, wave
import numpy as np
from scipy import signal
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lines as L, cast as C, loud

SR = 24000; TARGET = -15.6; CEIL = -3.3; GAP = 0.12  # aimed a little hot: the Opus round trip reads about 0.4 LU quieter and up to 1.6 dB peakier
RAW = os.path.join(L.ROOT, 'scratch', 'voices-raw'); OUT = os.path.join(L.ROOT, 'public', 'audio', 'voice')

def dress(path, chain, pitch):
    af = ('rubberband=pitch=%.4f:formant=preserved,' % pitch if abs(pitch - 1) > 1e-3 else '') + chain
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-af', af, '-ar', str(SR), '-ac', '1', '-f', 'f32le', '-'], capture_output=True)
    if r.returncode: raise SystemExit(r.stderr.decode())
    return np.frombuffer(r.stdout, dtype=np.float32).copy()

def squelch(x, rng):
    """A police radio's key-up and key-down: short band-passed hiss either side of the words."""
    b, a = signal.butter(2, [1200 / (SR / 2), 4000 / (SR / 2)], 'band')
    rms = np.sqrt(np.mean(x ** 2)) + 1e-9
    def burst(s): n = int(s * SR); z = signal.lfilter(b, a, rng.standard_normal(n)).astype(np.float32); return z / (np.sqrt(np.mean(z ** 2)) + 1e-9) * rms * 0.35 * np.hanning(n)
    return np.concatenate([burst(0.07), np.zeros(int(0.03 * SR), np.float32), x, burst(0.1)])

def trim(x):
    env = np.convolve(np.abs(x), np.ones(240) / 240, 'same')
    idx = np.where(env > 0.03 * env.max())[0]
    x = x[max(0, idx[0] - int(0.05 * SR)): idx[-1] + int(0.1 * SR)].copy()
    f = int(0.008 * SR); x[:f] *= np.linspace(0, 1, f); x[-f:] *= np.linspace(1, 0, f)
    return x

def build(pack):
    rng = np.random.default_rng(7)
    gap = np.zeros(int(GAP * SR), np.float32); parts, index, pos = [], [], 0.0
    for i, (cid, kind, g, text) in enumerate(L.clips(pack)):
        spec = C.voice(pack, cid, kind, g, i)
        x = trim(dress(os.path.join(RAW, pack, cid.replace('#', '_') + '.wav'), C.CHAINS[spec['chain']], spec.get('pitch', 1.0)))
        if spec['chain'] == 'radio': x = squelch(x, rng)
        x = loud.level(x, SR, TARGET, CEIL)
        d = len(x) / SR
        index.append([cid, round(pos, 3), round(d, 3), kind] + ([g] if g else []))
        parts += [x, gap]; pos += d + GAP
    pcm = np.concatenate(parts)
    tmp = os.path.join(RAW, pack + '.wav')
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((np.clip(pcm, -1, 1) * 32767).astype(np.int16).tobytes())
    base = os.path.join(OUT, pack)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libopus', '-b:a', '40k', '-vbr', 'on', '-application', 'audio', '-ac', '1', base + '.webm'], check=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libmp3lame', '-b:a', '64k', '-ar', str(SR), '-ac', '1', base + '.mp3'], check=True)
    json.dump({'clips': index}, open(base + '.json', 'w'), separators=(',', ':'))
    print(pack, len(index), 'clips', round(pos, 1), 's', round(os.path.getsize(base + '.webm') / 1e6, 3), 'MB webm', flush=True)

for p in (sys.argv[1:] or L.PACKS): build(p)
