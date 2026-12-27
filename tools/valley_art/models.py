"""The solids of the valley pictures. All designs are our own."""

import numpy as np

from solid import Model, turn

GOLD, IRON, WOOD, DARKWOOD = "e2ae3c", "8d949c", "8a5e36", "5a3a20"


def pick(seed, *numbers):
    return np.random.default_rng([seed, *numbers])


# ---- Pieces of towns ----


def crenels(m, x, y, z, r, colour, count=8, size=0.055):
    for k in range(count):
        a = 2 * np.pi * (k + 0.5) / count
        m.box((x + np.cos(a) * r, y + np.sin(a) * r, z + size), (size, size, size), "stone", colour, turned=turn(np.degrees(a)))


def tower(m, x, y, r, h, wall, roof=None, tall=0.0, z=0.0, trim=None, sides=0, kind="shingle", windows="2a2230", flare=1.18, flag=None):
    m.cone((x, y, z), r * 1.06, r * 0.96, h, "stone", wall, sides=sides)
    m.cone((x, y, z + h - 0.13), r * 0.98, r * flare, 0.14, "stone", trim or wall, sides=sides)
    top = z + h
    if roof:
        m.cone((x, y, top), r * flare * 1.06, 0.012, tall, kind, roof, sides=sides)
        m.ball((x, y, top + tall), 0.035, "metal", GOLD)
        if flag:
            pennant(m, x, y, top + tall, flag)
    else:
        crenels(m, x, y, top, r * flare * 0.9, trim or wall)
    for level in np.arange(z + h * 0.42, z + h - 0.16, 0.36):
        for a in (-118, -62):
            w = np.radians(a)
            m.box((x + np.cos(w) * r, y + np.sin(w) * r, level), (0.035, 0.03, 0.075), "glow" if windows != "2a2230" else "plain", windows, turned=turn(a + 90))


def pennant(m, x, y, z, colour):
    m.rod((x, y, z), (x, y, z + 0.4), 0.014, "plain", "4a3a28")
    m.box((x + 0.15, y, z + 0.31), (0.14, 0.012, 0.075), "cloth", colour)
    m.box((x + 0.31, y, z + 0.29), (0.06, 0.012, 0.04), "cloth", colour)


def wall(m, x1, x2, y, h, colour, thick=0.12, teeth=True):
    m.box(((x1 + x2) / 2, y, h / 2), (abs(x2 - x1) / 2, thick, h / 2), "stone", colour)
    if teeth:
        for x in np.arange(x1 + 0.08, x2 - 0.02, 0.17):
            m.box((x, y - thick * 0.7, h + 0.045), (0.048, 0.045, 0.05), "stone", colour)


def gate(m, x, y, w, h, frame, door="4a2c18", dark="120c0a"):
    m.box((x, y, h / 2), (w + 0.09, 0.17, h / 2 + 0.06), "stone", frame)
    m.box((x, y - 0.13, h * 0.36), (w, 0.06, h * 0.36), "wood", door)
    m.add(lambda q: np.maximum(np.hypot(q[..., 0], q[..., 2]) - w, np.abs(q[..., 1]) - 0.06), (x, y - 0.13, h * 0.68), w * 1.2, "wood", door)
    m.box((x, y - 0.19, h * 0.34), (0.012, 0.012, h * 0.34), "plain", dark)


def crag(m, x, y, r, h, colour, dark, rough=0.12, cap=None, moss=None, lean=(0, 0), sides=7):
    m.cone((x, y, -0.05), r, r * 0.3, h, "rock", colour, dark, sides=sides, spin=x * 7 + y * 3, rough=rough, grain=2.6 / max(r, 0.3), turned=turn(0, lean[1], lean[0]))
    if cap is not None:
        m.parts[-1].cap = cap
    if moss is not None:
        m.parts[-1].moss = moss


def base(m, rx, ry, colour, dark, h=0.1):
    m.ball((0, 0, -0.03), (rx, ry, h), "rock", colour, dark, rough=0.05, grain=2.0)


def round_tree(m, x, y, z, size, light, dark, seed, trunk=True):
    dice = pick(seed, 5)
    if trunk:
        m.rod((x, y, z), (x, y, z + size * 1.0), 0.05 * size + 0.012, "wood", "6a4a2c", r2=0.03)
    m.ball((x, y, z + size * 1.15), (size * 0.5, size * 0.46, size * 0.46), "leaf", light, dark, rough=0.1 * size + 0.02, grain=5 / size)
    for k in range(7):
        a = k * 0.898 + dice.random() * 0.8
        d = size * (0.36 + 0.16 * dice.random())
        m.ball((x + np.cos(a) * d, y + np.sin(a) * d * 0.8, z + size * (0.8 + dice.random() * 0.55)), size * (0.23 + dice.random() * 0.16), "leaf", light, dark, rough=0.09 * size + 0.015, grain=6 / size)
    return m


def fir(m, x, y, z, size, light, dark, seed, snow=False):
    dice = pick(seed, 6)
    m.rod((x, y, z), (x, y, z + size * 0.5), 0.045 * size + 0.01, "wood", "5e4126")
    tiers = 5
    for k in range(tiers):
        r = size * (0.46 - k * 0.083) * (0.94 + dice.random() * 0.14)
        m.cone((x, y, z + size * (0.2 + k * 0.29)), r, r * 0.12, size * 0.44, "leaf", light, dark, rough=0.055 * size + 0.01, grain=9 / size)
        if snow:
            m.cone((x - 0.02, y - 0.01, z + size * (0.29 + k * 0.29)), r * 0.72, r * 0.08, size * 0.37, "plain", "eaf1f8", rough=0.05 * size, grain=9 / size)


# ---- Towns, about five tiles wide, the gate at (0, front) ----


def castle():
    m = Model()
    stone, pale, blue = "b9b2a4", "cfc8b8", "2f5cae"
    base(m, 2.55, 1.35, "7d8a4a", "5f6a38")
    m.box((0, 0.55, 0.75), (0.62, 0.42, 0.75), "stone", stone)
    crenels(m, 0, 0.55, 1.5, 0.62, pale, 10)
    tower(m, 0, 0.72, 0.4, 2.35, pale, blue, 0.95, flag="c8342c")
    tower(m, -0.72, 0.45, 0.25, 1.75, pale, blue, 0.7)
    tower(m, 0.72, 0.45, 0.25, 1.75, pale, blue, 0.7)
    wall(m, -1.85, 1.85, -0.62, 0.62, stone)
    m.box((-1.75, 0.1, 0.3), (0.11, 0.75, 0.3), "stone", stone)
    m.box((1.75, 0.1, 0.3), (0.11, 0.75, 0.3), "stone", stone)
    tower(m, -1.85, -0.55, 0.32, 1.12, pale, blue, 0.72, flag="c8342c")
    tower(m, 1.85, -0.55, 0.32, 1.12, pale, blue, 0.72, flag="c8342c")
    tower(m, -1.75, 0.8, 0.26, 1.2, pale, blue, 0.6)
    tower(m, 1.75, 0.8, 0.26, 1.2, pale, blue, 0.6)
    tower(m, -0.45, -0.68, 0.2, 0.98, pale)
    tower(m, 0.45, -0.68, 0.2, 0.98, pale)
    gate(m, 0, -0.68, 0.2, 0.55, stone)
    m.box((-1.1, 0.0, 0.28), (0.3, 0.24, 0.28), "stone", "c9b592")
    m.box((-1.1, 0.0, 0.62), (0.26, 0.26, 0.26), "shingle", "9c4a34", turned=turn(0, 0, 45))
    m.box((1.1, 0.0, 0.28), (0.3, 0.24, 0.28), "stone", "c9b592")
    m.box((1.1, 0.0, 0.62), (0.26, 0.26, 0.26), "shingle", "9c4a34", turned=turn(0, 0, 45))
    return m


