"""Build NoBio's spherical flag atlas from a Natural Earth map-units GeoJSON."""
import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

WIDTH, HEIGHT = 4096, 2048
OCEAN = (30, 30, 30)
NEUTRAL = (113, 116, 101)
UNASSIGNED = 255
OUTLYING_ISLANDS = {"BQI", "DQI", "FQI", "HQI", "JQI", "KQI", "LQI", "MQI", "WQI"}


def pixels(ring):
    return [
        (max(0, min(WIDTH - 1, round((lon + 180) / 360 * WIDTH))),
         max(0, min(HEIGHT - 1, round((90 - lat) / 180 * HEIGHT))))
        for lon, lat in ring
    ]


def components(source):
    for feature in source["features"]:
        props = feature["properties"]
        code = "UM" if props["GU_A3"] in OUTLYING_ISLANDS else props["ISO_A2_EH"]
        coordinates = feature["geometry"]["coordinates"]
        polygons = [coordinates] if feature["geometry"]["type"] == "Polygon" else coordinates
        for polygon in polygons:
            rings = [pixels(ring) for ring in polygon]
            xs, ys = zip(*rings[0])
            bounds = min(xs), min(ys), max(xs), max(ys)
            yield code, rings, bounds


def build(source, assets):
    atlas = Image.open(assets / "flags.webp").convert("RGB")
    flags = {
        code: atlas.crop((x, y, x + w, y + h))
        for code, (x, y, w, h) in json.loads((assets / "flags.json").read_text()).items()
    }
    codes = sorted(flags)
    ids = {code: index for index, code in enumerate(codes, 1)}
    texture = Image.new("RGB", (WIDTH, HEIGHT), OCEAN)
    countries = Image.new("L", (WIDTH, HEIGHT))

    def bounds_area(component):
        x, y, right, bottom = component[2]
        return (right - x + 1) * (bottom - y + 1)

    for code, rings, bounds in sorted(components(source), key=bounds_area, reverse=True):
        x, y, right, bottom = bounds
        size = (right - x + 1, bottom - y + 1)
        mask = Image.new("L", size)
        draw = ImageDraw.Draw(mask)
        for index, ring in enumerate(rings):
            draw.polygon([(u - x, v - y) for u, v in ring], fill=0 if index else 255)
        flag = flags.get(code)
        if flag:
            # Each connected component receives the full flag, including overseas islands.
            texture.paste(flag.resize(size, Image.Resampling.BICUBIC), (x, y), mask)
        else:
            texture.paste(NEUTRAL, (x, y, right + 1, bottom + 1), mask)
        countries.paste(ids.get(code, UNASSIGNED), (x, y, right + 1, bottom + 1), mask)

    edges = ImageChops.difference(countries.filter(ImageFilter.MaxFilter(3)), countries.filter(ImageFilter.MinFilter(3)))
    land = countries.point(lambda value: 255 if value else 0)
    borders = ImageChops.multiply(edges.point(lambda value: 62 if value else 0), land)
    texture.paste((202, 199, 172), (0, 0, WIDTH, HEIGHT), borders)
    texture.save(assets / "surface.webp", lossless=True, method=6)
    countries.save(assets / "surface-ids.png", optimize=True)
    (assets / "surface-codes.json").write_text(json.dumps([""] + codes, separators=(",", ":")) + "\n")
    print("Mapped flag codes:", len(set(countries.getdata()) - {0, UNASSIGNED}))
    return texture


def preview(texture, assets):
    size, radius = 440, 440 * 0.424
    image = Image.new("RGBA", (size, size))
    output = image.load()
    source = texture.load()
    lon, lat = math.radians(13), math.radians(14)
    cos_lat, sin_lat = math.cos(lat), math.sin(lat)
    for y in range(size):
        ny = (size / 2 - y - .5) / radius
        for x in range(size):
            nx = (x + .5 - size / 2) / radius
            depth = 1 - nx * nx - ny * ny
            if depth <= 0:
                continue
            nz = math.sqrt(depth)
            longitude = math.atan2(nx, nz * cos_lat - ny * sin_lat) + lon
            latitude = math.asin(ny * cos_lat + nz * sin_lat)
            u = int((longitude / (2 * math.pi) + .5) * WIDTH) % WIDTH
            v = min(HEIGHT - 1, int((.5 - latitude / math.pi) * HEIGHT))
            light = (.72 + .28 * nz - .10 * nx + .065 * ny) * .84
            output[x, y] = tuple(round(channel * light + tint * .16) for channel, tint in zip(source[u, v], OCEAN)) + (255,)
    image.save(assets / "globe-textured-static.png", optimize=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("map_units", type=Path)
    parser.add_argument("--assets", type=Path, default=Path("public/world"))
    args = parser.parse_args()
    preview(build(json.loads(args.map_units.read_text()), args.assets), args.assets)
