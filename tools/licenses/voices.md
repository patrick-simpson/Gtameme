# Voices (Kokoro text-to-speech, American English)

Every spoken line in the game (radio DJs and adverts, Claude FM's host, police megaphones and radio chatter, townsfolk
barks) was written for Port Calamity and synthesised offline with **Kokoro-82M v1.0** (hexgrad), through `kokoro-onnx`
0.4.7 (MIT) in `C:\Users\User\kokoro` (outside the repo; models `kokoro-v1.0.onnx` and `voices-v1.0.bin` from
github.com/thewh1teagle/kokoro-onnx, release `model-files-v1.0`). Nothing is synthesised at runtime and nothing is fetched
from a network service: the output is baked into `public/audio/voice/` (Opus/WebM 40 kbps mono, MP3 64 kbps mono
fallback, every line levelled to -16 LUFS) by the scripts in `tools/voices/`.

Since Dec 10 2026 (owner: "louder and clearer and more articulate ... an American accent") every line is American
Kokoro; the Piper voices used before (British VCTK and Alba, American LJ Speech) are retired, see the end of this file.

Rule: only voices whose model card names a licence that allows use in a public game, AND whose training data is
equally clear. Read again on 2026-12-10 (huggingface.co/hexgrad/Kokoro-82M, README.md and VOICES.md).

## The model and its licence

| Part | Licence | Notes |
| --- | --- | --- |
| Kokoro-82M weights | **Apache-2.0** (model card front matter `license: apache-2.0`; "With Apache-licensed weights, Kokoro can be deployed anywhere from production environments to personal projects.") | Architecture StyleTTS 2 (MIT), ISTFTNet |
| The American voice packs used (below) | Part of the same Apache-2.0 release; the card names no separate voice licence, and VOICES.md attaches a CC BY link to none of the `af_*` / `am_*` voices (only to Japanese and French ones) | The card: "Kokoro was trained exclusively on **permissive/non-copyrighted audio data** and IPA phoneme labels": public domain audio, audio licensed under Apache, MIT etc., and synthetic audio from closed TTS models of large providers ("No synthetic audio from open TTS models or custom voice clones"). The only CC BY audio it lists is Koniwa (Japanese, CC BY 3.0) and SIWIS (French, CC BY 4.0), neither in an American voice. |
| espeak-ng (phonemiser, GPL-3.0) | Used only at build time to turn text into phonemes; not shipped or linked into the game; the spoken audio is not a derivative of it | |

Allowed in a public game. Apache-2.0 asks no attribution for output audio, but the credit is shown anyway: `VOICE_CREDIT`
in `src/audio/voices.ts`, printed in the pause menu's Settings tab. The voices are synthetic: no recording of any real
speaker is reproduced, and no line mentions a real person, place or brand.

## Voice packs used (grades from VOICES.md, read 2026-12-10)

| Pack | Grade (target quality, training) | Licence | Speaks |
| --- | --- | --- | --- |
| `af_heart` | A | Apache-2.0 (Kokoro release, see above) | WJNGL's carols host; the Tepid Falls advert; a townswoman |
| `af_bella` | A- (target A, tens of hours) | Apache-2.0 | SpeedScan and bakery adverts; a townswoman |
| `af_nicole` | B- (target B, tens of hours) | Apache-2.0 | Low Tide FM's host |
| `af_aoede` | C+ (target B, hours) | Apache-2.0 | Officer 3 (megaphone); Dithers College advert; a townswoman |
| `af_kore` | C+ (target B, hours) | Apache-2.0 | Radio Fishbone's host; a townswoman |
| `af_sarah` | C+ (target B, hours) | Apache-2.0 | Ledger 1040's host; notary advert; a townswoman |
| `af_nova` | C (target B, minutes) | Apache-2.0 | Dispatcher 1; Gus's Arcade advert; a townswoman |
| `af_alloy` | C (target B, minutes) | Apache-2.0 | Laundromat advert; a townswoman |
| `af_sky` | C- (target B, minutes) | Apache-2.0 | The rubber duck advert |
| `am_michael` | C+ (target B, hours) | Apache-2.0 | Claude FM's host (all 64 lines; only he uses this voice) |
| `am_puck` | C+ (target B, hours) | Apache-2.0 | WDOOF's host; a townsman; in blends |
| `am_fenrir` | C+ (target B, hours) | Apache-2.0 | The Cannery's host; lighthouse advert; a townsman; in blends |
| `am_onyx`, `am_eric`, `am_liam`, `am_echo` | D (target C, minutes) | Apache-2.0 | Never alone: only blended (40-50%) into a C+ voice to make more distinct men |