def rampart():
    m = Model()
    green, gold, bark = "3c7a34", "b98a34", "7a5836"
    base(m, 2.5, 1.35, "5d8a3a", "3f6428", 0.14)
    # The hall is grown around a giant tree.
    m.cone((0, 0.55, 0), 0.62, 0.24, 1.9, "wood", bark, rough=0.07, grain=3)
    for a in range(5):
        w = a * 1.257 + 0.4
        m.rod((0, 0.55, 0.35), (np.cos(w) * 0.95, 0.55 + np.sin(w) * 0.6, 0.02), 0.16, "wood", bark, r2=0.05, rough=0.03)
        m.rod((0, 0.55, 1.5), (np.cos(w) * 0.85, 0.55 + np.sin(w) * 0.5, 2.15), 0.12, "wood", bark, r2=0.05)
        m.ball((np.cos(w) * 0.95, 0.6 + np.sin(w) * 0.55, 2.3 + 0.12 * np.sin(a * 2.2)), (0.62, 0.5, 0.42), "leaf", "6fa53c", "2b5524", rough=0.13, grain=4)
    m.ball((0, 0.55, 2.75), (0.78, 0.62, 0.5), "leaf", "7db244", "2f5c26", rough=0.14, grain=4)
    m.cone((0, 0.02, 0.86), 0.42, 0.36, 0.42, "wood", "a37c4a", sides=8)
    m.cone((0, 0.02, 1.26), 0.52, 0.02, 0.4, "shingle", green, sides=8)
    m.box((0, -0.38, 1.05), (0.06, 0.05, 0.11), "glow", "ffd98a")
    for x, h, r in ((-1.35, 1.0, 0.36), (1.35, 1.0, 0.36), (-2.0, 0.62, 0.27), (2.0, 0.62, 0.27)):
        y = -0.1 if abs(x) < 1.5 else -0.42
        m.cone((x, y, 0), r, r * 0.92, h, "wood", "a98454", sides=8)
        m.ball((x, y, h), (r * 1.12, r * 1.12, 0.09), "wood", "7b5a34")
        m.cone((x, y, h + 0.04), r * 1.35, 0.015, 0.78 * r / 0.36, "shingle", green, sides=8)
        m.ball((x, y, h + 0.04 + 0.78 * r / 0.36), 0.045, "metal", GOLD)
        for a in (-118, -62):
            w = np.radians(a)
            m.box((x + np.cos(w) * r * 0.94, y + np.sin(w) * r * 0.94, h * 0.6), (0.045, 0.03, 0.09), "glow", "ffd98a", turned=turn(a + 90))
    for x in np.arange(-1.72, 1.73, 0.105):  # A living hedge and a low fence.
        if abs(x) > 0.36:
            m.cone((x, -0.78, 0), 0.055, 0.04, 0.4 + 0.05 * np.sin(x * 21), "wood", "8c6a40")
            m.cone((x, -0.78, 0.4 + 0.05 * np.sin(x * 21)), 0.045, 0.002, 0.1, "wood", "b48f5a")
    for x in (-0.32, 0.32):
        m.cone((x, -0.8, 0), 0.11, 0.09, 0.8, "wood", bark)
        m.ball((x, -0.8, 0.86), 0.09, "metal", GOLD)
    m.ring((0, -0.8, 0.62), 0.32, 0.06, "wood", bark, turned=turn(0, 90, 0))
    for k, (x, y) in enumerate(((-2.2, 0.55), (2.2, 0.55), (-1.75, 0.95), (1.75, 0.95), (-0.95, 1.1), (0.95, 1.1))):
        fir(m, x, y, 0, 0.92, "4c8038", "234a24", k)
    return m


def tower_town():
    m = Model()
    ivory, gold, blue = "dcdfe6", "d8a53a", "3f6fb8"
    m.ball((0, 0.1, -0.05), (2.4, 1.25, 0.4), "plain", "e8eff7", rough=0.09, grain=1.6)
    m.ball((0, 0.5, 0.0), (1.4, 0.8, 0.72), "plain", "dfe9f4", rough=0.09, grain=1.8)
    for x, y, z, r, h, dome in ((0, 0.62, 0.5, 0.36, 2.35, 0.44), (-0.85, 0.35, 0.3, 0.25, 1.7, 0.33), (0.85, 0.35, 0.3, 0.25, 1.7, 0.33), (-1.65, -0.2, 0.1, 0.23, 1.05, 0.3), (1.65, -0.2, 0.1, 0.23, 1.05, 0.3)):
        m.cone((x, y, z), r * 1.15, r * 0.8, h, "stone", ivory)
        for level in (0.36, 0.72):
            m.ring((x, y, z + h * level), r * (1.15 - 0.35 * level) + 0.01, 0.03, "metal", gold)
        m.cone((x, y, z + h - 0.12), r * 0.8, r * 1.2, 0.16, "stone", "f0f2f6")
        for k in range(6):
            a = k * np.pi / 3 + 0.2
            m.rod((x + np.cos(a) * r * 0.9, y + np.sin(a) * r * 0.9, z + h), (x + np.cos(a) * r * 0.9, y + np.sin(a) * r * 0.9, z + h + 0.2), 0.03, "plain", "f4f5f8")
        m.ball((x, y, z + h + 0.23), (dome, dome, 0.06), "metal", gold)
        m.ball((x, y, z + h + 0.27), (dome * 0.86, dome * 0.86, dome * 0.98), "metal", blue if abs(x) in (0.85,) else gold)
        m.cone((x, y, z + h + 0.2 + dome), 0.05, 0.004, 0.34, "metal", gold)
        for level in np.arange(z + 0.55, z + h - 0.2, 0.45):
            for a in (-115, -65):
                w = np.radians(a)
                m.box((x + np.cos(w) * r, y + np.sin(w) * r, level), (0.035, 0.05, 0.08), "glow", "7fc2f2", turned=turn(a + 90))
    m.rod((-0.8, 0.35, 1.45), (0, 0.55, 1.75), 0.05, "stone", ivory)
    m.rod((0.8, 0.35, 1.45), (0, 0.55, 1.75), 0.05, "stone", ivory)
    wall(m, -1.6, 1.6, -0.62, 0.45, ivory, teeth=False)
    for x in np.arange(-1.5, 1.6, 0.3):
        if abs(x) > 0.3:
            m.ball((x, -0.62, 0.5), 0.06, "metal", gold)
    gate(m, 0, -0.7, 0.2, 0.55, "eef0f5", door="3a5c94")
    m.ball((0, -0.7, 0.82), (0.24, 0.2, 0.2), "metal", gold)
    for x in (-0.12, 0, 0.12):
        m.ball((x, -1.0, 0.02), (0.36 - abs(x), 0.1, 0.05), "stone", ivory)
    return m


