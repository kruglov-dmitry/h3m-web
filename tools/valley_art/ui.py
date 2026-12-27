"""The site's own artwork: icons, town portraits, slots, trims and backgrounds.

  python3 tools/valley_art/ui.py [OUTPUT]

Needs numpy and ImageMagick. source/ holds the painted frames, which are used as they are. The output is
pilot/art unless another directory is named.
"""

import inspect
import sys
from multiprocessing import Pool
from pathlib import Path

import numpy as np

import models as M
import fog
import textures
from images import kept, load, save
from solid import SUN, Model, render, rgb, turn, unit

HERE = Path(__file__).resolve().parent
SOLID = (HERE / "solid.py").read_text()
GOLD, STEEL = "e2ae3c", "b4bcc6"


# ---- Icons ----


def size():
    """A piece of land on a board."""
    m = Model()
    m.box((0, 0, 0.0), (0.52, 0.52, 0.05), "metal", GOLD, r=0.02)
    m.box((0, 0, 0.05), (0.45, 0.45, 0.05), "leaf", "7d9c46", "4a6a2c")
    m.box((0.27, -0.2, 0.07), (0.17, 0.24, 0.035), "plain", "3a86a8")
    for x, y, h in ((-0.2, 0.2, 0.55), (0.08, 0.26, 0.42), (-0.36, 0.05, 0.3)):
        m.cone((x, y, 0.08), h * 0.42, 0.01, h, "rock", "b0a89c", "5a544e", sides=5, rough=0.03)
        m.parts[-1].cap = 0.38
    for x, y in ((-0.3, -0.24), (-0.12, -0.32), (-0.1, -0.12)):
        m.cone((x, y, 0.08), 0.1, 0.01, 0.26, "leaf", "4c8038", "1f4426")
    return m


def players():
    """A knight's helmet."""
    m = Model()
    m.ball((0, 0, 0.42), (0.32, 0.34, 0.36), "metal", STEEL)
    m.cone((0, 0, 0.02), 0.34, 0.31, 0.42, "metal", STEEL)
    m.ring((0, 0, 0.05), 0.33, 0.045, "metal", GOLD)
    m.box((0, -0.31, 0.42), (0.27, 0.06, 0.042), "plain", "120e0c")
    m.box((0, -0.35, 0.3), (0.035, 0.04, 0.3), "metal", GOLD)
    m.box((0, -0.32, 0.5), (0.29, 0.05, 0.03), "metal", GOLD)
    for x in (-0.16, 0.16):
        for z in (0.14, 0.23):
            m.ball((x, -0.31, z), 0.026, "plain", "120e0c")
    for k in range(8):
        a = np.radians(200 - k * 24)
        m.ball((0, -0.1 - 0.36 * np.cos(a), 0.62 + 0.3 * np.sin(a) * (0.6 + k * 0.05)), (0.075, 0.13, 0.14), "cloth", "b3221f", rough=0.03, grain=9)
    return m


def town():
    m = Model()
    M.tower(m, 0, 0, 0.3, 0.72, "c3bcae", "a5281f", 0.5, flag="e2ae3c")
    M.tower(m, -0.4, -0.05, 0.17, 0.46, "b7b0a2")
    M.tower(m, 0.4, -0.05, 0.17, 0.46, "b7b0a2")
    m.box((0, -0.27, 0.16), (0.1, 0.07, 0.16), "plain", "1c120c")
    return m


def version():
    """A clasped book."""
    m = Model()
    t = turn(-14, 34)

    def at(x, y, z):
        return tuple(np.array([0, 0, 0.32]) + t @ np.array([x, y, z]))

    m.box(at(0.03, 0, 0), (0.36, 0.46, 0.08), "plain", "ead9ae", turned=t)
    for s in (-1, 1):
        m.box(at(0, 0, s * 0.1), (0.41, 0.5, 0.028), "cloth", "8e1f1c", turned=t, r=0.012)
    m.box(at(-0.4, 0, 0), (0.035, 0.5, 0.12), "cloth", "7a1917", turned=t, r=0.03)
    for x in (-0.33, 0.33):
        for y in (-0.42, 0.42):
            m.box(at(x, y, 0.13), (0.085, 0.085, 0.018), "metal", GOLD, turned=t)
    m.ball(at(0, 0, 0.13), (0.15, 0.15, 0.05), "metal", GOLD, turned=t)
    m.ball(at(0, 0, 0.17), (0.075, 0.075, 0.035), "gem", "3f86e0", turned=t)
    return m


