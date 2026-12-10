# Loudness and intelligibility of every spoken line, by analysis only (never played aloud).
# For each clip of each sprite pack: integrated loudness (ITU-R BS.1770 / EBU R128, LUFS), true peak (dBTP, 4x
# oversampled), bandwidth (frequency under which 99% of the energy lies), and the word error rate of a Whisper
# transcription (faster-whisper large-v3-turbo, no prompt) against the line's script (tools/voices/lines.py).
# Run with the faster-whisper venv (any Python with faster-whisper + scipy + numpy):
#   C:\Users\User\fc-work\whisper-venv\Scripts\python.exe -I tools/voices/measure.py [--dir public/audio/voice] [--ext webm] [--out scratch/voices-measure.json] [packs...]
import os, sys, json, re, subprocess, argparse, site, pathlib
for sp in site.getsitepackages():
    for sub in ('nvidia/cublas/bin', 'nvidia/cudnn/bin', 'nvidia/cuda_runtime/bin'):
        p = pathlib.Path(sp) / sub
        if p.is_dir(): os.add_dll_directory(str(p)); os.environ['PATH'] = str(p) + os.pathsep + os.environ['PATH']
import numpy as np
from scipy import signal
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import lines as L

ap = argparse.ArgumentParser()
ap.add_argument('--dir', default=os.path.join(L.ROOT, 'public/audio/voice'))
ap.add_argument('--ext', default='webm')
ap.add_argument('--out', default=os.path.join(L.ROOT, 'scratch/voices-measure.json'))
ap.add_argument('--model', default='large-v3-turbo')
ap.add_argument('--nowhisper', action='store_true')
ap.add_argument('--rescore', help='recompute WER of an earlier --out file (no audio, no Whisper)')
ap.add_argument('packs', nargs='*')
a = ap.parse_args()

def decode(path, sr):
    r = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True, check=True)
    return np.frombuffer(r.stdout, dtype=np.float32).copy()