def inferno():
    m = Model()
    rock, dark, red = "6b3228", "2c1614", "a52c1c"
    m.ball((0, 0.1, -0.05), (2.5, 1.35, 0.2), "lava", "ff8a24", "33201d", rough=0.07, grain=2)
    for x, y, r, h, lean in ((-1.9, 0.5, 0.55, 1.35, (-9, 0)), (1.95, 0.5, 0.55, 1.5, (9, 0)), (-1.25, 0.9, 0.6, 2.0, (-6, 0)), (1.2, 0.95, 0.6, 1.85, (7, 0)), (-2.2, -0.35, 0.36, 0.75, (-12, 0)), (2.2, -0.35, 0.36, 0.8, (12, 0))):
        crag(m, x, y, r, h, rock, dark, 0.14, lean=lean, sides=5)
    m.cone((0, 0.62, 0), 0.85, 0.5, 1.5, "rock", "7a3a2c", dark, sides=6, rough=0.08, grain=3)
    for x, y, r, h, tall in ((0, 0.62, 0.42, 2.0, 1.15), (-0.62, 0.3, 0.24, 1.35, 0.85), (0.62, 0.3, 0.24, 1.35, 0.85), (-1.5, -0.4, 0.27, 0.9, 0.8), (1.5, -0.4, 0.27, 0.9, 0.8)):
        tower(m, x, y, r, h, "7c4536", red, tall, sides=6, windows="ffb13a", flare=1.28)
        for k in range(6):  # Horns around each roof.
            a = k * np.pi / 3 + 0.5
            cx, cy = x + np.cos(a) * r * 1.3, y + np.sin(a) * r * 1.3
            m.rod((cx, cy, h - 0.02), (cx + np.cos(a) * 0.1, cy + np.sin(a) * 0.1, h + 0.3), 0.04, "plain", "d9c29a", r2=0.006)
    wall(m, -1.45, 1.45, -0.6, 0.5, "6f3d30", teeth=False)
    for x in np.arange(-1.3, 1.31, 0.2):
        if abs(x) > 0.35:
            m.cone((x, -0.6, 0.48), 0.055, 0.004, 0.26, "plain", "3a2220", sides=4)
    m.box((0, -0.62, 0.36), (0.36, 0.2, 0.42), "stone", "6f3d30")
    m.ball((0, -0.78, 0.26), (0.22, 0.12, 0.34), "glow", "ff7a1c")
    m.ball((0, -0.84, 0.18), (0.13, 0.1, 0.22), "glow", "ffd457")
    for s in (-1, 1):  # Great horns over the gate.
        m.rod((s * 0.3, -0.7, 0.72), (s * 0.62, -0.75, 1.0), 0.085, "plain", "e3cfa6", r2=0.06)
        m.rod((s * 0.62, -0.75, 1.0), (s * 0.5, -0.78, 1.36), 0.06, "plain", "e3cfa6", r2=0.008)
    return m


def necropolis():
    m = Model()
    grey, slate, glow = "7d7f8c", "33344a", "7df08a"
    base(m, 2.5, 1.35, "4e4c50", "302e36", 0.13)
    # A stepped tomb with a spire.
    for z, r in ((0, 1.02), (0.42, 0.82), (0.84, 0.62)):
        m.cone((0, 0.55, z), r, r * 0.92, 0.46, "stone", grey, sides=4, spin=np.pi / 4)
    tower(m, 0, 0.55, 0.36, 1.1, "8a8c98", slate, 1.5, z=1.22, sides=8, windows=glow)
    for x, y, r, h, tall in ((-1.25, 0.45, 0.24, 1.45, 1.15), (1.25, 0.45, 0.24, 1.45, 1.15), (-1.95, -0.4, 0.25, 0.85, 0.95), (1.95, -0.4, 0.25, 0.85, 0.95)):
        tower(m, x, y, r, h, "8a8c98", slate, tall, sides=8, windows=glow)
        for k in range(4):
            a = k * np.pi / 2 + 0.78
            m.cone((x + np.cos(a) * r * 1.12, y + np.sin(a) * r * 1.12, h - 0.03), 0.045, 0.003, 0.36, "stone", "5d5f6e", sides=4)
    wall(m, -1.85, 1.85, -0.6, 0.42, grey, teeth=False)
    for x in np.arange(-1.65, 1.66, 0.15):
        if abs(x) > 0.42:
            m.rod((x, -0.62, 0.4), (x, -0.62, 0.68), 0.016, "plain", "24242e", r2=0.004)
    # A skull for a gate.
    bone = "ddd6bf"
    m.ball((0, -0.62, 0.62), (0.44, 0.3, 0.4), "plain", bone, rough=0.02, grain=5)
    m.box((0, -0.72, 0.24), (0.27, 0.2, 0.24), "plain", bone, r=0.07)
    for s in (-1, 1):
        m.ball((s * 0.17, -0.9, 0.6), (0.115, 0.07, 0.11), "plain", "141018")
        m.ball((s * 0.17, -0.94, 0.6), 0.045, "glow", glow)
    m.box((0, -0.9, 0.18), (0.13, 0.07, 0.2), "plain", "141018")
    for x in (-0.12, -0.04, 0.04, 0.12):
        m.box((x, -0.93, 0.38), (0.026, 0.03, 0.05), "plain", bone)
    for x, y in ((-0.95, -0.98), (-1.35, -1.05), (0.95, -1.0), (1.4, -1.05), (-0.62, -1.12)):
        m.box((x, y, 0.13), (0.075, 0.03, 0.13), "stone", "9a9ba4", r=0.02, turned=turn(x * 9, 0, x * 5))
    for x, s in ((-2.3, 0.75), (2.35, 0.8)):
        m.rod((x, 0.35, 0), (x + 0.05, 0.35, s), 0.055, "wood", "4c4038", r2=0.02)
        for a, z in ((0.6, 0.45), (2.5, 0.55), (1.2, 0.7), (2.1, 0.75)):
            m.rod((x + 0.03, 0.35, s * z), (x + np.cos(a) * 0.34, 0.35, s * z + 0.34), 0.026, "wood", "4c4038", r2=0.006)
    return m


