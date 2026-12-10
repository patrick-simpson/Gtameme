# Every spoken line in the game, read from the game's own subtitle files (so the words on screen and the words spoken
# can never drift apart): src/audio/subtitleText.json (DJs, adverts, police, barks, Claude FM) and
# src/audio/fmReactLines.json (Claude FM's reactive lines). SAY holds spoken respellings, where the model mispronounces
# the written form (checked by transcribing back with Whisper, tools/voices/measure.py).
# Used by tools/voices/gen.py (makes the clips) and tools/voices/measure.py (loudness + intelligibility).
import json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SUB = json.load(open(os.path.join(ROOT, 'src/audio/subtitleText.json'), encoding='utf-8'))
REACT = json.load(open(os.path.join(ROOT, 'src/audio/fmReactLines.json'), encoding='utf-8'))

PACKS = ['dj-wdoof', 'dj-lowtide', 'dj-ledger', 'dj-cannery', 'dj-fishbone', 'dj-wtpd', 'dj-carols', 'ads', 'police',
         'barks', 'dj-claudefm', 'dj-claudefm-react']

# Spoken respellings: (pack, id) -> text to speak. Filled in from the Whisper checks.
SAY = {}
# Whole-word respellings used everywhere (written form -> spoken form).
# 'Ow' alone is read as 'owe' by the phonemiser (espeak: oU); 'Ouw' gives the cry (aU).
WORDS = {'Ow': 'Ouw', 'Doofuses': 'Doofusses', 'A M': 'AM'}  # 'Doofuses' came out 'dew-fuses'; spelled 'A M' read the A as 'uh'
# Hyphenated numbers ('eighty-eight') are run together with no break (Whisper heard 'A-8'): spoken with a space.
NUM = r'(?i)\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(?=[a-z])'

KIND = {'i': 'id', 'l': 'link', 't': 'tip', 'm': 'mega', 's': 'search', 'c': 'chat'}


def clips(pack):
    """[(id, kind, gender, text)] in sprite order, as the game indexes them."""
    out = []
    if pack == 'barks':
        for cat, lines in SUB['barks'].items():
            for i, t in enumerate(lines):
                out.append((f'{cat}{i}m', cat, 'm', t)); out.append((f'{cat}{i}f', cat, 'f', t))
    elif pack == 'dj-claudefm-react':
        for kind, lines in REACT.items():
            for i, t in enumerate(lines): out.append((f'{kind}#{i}', kind, '', t))
    elif pack == 'ads':
        for k, t in SUB['ads'].items(): out.append((k, 'ad', '', t))
    else:
        for k, t in SUB[pack].items(): out.append((k, KIND[k[0]], '', t))
    return out


def spoken(pack, cid, text):
    t = SAY.get((pack, cid), text)
    for a, b in WORDS.items(): t = re.sub(r'\b' + re.escape(a) + r'\b', b, t)
    t = re.sub(NUM, r'\1 ', t)
    return t
