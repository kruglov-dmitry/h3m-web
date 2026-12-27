"""A small offline renderer: solids made of distance functions, one sun, one camera angle.

Games of the late 1990s drew their maps with models rendered beforehand. This does the same for the
valley pictures and the site's icons, so that all of them share one light from the upper left.
x runs right, y away from the viewer and z up. One unit is one map tile.
"""

from dataclasses import dataclass, field

import numpy as np

SUN = np.array([-0.58, -0.42, 0.70])
SUN /= np.linalg.norm(SUN)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def hashed(i, j, k):
    n = (i * 374761393 + j * 668265263 + k * 2147483647) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65536.0


def noise(p, scale=1.0, seed=0):
    """Smooth noise in [0, 1] at points p."""
    q = p * scale + seed * 17.31
    i = np.floor(q).astype(np.int64)
    f = q - i
    f = f * f * (3 - 2 * f)
    total = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = (f[..., 0] if a else 1 - f[..., 0]) * (f[..., 1] if b else 1 - f[..., 1])
                w = w * (f[..., 2] if c else 1 - f[..., 2])
                total = total + w * hashed(i[..., 0] + a, i[..., 1] + b, i[..., 2] + c)
    return total


def fbm(p, scale, seed=0, octaves=3):
    total, weight = 0, 0
    for k in range(octaves):
        total = total + noise(p, scale * 2**k, seed + k) / 2**k
        weight += 1 / 2**k
    return total / weight


def rgb(text):
    return np.array([int(text[k : k + 2], 16) for k in (0, 2, 4)]) / 255.0


def turn(z=0, x=0, y=0):
    """A rotation in degrees, about x first, then y, then z."""
    a, b, c = np.radians([x, y, z])
    rx = np.array([[1, 0, 0], [0, np.cos(a), -np.sin(a)], [0, np.sin(a), np.cos(a)]])
    ry = np.array([[np.cos(b), 0, np.sin(b)], [0, 1, 0], [-np.sin(b), 0, np.cos(b)]])
    rz = np.array([[np.cos(c), -np.sin(c), 0], [np.sin(c), np.cos(c), 0], [0, 0, 1]])
    return rz @ ry @ rx


@dataclass
class Part:
    distance: object  # Of local points.
    centre: np.ndarray
    reach: float  # Radius of a ball around the centre that holds the part.
    stuff: str
    colour: np.ndarray
    colour2: np.ndarray
    rotation: np.ndarray | None = None
    rough: float = 0.0  # How far noise moves the surface.
    grain: float = 4.0  # How fine that noise is.
    seed: int = 0
    scale: float = 1.0  # Size of the texture.
    ridged: bool = False

    def local(self, p):
        q = p - self.centre
        return q @ self.rotation if self.rotation is not None else q

    def __call__(self, p):
        q = self.local(p)
        d = self.distance(q)
        if self.rough:
            near = d < self.rough * 3
            if near.any():
                bump = np.zeros_like(d)
                if self.ridged:  # Gullies, as water cuts them.
                    folds = np.abs(fbm(q[near] * np.array([1, 1, 0.55]), self.grain * 1.5, self.seed, 3) - 0.5) * 2
                    bump[near] = (0.5 - np.sqrt(np.clip(folds, 0, 1)) + 0.1) * -1.5 * self.rough
                else:
                    bump[near] = (fbm(q[near], self.grain, self.seed, 2) - 0.5) * 2 * self.rough
                d = (d - bump) * 0.7
        return d


