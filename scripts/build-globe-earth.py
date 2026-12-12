"""Build the globe's satellite maps and border lines.

Sources, both public domain: NASA Blue Marble Next Generation (July, topography and bathymetry)
and Natural Earth 1:50m land boundaries and coastline GeoJSON.
Country selection uses surface-ids.png, which build-globe-textures.py makes.
"""
import argparse
import json
import struct
from pathlib import Path

import numpy
from PIL import Image


def satellite(source, assets):
    image = Image.open(source).convert("RGB")
    for width, quality in ((2048, 80), (4096, 74)):
        pixels = numpy.asarray(image.resize((width, width // 2), Image.Resampling.LANCZOS), dtype=numpy.float32) / 255
        red, green, blue = pixels[..., 0], pixels[..., 1], pixels[..., 2]
        # The bathymetry is nearly black, so open water is lifted to a clear deep blue. Land keeps its natural color.
        water = numpy.clip((blue - numpy.maximum(red, green * .92)) * 9, 0, 1)[..., None]
        # Lakes are flat black in the source.
        water = numpy.maximum(water, (pixels.max(axis=2) < .06)[..., None])
        light = pixels.mean(axis=2, keepdims=True)
        sea = numpy.array([.035, .15, .34]) + light * numpy.array([.35, .62, .75])
        land = numpy.clip(pixels, 0, 1) ** .82 * 1.04
        mixed = numpy.clip(land * (1 - water) + sea * water, 0, 1)
        Image.fromarray((mixed * 255).round().astype(numpy.uint8)).save(assets / f"earth-{width}.webp", quality=quality, method=6)


def segments(path):
    points = []
    for feature in json.loads(path.read_text())["features"]:
        geometry = feature["geometry"]
        lines = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        for line in lines:
            kept = [tuple(line[0][:2])]
            for place in line[1:]:
                if abs(place[0] - kept[-1][0]) + abs(place[1] - kept[-1][1]) >= .18 or place is line[-1]:
                    kept.append(tuple(place[:2]))
            for start, end in zip(kept, kept[1:]):
                if abs(start[0] - end[0]) < 180:
                    points += [start, end]
    return [(round(lon / 180 * 32767), round(lat / 90 * 32767)) for lon, lat in points]


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("satellite", type=Path)
    parser.add_argument("boundaries", type=Path)
    parser.add_argument("coastline", type=Path)
    parser.add_argument("--assets", type=Path, default=Path("public/world"))
    args = parser.parse_args()
    satellite(args.satellite, args.assets)
    land, coast = segments(args.boundaries), segments(args.coastline)
    numbers = [value for point in land + coast for value in point]
    (args.assets / "borders.bin").write_bytes(struct.pack("<I", len(land)) + struct.pack(f"<{len(numbers)}h", *numbers))