def download():
    """A golden arrow that falls into an open chest."""
    m = Model()
    m.box((0, 0, 0.17), (0.48, 0.28, 0.17), "wood", "6a3c1e")
    m.box((0, 0, 0.33), (0.41, 0.2, 0.03), "plain", "1c100a")
    for x in (-0.44, 0.44, 0):
        m.box((x, -0.01, 0.17), (0.045, 0.3, 0.185), "metal", GOLD)
    m.box((0, -0.3, 0.33), (0.49, 0.025, 0.03), "metal", GOLD)
    m.box((0, 0.3, 0.33), (0.49, 0.025, 0.03), "metal", GOLD)
    m.box((0, -0.02, 0.98), (0.1, 0.09, 0.2), "metal", "f2c552")
    m.add(lambda q: np.maximum((np.abs(q[..., 0]) * 0.74 - (q[..., 2] + 0.2) * 0.67), np.maximum(q[..., 2] - 0.16, np.abs(q[..., 1]) - 0.09)), (0, -0.02, 0.64), 0.5, "metal", "f2c552")
    return m


def die(m, centre, half, turned, faces):
    m.box(centre, (half,) * 3, "plain", "f0e6cb", turned=turned, r=half * 0.25)
    c = np.array(centre)
    for axis, sign, spots in faces:
        for a, b in spots:
            p = np.zeros(3)
            p[axis] = sign * half
            p[(axis + 1) % 3], p[(axis + 2) % 3] = a * half * 0.5, b * half * 0.5
            m.ball(tuple(c + turned @ p), half * 0.17, "plain", "8c1a18")


def random():
    m = Model()
    five = ((-1, -1), (1, 1), (0, 0), (-1, 1), (1, -1))
    die(m, (-0.2, 0.05, 0.27), 0.26, turn(24), ((1, -1, five), (0, 1, ((0, 0),)), (2, 1, ((-1, -1), (0, 0), (1, 1)))))
    die(m, (0.3, -0.2, 0.2), 0.2, turn(-32, 0, 0), ((1, -1, ((-1, 1), (1, -1))), (0, -1, five), (2, 1, ((-1, -1), (-1, 1), (1, 1), (1, -1)))))
    return m


def share():
    """A letter with a seal."""
    m = Model()
    t = turn(-10, 48)

    def at(x, y, z):
        return tuple(np.array([0, 0, 0.34]) + t @ np.array([x, y, z]))

    m.box(at(0, 0, 0), (0.54, 0.38, 0.03), "plain", "e9d8a8", turned=t, r=0.01)
    for s in (-1, 1):
        m.rod(at(s * 0.52, 0.36, 0.035), at(0, -0.02, 0.05), 0.014, "plain", "9c7f4c")
        m.rod(at(s * 0.52, -0.36, 0.03), at(s * 0.1, -0.06, 0.035), 0.01, "plain", "b89c66")
    m.ball(at(0, -0.02, 0.05), (0.17, 0.17, 0.06), "cloth", "b0201c", turned=t, rough=0.02, grain=8)
    m.ball(at(0, -0.02, 0.1), (0.09, 0.09, 0.03), "cloth", "d8342c", turned=t)
    return m