Blends (style vectors mixed, one fixed mix per character): fenrir 60 / onyx 40 (WTPD's host, Officer 1, Harbor Patrol
advert, a townsman); puck 60 / eric 40 (Officer 2, derby and towing adverts, a townsman); fenrir 55 / liam 45 (Officer 4,
Fresh Coat advert, a townsman); puck 55 / echo 45 (Dispatcher 2, Dock Seven advert, a townsman); fenrir 50 / puck 50
(Pardon's advert); puck 50 / onyx 50 (boatyard advert).

Considered and not used: `am_adam` (F+), `am_santa` (D-), `af_jessica` and `af_river` (D): lowest grades; British,
other-language packs: not American.

## Settings per character (tools/voices/cast.py)

Speed (1 = Kokoro's natural pace; under 1 slower and more articulate): DJs 0.92-0.97 (Low Tide's Nicole 1.0: her
natural pace is already slow), Claude FM 0.93, adverts 0.92-1.0, police 0.93-0.95, barks 0.97-1.05 (fleeing fastest).
Townsfolk: six men and seven women; every bark line is said by one man and one woman, the voice picked by line and
category, with a small fixed pitch factor (0.97-1.03, rubberband with formants kept) for more variety.

Dressing (ffmpeg, before levelling): every voice 80 Hz high-pass, small body lift at 180 Hz, +2.5 dB presence at 3 kHz,
-1.5 dB at 6.5 kHz, low-pass 10.5 kHz, gentle 2.5:1 compressor. Fishbone adds a faint 4.5 Hz tremolo; WTPD an AM band
180-5200 Hz (was 320-3300, which cost words); megaphones a 300-5500 Hz horn band with drive and one short slap echo (was
500-3200 Hz, hard-clipped, two echoes); the dispatcher a 280-4200 Hz radio band with squelch bursts either side. Then each
clip is trimmed to 50 ms before / 100 ms after the words, levelled to -16 LUFS integrated (BS.1770) and peak-limited so
the true peak of the encoded file stays under -1.5 dBTP (measured -2.0 or lower).

Respellings (tools/voices/lines.py; found by transcribing every line back with Whisper): "Ow" -> "Ouw" (the phonemiser
read it as "owe"), "Doofuses" -> "Doofusses" (came out "dew-fuses"), spelled "A M" -> "AM" (the A came out "uh"),
hyphenated numbers spoken with a space ("eighty-eight" ran together, heard as "A-8"). One line's words changed for
clarity on screen and aloud: Claude FM tip t11 "Hold N" -> "Hold the N key".

## Regenerating (from the repo root)

```
C:\Users\User\kokoro\venv\Scripts\python.exe -I tools/voices/gen.py [packs]        speak (only changed lines; scratch/voices-raw/)
C:\Users\User\fc-work\whisper-venv\Scripts\python.exe -I tools/voices/build.py [packs]   dress, level, pack into public/audio/voice/
C:\Users\User\fc-work\whisper-venv\Scripts\python.exe -I tools/voices/measure.py [packs] loudness, true peak, bandwidth, Whisper WER
```

The words come from the game's own subtitle files (`src/audio/subtitleText.json`, `src/audio/fmReactLines.json`), so an
edited line is re-spoken by running gen.py and build.py. measure.py never plays anything aloud: it transcribes each clip
with faster-whisper large-v3-turbo and scores it against the script. Model files are not committed; only the clips are.

## Retired: Piper (Nov 23 - Dec 10 2026)

The first voices were Piper (piper-tts 1.8, MIT): `en_GB-vctk-medium` (VCTK 0.92, University of Edinburgh, CC BY 4.0,
fine-tuned from Hi-Fi TTS, CC BY 4.0), `en_GB-alba-medium` (Alba, University of Edinburgh, CC BY 4.0) and
`en_US-ljspeech-high` (LJ Speech, public domain). They were British for most characters and, at 24 kbps with narrow
megaphone and AM bands, measured a word error rate of 10% on average (barks 18%, WTPD 25%) against 1.1% for the Kokoro
set that replaced them. No Piper audio ships any more. Piper voices that were never used, and why: `en_US-libritts_r-medium`
(fine-tuned from `lessac`, whose Blizzard 2013 terms are restrictive), `en_US-lessac-*` (same), `en_US-hfc_*`
(CC BY-NC-SA: non-commercial), `en_US-amy`, `en_US-ryan` and others (dataset terms not stated).
