"""
Generate ChessCoach's board sounds (original, physically-modelled wood clicks).

Each sound is an "impact" on a wooden body: a very short contact pulse excites a
handful of inharmonic resonant modes (like a real piece hitting a board), plus a
low board "thump". No samples from other sites are used.

Run:  python tools/generate_sounds.py
Writes 16-bit mono WAV files to public/sounds/.
"""
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, sosfilt

SR = 44100
OUT = Path(__file__).resolve().parent.parent / "public" / "sounds"
rng = np.random.default_rng(7)  # fixed seed -> same files every run


def t_axis(seconds: float) -> np.ndarray:
    return np.arange(int(SR * seconds)) / SR


def impact(
    modes,
    thump_hz=160.0,
    thump_gain=0.55,
    click_gain=0.35,
    brightness=1.0,
    length=0.16,
    detune=0.0,
):
    """One wooden impact. modes = [(freq_hz, decay_ms, amplitude), ...]."""
    t = t_axis(length)
    out = np.zeros_like(t)

    # Resonant wood modes (damped sines). Higher modes die faster.
    for f, decay_ms, amp in modes:
        f = f * (1 + detune) * (1 + rng.uniform(-0.01, 0.01))
        out += amp * np.exp(-t / (decay_ms / 1000)) * np.sin(2 * np.pi * f * t + rng.uniform(0, 2 * np.pi))

    # Low board thump with a slight downward pitch glide.
    glide = thump_hz * (1 - 0.25 * (1 - np.exp(-t / 0.02)))
    phase = 2 * np.pi * np.cumsum(glide) / SR
    out += thump_gain * np.exp(-t / 0.022) * np.sin(phase)

    # Contact click: very short band-limited noise burst (the "tick" of contact).
    n = int(SR * 0.004)
    click = rng.standard_normal(n) * np.exp(-np.arange(n) / (SR * 0.0008))
    sos = butter(2, [1500, min(9000 * brightness, 16000)], btype="bandpass", fs=SR, output="sos")
    click = sosfilt(sos, click)
    out[:n] += click_gain * click / (np.max(np.abs(click)) + 1e-9)

    # Soft 0.4 ms attack so there's no digital pop.
    a = int(SR * 0.0004)
    out[:a] *= np.linspace(0, 1, a)
    return out


def place(buffer_len_s, *events):
    """Mix (start_seconds, signal, gain) events into one buffer."""
    out = np.zeros(int(SR * buffer_len_s))
    for start, sig, gain in events:
        i = int(SR * start)
        j = min(len(out), i + len(sig))
        out[i:j] += gain * sig[: j - i]
    return out


def finish(sig, peak_db):
    # Gentle lowpass to remove harshness, fade the tail, normalise.
    sig = sosfilt(butter(2, 9000, btype="lowpass", fs=SR, output="sos"), sig)
    fade = int(SR * 0.015)
    sig[-fade:] *= np.linspace(1, 0, fade)
    sig = sig / (np.max(np.abs(sig)) + 1e-9) * (10 ** (peak_db / 20))
    return sig


def write(name, sig):
    OUT.mkdir(parents=True, exist_ok=True)
    wavfile.write(OUT / f"{name}.wav", SR, (sig * 32767).astype(np.int16))


# Mode sets: a medium hardwood piece on a board, and a harder/brighter piece-on-piece hit.
BOARD = [(520, 38, 1.0), (1090, 26, 0.6), (1710, 18, 0.42), (2470, 12, 0.28), (3380, 8, 0.18), (4520, 5, 0.1)]
HARD = [(690, 30, 1.0), (1480, 20, 0.75), (2300, 14, 0.55), (3150, 9, 0.4), (4300, 6, 0.25), (5600, 4, 0.12)]
BLOCK = [(1850, 70, 1.0), (4950, 22, 0.35), (920, 30, 0.3)]  # wood-block "tok" for check

# Move: one clean clack.
write("move", finish(place(0.17, (0, impact(BOARD), 1.0)), -4))

# Capture: piece knocks piece, then lands — two hits 16 ms apart, brighter and louder.
write(
    "capture",
    finish(
        place(
            0.2,
            (0, impact(HARD, thump_gain=0.4, click_gain=0.55, brightness=1.4), 1.0),
            (0.016, impact(BOARD, thump_gain=0.7, detune=-0.04), 0.8),
        ),
        -2,
    ),
)

# Castle: king then rook, a quick double clack.
write(
    "castle",
    finish(
        place(
            0.28,
            (0, impact(BOARD, detune=0.02), 1.0),
            (0.105, impact(BOARD, detune=-0.03), 0.85),
        ),
        -4,
    ),
)

# Check: the move clack plus a short resonant wood-block "tok" so it stands out.
write(
    "check",
    finish(
        place(
            0.26,
            (0, impact(BOARD), 1.0),
            (0.03, impact(BLOCK, thump_gain=0.0, click_gain=0.2, length=0.22), 0.75),
        ),
        -3,
    ),
)


def marimba(freq, length=0.45):
    t = t_axis(length)
    tone = (
        np.sin(2 * np.pi * freq * t) * np.exp(-t / 0.18)
        + 0.35 * np.sin(2 * np.pi * freq * 3.93 * t) * np.exp(-t / 0.05)
        + 0.12 * np.sin(2 * np.pi * freq * 9.2 * t) * np.exp(-t / 0.015)
    )
    a = int(SR * 0.002)
    tone[:a] *= np.linspace(0, 1, a)
    return tone


# Puzzle solved: two soft wooden marimba notes going up (G5 -> C6).
write("success", finish(place(0.6, (0, marimba(783.99), 0.8), (0.09, marimba(1046.5), 1.0)), -6))

# Wrong move: a dull, muted low knock (two quick soft hits).
DULL = [(240, 45, 1.0), (510, 25, 0.5), (830, 14, 0.25)]
write(
    "error",
    finish(
        place(
            0.24,
            (0, impact(DULL, thump_hz=120, click_gain=0.1, brightness=0.5), 1.0),
            (0.075, impact(DULL, thump_hz=110, click_gain=0.08, brightness=0.5, detune=-0.08), 0.7),
        ),
        -6,
    ),
)

print("Wrote", sorted(p.name for p in OUT.glob("*.wav")))