def scroll(mark=True):
    m = Model()
    t = turn(-8, 46)

    def at(x, y, z):
        return tuple(np.array([0, 0, 0.36]) + t @ np.array([x, y, z]))

    m.box(at(0, 0, 0), (0.42, 0.38, 0.02), "plain", "ecd9a4", turned=t)
    for s in (-1, 1):
        m.rod(at(-0.44, s * 0.4, 0.04), at(0.44, s * 0.4, 0.04), 0.075, "plain", "d8bf84")
        for x in (-0.5, 0.5):
            m.ball(at(x, s * 0.4, 0.04), 0.07, "metal", GOLD)
    if mark:
        m.rod(at(-0.28, -0.18, 0.03), at(-0.1, 0.02, 0.03), 0.02, "plain", "7a5a34")
        m.rod(at(-0.04, 0.02, 0.03), at(0.06, 0.1, 0.03), 0.02, "plain", "7a5a34")
        for s in (-1, 1):
            m.rod(at(0.12, 0.13 - s * 0.09, 0.035), at(0.3, 0.13 + s * 0.09, 0.035), 0.036, "cloth", "b0201c")
        m.ball(at(-0.2, 0.2, 0.02), (0.1, 0.08, 0.03), "leaf", "7d9c46", turned=t)
        m.ball(at(0.18, -0.18, 0.02), (0.14, 0.07, 0.025), "plain", "4a90b0", turned=t)
    return m


def crest():
    """The rim of the site's mark: gold with four rubies, like the frames."""
    m = Model()
    t = turn(0, 54)

    def at(x, y, z):
        return tuple(np.array([0, 0, 0.45]) + t @ np.array([x, y, z]))

    m.ring(at(0, 0, 0), 0.52, 0.07, "metal", GOLD, turned=t)
    m.ring(at(0, 0, 0.02), 0.44, 0.022, "metal", "8f6a24", turned=t)
    for k in range(4):
        a = k * np.pi / 2
        x, y = np.cos(a) * 0.52, np.sin(a) * 0.52
        m.ball(at(x, y, 0.03), (0.11, 0.11, 0.07), "metal", "f5d272", turned=t)
        m.ball(at(x, y, 0.09), (0.07, 0.07, 0.045), "gem", "c8201c", turned=t)
    return m


def medal():
    """The mark of the site: a castle in its valley inside that rim."""
    _, rim, pixels = icon("crest", crest)
    _, scene = portrait("castle")
    size = rim.shape[0]
    y, x = np.mgrid[0:size, 0 : rim.shape[1]] + 0.5
    x, y = x - rim.shape[1] / 2, y - size / 2
    step = scene.shape[0] * 0.94 / (size * 0.74)
    inner = np.zeros((*x.shape, 3))
    for dy in (-0.33, 0, 0.33):  # Each point is the mean of nine.
        for dx in (-0.33, 0, 0.33):
            rows = np.clip((y + dy) * step + scene.shape[0] * 0.5, 0, scene.shape[0] - 1).astype(int)
            columns = np.clip((x + dx) * step + scene.shape[1] * 0.5, 0, scene.shape[1] - 1).astype(int)
            inner += scene[rows, columns] / 9
    inside = (np.hypot(x, y) < size * 0.4)[..., None]
    alpha = rim[..., 3:]
    solid = np.clip(rim[..., :3].max(-1, keepdims=True) * 4, 0, 1) * alpha  # The dark contour stays behind the scene.
    colour = np.where(inside, inner * (1 - solid) + rim[..., :3] * solid, rim[..., :3])
    return "crest", np.dstack([colour, np.where(inside, 1, alpha)]), pixels


def star(lit):
    m = Model()
    t = turn(0, 90 - 36)

    def shape(q, tip=0.52):
        a = np.arctan2(q[..., 0], q[..., 1])
        step = 2 * np.pi / 5
        a = np.abs((a + step / 2) % step - step / 2)
        r = np.hypot(q[..., 0], q[..., 1])
        x, y = r * np.sin(a), r * np.cos(a)
        edge = (x * 0.95 + (y - tip) * 0.42) * 0.95  # From the tip to the notch.
        return np.maximum(edge + np.abs(q[..., 2]) * 1.05, -9) * 0.66

    m.add(shape, (0, 0, 0.45), 0.62, "metal", "f6c23c" if lit else "b08a3c", turned=t)
    if not lit:  # Only its edge is gold.
        lift = t @ np.array([0, 0, 0.2])
        m.add(lambda q: shape(q, 0.36), tuple(np.array([0, 0, 0.45]) + lift), 0.5, "plain", "1a1a26", turned=t)
    return m


