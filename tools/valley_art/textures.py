"""Ground that repeats without a seam, 256 × 256 pixels or eight tiles, lit like the solids."""

import numpy as np

SIZE = 256


def rgb(text):
    return np.array([int(text[k : k + 2], 16) for k in (0, 2, 4)]) / 255.0


def cloud(seed, low, high, across=1.0, down=1.0, slope=1.0, size=SIZE):
    """Seamless noise in [0, 1] of waves between low and high per picture. across=0.5 squeezes it to half the width, down to half the height."""
    dice = np.random.default_rng(seed)
    fy = np.fft.fftfreq(size)[:, None] * size * down
    fx = np.fft.fftfreq(size)[None, :] * size * across
    f = np.hypot(fx, fy)
    weight = np.where((f >= low) & (f <= high), np.maximum(f, 1) ** -slope, 0)
    wave = np.fft.ifft2(np.fft.fft2(dice.standard_normal((size, size))) * weight).real
    order = wave.ravel().argsort().argsort().reshape(size, size)  # Even spread of heights.
    return order / (size * size - 1)


def slope(height, strength):
    """Light on a relief from the upper left, 1 on flat ground."""
    dx = np.roll(height, -1, 1) - np.roll(height, 1, 1)
    dy = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    return np.clip(1 + (dx * 0.8 + dy * 0.6) * strength * 0.42, 0.6, 1.4)


def ramp(values, *stops):
    points = np.linspace(0, 1, len(stops))
    table = np.array([rgb(stop) for stop in stops])
    return np.stack([np.interp(values, points, table[:, k]) for k in range(3)], -1)


def sow(picture, seed, count, stamp):
    """stamp yields (dx, dy, colour, strength) for one small thing."""
    dice = np.random.default_rng(seed)
    for _ in range(count):
        x, y = dice.integers(0, SIZE, 2)
        for dx, dy, colour, strength in stamp(dice):
            row, column = (y + dy) % SIZE, (x + dx) % SIZE
            picture[row, column] = picture[row, column] * (1 - strength) + rgb(colour) * strength


