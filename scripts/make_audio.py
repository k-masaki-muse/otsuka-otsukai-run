import math
import wave
from pathlib import Path

import numpy as np

SR = 44100
OUT = Path(__file__).parent.parent / "assets"
OUT.mkdir(parents=True, exist_ok=True)
rng = np.random.default_rng(20261227)


def freq(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


def envelope(n, attack=0.008, release=0.06):
    env = np.ones(n)
    a = min(n, int(SR * attack))
    r = min(n, int(SR * release))
    if a:
        env[:a] *= np.linspace(0, 1, a)
    if r:
        env[-r:] *= np.linspace(1, 0, r) ** 1.5
    return env


def tone(midi, dur, kind="square", vol=0.2, duty=0.5):
    n = int(SR * dur)
    t = np.arange(n) / SR
    phase = freq(midi) * t
    if kind == "square":
        wave_data = np.where((phase % 1) < duty, 1.0, -1.0)
        # soften the square a little
        wave_data = 0.75 * wave_data + 0.25 * np.sin(2 * np.pi * phase)
    elif kind == "triangle":
        wave_data = 2 * np.abs(2 * (phase % 1) - 1) - 1
    elif kind == "saw":
        wave_data = 2 * (phase % 1) - 1
    else:
        wave_data = np.sin(2 * np.pi * phase)
    return wave_data * envelope(n) * vol


def add(track, sound, start, pan=0.0):
    i = int(SR * start)
    end = min(len(track), i + len(sound))
    if end <= i:
        return
    left = math.sqrt((1 - pan) / 2) * math.sqrt(2)
    right = math.sqrt((1 + pan) / 2) * math.sqrt(2)
    track[i:end, 0] += sound[: end - i] * left
    track[i:end, 1] += sound[: end - i] * right


def noise(dur, vol=0.1, highpass=True):
    n = int(SR * dur)
    data = rng.normal(0, 1, n)
    if highpass:
        data = np.diff(np.concatenate([[0], data]))
    return data * envelope(n, attack=0.002, release=dur * 0.8) * vol


def kick(dur=0.16, vol=0.35):
    n = int(SR * dur)
    t = np.arange(n) / SR
    f = 130 * np.exp(-t * 18) + 45
    phase = np.cumsum(f) / SR
    return np.sin(2 * np.pi * phase) * np.exp(-t * 22) * vol


def sweep(f0, f1, dur, vol=0.2, kind="square"):
    n = int(SR * dur)
    t = np.arange(n) / SR
    f = np.linspace(f0, f1, n)
    phase = np.cumsum(f) / SR
    if kind == "square":
        data = np.where((phase % 1) < 0.5, 1.0, -1.0)
        data = 0.7 * data + 0.3 * np.sin(2 * np.pi * phase)
    else:
        data = np.sin(2 * np.pi * phase)
    return data * envelope(n, release=0.04) * vol


def save_wav(name, track):
    peak = np.max(np.abs(track))
    if peak > 0:
        track = track * (0.85 / peak)
    pcm = (np.clip(track, -1, 1) * 32767).astype("<i2")
    path = OUT / name
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(SR)
        wav.writeframes(pcm.tobytes())
    rms = float(np.sqrt(np.mean(track**2)))
    print(f"{name}: {len(track)/SR:.2f}s peak={np.max(np.abs(track)):.3f} rms={rms:.3f}")
    return path


# --- BGM: 8 bars, 132 BPM, C - Am - F - G x2 ---
bpm = 132
beat = 60 / bpm
eighth = beat / 2
bars = 8
track = np.zeros((int(SR * beat * 4 * bars), 2))

chords = [
    (48, [60, 64, 67]),  # C
    (45, [57, 60, 64]),  # Am
    (41, [53, 57, 60]),  # F
    (43, [55, 59, 62]),  # G
] * 2

melody = [
    [76, 79, 84, 79, 81, 79, 76, 74],
    [76, 81, 79, 76, 74, 76, 72, 0],
    [77, 81, 84, 81, 79, 77, 76, 77],
    [74, 79, 83, 79, 81, 79, 74, 0],
    [76, 79, 84, 79, 81, 84, 81, 79],
    [81, 79, 76, 74, 76, 79, 76, 0],
    [77, 81, 79, 77, 76, 74, 76, 77],
    [74, 79, 76, 74, 72, 0, 67, 0],
]

for bar in range(bars):
    bar_start = bar * beat * 4
    root, chord = chords[bar]
    # bass: root / fifth / octave / fifth
    for i, note in enumerate([root, root + 7, root + 12, root + 7]):
        add(track, tone(note, beat * 0.92, "triangle", 0.30), bar_start + i * beat)
    # arpeggio, 16ths, gentle
    arp = [chord[0] + 12, chord[1] + 12, chord[2] + 12, chord[1] + 12]
    for i in range(16):
        add(
            track,
            tone(arp[i % 4], eighth * 0.48, "sine", 0.055),
            bar_start + i * eighth / 2,
            pan=-0.35 if i % 2 == 0 else 0.35,
        )
    # melody, square lead
    for i, note in enumerate(melody[bar]):
        if note:
            add(track, tone(note, eighth * 0.94, "square", 0.13, duty=0.42),
                bar_start + i * eighth)
    # drums
    for i in range(4):
        t = bar_start + i * beat
        if i in (0, 2):
            add(track, kick(), t)
        else:
            add(track, noise(0.11, 0.10, highpass=False), t)
        add(track, noise(0.045, 0.045), t + eighth)  # offbeat hat

save_wav("bgm-loop.wav", track)

# --- SE pack: decision, coin, jump, damage, success ---
se = np.zeros((int(SR * 4.6), 2))
t = 0.05
# decision
add(se, tone(88, 0.09, "sine", 0.28), t)
add(se, tone(93, 0.16, "sine", 0.28), t + 0.09)
t += 0.75
# coin
add(se, tone(83, 0.08, "square", 0.16, duty=0.5), t)
add(se, tone(88, 0.28, "square", 0.16, duty=0.5), t + 0.08)
t += 0.85
# jump
add(se, sweep(280, 980, 0.28, 0.18), t)
t += 0.8
# damage
add(se, sweep(420, 90, 0.32, 0.20, kind="sine"), t)
add(se, noise(0.18, 0.08, highpass=False), t)
t += 0.85
# success arpeggio
for i, note in enumerate([72, 76, 79, 84]):
    add(se, tone(note, 0.34, "square", 0.14, duty=0.42), t + i * 0.11)

save_wav("se-pack.wav", se)