ICONS = {"size": size, "players": players, "town": town, "version": version, "download": download, "random": random,
         "share": share, "open": scroll}


def icon(name, make, pixels=96, args=()):
    m = make(*args)
    code = SOLID + repr([(p.stuff, p.centre.round(4).tolist(), p.colour.tolist(), p.reach) for p in m.parts]) + inspect.getsource(make)
    colour, cover, _ = kept(code, lambda: render(m, (-0.8, 0.8, -0.55, 1.35), 72, tilt=36, smooth=4, ground=False))
    rows, columns = np.where(cover.max(1) > 0.02)[0], np.where(cover.max(0) > 0.02)[0]
    cut = np.s_[rows[0] : rows[-1] + 1, columns[0] : columns[-1] + 1]
    picture = np.dstack([colour, cover])[cut]
    # A dark contour, then into a square.
    pad = np.pad(picture, ((3, 3), (3, 3), (0, 0)))
    wide = pad[..., 3].copy()
    for dy in (-1, 0, 1, 2):
        for dx in (-1, 0, 1, 2):
            wide = np.maximum(wide, np.roll(pad[..., 3], (dy, dx), (0, 1)) * 0.85)
    a = pad[..., 3:]
    out = np.dstack([pad[..., :3] * a + rgb("0d0806") * (1 - a), wide])
    return name, out, pixels


# ---- Portraits ----

SKIES = {  # Zenith, horizon, ground, far hills.
    "castle": ("4f86c6", "d9e6ee", "6d8b3f", "7f9a8c"), "rampart": ("5c9a94", "e6e6b8", "4f7a34", "4c7a58"),
    "tower": ("3f6db0", "dfeaf6", "dfe8f0", "a9bfd6"), "inferno": ("2c0f12", "d8561e", "3d2420", "5c221a"),
    "necropolis": ("1d2230", "7c8a7a", "3c3a40", "3d4450"), "dungeon": ("1c1428", "7a4a5e", "4b3d44", "382a42"),
    "stronghold": ("b5703a", "f3d58c", "b08a56", "a8703e"), "fortress": ("5a7a78", "d2d8a4", "52663a", "56705a"),
    "conflux": ("4a63c0", "f0cfe0", "7fae72", "8a9ad0"),
}


def portrait(name):
    make = M.TOWNS[name]
    box = (-2.7, 2.7, -1.0, 3.35)
    colour, cover, shadow = kept(SOLID + (HERE / "models.py").read_text() + name, lambda: render(make(), box, 44, smooth=3))
    rows, columns = cover.shape
    top, low, ground, hills = (rgb(c) for c in SKIES[name])
    y, x = np.mgrid[0:rows, 0:columns] / rows
    seed = list(M.TOWNS).index(name) * 10 + 300
    clouds = textures.cloud(seed, 2, 20, across=1.4, down=0.6, slope=1.4)[:rows, :columns]
    lift = np.clip(y / 0.62, 0, 1)[..., None] ** 1.3
    sky = top * (1 - lift) + low * lift
    sky = sky + (low - sky) * np.clip((clouds - 0.55) * 1.6, 0, 1)[..., None] * 0.8
    line = 0.5 - 0.14 * textures.cloud(seed + 1, 2, 14, slope=1.6)[7, :columns] - 0.03 * textures.cloud(seed + 2, 10, 60, slope=1)[9, :columns]
    sky = np.where((y > line)[..., None], hills * 0.6 + low * 0.4 + (clouds[..., None] - 0.5) * 0.12, sky)
    grain = textures.cloud(seed + 3, 4, 90, slope=0.9)[:rows, :columns]
    land = ground * (0.72 + 0.5 * grain)[..., None] * (1 - 0.5 * shadow)[..., None]
    fade = np.clip((y - 0.55) * 16, 0, 1)[..., None]
    back = sky * (1 - fade) + land * fade
    out = back * (1 - cover[..., None]) + colour * cover[..., None]
    out *= 1 - 0.3 * np.clip(np.hypot(x / x.max() - 0.5, y - 0.5) - 0.42, 0, 1)[..., None] * 2
    return name, out


