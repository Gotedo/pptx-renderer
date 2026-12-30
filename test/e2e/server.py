"""
FastAPI dev server for PPTX renderer E2E evaluation.

Serves static files, proxies to Vite for HMR, and provides
evaluation APIs that use Playwright + scikit-image for server-side
visual comparison (avoiding browser canvas taint issues).

Usage:
    cd e2e && python server.py
    # Requires Vite running on port 5173: npx vite (from project root)
"""

import asyncio
import io
import json
import logging
import os
import sys
import shutil
from zipfile import ZipFile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

import cv2
import fitz  # PyMuPDF
import httpx
import numpy as np
import uvicorn
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from PIL import Image
from playwright.async_api import async_playwright
from pydantic import BaseModel, Field
from skimage.metrics import structural_similarity as ssim

# ---------------------------------------------------------------------------
# Paths
# ---------------------------------------------------------------------------

E2E_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = E2E_DIR.parent.parent
TESTDATA_DIR = E2E_DIR / "testdata"
REPORTS_DIR = E2E_DIR / "reports"
REPORTS_DIR.mkdir(parents=True, exist_ok=True)
ORACLE_REPORTS_DIR = REPORTS_DIR / "oracle-failures"
ORACLE_REPORTS_DIR.mkdir(parents=True, exist_ok=True)
MANUAL_REVIEW_PATH = ORACLE_REPORTS_DIR / "manual-review.json"
SUPPORT_CATALOG_PATH = ORACLE_REPORTS_DIR / "support-catalog.json"
ORACLE_CASES_DIR = E2E_DIR / "oracle" / "cases-full"

# Add e2e dir to path so we can import local modules
sys.path.insert(0, str(E2E_DIR))

import testdata_paths as tdp  # noqa: E402
from evaluation_progress import EvaluationProgressStore  # noqa: E402
from comparison_cache import ComparisonCache, algorithm_version, digest_json  # noqa: E402
from review_preparation import (  # noqa: E402
    ReviewPreparer, file_state, renderer_files, renderer_identity, host_font_files, selected_review_files,
)
from extract_ground_truth import extract_ground_truth  # noqa: E402
from oracle.chart_metrics import (  # noqa: E402
    compute_cartesian_chart_metrics,
    extract_cartesian_chart_profiles,
)
from oracle.metrics import (  # noqa: E402
    compute_foreground_shape_metrics,
    compute_visual_metrics,
)
from oracle.provenance import collect_evaluation_provenance, fingerprint_file  # noqa: E402
from oracle.support_catalog import (  # noqa: E402
    load_or_init_support_catalog,
    merge_case_results_into_catalog,
    save_support_catalog,
)
from oracle.triage import classify_case_outcome  # noqa: E402
from test_visual import build_slide_to_pdf_mapping  # noqa: E402

# ---------------------------------------------------------------------------
# Config
# ---------------------------------------------------------------------------

PYTHON_SERVER_PORT = int(os.getenv("PPTX_E2E_API_PORT", "8080"))
VITE_SERVER_URL = os.getenv("PPTX_E2E_VITE_SERVER_URL", "http://localhost:5173").rstrip("/")
VISUAL_EVAL_THRESHOLDS = {
    "ssim": 0.95,
    "color_hist_corr": 0.80,
}
BROWSER_CSS_DPI = 96
PDF_RASTER_DPI = int(os.getenv("PPTX_E2E_PDF_DPI", "150"))
if PDF_RASTER_DPI <= 0:
    raise ValueError("PPTX_E2E_PDF_DPI must be a positive integer")
# Warning threshold: shapes below this SSIM are flagged for human review
# but do NOT auto-fail.  Catches subtle dark-on-dark internal detail bugs
# (e.g. action button shrunken icons) that pixel metrics cannot reliably
# distinguish from correct-but-complex renders (3D gradients, etc.).
SSIM_WARNING_THRESHOLD = 0.99
ORACLE_MISMATCH_CURRENT_SSIM_MAX = 0.50
ORACLE_MISMATCH_CANDIDATE_SSIM_MIN = 0.70
ORACLE_MISMATCH_MIN_DELTA = 0.20
ORACLE_MISMATCH_NEIGHBOR_RADIUS = 2

# ---------------------------------------------------------------------------
# FastAPI app
# ---------------------------------------------------------------------------

app = FastAPI(title="PPTX Renderer Dev Server")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

# ---------------------------------------------------------------------------
# Singleton Playwright browser (lazy init)
# ---------------------------------------------------------------------------

_browser = None
_playwright = None
_browser_init_lock = asyncio.Lock()


def _browser_is_connected(browser) -> bool:
    if browser is None:
        return False
    try:
        return bool(browser.is_connected())
    except Exception:
        return False


async def _close_browser_unlocked():
    global _browser, _playwright
    browser = _browser
    playwright = _playwright
    _browser = None
    _playwright = None
    if browser is not None:
        try:
            await browser.close()
        except Exception:
            pass
    if playwright is not None:
        try:
            await playwright.stop()
        except Exception:
            pass


async def get_browser():
    global _browser, _playwright
    if _browser_is_connected(_browser):
        return _browser

    async with _browser_init_lock:
        if _browser_is_connected(_browser):
            return _browser
        await _close_browser_unlocked()
        playwright = await async_playwright().start()
        launch_options = {"headless": True}
        if channel := os.getenv("PPTX_E2E_BROWSER_CHANNEL", "").strip():
            launch_options["channel"] = channel
        try:
            browser = await playwright.chromium.launch(**launch_options)
        except BaseException:
            await playwright.stop()
            raise
        _playwright = playwright
        _browser = browser
    return _browser


async def close_browser():
    async with _browser_init_lock:
        await _close_browser_unlocked()


def _evaluation_errors(per_slide: list[dict]) -> list[dict]:
    return [
        {
            "slideIdx": slide.get("slideIdx"),
            "error": str(slide["error"]).strip() or "Unknown slide evaluation error",
        }
        for slide in per_slide
        if "error" in slide
    ]


def _cartesian_chart_evidence(
    reference: np.ndarray,
    candidate: np.ndarray,
    profile: dict,
    *,
    oracle_mismatch: dict | None = None,
) -> dict:
    if oracle_mismatch is not None:
        return {
            "evaluable": False,
            "reason": "oracle-ground-truth-mismatch",
        }
    if not profile.get("evaluable"):
        return dict(profile)
    try:
        return compute_cartesian_chart_metrics(reference, candidate, profile)
    except Exception as error:
        return {
            "evaluable": False,
            "reason": "metric-error",
            "error": str(error).strip() or type(error).__name__,
        }


