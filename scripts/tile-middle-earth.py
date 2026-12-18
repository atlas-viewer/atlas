"""Rebuild the static IIIF Image API 3 pyramid from the original full/max JPEG with Pillow."""
from pathlib import Path
from hashlib import sha256
from PIL import Image

root = Path(__file__).resolve().parents[1] / 'public/middle-earth/image'
original = root / 'full/max/0/default.jpg'
if sha256(original.read_bytes()).hexdigest() != '268942ecde31bef97e40d68186716882f0b93fdc092d2a703dbcebd278bc7d6d':
    raise ValueError('Unexpected source. Check the map dimensions and annotation alignment.')
Image.MAX_IMAGE_PIXELS = 356_000_000
with Image.open(original) as image:
    width, height = image.size
    for factor in (1, 2, 4, 8, 16, 32):
        step = 1024 * factor
        for y in range(0, height, step):
            for x in range(0, width, step):
                w, h = min(step, width - x), min(step, height - y)
                size = ((w + factor - 1) // factor, (h + factor - 1) // factor)
                tile = root / f'{x},{y},{w},{h}' / f'{size[0]},{size[1]}' / '0/default.jpg'
                tile.parent.mkdir(parents=True, exist_ok=True)
                image.resize(size, Image.Resampling.LANCZOS, box=(x, y, x+w, y+h), reducing_gap=3).save(tile, quality=88)
