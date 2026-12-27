from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

BASE = Path(__file__).parent.parent
SRC = BASE / "assets" / "character-candidates.webp"
OUT = BASE / "assets" / "sprites"
OUT.mkdir(parents=True, exist_ok=True)

# Crop boxes estimated from the 1792x1344 character sheet (labels excluded).
CROPS = {
    "owl": (120, 430, 610, 1170),
    "cat": (620, 410, 1160, 1170),
    "tanuki": (1170, 390, 1700, 1150),
}

img = Image.open(SRC).convert("RGB")

for name, box in CROPS.items():
    crop = img.crop(box)
    arr = np.asarray(crop).astype(np.int16)
    # Background-like: bright and low saturation (warm off-white paper + soft shadow).
    brightness = arr.mean(axis=2)
    saturation = arr.max(axis=2) - arr.min(axis=2)
    bg_like = (brightness > 178) & (saturation < 62)
    # Only background connected to the border becomes transparent,
    # so cream fur enclosed by outlines is preserved.
    labels, _ = ndimage.label(bg_like)
    border_labels = set(np.unique(np.concatenate([
        labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]
    ]))) - {0}
    bg = np.isin(labels, list(border_labels))
    alpha = np.where(bg, 0, 255).astype(np.uint8)
    # Trim to content.
    ys, xs = np.where(alpha > 0)
    pad = 6
    x0, x1 = max(0, xs.min() - pad), min(alpha.shape[1], xs.max() + pad)
    y0, y1 = max(0, ys.min() - pad), min(alpha.shape[0], ys.max() + pad)
    rgba = np.dstack([np.asarray(crop), alpha])[y0:y1, x0:x1]
    sprite = Image.fromarray(rgba, "RGBA")
    # Feather edges slightly.
    a = sprite.split()[3].filter(ImageFilter.GaussianBlur(1.2))
    sprite.putalpha(a)
    sprite.thumbnail((420, 420), Image.LANCZOS)
    path = OUT / f"{name}.png"
    sprite.save(path, optimize=True)
    print(name, sprite.size, path.stat().st_size)