def dungeon():
    m = Model()
    rock, dark, purple = "7a6a72", "352c3a", "6e3a94"
    m.ball((0, 0.1, -0.05), (2.5, 1.3, 0.2), "rock", "6a5c58", "3a3034", rough=0.06, grain=2)
    m.ball((0, 0.42, 0.1), (1.75, 0.95, 1.15), "rock", rock, dark, rough=0.24, grain=1.5)
    m.ball((-1.25, 0.2, 0.05), (0.9, 0.7, 0.7), "rock", rock, dark, rough=0.2, grain=1.8)
    m.ball((1.3, 0.2, 0.05), (0.95, 0.7, 0.78), "rock", rock, dark, rough=0.2, grain=1.8)
    # The mouth of the cave.
    m.ball((0, -0.5, 0.35), (0.52, 0.25, 0.62), "rock", "8d7c80", dark, rough=0.07, grain=3)
    m.ball((0, -0.68, 0.24), (0.36, 0.14, 0.52), "plain", "0e0910")
    m.ball((0, -0.78, 0.1), (0.2, 0.06, 0.22), "glow", "ff8a2e")
    for x, h in ((-0.26, 0.2), (-0.13, 0.3), (0.0, 0.2), (0.13, 0.3), (0.26, 0.2)):
        m.cone((x, -0.8, 0.78 - h * 0.55 - abs(x) * 0.5), 0.004, 0.05, h, "rock", "a3949a", dark)
    for x, y, z, r, h, tall in ((0, 0.6, 0.8, 0.36, 1.25, 0.95), (-0.95, 0.42, 0.5, 0.25, 1.1, 0.75), (1.0, 0.42, 0.55, 0.25, 0.95, 0.75), (-1.85, -0.25, 0.1, 0.24, 0.85, 0.66), (1.85, -0.25, 0.1, 0.24, 0.85, 0.66)):
        tower(m, x, y, r, h, "8f8494", purple, tall, z=z, sides=8, windows="ffae45", flare=1.3)
        m.ring((x, y, z + h), r * 1.34, 0.035, "metal", "c79a3e")
    for x, y, h, r in ((-0.62, -0.72, 0.5, 0.09), (0.64, -0.72, 0.42, 0.09), (-0.8, -0.62, 0.32, 0.08), (0.82, -0.64, 0.56, 0.08), (-1.4, -0.72, 0.42, 0.09), (1.42, -0.74, 0.36, 0.09)):
        m.cone((x, y, 0), r, 0.006, h, "gem", "b46ae0", sides=6, turned=turn(0, 0, x * 12))
    for s in (-1, 1):
        m.box((s * 0.5, 0.18, 1.18), (0.1, 0.02, 0.28), "cloth", "8a2f3a", turned=turn(0, -18))
    return m


def stronghold():
    m = Model()
    clay, hide, bone = "b98a58", "a5482c", "e8d9b4"
    m.ball((0, 0.1, -0.05), (2.5, 1.3, 0.24), "rock", "b08a56", "7a5a36", rough=0.07, grain=2)
    crag(m, -0.25, 0.75, 1.25, 1.35, "b88652", "74502e", 0.17, sides=6)
    crag(m, 1.1, 0.75, 0.85, 0.95, "b88652", "74502e", 0.15, sides=5)
    # The chief's hall on the cliff.
    m.cone((-0.2, 0.5, 1.0), 0.6, 0.55, 0.62, "wood", "94683c")
    m.cone((-0.2, 0.5, 1.58), 0.82, 0.1, 0.78, "thatch", "c08a3c")
    for a in (-35, 0, 35, 90, 145, 180, 215):
        w = np.radians(a)
        m.rod((-0.2 + np.cos(w) * 0.12, 0.5 + np.sin(w) * 0.1, 2.25), (-0.2 + np.cos(w) * 0.32, 0.5 + np.sin(w) * 0.26, 2.72), 0.028, "wood", "6a4626", r2=0.012)
    m.box((-0.2, -0.08, 1.26), (0.13, 0.06, 0.22), "plain", "1c100a")
    for s in (-1, 1):
        m.rod((-0.2 + s * 0.2, -0.13, 1.02), (-0.2 + s * 0.3, -0.18, 1.4), 0.05, "plain", bone, r2=0.035)
        m.rod((-0.2 + s * 0.3, -0.18, 1.4), (-0.2 + s * 0.12, -0.2, 1.7), 0.035, "plain", bone, r2=0.006)
    for x, y, r, h in ((-1.5, -0.05, 0.42, 0.45), (1.35, -0.05, 0.46, 0.5), (0.72, 0.1, 0.32, 0.42)):  # Hide tents and huts.
        m.cone((x, y, 0.1), r, r * 0.95, h, "wood", "9b7044")
        m.cone((x, y, 0.1 + h - 0.03), r * 1.3, 0.05, r * 1.45, "cloth", hide, rough=0.03, grain=5)
        for a in (0.5, 1.7, 2.7):
            m.rod((x, y, h + r * 1.35), (x + np.cos(a) * 0.16, y, h + r * 1.35 + 0.34), 0.02, "wood", "6a4626")
        m.box((x, y - r, 0.1 + h * 0.4), (0.09, 0.05, h * 0.38), "plain", "1c100a")
    for x in np.arange(-2.1, 2.11, 0.15):  # Sharpened logs.
        if abs(x) > 0.32:
            h = 0.58 + 0.1 * np.sin(x * 37)
            y = -0.78 + 0.05 * abs(x) ** 2 * 0.6
            m.cone((x, y, 0), 0.08, 0.075, h, "wood", "a87a46")
            m.cone((x, y, h), 0.077, 0.003, 0.17, "wood", "d3aa70")
    for s in (-1, 1):
        m.cone((s * 0.36, -0.86, 0), 0.1, 0.085, 1.05, "wood", "7d5530")
        m.ball((s * 0.36, -0.86, 1.1), (0.12, 0.12, 0.13), "plain", bone)
        m.rod((s * 0.44, -0.88, 1.12), (s * 0.66, -0.88, 1.32), 0.035, "plain", bone, r2=0.006)
        m.rod((s * 0.28, -0.88, 1.12), (s * 0.12, -0.88, 1.3), 0.03, "plain", bone, r2=0.006)
        pennant(m, s * 1.95, -0.5, 0.75, "c23a22")
    m.rod((-0.36, -0.86, 0.86), (0.36, -0.86, 0.86), 0.055, "wood", "7d5530")
    m.box((0, -0.9, 0.62), (0.17, 0.02, 0.2), "cloth", "c23a22")
    return m


