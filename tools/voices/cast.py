# Who speaks each line: Kokoro-82M v1.0 American English voice packs (af_* female, am_* male), licences in
# tools/licenses/voices.md. A voice is a pack name or a blend {pack: weight} (the style vectors are mixed, which makes
# a new, consistent voice from two graded ones). speed < 1 is slower, more articulate; pitch is a factor applied after
# synthesis (rubberband, formants kept), 1 = none. chain names an ffmpeg dressing in CHAINS.
# Grades (VOICES.md on huggingface.co/hexgrad/Kokoro-82M, read 2026-12-10): af_heart A, af_bella A-, af_nicole B-,
# af_aoede/af_kore/af_sarah C+, af_alloy/af_nova C, af_sky C-; am_fenrir/am_michael/am_puck C+, am_echo/am_eric/
# am_liam/am_onyx D. The D voices only ever appear blended with a C+ one.

V = dict  # one voice: V(v=..., speed=..., pitch=...)

# One character, one voice: these are reused wherever that character speaks.
FENRIR_ONYX = {'am_fenrir': 0.6, 'am_onyx': 0.4}
PUCK_ERIC = {'am_puck': 0.6, 'am_eric': 0.4}
LIAM_FENRIR = {'am_fenrir': 0.55, 'am_liam': 0.45}
ECHO_PUCK = {'am_puck': 0.55, 'am_echo': 0.45}
FENRIR_PUCK = {'am_fenrir': 0.5, 'am_puck': 0.5}

DJ = {
    'dj-wdoof':    V(v='am_puck', speed=0.97, pitch=1.0, chain='dj'),            # the loud morning-zoo host
    'dj-lowtide':  V(v='af_nicole', speed=1.0, pitch=1.0, chain='dj'),           # unhurried by nature: no slowing needed
    'dj-ledger':   V(v='af_sarah', speed=0.92, pitch=1.0, chain='dj'),           # the dry accountant
    'dj-cannery':  V(v='am_fenrir', speed=0.93, pitch=1.0, chain='dj'),          # the night-shift funk host
    'dj-fishbone': V(v='af_kore', speed=0.93, pitch=1.0, chain='dj_wobble'),     # the odd one, a faint wobble
    'dj-wtpd':     V(v=FENRIR_ONYX, speed=0.92, pitch=0.98, chain='am'),         # small-town AM talk
    'dj-carols':   V(v='af_heart', speed=0.92, pitch=1.0, chain='dj'),           # the carols station's warm host
    'dj-claudefm': V(v='am_michael', speed=0.93, pitch=1.0, chain='host'),       # Claude FM (unchanged voice)
    'dj-claudefm-react': V(v='am_michael', speed=0.93, pitch=1.0, chain='host'),
}

# Sixteen announcers: none of them is a DJ of a station the advert might play on... except by design never michael.
ADS = {
    'speedscan':  V(v='af_bella', speed=0.95), 'pardons': V(v=FENRIR_PUCK, speed=0.95),
    'dithers':    V(v='af_aoede', speed=0.93), 'derby': V(v=PUCK_ERIC, speed=1.0),
    'freshcoat':  V(v=LIAM_FENRIR, speed=0.95), 'gus': V(v='af_nova', speed=0.97),
    'patrol':     V(v=FENRIR_ONYX, speed=0.92), 'dock7': V(v=ECHO_PUCK, speed=0.93),
    'laundromat': V(v='af_alloy', speed=0.95), 'tepid': V(v='af_heart', speed=0.93),
    'lighthouse': V(v='am_fenrir', speed=0.93), 'duck': V(v='af_sky', speed=0.95),
    'boatyard':   V(v={'am_puck': 0.5, 'am_onyx': 0.5}, speed=0.93), 'bakery': V(v='af_bella', speed=0.93),
    'towing':     V(v=PUCK_ERIC, speed=0.97), 'notary': V(v='af_sarah', speed=0.93),
}