def stone(light, plain, dark, least=1, most=3):
    def stamp(dice):
        w = int(dice.integers(least, most + 1))
        for x in range(-w, w + 1):
            for y in range(-(w // 2) - 1, w // 2 + 1):
                if (x / (w + 0.4)) ** 2 + ((y + 0.5) / (w / 2 + 0.8)) ** 2 <= 1:
                    lit = x + y * 1.4
                    yield x, y, light if lit < -w * 0.4 else dark if lit > w * 0.5 else plain, 0.95
            yield x + 1, w // 2 + 1, "1c1712", 0.4

    return stamp


def grass():
    broad, middle = cloud(1, 2, 9, slope=1.2), cloud(2, 8, 40, slope=1.0)
    blades = cloud(3, 20, 128, across=0.42, slope=0.5)
    tone = np.clip(0.42 * broad + 0.25 * middle + 0.33 * blades, 0, 1)
    out = ramp(tone, "33471f", "425a29", "526b31", "617a3a", "768b48") * slope(blades, 0.5)[..., None] * slope(middle, 1.6)[..., None]

    def clump(dice):
        for k in range(int(dice.integers(3, 7))):
            x, h = int(dice.integers(-4, 5)), int(dice.integers(2, 5))
            for j in range(h):
                yield x + (j > 2) * (1 if k % 2 else -1), -j, "8ea455" if j >= h - 2 else "566f33", 0.8
            yield x + 1, 0, "2c4419", 0.8

    sow(out, 4, 260, clump)
    sow(out, 5, 26, lambda dice: [(int(dice.integers(-4, 5)), int(dice.integers(-3, 4)), "e8dc8a", 0.9) for _ in range(4)])
    return out


def dirt():
    broad, middle, fine = cloud(11, 2, 9, slope=1.2), cloud(12, 8, 50, slope=1.1), cloud(13, 40, 128, slope=0.3)
    tone = 0.45 * broad + 0.35 * middle + 0.2 * fine
    out = ramp(tone, "4f3b28", "5f4931", "70573b", "806648", "937857") * slope(middle, 2.4)[..., None] * slope(fine, 0.35)[..., None]
    sow(out, 14, 190, stone("b0987a", "8c755a", "54422f", 1, 2))
    sow(out, 15, 60, lambda dice: [(int(dice.integers(-3, 4)), -j, "6f7a38", 0.75) for j in range(3) for _ in range(2)])
    return out


def sand():
    broad = cloud(21, 2, 7, slope=1.3)
    waves = np.sin((np.arange(SIZE)[:, None] * 2 * np.pi * 26 / SIZE) + broad * 15) * 0.5 + 0.5
    fine = cloud(22, 50, 128, slope=0.2)
    tone = 0.5 * broad + 0.3 * waves + 0.2 * fine
    out = ramp(tone, "a48a5a", "b39a69", "c2aa78", "cfb98a", "dfcda4") * slope(waves * broad, 0.42)[..., None]
    sow(out, 23, 40, stone("d9c9a4", "b09a72", "6f5a3a", 1, 2))
    return out


def snow():
    broad, middle = cloud(31, 2, 8, slope=1.4), cloud(32, 8, 34, slope=1.5)
    fine = cloud(33, 60, 128, slope=0.1)
    out = ramp(0.6 * broad + 0.3 * middle + 0.1 * fine, "a9bfd0", "c3d3df", "d6e2ea", "e6eef3", "f7fafb") * (slope(middle, 1.7) * 0.6 + 0.4)[..., None]
    sow(out, 34, 60, stone("dfe8ee", "a9b7c4", "6c7f92", 1, 2))
    sow(out, 35, 120, lambda dice: [(0, 0, "ffffff", 1), (1, 0, "ffffff", 0.6)])
    return out


def swamp():
    broad, middle, fine = cloud(41, 3, 11, slope=1.2), cloud(42, 10, 50, slope=1.0), cloud(43, 30, 128, across=0.5, slope=0.4)
    out = ramp(0.45 * broad + 0.3 * middle + 0.25 * fine, "28371f", "374a29", "475a33", "5a6b3c", "74814a") * slope(middle, 1.8)[..., None]
    pools = np.clip((0.21 - broad) * 14, 0, 1)[..., None]
    water = ramp(0.6 * fine + 0.4 * middle, "1d2f30", "28403f", "355350", "4a6c62") * slope(fine, 0.2)[..., None]
    out = out * (1 - pools) + water * pools
    sow(out, 44, 200, lambda dice: [(int(x), -j, "93a052" if j > 2 else "3a4c24", 0.85) for x in dice.integers(-3, 4, 3) for j in range(5)])
    return out


def rough():
    broad, middle, fine = cloud(51, 2, 9, slope=1.2), cloud(52, 8, 46, slope=1.1), cloud(53, 40, 128, slope=0.3)
    out = ramp(0.42 * broad + 0.36 * middle + 0.22 * fine, "6a5230", "80663c", "957a4a", "a98e5b", "c2a876") * slope(middle, 2.8)[..., None]
    crack = np.clip(1 - np.abs(cloud(54, 3, 14, slope=1.0) - 0.5) * 42, 0, 1)[..., None]
    out = out * (1 - crack * 0.42)
    sow(out, 55, 130, stone("cbb58c", "9c8358", "5b4629", 1, 3))
    sow(out, 56, 110, lambda dice: [(int(x), -j, "a8a050", 0.8) for x in dice.integers(-3, 4, 3) for j in range(3)])
    return out


def underground():
    broad, middle, fine = cloud(61, 2, 9, slope=1.2), cloud(62, 8, 44, slope=1.2), cloud(63, 40, 128, slope=0.3)
    out = ramp(0.4 * broad + 0.4 * middle + 0.2 * fine, "2f272c", "40363b", "52464a", "64565a", "7b6c6d") * slope(middle, 3.0)[..., None]
    sow(out, 64, 150, stone("94858a", "6c5e64", "2c2429", 1, 3))
    return out


def lava_ground():
    broad, middle, fine = cloud(71, 2, 9, slope=1.2), cloud(72, 8, 44, slope=1.2), cloud(73, 40, 128, slope=0.3)
    out = ramp(0.4 * broad + 0.4 * middle + 0.2 * fine, "241d1c", "342a28", "443836", "554744", "6a5a54") * slope(middle, 3.0)[..., None]
    vein = np.clip(1 - np.abs(cloud(74, 3, 16, slope=1.0) - 0.5) * 34, 0, 1) * np.clip((broad - 0.62) * 6, 0, 1)
    out = out * (1 - vein[..., None]) + ramp(vein, "7a2412", "c2451a", "f08a2c") * vein[..., None]
    sow(out, 75, 110, stone("776964", "4f4340", "1d1716", 1, 3))
    return out


def water(dark="17394f", mid="235069", light="33697f", bright="6fa3ae", seed=81):
    broad = cloud(seed, 2, 8, slope=1.2)
    wave = cloud(seed + 1, 8, 60, down=0.42, slope=0.8)
    fine = cloud(seed + 2, 30, 128, down=0.4, slope=0.3)
    out = ramp(0.4 * broad + 0.45 * wave + 0.15 * fine, dark, mid, light) * slope(wave, 0.75)[..., None]
    crest = np.clip((wave - 0.93) * 12, 0, 1)[..., None] * 0.55
    return out * (1 - crest) + rgb(bright) * crest


def lava_lake():
    broad, wave = cloud(91, 3, 14, slope=1.0), cloud(92, 8, 60, down=0.6, slope=0.9)
    out = ramp(0.55 * broad + 0.45 * wave, "7c1f0e", "b5380f", "de6418", "f5992c", "ffd566")
    crust = np.clip((0.3 - broad) * 9, 0, 1)[..., None]
    return out * (1 - crust) + ramp(wave, "2b1b19", "4a2d25") * crust


def rock_ground():
    return ramp(0.5 * cloud(95, 3, 14) + 0.5 * cloud(96, 10, 60), "1d1b1a", "2f2c29", "443f3a") * slope(cloud(96, 10, 60), 3)[..., None]


GROUND = {0: dirt, 1: sand, 2: grass, 3: snow, 4: swamp, 5: rough, 6: underground, 7: lava_ground, 8: water, 9: rock_ground, 10: lava_lake}


def dirt_road():
    broad, fine = cloud(101, 4, 30, slope=1.0), cloud(102, 30, 128, slope=0.4)
    out = ramp(0.6 * broad + 0.4 * fine, "7d5f3c", "957449", "ab8957", "c0a06d") * slope(broad, 2.0)[..., None]
    sow(out, 103, 260, stone("cdb58a", "a1855a", "664c2e", 1, 1))
    return out


def gravel_road():
    broad, fine = cloud(111, 4, 30, slope=1.0), cloud(112, 40, 128, slope=0.1)
    out = ramp(0.4 * broad + 0.6 * fine, "6f6a60", "88837a", "9f9a8e", "bab4a6") * slope(fine, 0.5)[..., None]
    sow(out, 113, 900, stone("cfc9bb", "a09a8e", "5a554d", 1, 1))
    return out


def cobble_road():
    """Rounded stones laid in courses."""
    dice = np.random.default_rng(121)
    y, x = np.mgrid[0:SIZE, 0:SIZE]
    best, second, owner = np.full((SIZE, SIZE), 1e9), np.full((SIZE, SIZE), 1e9), np.zeros((SIZE, SIZE), int)
    step = 256 / 42
    count = 0
    for i in range(42):
        for j in range(42):
            cx = (j + (i % 2) * 0.5 + (dice.random() - 0.5) * 0.4) * step
            cy = (i + (dice.random() - 0.5) * 0.4) * step
            dx, dy = (x - cx + 128) % 256 - 128, (y - cy + 128) % 256 - 128
            d = np.hypot(dx * 0.9, dy * 1.1)
            near = d < best
            second = np.where(near, best, np.minimum(second, d))
            best, owner = np.where(near, d, best), np.where(near, count, owner)
            count += 1
    tone = dice.random(count)[owner]
    dome = np.clip((second - best) / 3.4, 0, 1)
    out = ramp(tone, "77736c", "918c83", "aaa498", "c0b9aa") * slope(dome, 0.5)[..., None]
    return out * np.where(second - best < 1.0, 0.5, 1)[..., None]


ROADS = {1: dirt_road, 2: gravel_road, 3: cobble_road}