class Model:
    def __init__(self):
        self.parts = []

    def add(self, distance, centre, reach, stuff, colour, colour2=None, turned=None, rough=0.0, grain=4.0, scale=1.0):
        one = rgb(colour)
        two = rgb(colour2) if colour2 else one * 0.6
        self.parts.append(Part(distance, np.array(centre, float), reach + rough, stuff, one, two, turned, rough, grain, len(self.parts), scale))
        return self

    def box(self, centre, half, stuff, colour, colour2=None, r=0.0, **more):
        h = np.array(half, float) - r

        def distance(q):
            a = np.abs(q) - h
            return np.linalg.norm(np.maximum(a, 0), axis=-1) + np.minimum(a.max(-1), 0) - r

        return self.add(distance, centre, float(np.linalg.norm(half)), stuff, colour, colour2, **more)

    def ball(self, centre, radii, stuff, colour, colour2=None, **more):
        r = np.broadcast_to(np.array(radii, float), 3)

        def distance(q):
            k0 = np.linalg.norm(q / r, axis=-1)
            k1 = np.linalg.norm(q / (r * r), axis=-1)
            return np.where(k0 < 1e-6, -r.min(), k0 * (k0 - 1) / np.maximum(k1, 1e-9))

        return self.add(distance, centre, float(r.max()), stuff, colour, colour2, **more)

    def cone(self, foot, r1, r2, height, stuff, colour, colour2=None, sides=0, spin=0.0, **more):
        """Upright, from radius r1 at the foot to r2 at the top. sides=0 is round."""
        slope = (r1 - r2) / height
        steep = 1 / np.sqrt(1 + slope * slope)

        def distance(q):
            if sides:
                a = np.arctan2(q[..., 1], q[..., 0]) - spin
                step = 2 * np.pi / sides
                a = (a + step / 2) % step - step / 2
                flat = np.hypot(q[..., 0], q[..., 1]) * np.cos(a)
            else:
                flat = np.hypot(q[..., 0], q[..., 1])
            z = q[..., 2] + height / 2
            side = (flat - (r1 - slope * z)) * steep
            return np.maximum(side, np.maximum(-z, z - height))

        big = max(r1, r2) / (np.cos(np.pi / sides) if sides else 1)
        x, y, z = foot
        turned = more.get("turned")
        up = np.array([0, 0, height / 2])
        middle = np.array([x, y, z]) + (turned @ up if turned is not None else up)
        return self.add(distance, middle, float(np.hypot(big, height / 2)), stuff, colour, colour2, **more)

    def rod(self, a, b, r, stuff, colour, colour2=None, r2=None, **more):
        a, b = np.array(a, float), np.array(b, float)
        middle, along = (a + b) / 2, b - a
        end = r if r2 is None else r2

        def distance(q):
            p = q + along / 2
            t = np.clip(p @ along / (along @ along), 0, 1)
            return np.linalg.norm(p - t[..., None] * along, axis=-1) - (r + (end - r) * t)

        return self.add(distance, middle, float(np.linalg.norm(along) / 2 + max(r, end)), stuff, colour, colour2, **more)

    def ring(self, centre, big, small, stuff, colour, colour2=None, **more):
        """A torus lying flat."""

        def distance(q):
            return np.hypot(np.hypot(q[..., 0], q[..., 1]) - big, q[..., 2]) - small

        return self.add(distance, centre, big + small, stuff, colour, colour2, **more)