from loud import lufs as _lufs, true_peak as tpk
def lufs(x, sr=48000): return _lufs(x, sr)
def bw(x, sr=48000):
    f, p = signal.welch(x, sr, nperseg=2048); c = np.cumsum(p) / p.sum()
    return float(f[np.searchsorted(c, 0.99)])

ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split()
TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split()
def words(n):
    n = int(n)
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + ('' if n % 10 == 0 else ' ' + ONES[n % 10])
    if n < 1000: return ONES[n // 100] + ' hundred' + ('' if n % 100 == 0 else ' ' + words(n % 100))
    if n < 1000000: return words(n // 1000) + ' thousand' + ('' if n % 1000 == 0 else ' ' + words(n % 1000))
    return str(n)
def said(n):
    # How a DJ reads a station number: 610 'six ten', 1040 'ten forty', 122 'one twenty-two' (round hundreds stay as they are).
    n = int(n)
    if 100 < n < 10000 and n % 100: return words(n // 100) + ' ' + words(n % 100)
    return words(n)
CONTR = [(r"\bcan't\b", 'can not'), (r"\bwon't\b", 'will not'), (r"\blet's\b", 'let us'), (r"n't\b", ' not'), (r"'re\b", ' are'),
         (r"'m\b", ' am'), (r"'ll\b", ' will'), (r"'ve\b", ' have'), (r"'d\b", ' would'),
         (r"\b(it|that|what|there|here|who|he|she)'s\b", r'\1 is'), (r'\bgonna\b', 'going to'), (r'\bwanna\b', 'want to')]
def norm(t):
    t = t.lower().replace('&', ' and ').replace('%', ' percent')
    t = re.sub(r'(\d+)\.(\d+)', lambda m: said(m.group(1)) + ' point ' + ' '.join(ONES[int(d)] for d in m.group(2)), t)
    t = re.sub(r'(\d+)(st|nd|rd|th)\b', lambda m: words(m.group(1)), t)
    t = re.sub(r'\d+', lambda m: said(m.group(0)), t)
    t = t.replace('\u2019', "'")
    for p_, q_ in CONTR: t = re.sub(p_, q_, t)
    t = t.replace("'", '')
    t = re.sub(r'[^a-z ]+', ' ', t)
    w = t.split()
    out, run = [], False  # join runs of spelled letters (W J N G L -> wjngl, F M -> fm), never onto a whole word
    letter = lambda x: len(x) == 1 and x not in ('a', 'i')
    for x in w:
        if out and run and letter(x): out[-1] += x
        else: out.append(x); run = letter(x)
    return [{'ok': 'okay', 'whoo': 'woo', 'mr': 'mister', 'vs': 'versus', 'st': 'street'}.get(x, x) for x in out]
def wer(ref, hyp):
    r, h = norm(ref), norm(hyp)
    # A compound split one way and not the other ('seatbelt' / 'seat belt') is not a misheard word.
    def merge(a, b):
        out, i = [], 0
        while i < len(a):
            if i + 1 < len(a) and a[i] + a[i + 1] in b: out.append(a[i] + a[i + 1]); i += 2
            else: out.append(a[i]); i += 1
        return out
    r, h = merge(r, set(h)), merge(h, set(r))
    d = list(range(len(h) + 1))
    for i in range(1, len(r) + 1):
        prev, d[0] = d[0], i
        for j in range(1, len(h) + 1):
            cur = min(d[j] + 1, d[j - 1] + 1, prev + (r[i - 1] != h[j - 1])); prev, d[j] = d[j], cur
    return d[len(h)] / max(1, len(r))

if a.rescore:
    d = json.load(open(a.rescore, encoding='utf-8'))
    for p, v in d.items():
        for r in v['clips']: r['wer'] = round(wer(r['ref'], r['hyp']), 3)
        print(p, 'WER %.3f max %.2f' % (np.mean([r['wer'] for r in v['clips']]), max(r['wer'] for r in v['clips'])))
    json.dump(d, open(a.rescore, 'w', encoding='utf-8'), indent=1); raise SystemExit
model = None
if not a.nowhisper:
    from faster_whisper import WhisperModel
    model = WhisperModel(a.model, device='cuda', compute_type='float16', local_files_only=True)

res = {}
for pack in (a.packs or L.PACKS):
    ix = json.load(open(os.path.join(a.dir, pack + '.json')))['clips']
    path = os.path.join(a.dir, pack + '.' + a.ext)
    x48 = decode(path, 48000); x16 = decode(path, 16000)
    script = {c[0]: c[3] for c in L.clips(pack)}
    rows = []
    for c in ix:
        cid, t, d = c[0], c[1], c[2]
        s = x48[int(t * 48000): int((t + d) * 48000)]; s16 = x16[int(t * 16000): int((t + d) * 16000)]
        row = {'id': cid, 'd': d, 'lufs': round(lufs(s), 2), 'tp': round(tpk(s), 2), 'bw': round(bw(s)), 'ref': script.get(cid, '')}
        if model:
            segs, _ = model.transcribe(np.pad(s16, (8000, 8000)), language='en', beam_size=5, condition_on_previous_text=False, vad_filter=False)
            row['hyp'] = ' '.join(x.text.strip() for x in segs); row['wer'] = round(wer(row['ref'], row['hyp']), 3)
        rows.append(row)
    res[pack] = {'bytes': os.path.getsize(path), 'mp3': os.path.getsize(os.path.join(a.dir, pack + '.mp3')), 'clips': rows}
    m = lambda k: round(float(np.mean([r[k] for r in rows])), 2)
    print(pack, len(rows), 'LUFS', m('lufs'), 'min/max', min(r['lufs'] for r in rows), max(r['lufs'] for r in rows), 'TP', max(r['tp'] for r in rows),
          'BW', m('bw'), ('WER %.3f max %.2f' % (np.mean([r['wer'] for r in rows]), max(r['wer'] for r in rows))) if model else '', flush=True)
os.makedirs(os.path.dirname(a.out), exist_ok=True)
json.dump(res, open(a.out, 'w', encoding='utf-8'), indent=1)