def fortress():
    m = Model()
    straw, log = "b39a48", "7d6038"
    m.ball((0, 0.05, -0.06), (2.6, 1.4, 0.13), "plain", "3c6a68", rough=0.02, grain=5)  # Still water around the mound.
    m.ball((0, 0.2, -0.04), (2.1, 1.05, 0.26), "rock", "6c7a3e", "46522c", rough=0.07, grain=2)
    # A great stepped roof like a temple.
    m.cone((0, 0.5, 0.15), 0.98, 0.92, 0.55, "wood", log, sides=4, spin=np.pi / 4)
    m.cone((0, 0.5, 0.66), 1.28, 0.62, 0.62, "thatch", straw, sides=4, spin=np.pi / 4)
    m.cone((0, 0.5, 1.26), 0.52, 0.5, 0.26, "wood", log, sides=4, spin=np.pi / 4)
    m.cone((0, 0.5, 1.48), 0.84, 0.03, 0.98, "thatch", straw, sides=4, spin=np.pi / 4)
    for s in (-1, 1):  # Crossed ridge poles.
        m.rod((s * -0.1, 0.42, 2.3), (s * 0.2, 0.42, 2.78), 0.035, "wood", "5a4024", r2=0.02)
    for x, y, z, r in ((-1.55, 0.25, 0.5, 0.4), (1.55, 0.25, 0.5, 0.4), (-2.05, -0.5, 0.35, 0.3), (2.05, -0.5, 0.35, 0.3)):  # Huts on stilts.
        for i, j in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
            m.rod((x + i * r * 0.62, y + j * r * 0.62, -0.05), (x + i * r * 0.6, y + j * r * 0.6, z), 0.036, "wood", "5e4528")
        m.box((x, y, z), (r * 0.98, r * 0.98, 0.035), "wood", "8c6c40")
        m.cone((x, y, z), r * 0.74, r * 0.7, 0.34, "wood", "94733f", sides=4, spin=np.pi / 4)
        m.cone((x, y, z + 0.31), r * 1.22, 0.02, r * 1.75, "thatch", straw, sides=4, spin=np.pi / 4)
        m.box((x, y - r * 0.74, z + 0.17), (0.07, 0.03, 0.12), "glow", "ffcf6a")
    for x in np.arange(-1.7, 1.71, 0.13):
        if abs(x) > 0.34:
            h = 0.42 + 0.09 * np.sin(x * 29)
            m.cone((x, -0.7, 0), 0.066, 0.058, h, "wood", "8a6c3e")
            m.cone((x, -0.7, h), 0.06, 0.003, 0.13, "wood", "b9985e")
    for s in (-1, 1):  # Dragonfly banners at the gate.
        m.cone((s * 0.34, -0.8, 0), 0.085, 0.07, 1.0, "wood", "6b5030")
        m.ball((s * 0.34, -0.8, 1.05), (0.1, 0.09, 0.14), "plain", "5fae6a")
        m.box((s * 0.34, -0.88, 0.7), (0.11, 0.015, 0.2), "cloth", "3f8f62")
    m.rod((-0.34, -0.8, 0.92), (0.34, -0.8, 0.92), 0.05, "wood", "6b5030")
    m.box((0, -0.98, 0.07), (0.22, 0.3, 0.03), "wood", "9a7a48")
    dice = pick(9)
    for k in range(46):
        a = dice.random() * 2 * np.pi
        x, y = np.cos(a) * 2.28, 0.05 + np.sin(a) * 1.12
        if y < 0.5 and abs(x) > 0.4:
            m.rod((x, y, 0), (x + dice.random() * 0.12 - 0.06, y, 0.28 + dice.random() * 0.26), 0.02, "plain", "7f9a44", r2=0.006)
    return m


def conflux():
    m = Model()
    pearl, teal, gold = "cfe0df", "2f9aa4", "dfae44"
    m.ball((0, 0.1, -0.05), (2.45, 1.3, 0.22), "rock", "8fb87a", "4d7f5c", rough=0.05, grain=2)
    m.cone((0, 0.45, 0), 1.2, 1.05, 0.34, "stone", pearl, sides=8)
    m.cone((0, 0.45, 0.32), 0.85, 0.75, 0.3, "stone", pearl, sides=8)
    # A ringed sphere on a slender stem.
    m.cone((0, 0.45, 0.6), 0.42, 0.2, 1.25, "stone", "e6f0ee", sides=8)
    m.cone((0, 0.45, 1.78), 0.18, 0.34, 0.16, "metal", gold)
    m.ball((0, 0.45, 2.3), 0.42, "gem", "56c8dc")
    m.ring((0, 0.45, 2.3), 0.64, 0.035, "metal", gold, turned=turn(0, 26, 14))
    m.ring((0, 0.45, 2.3), 0.54, 0.028, "metal", gold, turned=turn(0, -38, -24))
    m.cone((0, 0.45, 2.7), 0.06, 0.004, 0.36, "metal", gold)
    # Four towers for the four elements.
    for x, y, h, r, hue, kind in ((-1.0, 0.25, 1.35, 0.25, "e0573a", "gem"), (1.0, 0.25, 1.35, 0.25, "4a8fe6", "gem"), (-1.78, -0.35, 0.82, 0.25, "6cbc4e", "gem"), (1.78, -0.35, 0.82, 0.25, "f0eefc", "gem")):
        m.cone((x, y, 0), r * 1.12, r * 0.86, h, "stone", "e6f0ee", sides=8)
        m.cone((x, y, h - 0.1), r * 0.9, r * 1.35, 0.14, "metal", gold, sides=8)
        m.cone((x, y, h + 0.03), r * 0.72, r * 1.02, 0.3, kind, hue, sides=6)
        m.cone((x, y, h + 0.33), r * 1.02, 0.01, 0.62, kind, hue, sides=6)
        m.box((x, y - r, h * 0.55), (0.045, 0.04, 0.13), "glow", hue)
    wall(m, -1.65, 1.65, -0.62, 0.4, pearl, teeth=False)
    for x in np.arange(-1.45, 1.46, 0.24):
        if abs(x) > 0.36:
            m.cone((x, -0.62, 0.4), 0.05, 0.004, 0.2, "gem", teal, sides=4)
    gate(m, 0, -0.68, 0.21, 0.6, "e6f0ee", door=teal)
    m.ring((0, -0.86, 0.42), 0.3, 0.035, "metal", gold, turned=turn(0, 90, 0))
    for x, y, h in ((-2.2, 0.3, 0.55), (2.2, 0.3, 0.6), (-2.32, 0.1, 0.36), (2.35, 0.08, 0.4), (-0.75, -0.95, 0.24), (0.8, -0.95, 0.28)):
        m.cone((x, y, 0), 0.09, 0.005, h, "gem", "7fdce0", sides=6, turned=turn(0, 0, x * 5))
    return m


TOWNS = {"castle": castle, "rampart": rampart, "tower": tower_town, "inferno": inferno, "necropolis": necropolis,
         "dungeon": dungeon, "stronghold": stronghold, "fortress": fortress, "conflux": conflux}


# ---- Nature ----