# ---- Frames and surfaces ----


def relief(size, profile, colours, seed, pits=0.05):
    """A square frame of nested strips. profile lists (width, height at its outer edge, at its inner edge, colour)."""
    y, x = np.mgrid[0:size, 0:size] + 0.5
    edges = np.stack([y, x, size - y, size - x])  # Top, left, bottom, right.
    d, side = edges.min(0), edges.argmin(0)
    outward = np.array([[0, -1.0], [-1.0, 0], [0, 1.0], [1.0, 0]])[side]  # dx, dy
    out = np.zeros((size, size, 4))
    grain = textures.cloud(seed, 6, 120, slope=0.6)[:size, :size]
    dents = textures.slope(textures.cloud(seed + 1, 20, 128, slope=0.7), 2.4)[:size, :size]
    start = 0
    for width, outer, inner, hue in profile:
        here = (d >= start) & (d < start + width)
        rise = (inner - outer) / width
        n = unit(np.dstack([outward * rise, np.ones((size, size))]))  # A face that rises inward looks outward.
        light = np.clip(n @ np.array([SUN[0], -0.55, 0.62]), 0, 1.4)
        shine = np.clip(n @ unit(np.array([-0.45, -0.5, 1.2])), 0, 1) ** 18
        if hue:
            c = rgb(hue)[None, None] * (0.35 + 1.0 * light)[..., None] * (0.86 + 0.3 * grain)[..., None] * (1 + (dents - 1) * pits * 10)[..., None]
            c = c + shine[..., None] * rgb("ffe9b0") * 0.28 * (rise != 0)
            out[here] = np.dstack([c, np.ones((size, size))])[here]
        start += width
    return out, d, start


def hollow(out, d, start, fill, depth, strength):
    """The sunk middle of a frame, darker under its upper left edge."""
    size = len(d)
    y, x = np.mgrid[0:size, 0:size] + 0.5
    near = np.minimum(np.clip((y - start) / depth, 0, 1), np.clip((x - start) / depth * 1.2, 0, 1))
    far = np.minimum(np.clip((size - start - y) / 2, 0, 1), np.clip((size - start - x) / 2, 0, 1))
    alpha = np.clip(fill + (1 - near) * strength - (1 - far) * 0.1, 0, 1)
    inside = d >= start
    out[inside] = np.dstack([np.zeros((size, size, 3)) + rgb("060404"), alpha])[inside]
    return out