# The Harbor Patrol: four officers on megaphones (mega, search) and two voices on the radio (chat).
OFFICERS = [V(v=FENRIR_ONYX, speed=0.93), V(v=PUCK_ERIC, speed=0.93), V(v='af_aoede', speed=0.93), V(v=LIAM_FENRIR, speed=0.93)]
DISPATCH = [V(v='af_nova', speed=0.95), V(v=ECHO_PUCK, speed=0.95)]

# Townsfolk: six men and seven women; each bark line is said once by a man (id ..m) and once by a woman (..f).
MEN = [V(v='am_fenrir'), V(v='am_puck'), V(v=FENRIR_ONYX), V(v=LIAM_FENRIR), V(v=PUCK_ERIC), V(v=ECHO_PUCK)]
WOMEN = [V(v='af_bella'), V(v='af_aoede'), V(v='af_kore'), V(v='af_sarah'), V(v='af_nova'), V(v='af_alloy'), V(v='af_heart')]
BARK_SPEED = {'bump': 0.97, 'hit': 1.0, 'near': 1.0, 'flee': 1.05, 'cheer': 1.0}
BARK_PITCH = [1.0, 1.03, 0.97, 1.02, 0.98, 1.0, 1.01]


def voice(pack, cid, kind, g, i):
    """The voice spec for clip number i of a pack."""
    if pack in DJ: return DJ[pack]
    if pack == 'ads': return dict(ADS[cid], chain='ad', pitch=1.0)
    if pack == 'police':
        n = int(cid[1:]) - 1
        if kind == 'chat': return dict(DISPATCH[n % 2], chain='radio', pitch=1.0)
        return dict(OFFICERS[n % 4], chain='mega', pitch=1.0)
    if pack == 'barks':
        line = int(''.join(ch for ch in cid if ch.isdigit()))
        off = {'bump': 0, 'hit': 2, 'near': 4, 'flee': 1, 'cheer': 3}[kind]
        pool = MEN if g == 'm' else WOMEN
        k = (line + off) % len(pool)
        return dict(pool[k], speed=BARK_SPEED[kind], pitch=BARK_PITCH[k % len(BARK_PITCH)], chain='bark')
    raise KeyError(pack)


# ffmpeg dressings (applied to Kokoro's 24 kHz output before levelling). All high-pass at 80 Hz (rumble the small
# speakers cannot play anyway) and carry a gentle presence lift around 3 kHz, where consonants live.
_CLEAN = 'highpass=f=80,equalizer=f=180:t=q:w=1:g=1.5,equalizer=f=3000:t=q:w=1.2:g=2.5,equalizer=f=6500:t=q:w=2:g=-1.5,lowpass=f=10500'
_COMP = 'acompressor=threshold=-22dB:ratio=2.5:attack=6:release=120:makeup=2'
CHAINS = {
    'host': _CLEAN + ',' + _COMP,
    'dj': _CLEAN + ',' + _COMP,
    'ad': _CLEAN + ',' + _COMP,
    'bark': _CLEAN + ',' + _COMP,
    'dj_soft': 'highpass=f=80,equalizer=f=200:t=q:w=1:g=2,equalizer=f=3000:t=q:w=1.2:g=2,lowpass=f=9500,' + _COMP,
    'dj_wobble': _CLEAN + ',tremolo=f=4.5:d=0.12,' + _COMP,
    # Small-town AM: narrower than FM but kept wide enough for the consonants (the old 320-3300 Hz band cost words).
    'am': 'highpass=f=180,lowpass=f=5200,equalizer=f=2500:t=q:w=1:g=3,' + _COMP,
    # A megaphone: horn band, a little drive (not the old hard clip), one short slap off the street.
    'mega': 'highpass=f=300,lowpass=f=5500,equalizer=f=1800:t=q:w=1:g=4,equalizer=f=3200:t=q:w=1:g=2,'
            'acompressor=threshold=-26dB:ratio=4:attack=3:release=80:makeup=4,aecho=0.9:0.9:70:0.18',
    # A police radio: phone band, compressed; the squelch bursts are added by build.py.
    'radio': 'highpass=f=280,lowpass=f=4200,equalizer=f=2200:t=q:w=1:g=3,acompressor=threshold=-26dB:ratio=4:attack=3:release=80:makeup=4',
}
