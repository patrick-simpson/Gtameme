# Claude FM's reactive host lines (src/audio/fmReactLines.json) -> public/audio/voice/dj-claudefm-react.{webm,mp3,json}.
# Since Dec 10 every voice pack is made by tools/voices/ (gen.py speaks with Kokoro, build.py dresses, levels to -16 LUFS
# and packs); this is kept so the old command still works. Run from the repo root:
#   C:\Users\User\kokoro\venv\Scripts\python.exe -I tools/radio/gen-react.py
import os, subprocess, sys
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
subprocess.run([sys.executable, '-I', os.path.join(ROOT, 'tools/voices/gen.py'), 'dj-claudefm-react'], check=True)
subprocess.run([r'C:\Users\User\fc-work\whisper-venv\Scripts\python.exe', '-I', os.path.join(ROOT, 'tools/voices/build.py'), 'dj-claudefm-react'], check=True)