def stone():
    """Dark blue slabs."""
    size = 512
    y, x = np.mgrid[0:size, 0:size]
    broad = textures.cloud(411, 2, 12, slope=1.2, size=size)
    middle = textures.cloud(412, 10, 90, slope=1.0, size=size)
    fine = textures.cloud(413, 80, 256, slope=0.2, size=size)
    row = y // 128
    along = (x + (row % 2) * 128 + (row // 2) * 64) % 512
    block = along // 256
    tone = np.array([[0.0, 0.12], [0.16, 0.04], [0.07, 0.2], [0.13, 0.02]])[row, block]
    out = textures.ramp(0.35 * broad + 0.4 * middle + 0.25 * fine, "090e1b", "0e1626", "141f33", "1c2940", "26344d") * (0.9 + tone)[..., None]
    out *= textures.slope(middle, 3)[..., None]
    crack = np.clip(1 - np.abs(textures.cloud(414, 2, 20, slope=1.0, size=size) - 0.5) * 60, 0, 1) * np.clip((broad - 0.6) * 5, 0, 1)
    out *= (1 - 0.5 * crack)[..., None]
    a, b = y % 128 + (middle - 0.5) * 4, along % 256 + (middle - 0.5) * 4
    d1, d2 = np.minimum(a, b), np.minimum(128 - a, 256 - b)
    seam = np.where((d1 < 2) | (d2 < 1.5), 0.3, np.where(d1 < 5, 1.5, np.where(d2 < 5, 0.62, 1)))
    return out * seam[..., None]


def main(home):
    home = Path(home)
    home.mkdir(parents=True, exist_ok=True)
    webp = ("-define", "webp:method=6", "-define", "webp:alpha-quality=92", "-quality", "88")
    with Pool(8) as pool:
        jobs = [pool.apply_async(portrait, (name,)) for name in M.TOWNS]
        marks = [pool.apply_async(icon, (name, make)) for name, make in ICONS.items()]
        marks.append(pool.apply_async(medal))
        marks += [pool.apply_async(icon, (name, star, 72, (lit,))) for name, lit in (("star-on", True), ("star-off", False))]
        for job in jobs:
            name, picture = job.get()
            save(home / f"town-{name}.webp", picture, "-filter", "Lanczos", "-resize", "144x116^", "-gravity", "center", "-extent", "144x116", "-unsharp", "0x0.6+0.5", *webp)
        for job in marks:
            name, picture, pixels = job.get()
            square = f"{pixels}x{pixels}"
            save(home / f"{name}.webp", picture, "-filter", "Lanczos", "-resize", square, "-background", "none", "-gravity", "center", "-extent", square, *webp)
    bronze, gold = "8f7238", "e4b24a"
    save(home / "slot.webp", hollow(*relief(64, [(2, 0, 0, "120b07"), (3, 0, 3.2, bronze), (2, 3.2, 3.2, bronze), (3, 3.2, 0, bronze)], None, 421), 0, 9, 0.75), *webp)
    save(home / "slot-on.webp", hollow(*relief(64, [(1, 0, 0, "3a1d08"), (4, 0, 5.5, gold), (2, 5.5, 5.5, "ffd978"), (3, 5.5, 0, gold)], None, 431), 0, 5, 0.4), *webp)
    save(home / "well.webp", hollow(*relief(64, [(1, 0, 0, "0a0605"), (2, 1.6, 0, bronze), (1, 0, 0, "0a0605")], None, 441), 0.46, 11, 0.42), *webp)
    trim, d, start = relief(96, [(1, 0, 0, "0c0704"), (4, 0, 5, bronze), (3, 5, 5, gold), (3, 5, 1, bronze), (3, 1, 0, "1a100a"), (2, 0, 2, gold), (2, 2, 0, bronze)], None, 451)
    y, x = np.mgrid[0:96, 0:96] + 0.5
    for cy in (10.0, 86.0):  # A rivet on every corner.
        for cx in (10.0, 86.0):
            r = np.hypot(x - cx, y - cy)
            z = np.sqrt(np.clip(64 - r * r, 0, None)) / 8
            n = np.dstack([(x - cx) / 8, (y - cy) / 8, z])
            light = np.clip(n @ unit(np.array([-0.55, -0.6, 0.6])), 0, 1)
            head = rgb(gold) * (0.3 + light)[..., None] + (light**14)[..., None] * 0.5
            trim[r < 9.5] = [0.05, 0.03, 0.02, 1]
            trim[r < 8] = np.dstack([head, np.ones_like(r)])[r < 8]
    trim[d >= start] = 0
    save(home / "trim.webp", trim, *webp)
    save(home / "ground.webp", stone(), "-define", "webp:method=6", "-quality", "74")
    leather = load(HERE / "source/panel.webp", "-crop", "300x300+150+150", "+repage")
    # Mirrored, so that it repeats.
    leather = np.concatenate([np.concatenate([leather, leather[:, ::-1]], 1), np.concatenate([leather[::-1], leather[::-1, ::-1]], 1)], 0)
    save(home / "leather.webp", leather[..., :3], "-resize", "300x300", "-define", "webp:method=6", "-quality", "74")
    level = fog.fog()  # What the page shows while there is no picture.
    save(home / "fog.webp", np.array([rgb(c) for c in fog.FOG])[level], "-define", "webp:method=6", "-quality", "70")
    for name in ("panel", "frame", "divider", "primary", "secondary"):
        (home / f"{name}.webp").write_bytes((HERE / f"source/{name}.webp").read_bytes())


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else HERE.parents[1] / "pilot/art")