# ---------------------------------------------------------------------------
# Evaluation cache
# ---------------------------------------------------------------------------

_eval_cache: dict[str, dict] = {}
_eval_progress = EvaluationProgressStore()
_evaluation_lock = asyncio.Lock()
_running_evaluations: dict[str, dict] = {}
_watched_review_cases: set[tuple[str, str | None]] = set()
_review_preparer = None
MANUAL_REVIEW_ALLOWED_VERDICTS = {"supported", "unsupported", "unsure"}


class ManualReviewPayload(BaseModel):
    test_file: str = Field(min_length=1)
    slide_idx: int = Field(ge=0)
    verdict: str = Field(min_length=1)
    note: str = ""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _ensure_relative_to(path: Path, root: Path) -> None:
    try:
        path.relative_to(root)
    except ValueError as exc:
        raise HTTPException(400, "Path escapes the allowed testdata directory") from exc


def _safe_child_path(root: Path, child_path: str) -> Path:
    if "\x00" in child_path:
        raise HTTPException(400, "Invalid path")
    resolved_root = root.resolve()
    resolved_path = (root / child_path).resolve()
    _ensure_relative_to(resolved_path, resolved_root)
    return resolved_path


def _validate_case_stem(test_file: str) -> str:
    stem = test_file.strip()
    if not stem or stem in {".", ".."} or "\x00" in stem:
        raise HTTPException(400, "Invalid test file")
    if "/" in stem or "\\" in stem:
        raise HTTPException(400, "Invalid test file")
    return stem


def _validate_font_profile_ref(value) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ValueError("Font profile must be a local testdata-relative JSON path")
    value = value.strip()
    if not value:
        return None
    allowed_chars = frozenset(
        "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789._-/"
    )
    if (
        "\x00" in value
        or Path(value).is_absolute()
        or "://" in value
        or ".." in Path(value).parts
        or any(char not in allowed_chars for char in value)
        or not value.endswith(".json")
    ):
        raise ValueError("PPTX_E2E_FONT_PROFILE must be a local testdata-relative JSON path")
    return value


def _configured_font_profile_ref() -> str | None:
    return _validate_font_profile_ref(os.getenv("PPTX_E2E_FONT_PROFILE", ""))


def _case_font_profile_ref(test_file: str, source: str | None) -> str | None:
    test_file = _validate_case_stem(test_file)
    if configured := _configured_font_profile_ref():
        return configured
    config_path = _safe_child_path(
        TESTDATA_DIR, f"{_testdata_subdir(source)}/{test_file}/render-config.json"
    )
    if not config_path.exists():
        return None
    config = json.loads(config_path.read_text(encoding="utf-8"))
    if not isinstance(config, dict) or config.get("version") != 1:
        raise ValueError("Case render configuration requires version=1")
    return _validate_font_profile_ref(config.get("fontProfile"))


@app.get("/api/render-profile/{test_file}")
def render_profile(test_file: str, source: str | None = Query(None)):
    try:
        return {"fontProfile": _case_font_profile_ref(test_file, source)}
    except ValueError as exc:
        raise HTTPException(400, f"Invalid case render configuration: {exc}") from exc