def surface(part, p, n):
    """Colour, shine and own light of points on a part."""
    q = part.local(p)
    m = n @ part.rotation if part.rotation is not None else n
    one, two, s = part.colour, part.colour2, part.scale
    count = len(q)
    grain = fbm(q, 9 / s, part.seed)[:, None]
    fine = noise(q, 34 / s, part.seed)[:, None]
    shine, glow = np.zeros(count), np.zeros(count)
    side = np.abs(m[:, 0]) > np.abs(m[:, 1])
    across = np.where(side, q[:, 1], q[:, 0])
    round_ = np.hypot(q[:, 0], q[:, 1])
    kind = part.stuff
    if kind in ("stone", "shingle", "bricks"):
        angle = np.arctan2(q[:, 1], q[:, 0])
        if part.distance.__qualname__.startswith("Model.cone"):
            across = angle * np.maximum(round_.mean(), 0.05)
        high = 0.105 * s if kind != "shingle" else 0.085 * s
        wide = 0.2 * s if kind != "shingle" else 0.1 * s
        rise = q[:, 2]
        if kind == "shingle" and part.distance.__qualname__.startswith("Model.box"):
            rise, across = q[:, 1], q[:, 0]  # A sloping board.
        row = np.floor(rise / high)
        shift = across / wide + (row % 2) * 0.5
        cell = np.floor(shift)
        tone = hashed(row.astype(np.int64), cell.astype(np.int64), np.full(count, part.seed))[:, None]
        fz, fx = rise / high - row, shift - cell
        joint = (fz < 0.17) | (fx < 0.1)
        colour = one * (0.80 + 0.34 * tone) * (0.86 + 0.28 * grain)
        if kind == "shingle":
            colour = one * (0.72 + 0.4 * tone) * (0.72 + 0.5 * fz[:, None])
            joint = fz < 0.14
        if kind != "shingle":
            joint &= np.abs(m[:, 2]) <= 0.8
        colour = np.where(joint[:, None], colour * 0.62 + two * 0.1, colour)
    elif kind == "wood":
        run = q[:, 2] if np.abs(m[:, 2]).mean() < 0.6 else q[:, 1]
        plank = np.floor(across / (0.11 * s))
        fx = across / (0.11 * s) - plank
        tone = hashed(plank.astype(np.int64), np.zeros(count, np.int64), np.full(count, part.seed))[:, None]
        streak = noise(np.stack([across * 40 / s, run * 5 / s, run * 0], 1), 1, part.seed)[:, None]
        colour = one * (0.72 + 0.35 * tone) * (0.75 + 0.5 * streak)
        colour = np.where((fx < 0.14)[:, None], colour * 0.5, colour)
    elif kind == "thatch":
        streak = noise(np.stack([np.arctan2(q[:, 1], q[:, 0]) * 14, round_ * 3, q[:, 2] * 3], 1), 1.6 / s, part.seed)[:, None]
        band = ((q[:, 2] / (0.17 * s)) % 1)[:, None]
        colour = one * (0.62 + 0.6 * streak) * (0.72 + 0.4 * band)
    elif kind == "leaf":
        leaf = noise(q, 15 / s, part.seed)[:, None]
        colour = two + (one - two) * np.clip(leaf * 1.5 - 0.2, 0, 1)
        colour = colour * (0.75 + 0.5 * fine)
    elif kind == "rock":
        band = fbm(q * np.array([1, 1, 2.6]), 5 / s, part.seed)[:, None]
        colour = two + (one - two) * np.clip(band * 1.7 - 0.3, 0, 1)
        colour = colour * (0.82 + 0.36 * fine)
        if hasattr(part, "cap"):
            snow = np.clip((n[:, 2:3] - 0.28 + (grain - 0.5) * 0.9 + (p[:, 2:3] - part.cap) * 1.6) * 5, 0, 1)
            colour = colour + (rgb("eef4fa") - colour) * snow
        if hasattr(part, "moss"):
            green = np.clip((n[:, 2:3] - 0.5 + (grain - 0.5) * 1.6) * 4, 0, 1) * (p[:, 2:3] < part.moss)
            colour = colour + (rgb("57702f") - colour) * green * 0.8
    elif kind == "metal":
        colour = one * (0.8 + 0.4 * grain)
        shine[:] = 1.0
    elif kind == "gem":
        colour = one * (0.75 + 0.5 * grain)
        shine[:] = 1.3
        glow[:] = 0.16
    elif kind == "glow":
        colour = one * (0.85 + 0.3 * grain)
        glow[:] = 0.95
    elif kind == "lava":
        vein = np.abs(fbm(q, 4 / s, part.seed)[:, None] - 0.5) * 17
        hot = np.clip(1 - vein, 0, 1)
        colour = two * (0.7 + 0.5 * grain) + (one - two) * hot
        glow = np.clip(hot[:, 0] * 1.2, 0, 1)
    elif kind == "cloth":
        colour = one * (0.85 + 0.25 * grain)
    else:  # plain
        colour = one * (0.88 + 0.24 * grain)
    return np.clip(colour, 0, 1), shine, glow