GREENS = (("6a8840", "28401f"), ("788e46", "33471f"), ("567a40", "213d26"), ("8a9042", "474c20"))


def oak(variant):
    light, dark = GREENS[variant % 4]
    return round_tree(Model(), 0, 0, 0, 0.72 + 0.07 * (variant % 3), light, dark, variant)


def autumn(variant):
    light, dark = (("c08a34", "6b4420"), ("a8602c", "57301c"), ("a89a3e", "5c4f20"))[variant % 3]
    return round_tree(Model(), 0, 0, 0, 0.72 + 0.06 * (variant % 3), light, dark, variant + 20)


def swamp_tree(variant):
    m = Model()
    light, dark = (("667e42", "2c3e26"), ("55743f", "24382a"))[variant % 2]
    m.rod((0, 0, 0), (0.05, 0, 0.62), 0.09, "wood", "55432e", r2=0.05)
    for a in range(5):
        w = a * 1.25 + variant
        m.rod((0, 0, 0.18), (np.cos(w) * 0.24, np.sin(w) * 0.2, 0), 0.05, "wood", "55432e", r2=0.02)
        m.ball((np.cos(w) * 0.34, np.sin(w) * 0.26, 0.78 + 0.07 * np.sin(w * 3)), (0.31, 0.27, 0.17), "leaf", light, dark, rough=0.08, grain=7)
        for k in range(3):  # Hanging moss.
            x, y = np.cos(w + k * 0.4) * 0.44, np.sin(w + k * 0.4) * 0.34
            m.rod((x, y, 0.74), (x, y, 0.4 + 0.1 * k), 0.028, "leaf", "7f8f58", "45552f", r2=0.008)
    m.ball((0, 0, 0.94), (0.38, 0.33, 0.2), "leaf", light, dark, rough=0.08, grain=7)
    return m


def pine(variant):
    m = Model()
    light, dark = (("4b7042", "1c3525"), ("426641", "182f21"), ("567a40", "223b23"))[variant % 3]
    fir(m, 0, 0, 0, 0.88 + 0.13 * (variant % 4), light, dark, variant)
    return m


def snow_pine(variant):
    m = Model()
    fir(m, 0, 0, 0, 0.9 + 0.13 * (variant % 4), "4a6e5a", "20392f", variant + 9, snow=True)
    return m


def palm(variant):
    m = Model()
    dice = pick(variant, 3)
    lean = 0.22 * (1 if variant % 2 else -1)
    tall = 1.0 + 0.12 * (variant % 3)
    m.rod((0, 0, 0), (lean * 0.4, 0, tall * 0.55), 0.06, "wood", "8f6d40", r2=0.048)
    m.rod((lean * 0.4, 0, tall * 0.55), (lean, 0, tall), 0.048, "wood", "8f6d40", r2=0.04)
    for k in range(9):
        a = k * 0.698 + dice.random() * 0.4
        x, y = np.cos(a), np.sin(a) * 0.85
        middle = (lean + x * 0.3, y * 0.3, tall + 0.13)
        m.rod((lean, 0, tall), middle, 0.045, "leaf", "7fa546", "3a5c26", r2=0.05)
        m.rod(middle, (lean + x * 0.58, y * 0.58, tall - 0.14), 0.05, "leaf", "7fa546", "3a5c26", r2=0.008)
    for a in (0.3, 2.2, 4.4):
        m.ball((lean + np.cos(a) * 0.07, np.sin(a) * 0.07 - 0.03, tall - 0.06), 0.05, "plain", "6b4526")
    return m


def bush(variant, light, dark, flowers=None):
    m = Model()
    dice = pick(variant, 8)
    for k in range(5):
        x, y = dice.random() * 0.66 - 0.33, dice.random() * 0.36 - 0.18
        r = 0.15 + dice.random() * 0.1
        m.ball((x, y, r * 0.7), (r * 1.15, r, r), "leaf", light, dark, rough=0.05, grain=11)
        if flowers and k < 4:
            for i in range(4):
                a = dice.random() * 6.28
                m.ball((x + np.cos(a) * r * 0.7, y - abs(np.sin(a)) * r * 0.8, r * (1.0 + dice.random() * 0.5)), 0.033, "plain", flowers)
    return m


def boulder(variant, light, dark, cap=None, moss=None):
    m = Model()
    dice = pick(variant, 4)
    for k in range(2 + variant % 3):
        x = (dice.random() - 0.5) * 0.62 * (k > 0)
        y = (dice.random() - 0.5) * 0.36 * (k > 0)
        r = (0.29 if k == 0 else 0.13 + dice.random() * 0.11)
        m.box((x, y, r * 0.4), (r, r * 0.8, r * 0.75), "rock", light, dark, r=r * 0.4, rough=0.07, grain=4.5, turned=turn(dice.random() * 90, dice.random() * 40 - 20, dice.random() * 40 - 20))
        if cap is not None:
            m.parts[-1].cap = cap
        if moss is not None:
            m.parts[-1].moss = moss
    return m


def hill(variant, light, dark, cap=None, moss=None):
    """Low broken ground."""
    m = Model()
    dice = pick(variant, 14)
    m.ball((0, 0.02, -0.06), (0.62, 0.36, 0.3), "rock", light, dark, rough=0.08, grain=3)
    m.parts[-1].ridged = True
    for k in range(5):
        x, y = -0.42 + k * 0.21, (dice.random() - 0.5) * 0.4
        r, h = 0.2 + dice.random() * 0.12, 0.22 + dice.random() * 0.24
        m.cone((x, y, -0.05), r * 1.2, r * 0.5, h, "rock", light, dark, sides=5 + k % 2, spin=dice.random() * 6, rough=0.09, grain=3.4, turned=turn(0, 0, (dice.random() - 0.5) * 40), scale=0.7)
        m.parts[-1].ridged = True
        if cap is not None:
            m.parts[-1].cap = cap
        if moss is not None:
            m.parts[-1].moss = 0.12
    return m


def mountain(variant, big, light, dark, cap=None, moss=None):
    """A ridge of leaning, cracked peaks."""
    m = Model()
    dice = pick(variant, 24)
    size = 2.0 if big else 1.0
    peaks = 6 if big else 4
    for k in range(peaks):
        first = k == 0
        x = (dice.random() - 0.5) * size * 0.32 if first else ((k - 0.5) / (peaks - 1) - 0.5) * size * 0.92
        y = 0.12 * size if first else (dice.random() - 0.62) * size * 0.5
        h = size * (0.98 + 0.2 * dice.random()) if first else size * (0.34 + 0.38 * dice.random())
        r = size * (0.42 if first else 0.2 + 0.1 * dice.random())
        m.cone((x, y, -0.06), r, r * 0.06, h, "rock", light, dark, sides=5 + k % 3, spin=dice.random() * 6, rough=0.15 * size, grain=2.5 / size, turned=turn(0, 0, (dice.random() - 0.5) * 24), scale=0.6 + 0.3 * size)
        m.parts[-1].ridged = True
        if cap is not None:
            m.parts[-1].cap = cap * size
        if moss is not None:
            m.parts[-1].moss = moss * size
    return m


