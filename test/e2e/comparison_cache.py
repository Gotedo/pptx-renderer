"""Persistent comparisons, addressed by the exact raster pair and metric implementation."""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import shutil
import tempfile
import threading
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
import PIL
import scipy
import skimage
from PIL import Image

_LOCK = threading.RLock()
_VERSION = re.compile(r"[a-f0-9]{64}\Z")
_REQUIRED = {
    "visual": ("ssim", "mae", "color_hist_corr"),
    "foreground": ("fg_iou", "fg_iou_tolerant", "chamfer_score"),
}


def digest_json(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()).hexdigest()


@lru_cache(maxsize=1)
def algorithm_version() -> str:
    here = Path(__file__).resolve().parent
    return digest_json({
        "schema": 1,
        "implementation": [hashlib.sha256(p.read_bytes()).hexdigest() for p in
                           (Path(__file__), here / "oracle" / "metrics.py")],
        "libraries": [cv2.__version__, np.__version__, PIL.__version__, scipy.__version__, skimage.__version__],
    })


def image_digest(image: np.ndarray) -> str:
    if image.dtype != np.uint8 or image.ndim != 3 or image.shape[2] != 3:
        raise ValueError("Comparison requires RGB uint8 images")
    h = hashlib.sha256(json.dumps(list(image.shape)).encode())
    h.update(image.tobytes(order="C"))
    return h.hexdigest()


def make_diff_heatmap(img1: np.ndarray, img2: np.ndarray) -> np.ndarray:
    h, w = min(img1.shape[0], img2.shape[0]), min(img1.shape[1], img2.shape[1])
    diff = cv2.absdiff(cv2.resize(img1, (w, h)), cv2.resize(img2, (w, h)))
    gray = cv2.cvtColor(diff, cv2.COLOR_RGB2GRAY)
    return cv2.cvtColor(cv2.applyColorMap(gray, cv2.COLORMAP_JET), cv2.COLOR_BGR2RGB)


class ComparisonCache:
    def __init__(self, root: Path):
        self.root = root

    def _record(self, version: str, namespace=None, *, current_algorithm=True):
        if not _VERSION.fullmatch(version):
            return None
        folder = self.root / "pairs" / version
        try:
            record = json.loads((folder / "metrics.json").read_text())
            if record["version"] != version or (current_algorithm and record["algorithm"] != algorithm_version()):
                return None
            if namespace is not None and record["namespace"] != namespace:
                return None
            for group, keys in _REQUIRED.items():
                if any(not isinstance(record[group][key], (float, int)) or
                       not math.isfinite(record[group][key]) for key in keys):
                    return None
            for name in ("reference", "candidate", "diff"):
                data = (folder / f"{name}.png").read_bytes()
                if hashlib.sha256(data).hexdigest() != record["pngHashes"][name]:
                    return None
            return record
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def image_path(self, version: str, namespace, kind="diff") -> Path | None:
        if kind not in {"reference", "candidate", "diff"}:
            return None
        with _LOCK:
            if self._record(version, namespace, current_algorithm=False) is None:
                return None
            return self.root / "pairs" / version / f"{kind}.png"

    def compare(self, namespace, reference: np.ndarray, candidate: np.ndarray, compute):
        inputs = {"reference": image_digest(reference), "candidate": image_digest(candidate)}
        version = digest_json({"namespace": namespace, "inputs": inputs, "algorithm": algorithm_version()})
        with _LOCK:
            record = self._record(version, namespace)
            if record is not None and record["inputs"] == inputs:
                os.utime(self.root / "pairs" / version / "metrics.json", None)
                return {**record, "hit": True}
            # Only one thread computes/publishes a given pair. Publish the complete
            # directory in one rename so readers never see a partial heatmap.
            visual, foreground = compute(reference, candidate)
            record = {"version": version, "algorithm": algorithm_version(), "namespace": namespace,
                      "inputs": inputs, "visual": visual, "foreground": foreground, "pngHashes": {}}
            pairs = self.root / "pairs"
            pairs.mkdir(parents=True, exist_ok=True)
            staging = Path(tempfile.mkdtemp(prefix=".pending-", dir=pairs))
            try:
                for name, image in (("reference", reference), ("candidate", candidate),
                                    ("diff", make_diff_heatmap(reference, candidate))):
                    path = staging / f"{name}.png"
                    Image.fromarray(image).save(path)
                    record["pngHashes"][name] = hashlib.sha256(path.read_bytes()).hexdigest()
                (staging / "metrics.json").write_text(json.dumps(record, allow_nan=False))
                dest = pairs / version
                if dest.exists():
                    shutil.rmtree(dest)  # Only this cache's corrupt entry.
                staging.rename(dest)
            finally:
                if staging.exists():
                    shutil.rmtree(staging)
            self._prune(version)
            return {**record, "hit": False}

    def save_evaluation(self, version: str, result: dict):
        folder = self.root / "evaluations"
        folder.mkdir(parents=True, exist_ok=True)
        with _LOCK:
            fd, temporary = tempfile.mkstemp(prefix=".pending-", dir=folder)
            try:
                with os.fdopen(fd, "w") as stream:
                    json.dump(result, stream, allow_nan=False)
                os.replace(temporary, folder / f"{version}.json")
            finally:
                Path(temporary).unlink(missing_ok=True)

    def load_evaluation(self, version: str):
        if not _VERSION.fullmatch(version):
            return None
        with _LOCK:
            try:
                result = json.loads((self.root / "evaluations" / f"{version}.json").read_text())
                if result["cache"]["version"] != version or result.get("evaluationErrorCount"):
                    return None
                for row in result["perSlide"]:
                    if row.get("ssim") is not None and self._record(row["diffVersion"]) is None:
                        return None
                return result
            except (OSError, ValueError, KeyError, TypeError):
                return None

    def _prune(self, keep: str):
        # Bound this owned dev cache; keep the newest pair even if it alone is large.
        budget = max(1, int(os.getenv("PPTX_E2E_COMPARISON_CACHE_MB", "1024"))) * 1024 * 1024
        entries = []
        for folder in (self.root / "pairs").iterdir():
            if not folder.is_dir() or not _VERSION.fullmatch(folder.name):
                continue
            files = list(folder.iterdir())
            entries.append((folder, sum(p.stat().st_size for p in files),
                            (folder / "metrics.json").stat().st_mtime_ns))
        total = sum(entry[1] for entry in entries)
        for folder, size, _ in sorted(entries, key=lambda entry: entry[2]):
            if total <= budget:
                break
            if folder.name != keep:
                shutil.rmtree(folder)
                total -= size
        # Evaluation manifests are small but can outlive evicted raster pairs.
        manifests = sorted((self.root / "evaluations").glob("*.json"), key=lambda p: p.stat().st_mtime_ns)
        for path in manifests[:-256]:
            path.unlink(missing_ok=True)