@dataclass
class View:
    """A picture plane: right, up and into the picture."""

    right: np.ndarray
    up: np.ndarray
    into: np.ndarray
    box: tuple  # left, right, bottom, top in tiles
    size: int  # pixels per tile
    shape: tuple = field(init=False)

    def __post_init__(self):
        left, right, bottom, top = self.box
        self.shape = round((top - bottom) * self.size), round((right - left) * self.size)

    def spots(self):
        rows, columns = self.shape
        u = self.box[0] + (np.arange(columns) + 0.5) / self.size
        v = self.box[3] - (np.arange(rows) + 0.5) / self.size
        return np.meshgrid(u, v)


FAR = 30.0


def field_of(parts, p):
    best, which = np.full(len(p), 1e9), np.zeros(len(p), int)
    for k, part in parts:
        d = part(p)
        closer = d < best
        best[closer], which[closer] = d[closer], k
    return best, which


def march(model, view, block=40, margin=0.0):
    """Depth and part number seen in each pixel; depth is FAR where there is none."""
    rows, columns = view.shape
    u, v = view.spots()
    depth, seen = np.full(view.shape, FAR), np.full(view.shape, -1)
    where = [(k, part, part.centre @ view.right, part.centre @ view.up, part.centre @ view.into, part.reach) for k, part in enumerate(model.parts)]
    groups = {}
    for top in range(0, rows, block):
        for left in range(0, columns, block):
            cut = np.s_[top : top + block, left : left + block]
            uu, vv = u[cut], v[cut]
            near = [
                (k, part, cw - r, cw + r)
                for k, part, cu, cv, cw, r in where
                if cu + r + margin > uu.min() and cu - r - margin < uu.max() and cv + r + margin > vv.min() and cv - r - margin < vv.max()
            ]
            if not near:
                continue
            parts = [(k, part) for k, part, _, _ in near]
            groups[top, left] = parts
            start, end = min(a for _, _, a, _ in near), max(b for _, _, _, b in near)
            base = uu.ravel()[:, None] * view.right + vv.ravel()[:, None] * view.up
            t = np.full(len(base), start)
            live = np.arange(len(base))
            hit = np.full(len(base), -1)
            for _ in range(110):
                d, which = field_of(parts, base[live] + t[live, None] * view.into)
                done = d < 0.0035
                hit[live[done]] = which[done]
                t[live] += np.where(done, 0, np.maximum(d, 0.003))
                live = live[~done & (t[live] < end)]
                if not len(live):
                    break
            shape = uu.shape
            depth[cut] = np.where(hit >= 0, t, FAR).reshape(shape)
            seen[cut] = hit.reshape(shape)
    return depth, seen, groups


