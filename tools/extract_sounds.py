"""
Cut ChessCoach's board sounds out of a real recording of wooden chess pieces.

Source (CC0 / public domain):
  "Chess Pieces Move (Close)" by JJTaynos
  https://freesound.org/people/JJTaynos/sounds/733927/

Usage:  python tools/extract_sounds.py path/to/733927__jjtaynos__chess-pieces-move-close.wav
Writes move/capture/check/castle WAVs (44.1 kHz, 16-bit mono) to public/sounds/.

Tap times were chosen by measuring every tap in the recording and keeping the
clean, isolated, unclipped ones from the 24–44 s section.
"""
import sys
import warnings
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, resample_poly, sosfiltfilt

warnings.filterwarnings("ignore", category=wavfile.WavFileWarning)

OUT = Path(__file__).resolve().parent.parent / "public" / "sounds"
OUT_SR = 44100

# Approximate start times (seconds) of the chosen taps in the source file.
TAPS = {"a": 24.41, "move": 30.13, "check": 35.68, "capture": 40.95}


def load(path):
    sr, raw = wavfile.read(path)
    x = raw.astype(np.float64)
    x /= 2**31 if raw.dtype == np.int32 else 32768 if raw.dtype == np.int16 else 1.0
    if x.ndim > 1:
        x = x.mean(axis=1)
    # Remove rumble below 70 Hz and hiss above 11 kHz.
    x = sosfiltfilt(butter(2, 70, "highpass", fs=sr, output="sos"), x)
    x = sosfiltfilt(butter(4, 11000, "lowpass", fs=sr, output="sos"), x)
    return sr, x


def cut(x, sr, t, length=0.22, fade_from=0.11):
    """Cut one tap: start 3 ms before the hit, fade the tail to silence."""
    a = int((t - 0.03) * sr)
    win = x[a : a + int(0.1 * sr)]
    onset = a + int(np.argmax(np.abs(win) > 0.1 * np.abs(win).max())) - int(0.003 * sr)
    seg = x[onset : onset + int(length * sr)].copy()
    f0 = int(fade_from * sr)
    seg[f0:] *= np.cos(np.linspace(0, np.pi / 2, len(seg) - f0)) ** 2
    seg[: int(0.001 * sr)] *= np.linspace(0, 1, int(0.001 * sr))
    return seg


def loudness_db(seg, sr):
    head = seg[: int(0.06 * sr)]
    return 20 * np.log10(np.sqrt(np.mean(head**2)) + 1e-12)


def finish(seg, sr, gain_db):
    """Match loudness (first 60 ms RMS), cap the peak at -1 dBFS, resample, 16-bit."""
    seg = seg * 10 ** ((-20 + gain_db - loudness_db(seg, sr)) / 20)
    peak = np.max(np.abs(seg))
    if peak > 10 ** (-1 / 20):
        seg *= 10 ** (-1 / 20) / peak
    seg = resample_poly(seg, OUT_SR, sr)
    return (np.clip(seg, -1, 1) * 32767).astype(np.int16)


def main(src):
    sr, x = load(src)
    taps = {k: cut(x, sr, t) for k, t in TAPS.items()}
    OUT.mkdir(parents=True, exist_ok=True)

    wavfile.write(OUT / "move.wav", OUT_SR, finish(taps["move"], sr, 0))
    wavfile.write(OUT / "capture.wav", OUT_SR, finish(taps["capture"], sr, +3))
    wavfile.write(OUT / "check.wav", OUT_SR, finish(cut(x, sr, TAPS["check"], 0.28, 0.16), sr, +1.5))

    # Castle: king tap, then the rook 110 ms later, slightly softer.
    k = taps["a"] * 10 ** ((loudness_db(taps["move"], sr) - loudness_db(taps["a"], sr)) / 20)
    r = taps["move"] * 0.8
    castle = np.zeros(int(0.34 * sr))
    castle[: len(k)] += k
    off = int(0.11 * sr)
    castle[off : off + len(r)] += r[: len(castle) - off]
    wavfile.write(OUT / "castle.wav", OUT_SR, finish(castle, sr, 0))
    print("Wrote", sorted(p.name for p in OUT.glob("*.wav")))


if __name__ == "__main__":
    main(sys.argv[1])