def volcano(_=0):
    m = Model()
    m.cone((0, 0, -0.05), 1.0, 0.3, 1.15, "lava", "ff7a1e", "4b3833", rough=0.14, grain=2)
    m.ball((0, 0, 1.12), (0.27, 0.25, 0.09), "glow", "ffb23a")
    for x, y, z in ((-0.1, -0.3, 0.92), (-0.16, -0.45, 0.66), (0.14, -0.33, 0.86), (-0.2, -0.62, 0.42)):
        m.ball((x, y, z), (0.06, 0.07, 0.14), "glow", "ff7a1e")
    return m


def bare_tree(variant, wood):
    m = Model()
    dice = pick(variant, 31)
    tall = 0.75 + 0.12 * (variant % 3)
    m.rod((0, 0, 0), (0.06, 0, tall), 0.07, "wood", wood, r2=0.03)
    for k in range(7):
        z = tall * (0.35 + 0.09 * k)
        a = k * 2.4 + dice.random()
        x, y = np.cos(a) * 0.32, np.sin(a) * 0.24
        m.rod((0.03, 0, z), (x, y, z + 0.26), 0.032, "wood", wood, r2=0.012)
        m.rod((x, y, z + 0.26), (x * 1.35, y * 1.2, z + 0.46), 0.014, "wood", wood, r2=0.004)
    return m


def stump(variant, wood, face):
    m = Model()
    m.cone((0, 0, 0), 0.2, 0.15, 0.24, "wood", wood)
    m.cone((0, 0, 0.23), 0.14, 0.14, 0.02, "plain", face)
    for a in (0.4, 2.1, 3.6, 5.0):
        m.rod((np.cos(a) * 0.12, np.sin(a) * 0.12, 0.08), (np.cos(a) * 0.3, np.sin(a) * 0.26, 0), 0.05, "wood", wood, r2=0.015)
    if variant % 2:
        m.rod((0.3, -0.12, 0.08), (-0.35, -0.3, 0.08), 0.085, "wood", wood)
    return m


def tuft(variant, light, dark, seeds=None):
    """Grass, reeds or dry stalks."""
    m = Model()
    dice = pick(variant, 51)
    for k in range(15):
        a, d = dice.random() * 6.28, dice.random() * 0.2
        x, y, h = np.cos(a) * d, np.sin(a) * d * 0.6, 0.14 + dice.random() * 0.2
        lean = (dice.random() - 0.5) * 0.2
        m.rod((x, y, 0), (x + lean, y, h), 0.022, "plain", light if k % 3 else dark, r2=0.007)
        if seeds and k % 4 == 0:
            m.ball((x + lean, y, h), (0.026, 0.026, 0.05), "plain", seeds)
    return m


def pebbles(variant, light, dark):
    m = Model()
    dice = pick(variant, 52)
    for k in range(6):
        r = 0.035 + dice.random() * 0.05
        m.ball((dice.random() * 0.6 - 0.3, dice.random() * 0.4 - 0.2, r * 0.3), (r * 1.3, r, r * 0.8), "rock", light, dark)
    return m


def flowers(variant):
    m = Model()
    dice = pick(variant, 41)
    petals = ("f0d65c", "d8604e", "e6e2f4", "9a7ad8")[variant % 4]
    for k in range(13):
        x, y = dice.random() * 0.8 - 0.4, dice.random() * 0.6 - 0.3
        h = 0.08 + dice.random() * 0.08
        m.rod((x, y, 0), (x, y, h), 0.02, "plain", "4d7a30")
        m.ball((x, y, h + 0.02), (0.05, 0.045, 0.035), "plain", petals)
    return m


# ---- Things to take and to hold ----


def pile(number):
    m = Model()
    if number == 0:  # Wood.
        for x, y, z in ((-0.17, 0, 0.09), (0.02, 0, 0.09), (0.21, 0, 0.09), (-0.07, 0, 0.25), (0.12, 0, 0.25), (0.02, 0, 0.41)):
            m.rod((x, 0.24, z), (x, -0.24, z), 0.088, "wood", "93643a")
            m.ball((x, -0.315, z), (0.07, 0.02, 0.07), "plain", "e0b878")
    elif number == 1:  # Mercury.
        m.ball((0, 0, 0.2), (0.24, 0.24, 0.2), "gem", "b9c6d2")
        m.cone((0, 0, 0.35), 0.08, 0.07, 0.16, "gem", "cfdae2")
        m.ring((0, 0, 0.51), 0.075, 0.025, "metal", GOLD)
        m.ball((0, 0, 0.56), 0.055, "wood", "7d5530")
        m.ring((0, 0, 0.2), 0.235, 0.022, "metal", GOLD)
    elif number == 2:  # Ore.
        for k, (x, y, z, r) in enumerate(((-0.18, 0, 0.1, 0.17), (0.15, 0.02, 0.1, 0.18), (0, -0.12, 0.09, 0.14), (0, 0.04, 0.28, 0.15), (0.3, -0.1, 0.06, 0.09))):
            m.box((x, y, z), (r, r * 0.85, r * 0.8), "rock", "a49c92", "524c4a", r=r * 0.35, rough=0.05, grain=6, turned=turn(k * 37, k * 13, k * 9))
    elif number == 3:  # Sulfur.
        m.cone((0, 0, 0), 0.36, 0.05, 0.34, "rock", "f0d43a", "a8861c", rough=0.06, grain=7)
        for x, y in ((-0.26, -0.12), (0.28, -0.08), (0.08, -0.26)):
            m.box((x, y, 0.06), (0.07, 0.06, 0.06), "rock", "f6de4e", "b8941e", rough=0.02, turned=turn(x * 90, 20))
    elif number in (4, 5):  # Crystal and gems.
        colour = "e0382e" if number == 4 else "38c0d8"
        if number == 4:
            for x, y, h, r, lean in ((0, 0.05, 0.62, 0.11, 0), (-0.17, 0, 0.42, 0.09, -20), (0.17, 0, 0.46, 0.09, 18), (-0.05, -0.14, 0.3, 0.07, -8), (0.12, -0.14, 0.25, 0.06, 14)):
                m.cone((x, y, 0), r * 0.8, r, h * 0.62, "gem", colour, sides=6, turned=turn(0, 0, lean))
                s = np.radians(lean)
                m.cone((x + np.sin(s) * h * 0.62, y, np.cos(s) * h * 0.62), r, 0.005, h * 0.38, "gem", colour, sides=6, turned=turn(0, 0, lean))
        else:
            for x, y, z, r, hue in ((-0.18, 0, 0.12, 0.15, "38c0d8"), (0.17, 0.02, 0.12, 0.15, "4fd08a"), (0, -0.16, 0.1, 0.12, "5a8ff0"), (0, 0.04, 0.3, 0.14, "68e0ec")):
                m.cone((x, y, z - r * 0.6), r * 0.3, r, r * 0.8, "gem", hue, sides=6)
                m.cone((x, y, z + r * 0.2), r, r * 0.55, r * 0.42, "gem", hue, sides=6)
    else:  # Gold.
        dice = pick(6)
        for k in range(26):
            a, d = k * 2.4, 0.32 * np.sqrt(k / 26)
            z = 0.26 * (1 - d / 0.34) + 0.03
            m.cone((np.cos(a) * d, np.sin(a) * d * 0.8, z), 0.09, 0.09, 0.035, "metal", "efc04a", turned=turn(0, dice.random() * 50 - 25, dice.random() * 50 - 25))
        m.cone((0, 0, 0), 0.3, 0.05, 0.24, "metal", "d9a232")
    return m


