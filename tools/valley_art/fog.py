"""Render the placeholder cloud texture for the page."""

import numpy as np
import textures

BAYER = np.array([[0, 32, 8, 40, 2, 34, 10, 42], [48, 16, 56, 24, 50, 18, 58, 26], [12, 44, 4, 36, 14, 46, 6, 38], [60, 28, 52, 20, 62, 30, 54, 22],
                  [3, 35, 11, 43, 1, 33, 9, 41], [51, 19, 59, 27, 49, 17, 57, 25], [15, 47, 7, 39, 13, 45, 5, 37], [63, 31, 55, 23, 61, 29, 53, 21]]) / 64 + 1 / 128
FOG = ["07090c", "0a0d11", "0e1217", "13181e", "181e25", "1e252d", "252d36", "2d3640", "36404a", "404a54", "4c565f", "59636a"]


def fog():
    """Banks of cloud over what is unknown, lit from the upper left and lost in the dark at the rim."""
    width, height = 896, 608
    billow = np.zeros((1024, 1024))
    for k, (low, high, weight) in enumerate(((3, 9, 1.0), (8, 26, 0.55), (22, 80, 0.26))):
        billow += np.abs(textures.cloud(200 + k, low, high, across=1.5, slope=1.1, size=1024) - 0.5) * 2 * weight
    billow = 1 - billow / billow.max()
    light = textures.slope(textures.cloud(205, 3, 60, across=1.5, slope=1.7, size=1024), 13)
    y, x = np.mgrid[0:height, 0:width]
    billow, light = billow[:height, :width], light[:height, :width]
    edge = np.maximum(np.abs(x + 0.5 - width / 2) / (width / 2), np.abs(y + 0.5 - height / 2) / (height / 2))
    level = (billow - 0.12) * 9.0 * light + 0.6 - np.maximum(edge - 0.7, 0) * 24
    level += BAYER[y % 8, x % 8] - 0.5
    level = np.clip(np.floor(level + 0.5), 0, len(FOG) - 1).astype(np.uint8)
    border = np.minimum(np.minimum(x, width - 1 - x), np.minimum(y, height - 1 - y)) < 5
    level[border] = 0
    return level
