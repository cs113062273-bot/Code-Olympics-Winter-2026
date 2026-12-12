"""Narration synthesis with Kokoro (open source, runs locally) and an optional speech-recognition check.

  python tts.py synth  <jobs.json>             # jobs: [{"wav": "...", "text": "..."}]
  python tts.py check  <jobs.json>             # transcribes each wav with Whisper and prints what it heard
Environment: KOKORO_DIR (folder with kokoro-v1.0.onnx + voices-v1.0.bin), VOICE (default af_heart), SPEED (default 1.0)
"""
import json, os, sys
import soundfile as sf

D = os.environ.get('KOKORO_DIR', '.')
VOICE = os.environ.get('VOICE', 'af_heart')
SPEED = float(os.environ.get('SPEED', '1.0'))


def synth(jobs):
    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(D, 'kokoro-v1.0.onnx'), os.path.join(D, 'voices-v1.0.bin'))
    for j in jobs:
        samples, sr = k.create(j['text'], voice=j.get('voice', VOICE), speed=j.get('speed', SPEED), lang='en-us')
        sf.write(j['wav'], samples, sr)
        print('wrote', j['wav'], round(len(samples) / sr, 2), 's', flush=True)


def check(jobs):
    from faster_whisper import WhisperModel
    m = WhisperModel('base.en', device='cpu', compute_type='int8')
    for j in jobs:
        audio, sr = sf.read(j['wav'], dtype='float32')
        if audio.ndim > 1: audio = audio.mean(axis=1)
        import numpy as np
        audio = np.interp(np.linspace(0, len(audio) - 1, int(len(audio) * 16000 / sr)), np.arange(len(audio)), audio).astype('float32')  # to 16 kHz for Whisper
        segs, _ = m.transcribe(audio, language='en', beam_size=5)
        heard = ' '.join(s.text.strip() for s in segs)
        print(f"[{j.get('tag', '')}]\n  said : {j['text']}\n  heard: {heard}", flush=True)


if __name__ == '__main__':
    jobs = json.load(open(sys.argv[2], encoding='utf8'))
    {'synth': synth, 'check': check}[sys.argv[1]](jobs)