def _load_manual_review_store() -> dict:
    if MANUAL_REVIEW_PATH.exists():
        try:
            data = json.loads(MANUAL_REVIEW_PATH.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                data.setdefault("entries", {})
                return data
        except json.JSONDecodeError:
            pass
    return {"version": 1, "entries": {}}


def _save_manual_review_store(store: dict) -> Path:
    MANUAL_REVIEW_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = dict(store)
    payload["updated_at"] = _utc_now_iso()
    MANUAL_REVIEW_PATH.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
    return MANUAL_REVIEW_PATH


def _manual_entries_for_test_file(store: dict, test_file: str) -> list[dict]:
    rows = []
    for entry in (store.get("entries", {}) or {}).values():
        if not isinstance(entry, dict):
            continue
        if entry.get("test_file") != test_file:
            continue
        rows.append(entry)
    rows.sort(key=lambda row: int(row.get("slide_idx", 0)))
    return rows


def _sync_support_catalog_from_manual_feedback(test_file: str, verdict: str, note: str) -> str | None:
    if verdict not in {"supported", "unsupported"}:
        return None
    if not (ORACLE_CASES_DIR / f"{test_file}.json").exists():
        return None

    catalog = load_or_init_support_catalog(SUPPORT_CATALOG_PATH, ORACLE_CASES_DIR)
    merge_case_results_into_catalog(
        catalog,
        [
            {
                "case": test_file,
                "passed": verdict == "supported",
                "reasons": [f"manual:{verdict}" + (f":{note}" if note else "")],
            }
        ],
    )
    save_support_catalog(SUPPORT_CATALOG_PATH, catalog)
    return "supported" if verdict == "supported" else "unsupported"

# ---------------------------------------------------------------------------
# Reusable helpers (async wrappers around test_visual functions)
# ---------------------------------------------------------------------------

PAGE_TIMEOUT_MS = 120_000
SLIDE_CAPTURE_SELECTOR = "#slide-container .slide-wrapper > div"


def pdf_page_to_image(pdf_path: Path, page_idx: int, dpi: int = PDF_RASTER_DPI) -> np.ndarray:
    doc = fitz.open(str(pdf_path))
    page = doc[page_idx]
    pix = page.get_pixmap(dpi=dpi)
    img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
    doc.close()
    return np.array(img)


def png_slide_to_image(png_path: Path) -> np.ndarray:
    """Load a PNG ground-truth image exported directly by PowerPoint via Slide.Export."""
    img = Image.open(png_path).convert("RGB")
    return np.array(img)


def _classify_oracle_page_mismatch(
    current_score: float,
    pdf_page_idx: int,
    candidate_scores: dict[int, float],
) -> dict | None:
    """Detect likely PDF/PPTX ground-truth page drift without masking renderer bugs."""
    if current_score >= ORACLE_MISMATCH_CURRENT_SSIM_MAX:
        return None
    if not candidate_scores:
        return None

    candidate_page, candidate_score = max(candidate_scores.items(), key=lambda item: item[1])
    if candidate_score < ORACLE_MISMATCH_CANDIDATE_SSIM_MIN:
        return None
    if candidate_score - current_score < ORACLE_MISMATCH_MIN_DELTA:
        return None

    return {
        "currentPdfPage": pdf_page_idx,
        "currentSsim": round(float(current_score), 4),
        "candidatePdfPage": candidate_page,
        "candidateSsim": round(float(candidate_score), 4),
    }


def _capture_device_scale_factor(using_png_ground_truth: bool) -> float:
    if using_png_ground_truth:
        return 1.0
    return PDF_RASTER_DPI / BROWSER_CSS_DPI


def _capture_profile() -> dict[str, float | int]:
    return {
        "browserCssDpi": BROWSER_CSS_DPI,
        "pdfRasterDpi": PDF_RASTER_DPI,
        "pdfDeviceScaleFactor": _capture_device_scale_factor(False),
        "pngDeviceScaleFactor": _capture_device_scale_factor(True),
    }


_FONT_PROFILE_UNSET = object()


async def screenshot_slide(
    browser,
    test_file: str,
    slide_idx: int,
    source: str | None = None,
    *,
    device_scale_factor: float = 1.0,
    font_profile_ref=_FONT_PROFILE_UNSET,
) -> np.ndarray:
    test_file = _validate_case_stem(test_file)
    for attempt in range(2):
        ctx = await browser.new_context(
            viewport={"width": 1920, "height": 1080},
            device_scale_factor=device_scale_factor,
        )
        page = await ctx.new_page()
        page.set_default_timeout(PAGE_TIMEOUT_MS)
        try:
            url = _render_slide_url(test_file, slide_idx, source, font_profile_ref=font_profile_ref)
            await page.goto(url)
            await page.wait_for_function(
                "() => window.__renderDone === true || window.__renderError !== undefined",
                timeout=PAGE_TIMEOUT_MS,
            )
            error = await page.evaluate("() => window.__renderError")
            if error:
                raise RuntimeError(
                    f"Render failed for {test_file} slide {slide_idx}: {error}"
                )
            # Capture rendered slide only; avoid container padding/shadows that pollute SSIM.
            target = page.locator(SLIDE_CAPTURE_SELECTOR)
            if await target.count() == 0:
                target = page.locator("#slide-container")
            screenshot_bytes = await target.first.screenshot()
            img = Image.open(io.BytesIO(screenshot_bytes))
            return np.array(img.convert("RGB"))
        except RuntimeError as error:
            retryable = "Visual output did not stabilize within" in str(error)
            if attempt > 0 or not retryable:
                raise
        finally:
            await page.close()
            await ctx.close()

    raise RuntimeError(f"Render failed for {test_file} slide {slide_idx}")


def compute_ssim(img1: np.ndarray, img2: np.ndarray) -> float:
    h = min(img1.shape[0], img2.shape[0])
    w = min(img1.shape[1], img2.shape[1])
    if h < 10 or w < 10:
        return 0.0
    pil1 = Image.fromarray(img1).resize((w, h), Image.LANCZOS)
    pil2 = Image.fromarray(img2).resize((w, h), Image.LANCZOS)
    arr1 = np.array(pil1)
    arr2 = np.array(pil2)
    win_size = min(7, h, w)
    if win_size % 2 == 0:
        win_size -= 1
    if win_size < 3:
        win_size = 3
    score = ssim(arr1, arr2, channel_axis=2, win_size=win_size)
    return float(score)


def make_diff_heatmap(img1: np.ndarray, img2: np.ndarray) -> np.ndarray:
    h = min(img1.shape[0], img2.shape[0])
    w = min(img1.shape[1], img2.shape[1])
    r1 = cv2.resize(img1, (w, h))
    r2 = cv2.resize(img2, (w, h))
    diff = cv2.absdiff(r1, r2)
    gray_diff = cv2.cvtColor(diff, cv2.COLOR_RGB2GRAY)
    heatmap = cv2.applyColorMap(gray_diff, cv2.COLORMAP_JET)
    return cv2.cvtColor(heatmap, cv2.COLOR_BGR2RGB)


def numpy_to_png(arr: np.ndarray) -> bytes:
    img = Image.fromarray(arr)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _save_image(arr: np.ndarray, path: Path):
    Image.fromarray(arr).save(str(path))


def _render_artifacts(reference_path: Path, candidate_path: Path) -> dict:
    """Fingerprint the exact raster pair used for one visual metric row."""
    return {
        "reference": fingerprint_file(reference_path, PROJECT_ROOT),
        "candidate": fingerprint_file(candidate_path, PROJECT_ROOT),
    }


def _testdata_subdir(source: str | None) -> str:
    return "windows-cases" if source == "windows" else "cases"


def _render_slide_url(test_file: str, slide_idx: int, source: str | None, *, font_profile_ref=_FONT_PROFILE_UNSET) -> str:
    subdir = _testdata_subdir(source)
    url = (
        f"{VITE_SERVER_URL}/test/pages/render-slide.html?"
        f"file=testdata/{subdir}/{test_file}/source.pptx&slide={slide_idx}"
    )
    pinned = font_profile_ref is not _FONT_PROFILE_UNSET
    profile_ref = (
        _validate_font_profile_ref(font_profile_ref)
        if pinned else _case_font_profile_ref(test_file, source)
    )
    if profile_ref:
        url += f"&fontProfile={quote(profile_ref, safe='')}"
    elif pinned:
        # An explicit empty value pins host fonts if the case config changes mid-run.
        url += "&fontProfile="
    return url


def _report_prefix(test_file: str, source: str | None) -> str:
    return f"win_{test_file}" if source == "windows" else test_file


def _cache_key(test_file: str, source: str | None) -> str:
    return f"win:{test_file}" if source == "windows" else test_file


def get_test_files(source: str | None = None) -> list[str]:
    return [s for s in tdp.list_cases(source) if tdp.ground_truth_pdf(s, source).exists()]


def get_pdf_page_count(pdf_path: Path) -> int:
    doc = fitz.open(str(pdf_path))
    count = doc.page_count
    doc.close()
    return count


# ---------------------------------------------------------------------------
# Vite Proxy — reverse proxy strategy:
#   /api/*      → handled by FastAPI routes
#   /testdata/* → served directly (large binaries)
#   everything else → proxy to Vite (HTML transform, HMR, TS, bare imports)
# ---------------------------------------------------------------------------

_http_client: httpx.AsyncClient | None = None


async def get_http_client() -> httpx.AsyncClient:
    global _http_client
    if _http_client is None:
        # trust_env=False: skip system/env proxy (e.g. Stash on macOS)
        _http_client = httpx.AsyncClient(timeout=60.0, trust_env=False)
    return _http_client


# Paths that Python server handles directly (not proxied)
PYTHON_HANDLED_PREFIXES = ("/api/", "/testdata/")
VITE_PROXY_REQUEST_HEADERS = (
    "accept",
    "accept-language",
    "user-agent",
    "range",
    "if-none-match",
    "if-modified-since",
)


def _vite_proxy_headers(headers) -> dict[str, str]:
    return {
        name: value
        for name in VITE_PROXY_REQUEST_HEADERS
        if (value := headers.get(name)) is not None
    }


@app.middleware("http")
async def vite_proxy_middleware(request, call_next):
    path = request.url.path
    # Let FastAPI handle API and testdata routes
    if any(path.startswith(prefix) for prefix in PYTHON_HANDLED_PREFIXES):
        return await call_next(request)

    # Everything else → proxy to Vite
    client = await get_http_client()
    target_url = f"{VITE_SERVER_URL}{path}"
    if request.url.query:
        target_url += f"?{request.url.query}"
    try:
        resp = await client.get(target_url, headers=_vite_proxy_headers(request.headers))
        # Filter out hop-by-hop headers
        headers = {
            k: v for k, v in resp.headers.items()
            if k.lower() not in ("transfer-encoding", "connection")
        }
        return Response(
            content=resp.content,
            status_code=resp.status_code,
            headers=headers,
        )
    except httpx.ConnectError:
        return JSONResponse(
            {"error": "Vite server not running. Start it with: npx vite"},
            status_code=502,
        )


# ---------------------------------------------------------------------------
# API: Evaluation
# ---------------------------------------------------------------------------

def _comparison_cache() -> ComparisonCache:
    return ComparisonCache(REPORTS_DIR / "comparison-cache")


def _publish_legacy_artifacts(test_file: str, source: str | None, slide_idx: int, comparison: dict):
    """Keep the established report filenames available to offline review scripts."""
    import hashlib
    prefix = _report_prefix(test_file, source)
    for kind, suffix in (("reference", "pdf"), ("candidate", "html"), ("diff", "diff")):
        target = REPORTS_DIR / f"{prefix}_slide{slide_idx}_{suffix}.png"
        if target.exists() and hashlib.sha256(target.read_bytes()).hexdigest() == comparison["pngHashes"][kind]:
            continue
        original = REPORTS_DIR / "comparison-cache/pairs" / comparison["version"] / f"{kind}.png"
        shutil.copyfile(original, target)


def _comparison_namespace(test_file: str, source: str | None, slide_idx: int) -> dict:
    return {"case": test_file, "source": "windows" if source == "windows" else "default", "slide": slide_idx}


def _review_watch_signature(test_file: str, source: str | None) -> str:
    folder = tdp.source_pptx(test_file, source).parent
    paths = [folder / "source.pptx", folder / "ground-truth.pdf", folder / "render-config.json"]
    paths.extend((folder / "slides").glob("*.png"))
    paths.extend(renderer_files(PROJECT_ROOT))
    paths.extend(host_font_files())
    paths.extend([Path(__file__), E2E_DIR / "comparison_cache.py", E2E_DIR / "oracle/metrics.py"])
    if ref := _case_font_profile_ref(test_file, source):
        profile = _safe_child_path(TESTDATA_DIR, ref)
        paths.append(profile)
        for face in json.loads(profile.read_text())["fontFaces"]:
            # Match provenance: licensed local font symlinks are permitted.
            paths.append(TESTDATA_DIR / face["path"])
    return file_state(paths)


def _can_cache_render(pptx_path: Path) -> bool:
    # Network-linked content has no local version to watch. Still cache its exact
    # raster comparisons, but take fresh captures for every evaluation.
    from xml.etree import ElementTree
    try:
        with ZipFile(pptx_path) as package:
            for name in package.namelist():
                if name.endswith('.rels'):
                    for rel in ElementTree.fromstring(package.read(name)):
                        if rel.get('TargetMode', '').lower() == 'external' and not rel.get('Type', '').endswith('/hyperlink'):
                            return False
    except Exception:
        return False
    return True


async def _discover_review_cases():
    selected = selected_review_files(os.getenv("PPTX_E2E_PREWARM_FILES"))
    cases = {key for key in _watched_review_cases if selected is None or key[0] in selected}
    for source in (None, "windows"):
        for name in tdp.list_cases(source):
            if selected is not None and name not in selected:
                continue
            # Do not launch thousands of generated oracle cases in the background.
            if (selected is not None or "oracle-" not in name) and (tdp.has_png_ground_truth(name, source) or tdp.ground_truth_pdf(name, source).exists()):
                cases.add((name, source))
    return cases


async def _prepare_review_case(key):
    async with httpx.AsyncClient(timeout=3) as client:
        response = await client.get(f"{VITE_SERVER_URL}/test/pages/render-slide.html")
        response.raise_for_status()
    return await evaluate_file(key[0], key[1])


async def _review_case_version(key):
    return await asyncio.to_thread(_review_watch_signature, key[0], key[1])


@app.on_event("startup")
async def start_review_preparation():
    global _review_preparer
    if os.getenv("PPTX_E2E_PREWARM", "1").strip() == "0":
        return
    selected = selected_review_files(os.getenv("PPTX_E2E_PREWARM_FILES"))
    logging.getLogger("uvicorn.error").info(
        "Background SSIM scope: %s",
        ', '.join(sorted(selected)) if selected is not None else 'all representative documents and explicitly watched oracle cases',
    )
    _review_preparer = ReviewPreparer(_discover_review_cases, _review_case_version, _prepare_review_case)
    _review_preparer.start()


@app.get("/api/review-readiness/{test_file}")
async def review_readiness(test_file: str, source: str | None = Query(None)):
    test_file = _validate_case_stem(test_file)
    key = (test_file, "windows" if source == "windows" else None)
    selected = selected_review_files(os.getenv("PPTX_E2E_PREWARM_FILES"))
    if _review_preparer is None or selected is not None and test_file not in selected:
        return {"status": "manual", "backgroundEnabled": False}
    _watched_review_cases.add(key)
    state = _review_preparer.states.get(key) if _review_preparer else None
    current = await _review_case_version(key) if state else None
    return {"status": "ready" if state and state["complete"] == current else "preparing",
            "backgroundEnabled": _review_preparer is not None}


@app.post("/api/evaluate/{test_file}")
async def evaluate_file(test_file: str, source: str | None = Query(None), evaluation_id: str | None = None, prepared_only: bool = False):
    test_file = _validate_case_stem(test_file)
    if evaluation_id is not None:
        _validate_evaluation_id(evaluation_id)
    _watched_review_cases.add((test_file, "windows" if source == "windows" else None))
    if prepared_only:
        return await _evaluate_file(test_file, source, None, prepared_only=True)
    key = _cache_key(test_file, source)
    running = _running_evaluations.get(key)
    attached = running is not None and evaluation_id is not None
    if attached:
        try:
            _eval_progress.begin(key, evaluation_id, running["slideCount"], running["provenance"], running["perSlide"])
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc
    async with _evaluation_lock:
        try:
            return await _evaluate_file(test_file, source, evaluation_id, progress_attached=attached)
        finally:
            _running_evaluations.pop(key, None)


async def _evaluate_file(test_file: str, source: str | None, evaluation_id: str | None, *, progress_attached=False, prepared_only=False):
    test_file = _validate_case_stem(test_file)
    if evaluation_id is not None:
        _validate_evaluation_id(evaluation_id)
    font_profile_ref = _case_font_profile_ref(test_file, source)
    pptx_path = tdp.source_pptx(test_file, source)
    pdf_path = tdp.ground_truth_pdf(test_file, source)

    if not pptx_path.exists():
        raise HTTPException(404, f"PPTX not found: {test_file}")

    # Check for PNG ground truth (preferred over PDF)
    has_png = tdp.has_png_ground_truth(test_file, source)

    if not has_png and not pdf_path.exists():
        raise HTTPException(404, f"Ground truth not found for {test_file}: need ground-truth.pdf or slides/slide1.png")

    browser = await get_browser()
    slide_to_pdf = await asyncio.to_thread(build_slide_to_pdf_mapping, pptx_path)
    num_pages = (
        await asyncio.to_thread(get_pdf_page_count, pdf_path)
        if pdf_path.exists()
        else len(slide_to_pdf)
    )
    visible_slide_indexes = [
        slide_idx for slide_idx, pdf_page_idx in enumerate(slide_to_pdf) if pdf_page_idx is not None
    ]
    png_ground_truth_paths = [
        tdp.slide_png(test_file, slide_idx + 1, source)
        for slide_idx in visible_slide_indexes
        if tdp.slide_png(test_file, slide_idx + 1, source).exists()
    ]
    if png_ground_truth_paths and len(png_ground_truth_paths) == len(visible_slide_indexes):
        ground_truth_kind = "png"
        ground_truth_paths = png_ground_truth_paths
    elif png_ground_truth_paths:
        ground_truth_kind = "mixed"
        ground_truth_paths = [*png_ground_truth_paths, pdf_path]
    else:
        ground_truth_kind = "pdf"
        ground_truth_paths = [pdf_path]

    browser_channel = os.getenv("PPTX_E2E_BROWSER_CHANNEL", "").strip()
    provenance = await asyncio.to_thread(
        collect_evaluation_provenance,
        project_root=PROJECT_ROOT,
        testdata_dir=TESTDATA_DIR,
        pptx_path=pptx_path,
        ground_truth_paths=ground_truth_paths,
        ground_truth_kind=ground_truth_kind,
        browser_name=browser_channel or "chromium",
        browser_version=browser.version,
        capture_profile=_capture_profile(),
        font_profile_ref=font_profile_ref,
    )
    watch_signature = await asyncio.to_thread(_review_watch_signature, test_file, source)
    identity = await asyncio.to_thread(renderer_identity, PROJECT_ROOT)
    provenance.setdefault("renderer", {})["content"] = identity
    implementation = [Path(__file__), E2E_DIR / "test_visual.py", E2E_DIR / "comparison_cache.py", *sorted((E2E_DIR / "oracle").glob("*.py"))]
    import hashlib
    provenance.setdefault("runtime", {})["evaluationImplementationSha256"] = digest_json([
        [str(path.relative_to(E2E_DIR)), hashlib.sha256(path.read_bytes()).hexdigest()] for path in implementation
    ])
    # Git metadata describes the original capture, but committing identical bytes
    # must not make a prepared render cold. Content/runtime/input hashes still
    # version reuse; cached results retain their actual capture provenance.
    cache_provenance = {
        **provenance,
        "renderer": {name: value for name, value in provenance["renderer"].items()
                     if name not in {"revision", "dirty"}},
    }
    version = digest_json({"provenance": cache_provenance, "algorithm": algorithm_version(), "vite": VITE_SERVER_URL})
    can_cache_render = await asyncio.to_thread(_can_cache_render, pptx_path)
    cache = _comparison_cache()
    cached = await asyncio.to_thread(cache.load_evaluation, version) if can_cache_render else None
    if cached is not None and watch_signature == await asyncio.to_thread(_review_watch_signature, test_file, source):
        cached["cache"] = {**cached["cache"], "hit": True}
        for row in cached["perSlide"]:
            if row.get("diffVersion"):
                row["comparisonCacheHit"] = True
        if evaluation_id is not None:
            if not progress_attached:
                try:
                    _eval_progress.begin(_cache_key(test_file, source), evaluation_id, len(slide_to_pdf), cached["provenance"], [])
                except ValueError as exc:
                    raise HTTPException(409, str(exc)) from exc
            _eval_progress.finish(_cache_key(test_file, source), evaluation_id, cached)
        _eval_cache[_cache_key(test_file, source)] = cached
        return cached
    if prepared_only:
        return Response(status_code=204, headers={"Cache-Control": "no-store"})
    try:
        cartesian_chart_profiles = await asyncio.to_thread(
            extract_cartesian_chart_profiles,
            pptx_path,
        )
    except Exception:
        cartesian_chart_profiles = {}

    per_slide = []
    _running_evaluations[_cache_key(test_file, source)] = {"slideCount": len(slide_to_pdf), "provenance": provenance, "perSlide": per_slide}
    if evaluation_id is not None:
        try:
            _eval_progress.begin(_cache_key(test_file, source), evaluation_id,
                                 len(slide_to_pdf), provenance, per_slide, replace_existing=progress_attached)
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc
    ssim_scores = []
    mae_scores = []
    fg_iou_scores = []
    fg_iou_tolerant_scores = []
    chamfer_scores = []
    color_hist_corr_scores = []
    oracle_mismatch_count = 0

    for slide_idx, pdf_page_idx in enumerate(slide_to_pdf):
        if pdf_page_idx is None:
            per_slide.append({
                "slideIdx": slide_idx,
                "pdfPage": None,
                "ssim": None,
                "hidden": True,
            })
            continue
        if pdf_page_idx >= num_pages:
            break

        if watch_signature != await asyncio.to_thread(_review_watch_signature, test_file, source):
            raise HTTPException(409, "Review inputs changed during preparation; the newest version will be prepared automatically")
        try:
            # Prefer PNG ground truth (direct PowerPoint export, no PDF intermediate)
            png_gt_path = tdp.slide_png(test_file, slide_idx + 1, source)
            if png_gt_path.exists():
                using_png_ground_truth = True
                gt_img = await asyncio.to_thread(png_slide_to_image, png_gt_path)
            else:
                using_png_ground_truth = False
                gt_img = await asyncio.to_thread(pdf_page_to_image, pdf_path, pdf_page_idx)
            capture_device_scale_factor = _capture_device_scale_factor(using_png_ground_truth)
            html_img = await screenshot_slide(
                browser,
                test_file,
                slide_idx,
                source,
                device_scale_factor=capture_device_scale_factor,
                font_profile_ref=font_profile_ref,
            )
            comparison = await asyncio.to_thread(
                cache.compare, _comparison_namespace(test_file, source, slide_idx), gt_img, html_img,
                lambda reference, candidate: (compute_visual_metrics(reference, candidate), compute_foreground_shape_metrics(reference, candidate)),
            )
            visual, fg = comparison["visual"], comparison["foreground"]
            await asyncio.to_thread(_publish_legacy_artifacts, test_file, source, slide_idx, comparison)
            cartesian_profile = cartesian_chart_profiles.get(slide_idx)

            score = float(visual["ssim"])
            mae = float(visual["mae"])
            color_hist_corr = float(visual["color_hist_corr"])
            fg_iou = float(fg["fg_iou"])
            fg_iou_tolerant = float(fg["fg_iou_tolerant"])
            chamfer = float(fg["chamfer_score"])

            # Immutable pair artifacts keep prior versions available to open reviewers.
            namespace = _comparison_namespace(test_file, source, slide_idx)
            diff_version = comparison["version"]
            pdf_img_path = cache.image_path(diff_version, namespace, "reference")
            html_path = cache.image_path(diff_version, namespace, "candidate")
            render_artifacts = _render_artifacts(pdf_img_path, html_path)

            oracle_mismatch = None
            if (
                not using_png_ground_truth
                and pdf_path.exists()
                and score < ORACLE_MISMATCH_CURRENT_SSIM_MAX
            ):
                candidate_scores: dict[int, float] = {}
                for delta in range(-ORACLE_MISMATCH_NEIGHBOR_RADIUS, ORACLE_MISMATCH_NEIGHBOR_RADIUS + 1):
                    candidate_page = pdf_page_idx + delta
                    if candidate_page == pdf_page_idx or candidate_page < 0 or candidate_page >= num_pages:
                        continue
                    candidate_gt_img = await asyncio.to_thread(pdf_page_to_image, pdf_path, candidate_page)
                    candidate_visual = compute_visual_metrics(candidate_gt_img, html_img)
                    candidate_scores[candidate_page] = float(candidate_visual["ssim"])
                oracle_mismatch = _classify_oracle_page_mismatch(
                    score,
                    pdf_page_idx,
                    candidate_scores,
                )

            if oracle_mismatch:
                oracle_mismatch_count += 1
                slide_result = {
                    "slideIdx": slide_idx,
                    "pdfPage": pdf_page_idx,
                    "ssim": round(score, 4),
                    "mae": round(mae, 4),
                    "colorHistCorr": round(color_hist_corr, 4),
                    "fgIou": round(fg_iou, 4),
                    "fgIouTolerant": round(fg_iou_tolerant, 4),
                    "chamferScore": round(chamfer, 4),
                    "needsReview": True,
                    "hidden": False,
                    "captureDeviceScaleFactor": capture_device_scale_factor,
                    "renderArtifacts": render_artifacts,
                    "groundTruthKind": "png" if using_png_ground_truth else "pdf",
                    "referenceSize": {"width": int(gt_img.shape[1]), "height": int(gt_img.shape[0])},
                    "captureSize": {"width": int(html_img.shape[1]), "height": int(html_img.shape[0])},
                    "diffVersion": diff_version,
                    "comparisonCacheHit": comparison["hit"],
                    "oracleMismatch": oracle_mismatch,
                    "excludedFromAverage": True,
                }
                if cartesian_profile is not None:
                    slide_result["cartesianChart"] = _cartesian_chart_evidence(
                        gt_img,
                        html_img,
                        cartesian_profile,
                        oracle_mismatch=oracle_mismatch,
                    )
                per_slide.append(slide_result)
                continue

            ssim_scores.append(score)
            mae_scores.append(mae)
            color_hist_corr_scores.append(color_hist_corr)
            fg_iou_scores.append(fg_iou)
            fg_iou_tolerant_scores.append(fg_iou_tolerant)
            chamfer_scores.append(chamfer)

            slide_result = {
                "slideIdx": slide_idx,
                "pdfPage": pdf_page_idx,
                "ssim": round(score, 4),
                "mae": round(mae, 4),
                "colorHistCorr": round(color_hist_corr, 4),
                "fgIou": round(fg_iou, 4),
                "fgIouTolerant": round(fg_iou_tolerant, 4),
                "chamferScore": round(chamfer, 4),
                "needsReview": score < SSIM_WARNING_THRESHOLD,
                "hidden": False,
                "captureDeviceScaleFactor": capture_device_scale_factor,
                "renderArtifacts": render_artifacts,
                "groundTruthKind": "png" if using_png_ground_truth else "pdf",
                "referenceSize": {"width": int(gt_img.shape[1]), "height": int(gt_img.shape[0])},
                "captureSize": {"width": int(html_img.shape[1]), "height": int(html_img.shape[0])},
                "diffVersion": diff_version,
                "comparisonCacheHit": comparison["hit"],
            }
            if cartesian_profile is not None:
                slide_result["cartesianChart"] = _cartesian_chart_evidence(
                    gt_img,
                    html_img,
                    cartesian_profile,
                )
            per_slide.append(slide_result)
        except Exception as e:
            per_slide.append({
                "slideIdx": slide_idx,
                "pdfPage": pdf_page_idx,
                "ssim": None,
                "mae": None,
                "colorHistCorr": None,
                "fgIou": None,
                "needsReview": None,
                "hidden": False,
                "error": str(e),
            })

    avg_ssim = sum(ssim_scores) / len(ssim_scores) if ssim_scores else 0.0
    avg_mae = sum(mae_scores) / len(mae_scores) if mae_scores else 0.0
    avg_color_hist_corr = sum(color_hist_corr_scores) / len(color_hist_corr_scores) if color_hist_corr_scores else 0.0
    avg_fg_iou = sum(fg_iou_scores) / len(fg_iou_scores) if fg_iou_scores else 0.0
    avg_fg_iou_tolerant = sum(fg_iou_tolerant_scores) / len(fg_iou_tolerant_scores) if fg_iou_tolerant_scores else 0.0
    avg_chamfer = sum(chamfer_scores) / len(chamfer_scores) if chamfer_scores else 0.0

    evaluation_errors = _evaluation_errors(per_slide)
    summary = {
        "ssim": avg_ssim,
        "color_hist_corr": avg_color_hist_corr,
        "fg_iou": avg_fg_iou,
    }
    if evaluation_errors:
        triage_reasons = []
        metric_reasons = []
    else:
        triage_reasons = classify_case_outcome(
            summary,
            {"ssim": VISUAL_EVAL_THRESHOLDS["ssim"]},
        )
        # Pass/fail combines spatial structure with quantization-tolerant foreground color.
        metric_reasons = []
        if avg_ssim < VISUAL_EVAL_THRESHOLDS["ssim"]:
            metric_reasons.append("metric:ssim")
        if avg_color_hist_corr < VISUAL_EVAL_THRESHOLDS["color_hist_corr"]:
            metric_reasons.append("metric:color_hist_corr")

    hard_reasons: list[str] = []
    for reason in [*metric_reasons, *triage_reasons]:
        if reason.startswith("warn:"):
            continue
        if reason not in hard_reasons:
            hard_reasons.append(reason)
    if evaluation_errors:
        hard_reasons.append("runtime:evaluation_error")

    # --- Warning layer: flag for human review (does NOT auto-fail) ---
    warning_reasons = [reason for reason in triage_reasons if reason.startswith("warn:")]
    ssim_needs_review = any(
        slide.get("needsReview") is True and not slide.get("oracleMismatch")
        for slide in per_slide
    )
    needs_review = (
        bool(evaluation_errors)
        or bool(warning_reasons)
        or ssim_needs_review
        or oracle_mismatch_count > 0
    )
    if not evaluation_errors and ssim_needs_review:
        warning_reasons.append("warn:ssim_below_review_threshold")
    if oracle_mismatch_count:
        warning_reasons.append("warn:oracle_ground_truth_mismatch")

    passed = len(hard_reasons) == 0

    result = {
        "testFile": test_file,
        "slideCount": len(slide_to_pdf),
        "visibleSlideCount": sum(1 for s in slide_to_pdf if s is not None),
        "evaluationErrorCount": len(evaluation_errors),
        "evaluationErrors": evaluation_errors,
        "oracleMismatchCount": oracle_mismatch_count,
        "avgSsim": round(avg_ssim, 4),
        "avgMae": round(avg_mae, 4),
        "avgColorHistCorr": round(avg_color_hist_corr, 4),
        "avgFgIou": round(avg_fg_iou, 4),
        "avgFgIouTolerant": round(avg_fg_iou_tolerant, 4),
        "avgChamferScore": round(avg_chamfer, 4),
        "supported": passed,
        "quality": {
            "status": (
                "error" if evaluation_errors else "supported" if passed else "unsupported"
            ),
            "passed": passed,
            "thresholds": VISUAL_EVAL_THRESHOLDS,
            "reasons": hard_reasons,
            "warnings": warning_reasons,
            "needsReview": needs_review,
        },
        "provenance": provenance,
        "perSlide": per_slide,
    }
    if watch_signature != await asyncio.to_thread(_review_watch_signature, test_file, source):
        raise HTTPException(409, "Review inputs changed during preparation; retry the current version")
    result["cache"] = {"version": version, "hit": False, "preparedAt": _utc_now_iso(), "renderReusable": can_cache_render}
    if not evaluation_errors and can_cache_render:
        await asyncio.to_thread(cache.save_evaluation, version, result)
    _eval_cache[_cache_key(test_file, source)] = result
    if evaluation_id is not None:
        _eval_progress.finish(_cache_key(test_file, source), evaluation_id, result)
    return result


def _validate_evaluation_id(value: str) -> str:
    if not value or len(value) > 64 or not all(c.isascii() and (c.isalnum() or c in "-_") for c in value):
        raise HTTPException(400, "Invalid evaluation ID")
    return value


@app.get("/api/evaluation-progress/{test_file}")
def evaluation_progress(test_file: str, evaluation_id: str, source: str | None = None):
    test_file = _validate_case_stem(test_file)
    evaluation_id = _validate_evaluation_id(evaluation_id)
    snapshot = _eval_progress.snapshot(_cache_key(test_file, source), evaluation_id)
    if snapshot is None:
        raise HTTPException(404, "Evaluation has not started or its progress expired")
    return snapshot


@app.post("/api/evaluate-all")
async def evaluate_all(source: str | None = Query(None)):
    test_files = get_test_files(source)
    results = []
    for name in test_files:
        try:
            result = await evaluate_file(name, source)
            results.append(result)
        except Exception as e:
            results.append({"testFile": name, "error": str(e)})
    return {"files": results}


# ---------------------------------------------------------------------------
# API: Screenshots and Diff Images
# ---------------------------------------------------------------------------

@app.get("/api/screenshot/html/{test_file}/{slide_idx}")
async def screenshot_html(test_file: str, slide_idx: int, source: str | None = Query(None), v: str | None = None):
    test_file = _validate_case_stem(test_file)
    if v is not None:
        path = await asyncio.to_thread(_comparison_cache().image_path, v, _comparison_namespace(test_file, source, slide_idx), "candidate")
        if path is None:
            raise HTTPException(404, "Comparison image version is missing")
        return FileResponse(path, media_type="image/png", headers={"Cache-Control": "public, max-age=31536000, immutable"})
    prefix = _report_prefix(test_file, source)
    path = REPORTS_DIR / f"{prefix}_slide{slide_idx}_html.png"
    if not path.exists():
        # Try generating on the fly
        browser = await get_browser()
        try:
            html_img = await screenshot_slide(browser, test_file, slide_idx, source)
            _save_image(html_img, path)
        except Exception as e:
            raise HTTPException(404, f"Screenshot failed: {e}")
    return FileResponse(path, media_type="image/png")


@app.get("/api/screenshot/pdf/{test_file}/{slide_idx}")
async def screenshot_pdf(test_file: str, slide_idx: int, source: str | None = Query(None), v: str | None = None):
    test_file = _validate_case_stem(test_file)
    if v is not None:
        path = await asyncio.to_thread(_comparison_cache().image_path, v, _comparison_namespace(test_file, source, slide_idx), "reference")
        if path is None:
            raise HTTPException(404, "Comparison image version is missing")
        return FileResponse(path, media_type="image/png", headers={"Cache-Control": "public, max-age=31536000, immutable"})
    prefix = _report_prefix(test_file, source)
    path = REPORTS_DIR / f"{prefix}_slide{slide_idx}_pdf.png"
    if not path.exists():
        # Generate on the fly — prefer PNG ground truth over PDF rasterization
        png_gt_path = tdp.slide_png(test_file, slide_idx + 1, source)
        if png_gt_path.exists():
            gt_img = await asyncio.to_thread(png_slide_to_image, png_gt_path)
        else:
            pptx_path = tdp.source_pptx(test_file, source)
            pdf_path = tdp.ground_truth_pdf(test_file, source)
            if not pdf_path.exists():
                raise HTTPException(404, f"Ground truth not found: {test_file}")
            slide_to_pdf = await asyncio.to_thread(build_slide_to_pdf_mapping, pptx_path)
            if slide_idx >= len(slide_to_pdf) or slide_to_pdf[slide_idx] is None:
                raise HTTPException(404, f"Slide {slide_idx} is hidden or out of range")
            pdf_page_idx = slide_to_pdf[slide_idx]
            gt_img = await asyncio.to_thread(pdf_page_to_image, pdf_path, pdf_page_idx)
        _save_image(gt_img, path)
    return FileResponse(path, media_type="image/png")


@app.get("/api/diff/{test_file}/{slide_idx}")
async def diff_image(test_file: str, slide_idx: int, source: str | None = Query(None), v: str | None = None):
    test_file = _validate_case_stem(test_file)
    if v is not None:
        path = await asyncio.to_thread(_comparison_cache().image_path, v, _comparison_namespace(test_file, source, slide_idx))
        if path is None:
            raise HTTPException(404, "Comparison version is missing; run evaluation to prepare it")
        return FileResponse(path, media_type="image/png", headers={"Cache-Control": "public, max-age=31536000, immutable"})
    latest = _eval_cache.get(_cache_key(test_file, source), {})
    row = next((r for r in latest.get("perSlide", []) if r["slideIdx"] == slide_idx), None)
    if row and row.get("diffVersion"):
        path = await asyncio.to_thread(_comparison_cache().image_path, row["diffVersion"], _comparison_namespace(test_file, source, slide_idx))
        if path is not None:
            return FileResponse(path, media_type="image/png", headers={"Cache-Control": "no-cache"})
    prefix = _report_prefix(test_file, source)
    path = REPORTS_DIR / f"{prefix}_slide{slide_idx}_diff.png"
    if not path.exists():
        raise HTTPException(404, "Run evaluation first to generate diff images")
    return FileResponse(path, media_type="image/png")


# ---------------------------------------------------------------------------
# API: Baselines
# ---------------------------------------------------------------------------

@app.get("/api/baselines")
async def get_baselines():
    import json
    baselines_dir = E2E_DIR / "baselines"
    result = {}
    if baselines_dir.exists():
        for f in baselines_dir.glob("*.json"):
            result[f.stem] = json.loads(f.read_text())
    return result


@app.post("/api/baselines/update")
async def update_baselines():
    import json
    baselines_dir = E2E_DIR / "baselines"
    baselines_dir.mkdir(parents=True, exist_ok=True)

    updated = []
    for test_file, result in _eval_cache.items():
        if "error" in result:
            continue
        baseline = {
            "slide_count": result["slideCount"],
            "ssim_scores": [s["ssim"] for s in result["perSlide"] if s["ssim"] is not None],
        }
        path = baselines_dir / f"{test_file}.json"
        path.write_text(json.dumps(baseline, indent=2))
        updated.append(test_file)

    return {"updated": updated}


# ---------------------------------------------------------------------------
# API: Test file listing
# ---------------------------------------------------------------------------

@app.get("/api/test-files")
async def list_test_files(source: str | None = Query(None)):
    return {"files": get_test_files(source)}


@app.get("/api/testdata-files")
async def list_testdata_files(source: str | None = Query(None)):
    # Vite dev page expects a plain array response for the select options.
    return get_test_files(source)


# ---------------------------------------------------------------------------
# API: Manual review feedback
# ---------------------------------------------------------------------------

@app.get("/api/manual-review")
async def list_manual_review(test_file: str | None = None):
    store = _load_manual_review_store()
    if test_file:
        test_file = _validate_case_stem(test_file)
        return {"test_file": test_file, "entries": _manual_entries_for_test_file(store, test_file)}
    return {"entries": list((store.get("entries", {}) or {}).values())}


@app.get("/api/manual-review/{test_file}")
async def list_manual_review_for_file(test_file: str):
    test_file = _validate_case_stem(test_file)
    store = _load_manual_review_store()
    return {"test_file": test_file, "entries": _manual_entries_for_test_file(store, test_file)}


@app.post("/api/manual-review")
async def upsert_manual_review(payload: ManualReviewPayload):
    try:
        verdict = payload.verdict.strip().lower()
        if verdict not in MANUAL_REVIEW_ALLOWED_VERDICTS:
            raise HTTPException(400, f"invalid verdict: {payload.verdict}")

        test_file = _validate_case_stem(payload.test_file)
        key = f"{test_file}#{payload.slide_idx}"
        note = payload.note.strip()

        store = _load_manual_review_store()
        entries = store.setdefault("entries", {})
        entry = {
            "key": key,
            "test_file": test_file,
            "slide_idx": int(payload.slide_idx),
            "verdict": verdict,
            "note": note,
            "updated_at": _utc_now_iso(),
        }
        entries[key] = entry
        _save_manual_review_store(store)

        case_status = _sync_support_catalog_from_manual_feedback(test_file, verdict, note)
        return {"ok": True, "entry": entry, "case_status": case_status}
    except HTTPException:
        raise
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(500, f"manual review save failed: {exc}") from exc


# ---------------------------------------------------------------------------
# Static file serving
# ---------------------------------------------------------------------------

# Serve testdata files
@app.get("/testdata/{file_path:path}")
async def serve_testdata(file_path: str):
    full_path = _safe_child_path(TESTDATA_DIR, file_path)
    if not full_path.exists():
        raise HTTPException(404, f"Not found: {file_path}")
    return FileResponse(full_path)


# Note: all non-API, non-testdata requests are proxied to Vite by the middleware.
# No catch-all static route needed — Vite serves HTML, JS, CSS, assets, etc.


# ---------------------------------------------------------------------------
# Lifecycle
# ---------------------------------------------------------------------------

@app.on_event("shutdown")
async def shutdown():
    global _review_preparer
    if _review_preparer is not None:
        await _review_preparer.stop()
        _review_preparer = None
    await close_browser()
    global _http_client
    if _http_client:
        await _http_client.aclose()
        _http_client = None


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    print(f"Starting PPTX Renderer Dev Server on http://localhost:{PYTHON_SERVER_PORT}")
    print(f"Vite proxy target: {VITE_SERVER_URL}")
    print(f"Project root: {PROJECT_ROOT}")
    print(f"Test data: {TESTDATA_DIR}")
    print()
    print("Make sure Vite is running: npx vite (from project root)")
    print()
    uvicorn.run(
        "server:app",
        host="0.0.0.0",
        port=PYTHON_SERVER_PORT,
        reload=True,
        reload_dirs=[str(E2E_DIR)],
    )
