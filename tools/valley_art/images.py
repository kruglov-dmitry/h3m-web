"""Pictures in and out of numpy, through ImageMagick."""

import hashlib
import pickle
import subprocess
import tempfile
from pathlib import Path

import numpy as np


def save(path, array, *options):
    """array is rows × columns × 3 or 4, in [0, 1] or bytes."""
    data = array if array.dtype == np.uint8 else (np.clip(array, 0, 1) * 255 + 0.5).astype(np.uint8)
    kind = "rgba" if data.shape[2] == 4 else "rgb"
    size = f"{data.shape[1]}x{data.shape[0]}"
    subprocess.run(["magick", "-size", size, "-depth", "8", f"{kind}:-", *options, str(path)], input=data.tobytes(), check=True)


def load(path, *options):
    size = subprocess.run(["magick", str(path), *options, "-format", "%w %h", "info:"], capture_output=True, text=True, check=True)
    columns, rows = map(int, size.stdout.split())
    raw = subprocess.run(["magick", str(path), *options, "-depth", "8", "rgba:-"], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(rows, columns, 4) / 255.0


def kept(code, make):
    """What make returns, remembered between runs under the code it follows from."""
    home = Path(tempfile.gettempdir()) / "valley-art-cache"
    path = home / hashlib.sha256(code.encode()).hexdigest()
    if not path.exists():
        home.mkdir(exist_ok=True)
        part = path.with_suffix(".part")
        part.write_bytes(pickle.dumps(make()))
        part.replace(path)
    return pickle.loads(path.read_bytes())