def render(model, box, pixels, tilt=36, smooth=3, ground=True, sun=SUN, warm=(1.0, 0.93, 0.80), cool=(0.40, 0.46, 0.60)):
    """Colour, cover and ground shadow, each averaged from smooth × smooth samples a pixel."""
    a = np.radians(tilt)
    view = View(np.array([1.0, 0, 0]), np.array([0, np.sin(a), np.cos(a)]), np.array([0, np.cos(a), -np.sin(a)]), box, pixels * smooth)
    depth, seen, groups = march(model, view)
    # The same scene from the sun tells what lies in shadow.
    right = unit(np.cross(np.array([0, 0, 1.0]), sun))
    up = np.cross(sun, right)
    centres = np.array([part.centre for part in model.parts])
    reach = np.array([part.reach for part in model.parts])
    cu, cv = centres @ right, centres @ up
    lit = View(right, up, -sun, ((cu - reach).min() - 0.05, (cu + reach).max() + 0.05, (cv - reach).min() - 0.05, (cv + reach).max() + 0.05), max(int(pixels * smooth * 0.75), 40))
    shade, _, _ = march(model, lit)

    def sunlit(p, slack):
        column = (p @ right - lit.box[0]) * lit.size - 0.5
        row = (lit.box[3] - p @ up) * lit.size - 0.5
        total = np.zeros(len(p))
        spread = lit.size * 0.02 + 0.6
        spots = ((0, 0), (1, 0.4), (-0.4, 1), (-1, -0.4), (0.4, -1))
        for i, j in spots:
            c, r = np.round(column + i * spread).astype(int), np.round(row + j * spread).astype(int)
            inside = (c >= 0) & (r >= 0) & (c < lit.shape[1]) & (r < lit.shape[0])
            first = np.full(len(p), FAR)
            first[inside] = shade[r[inside], c[inside]]
            total += (p @ -sun) < first + slack
        return total / len(spots)

    rows, columns = view.shape
    colour = np.zeros((rows, columns, 3))
    cover = seen >= 0
    dark = np.zeros((rows, columns))
    u, v = view.spots()
    warm, cool = np.array(warm), np.array(cool)
    for (top, left), parts in groups.items():
        cut = np.s_[top : top + 40, left : left + 40]
        mask = cover[cut]
        if not mask.any():
            continue
        t = depth[cut][mask]
        p = u[cut][mask][:, None] * view.right + v[cut][mask][:, None] * view.up + t[:, None] * view.into
        e = 0.006
        n = 0
        for corner in ((1, -1, -1), (-1, -1, 1), (-1, 1, -1), (1, 1, 1)):
            c = np.array(corner, float)
            n = n + field_of(parts, p + c * e)[0][:, None] * c
        n = unit(n)
        open_ = np.ones(len(p))
        for far, weight in ((0.05, 0.9), (0.13, 0.75), (0.3, 0.45)):
            open_ -= weight * np.clip(far - field_of(parts, p + n * far)[0], 0, far) / far * 0.55
        if ground:
            open_ *= 0.62 + 0.38 * np.clip(p[:, 2] / 0.35, 0, 1)
        open_ = np.clip(open_, 0.15, 1)
        base, shine, glow = np.zeros_like(p), np.zeros(len(p)), np.zeros(len(p))
        which = seen[cut][mask]
        for k in np.unique(which):
            pick = which == k
            base[pick], shine[pick], glow[pick] = surface(model.parts[k], p[pick], n[pick])
        falls = np.clip(n @ sun, 0, 1) * sunlit(p + n * 0.015, 0.03)
        sky = 0.5 + 0.5 * n[:, 2]
        light = falls[:, None] * warm * 1.22 + (0.26 + 0.44 * sky)[:, None] * cool * open_[:, None] * 1.25
        half = unit(sun - view.into)
        gleam = np.clip(n @ half, 0, 1) ** 26 * (0.3 + 0.7 * (falls > 0.05))
        mirror = n * 2 * (n @ -view.into)[:, None] + view.into  # What a polished face shows of the sky.
        band = np.clip(np.sin(mirror[:, 2] * 5.2 + mirror[:, 0] * 2.2) * 0.5 + 0.35, 0, 1)
        out = base * light
        polished = shine[:, None]
        out = np.where(polished > 0, base * (light * 0.72 + band[:, None] * 0.5 * open_[:, None]) + gleam[:, None] * polished * (0.55 + 0.45 * base), out)
        out = out * (1 - glow[:, None]) + base * 1.15 * glow[:, None]
        colour[cut][mask] = np.clip(out, 0, 1)
        tile = colour[cut]
        tile[mask] = np.clip(out, 0, 1)
        colour[cut] = tile
    if ground:
        bare = ~cover
        # Where the line of sight meets the ground: z = 0.
        vv = v[bare]
        p = np.stack([u[bare], vv / np.sin(a), np.zeros(len(vv))], 1)
        dark[bare] = 1 - sunlit(p + np.array([0, 0, 0.004]), 0.02)

    def average(x):
        shape = rows // smooth, columns // smooth
        x = x[: shape[0] * smooth, : shape[1] * smooth]
        return x.reshape(shape[0], smooth, shape[1], smooth, -1).mean((1, 3))

    alpha = average(cover[..., None].astype(float))
    flat = average(colour * cover[..., None]) / np.maximum(alpha, 1e-6)
    return np.clip(flat, 0, 1) ** 0.86, alpha[..., 0], average(dark[..., None])[..., 0]