ACCENTS = ("93643a", "b9c6d2", "a49c92", "f0d43a", "e0382e", "38c0d8", "efc04a")


def mine(number):
    m = Model()
    if number == 0:  # A sawmill.
        m.box((-0.2, 0.15, 0.36), (0.58, 0.36, 0.36), "wood", "a87a48")
        for s in (-1, 1):
            m.box((-0.2, 0.15 + s * 0.2, 0.86), (0.7, 0.31, 0.035), "shingle", "8a4a2c", turned=turn(0, -s * 40))
        m.box((-0.45, -0.22, 0.26), (0.13, 0.03, 0.26), "plain", "1c120c")
        m.add(lambda q: np.maximum(np.hypot(q[..., 0], q[..., 2]) - 0.3 - 0.025 * np.sign(np.sin(np.arctan2(q[..., 2], q[..., 0]) * 16)), np.abs(q[..., 1]) - 0.018), (0.12, -0.3, 0.38), 0.36, "metal", "c2c8ce")
        for x, z in ((0.62, 0.1), (0.84, 0.1), (0.73, 0.28)):
            m.rod((x, 0.3, z), (x, -0.3, z), 0.1, "wood", "93643a")
            m.ball((x, -0.39, z), (0.08, 0.02, 0.08), "plain", "e0b878")
        return m
    if number == 1:  # An alchemist's laboratory.
        m.box((-0.12, 0.15, 0.4), (0.5, 0.38, 0.4), "stone", "b9b0a4")
        for s in (-1, 1):
            m.box((-0.12, 0.15 + s * 0.2, 0.93), (0.6, 0.32, 0.035), "shingle", "3b62a6", turned=turn(0, -s * 40))
        m.cone((0.42, 0.3, 0), 0.14, 0.1, 1.4, "stone", "9a9088")
        m.box((-0.12, -0.25, 0.26), (0.12, 0.03, 0.26), "wood", "5e3d22")
        m.box((0.2, -0.24, 0.48), (0.09, 0.02, 0.09), "glow", "9be8f0")
        m.ball((0.68, -0.18, 0.2), 0.19, "gem", "b9d6e2")
        m.cone((0.68, -0.18, 0.34), 0.06, 0.05, 0.16, "gem", "cfe2ea")
        return m
    light, dark = ("9c7a56", "4c3826") if number in (2, 3, 6) else ("8f8a86", "45413f")
    m.ball((-0.05, 0.3, 0), (0.92, 0.55, 0.82), "rock", light, dark, rough=0.2, grain=2.4)
    m.ball((0.45, 0.2, 0), (0.5, 0.42, 0.5), "rock", light, dark, rough=0.14, grain=3)
    m.parts[0].moss = m.parts[1].moss = 0.7
    m.box((-0.12, -0.2, 0.26), (0.24, 0.12, 0.3), "plain", "0d0907")
    for x in (-0.4, 0.16):
        m.box((x, -0.3, 0.3), (0.055, 0.06, 0.32), "wood", "9a6c3c")
    m.box((-0.12, -0.31, 0.63), (0.4, 0.07, 0.065), "wood", "b07e48")
    accent = ACCENTS[number]
    kind = "gem" if number in (4, 5) else "metal" if number == 6 else "rock"
    m.box((0.55, -0.34, 0.24), (0.24, 0.16, 0.11), "wood", "7a5430")  # A full cart.
    for x in (0.4, 0.7):
        m.rod((x, -0.5, 0.1), (x, -0.53, 0.1), 0.09, "metal", "7d7f84")
    for k, (x, y, z) in enumerate(((0.42, -0.36, 0.37), (0.56, -0.34, 0.42), (0.69, -0.36, 0.37), (0.55, -0.44, 0.36))):
        if number in (4, 5):
            m.cone((x, y, z - 0.06), 0.075, 0.004, 0.27, kind, accent, sides=6, turned=turn(0, 0, (x - 0.55) * 90))
        else:
            m.ball((x, y, z), 0.09, kind, accent, "55504c" if number == 2 else "a8861c", rough=0.02, grain=9)
    for x, z, y in ((-0.62, 0.32, -0.2), (0.3, 0.78, -0.12), (-0.42, 0.78, -0.08)):  # Veins in the rock.
        if number in (4, 5):
            m.cone((x, y, z - 0.06), 0.06, 0.004, 0.24, kind, accent, sides=6, turned=turn(0, 25, x * 50))
        else:
            m.ball((x, y, z), 0.075, kind, accent, "55504c" if number == 2 else "a8861c")
    return m


def guard():
    """A guarded place: a war shield and two blades on a banner pole. It says nothing about the guard."""
    m = Model()
    m.ball((0, 0, 0), (0.24, 0.2, 0.07), "rock", "8d8478", "4d463f", rough=0.04, grain=8)
    m.rod((0, 0.05, 0), (0, 0.05, 1.18), 0.032, "wood", "7a5430")
    m.cone((0, 0.05, 1.16), 0.05, 0.004, 0.18, "metal", "d5dade", sides=4)
    m.box((0, 0.02, 0.9), (0.27, 0.018, 0.2), "cloth", "a81f1e", turned=turn(0, 0, 0))
    m.rod((-0.3, 0.03, 1.1), (0.3, 0.03, 1.1), 0.026, "metal", GOLD)
    for s in (-1, 1):
        m.rod((s * -0.3, -0.06, 0.12), (s * 0.24, -0.06, 0.8), 0.034, "metal", "d5dade", r2=0.014)
        m.rod((s * -0.33, -0.06, 0.3), (s * -0.13, -0.06, 0.16), 0.024, "metal", GOLD)
        m.ball((s * -0.33, -0.06, 0.08), 0.036, "metal", GOLD)
    m.ball((0, -0.08, 0.46), (0.19, 0.05, 0.21), "metal", GOLD)
    m.ball((0, -0.1, 0.46), (0.155, 0.055, 0.175), "plain", "9c1d1c")
    m.ball((0, -0.15, 0.46), 0.05, "metal", GOLD)
    return m
