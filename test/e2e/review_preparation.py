"""Debounced, serial preparation of review decks; generated oracle matrices stay opt-in."""
from __future__ import annotations

import asyncio
import hashlib
import logging
from pathlib import Path

from comparison_cache import digest_json

log = logging.getLogger("uvicorn.error")


def selected_review_files(value: str | None) -> frozenset[str] | None:
    """Exact document stems; an unset or blank value preserves default discovery."""
    if value is None or not value.strip():
        return None
    names = frozenset(part.strip() for part in value.split(',') if part.strip())
    if not names or any(name in {'.', '..'} or any(c in name for c in ('/', '\\', '\x00')) for name in names):
        raise ValueError('PPTX_E2E_PREWARM_FILES requires comma-separated document stems, not paths')
    return names


def renderer_files(root: Path):
    pages = root / "test" / "pages"
    # These are the capture entrypoint's page dependencies. Review UI changes
    # do not change the captured slide and must not trigger another render.
    page_inputs = {pages / name for name in (
        "render-slide.html", "fontProfile.ts", "zipLimits.ts", "visualStability.ts",
    )}
    return sorted({p for folder in (root / "src", pages / "styles")
                   if folder.exists() for p in folder.rglob("*") if p.is_file()} |
                  {p for p in page_inputs if p.is_file()} |
                  {p for pattern in ("vite.config*.ts", "package.json", "pnpm-lock.yaml")
                   for p in root.glob(pattern)})


def host_font_files():
    roots = [Path('/System/Library/Fonts'), Path('/Library/Fonts'), Path.home() / 'Library/Fonts']
    return sorted({p for root in roots if root.exists() for p in root.rglob('*')
                   if p.is_file() and p.suffix.lower() in {'.ttf', '.otf', '.ttc', '.dfont'}})


def file_state(paths) -> str:
    rows = []
    for p in sorted(set(paths)):
        try:
            s=p.stat(); rows.append([str(p), s.st_size, s.st_mtime_ns, s.st_ctime_ns])
        except FileNotFoundError:
            rows.append([str(p), None])
    return digest_json(rows)


def renderer_identity(root: Path) -> dict:
    files = renderer_files(root)
    return {"contentSha256": digest_json([[str(p.relative_to(root)), hashlib.sha256(p.read_bytes()).hexdigest()] for p in files]),
            "hostFontsState": file_state(host_font_files())}


class ReviewPreparer:
    def __init__(self, discover, version, evaluate, *, interval=2, debounce=2, retry=30):
        self.discover, self.version, self.evaluate = discover, version, evaluate
        self.interval, self.debounce, self.retry = interval, debounce, retry
        self.states = {}
        self.task = None

    async def tick(self, now):
        keys = set(await self.discover())
        self.states = {k: v for k, v in self.states.items() if k in keys}
        jobs = []
        for key in sorted(keys, key=str):
            try:
                version = await self.version(key)
            except Exception:
                continue  # A source/profile may still be being written.
            state = self.states.get(key)
            if state is None or state['observed'] != version:
                state = {'observed': version, 'since': now, 'retryAt': now, 'complete': None}
                self.states[key] = state
            if version != state['complete'] and now-state['since'] >= self.debounce and now >= state['retryAt']:
                jobs.append((key, version, state))
        for key, version, state in jobs:
            try:
                result = await self.evaluate(key)
                if not result.get('evaluationErrorCount') and await self.version(key) == version:
                    state['complete'] = version
                    log.info('Review comparison ready: %s', key)
                else:
                    state['retryAt'] = asyncio.get_running_loop().time() + self.retry
            except asyncio.CancelledError:
                raise
            except Exception as error:
                state['retryAt'] = asyncio.get_running_loop().time() + self.retry
                log.info('Review preparation will retry %s: %s', key, error)
            # One job per tick; foreground requests share the evaluation lock.
            break

    def start(self):
        async def run():
            while True:
                try:
                    await self.tick(asyncio.get_running_loop().time())
                except asyncio.CancelledError:
                    raise
                except Exception as error:
                    log.info('Review preparation will retry discovery: %s', error)
                await asyncio.sleep(self.interval)
        self.task = asyncio.create_task(run(), name='pptx-review-preparation')

    async def stop(self):
        if self.task is not None:
            self.task.cancel()
            try:
                await self.task
            except asyncio.CancelledError:
                pass
            self.task = None
