"""Compare local CoreText glyph raster modes with an existing native PNG/PDF matrix.

This macOS-only observation tool reads the source, fonts and native references;
it never changes them or treats its measurements as renderer acceptance.
"""
from __future__ import annotations

import argparse
import ctypes as C
import fnmatch
import hashlib
import json
import math
import platform
import sys
from zipfile import ZipFile
from xml.etree import ElementTree
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pymupdf
from fontTools.ttLib import TTFont
from PIL import Image


class Point(C.Structure):
    _fields_ = [('x', C.c_double), ('y', C.c_double)]


class Size(C.Structure):
    _fields_ = [('width', C.c_double), ('height', C.c_double)]


class Rect(C.Structure):
    _fields_ = [('origin', Point), ('size', Size)]


def sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def rgb(value: str) -> tuple[int, int, int]:
    try:
        components = tuple(int(v) for v in value.split(','))
    except ValueError as exc:
        raise argparse.ArgumentTypeError('Use three comma-separated byte values') from exc
    if len(components) != 3 or any(not 0 <= v <= 255 for v in components):
        raise argparse.ArgumentTypeError('Use three comma-separated byte values')
    return components


class CoreText:
    def __init__(self):
        if sys.platform != 'darwin':
            raise RuntimeError('This diagnostic requires macOS CoreText and CoreGraphics')
        self.cf = C.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
        self.cg = C.CDLL('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
        self.ct = C.CDLL('/System/Library/Frameworks/CoreText.framework/CoreText')
        ptr, number, size = C.c_void_p, C.c_double, C.c_size_t
        self.bind(self.cf, 'CFDataCreate', [ptr, ptr, C.c_long], ptr)
        self.bind(self.cf, 'CFRelease', [ptr])
        self.bind(self.cg, 'CGDataProviderCreateWithCFData', [ptr], ptr)
        self.bind(self.cg, 'CGFontCreateWithDataProvider', [ptr], ptr)
        self.bind(self.cg, 'CGColorSpaceCreateDeviceRGB', [], ptr)
        self.bind(self.cg, 'CGBitmapContextCreate', [ptr, size, size, size, size, ptr, C.c_uint32], ptr)
        self.bind(self.cg, 'CGContextSetRGBFillColor', [ptr, number, number, number, number])
        self.bind(self.cg, 'CGContextFillRect', [ptr, Rect])
        self.bind(self.cg, 'CGContextRelease', [ptr])
        self.bind(self.ct, 'CTFontCreateWithGraphicsFont', [ptr, number, ptr, ptr], ptr)
        self.bind(self.ct, 'CTFontDrawGlyphs', [ptr, C.POINTER(C.c_ushort), C.POINTER(Point), size, ptr])
        self.switches = [
            'ShouldAntialias', 'AllowsAntialiasing', 'ShouldSmoothFonts', 'AllowsFontSmoothing',
            'ShouldSubpixelPositionFonts', 'AllowsFontSubpixelPositioning',
            'ShouldSubpixelQuantizeFonts', 'AllowsFontSubpixelQuantization',
        ]
        for name in self.switches:
            self.bind(self.cg, 'CGContextSet' + name, [ptr, C.c_bool])
        self.space = self.cg.CGColorSpaceCreateDeviceRGB()
        if not self.space:
            raise RuntimeError('Could not create the native RGB color space')

    @staticmethod
    def bind(library, name, arguments, result=None):
        function = getattr(library, name)
        function.argtypes, function.restype = arguments, result

    def render(self, data: bytes, glyph: int, pixels: float, position: tuple[float, float],
               width: int, height: int, foreground, background, quantize: bool) -> np.ndarray:
        references, context = [], None
        def own(reference):
            if not reference:
                raise RuntimeError('Could not create a native font from the configured bytes')
            references.append(reference)
            return reference
        try:
            buffer = C.create_string_buffer(data)
            cfdata = own(self.cf.CFDataCreate(None, buffer, len(data)))
            provider = own(self.cg.CGDataProviderCreateWithCFData(cfdata))
            graphics_font = own(self.cg.CGFontCreateWithDataProvider(provider))
            font = own(self.ct.CTFontCreateWithGraphicsFont(graphics_font, pixels, None, None))
            array = np.zeros((height, width, 4), dtype=np.uint8)
            # Premultiplied RGBA, big-endian byte order; bitmap rows are already top-down.
            context = self.cg.CGBitmapContextCreate(
                array.ctypes.data, width, height, 8, width * 4, self.space, 1 | (4 << 12),
            )
            if not context:
                raise RuntimeError('Could not create the native bitmap context')
            self.cg.CGContextSetRGBFillColor(context, *[v / 255 for v in background], 1)
            self.cg.CGContextFillRect(context, Rect(Point(0, 0), Size(width, height)))
            for name in self.switches:
                value = quantize if name in self.switches[-2:] else True
                getattr(self.cg, 'CGContextSet' + name)(context, value)
            self.cg.CGContextSetRGBFillColor(context, *[v / 255 for v in foreground], 1)
            self.ct.CTFontDrawGlyphs(
                font, (C.c_ushort * 1)(glyph),
                (Point * 1)(Point(position[0], height - position[1])), 1, context,
            )
            return array[:, :, :3].copy()
        finally:
            if context:
                self.cg.CGContextRelease(context)
            for reference in reversed(references):
                if reference:
                    self.cf.CFRelease(reference)

    def close(self):
        self.cf.CFRelease(self.space)


def probe(options) -> dict:
    if options.output.exists():
        raise FileExistsError(f'Preserving existing report: {options.output}')
    if len(options.glyph) != 1:
        raise ValueError('--glyph must contain one Unicode character')
    folder, base = options.directory, options.font_base
    inputs = {path: sha256(path) for path in [
        folder / 'source.pptx', folder / 'cases.json', folder / 'native.pdf', options.font_profile,
        Path(__file__).resolve(),
    ]}
    with ZipFile(folder / 'source.pptx') as package:
        slide_size = ElementTree.fromstring(package.read('ppt/presentation.xml')).find(
            '{http://schemas.openxmlformats.org/presentationml/2006/main}sldSz',
        )
    if slide_size is None:
        raise ValueError('The source presentation has no slide dimensions')
    native_size = tuple(round(int(slide_size.attrib[key]) / 9525) for key in ['cx', 'cy'])
    definition = json.loads((folder / 'cases.json').read_text())
    cases = definition['cases'] if isinstance(definition, dict) else definition
    cases = [c for c in cases if any(fnmatch.fnmatchcase(c['name'], pattern)
                                   for pattern in (options.case or ['*']))]
    if not cases:
        raise ValueError('No cases match the requested filters')
    faces = {}
    profile = json.loads(options.font_profile.read_text())
    for face in profile['fontFaces']:
        path = base / face['path']
        inputs[path] = sha256(path)
        with TTFont(path) as font:
            cmap = font.getBestCmap()
            glyph_name = cmap.get(ord(options.glyph))
            if not glyph_name:
                continue
            glyph_id = font.getGlyphID(glyph_name)
            for name in font['name'].names:
                if name.nameID == 6:
                    faces[name.toUnicode()] = (path, glyph_id)
    native_hashes, rows, images = {}, [], {}
    runtime = CoreText()
    try:
        with pymupdf.open(folder / 'native.pdf') as document:
            for case in cases:
                page = case['slide'] - 1
                x, y = case['positionPx']
                width, height = case['sizePx']
                if page not in images:
                    path = folder / f'native{page + 1}.png'
                    native_hashes[str(page + 1)] = sha256(path)
                    inputs[path] = native_hashes[str(page + 1)]
                    with Image.open(path) as image:
                        if image.size != native_size:
                            raise ValueError('Native PNGs must use the source slide size at 96dpi')
                        images[page] = np.array(image.convert('RGB'))
                    page_rect = document[page].rect
                    pdf_size = tuple(round(v * 4 / 3) for v in [page_rect.width, page_rect.height])
                    if pdf_size != native_size:
                        raise ValueError('The native PDF page size differs from the source slide')
                traces = [t for t in document[page].get_texttrace()
                          if t['chars'] and t['type'] == 0
                          and any(c[0] == ord(options.glyph) for c in t['chars'])
                          and x * .75 < t['chars'][0][2][0] < (x + width) * .75
                          and y * .75 < t['chars'][0][2][1] < (y + height) * .75]
                if not traces:
                    raise ValueError(f'No matching glyph traces in {case["name"]}')
                for line_index, trace in enumerate(traces):
                    if trace['font'] not in faces:
                        raise ValueError(f'Native face is absent from the font profile: {trace["font"]}')
                    path, glyph_id = faces[trace['font']]
                    at = next(i for i, char in enumerate(trace['chars'])
                              if char[0] == ord(options.glyph))
                    if at + 1 == len(trace['chars']):
                        raise ValueError('Choose a glyph with a following glyph origin for cropping')
                    bx, by = [v * 4 / 3 for v in trace['chars'][at][2]]
                    next_x = trace['chars'][at + 1][2][0] * 4 / 3
                    pixels = trace['size'] * 4 / 3
                    raster_pixels = pixels
                    if options.raster_size != 'authored':
                        # PDF coordinates carry float32 noise around whole pixel sizes.
                        if abs(pixels - round(pixels)) <= 1e-4:
                            raster_pixels = round(pixels)
                        if options.raster_size == 'nearest':
                            raster_pixels = math.floor(raster_pixels + .5)
                        elif options.raster_size == 'floor':
                            raster_pixels = math.floor(raster_pixels)
                        else:
                            raster_pixels = math.ceil(raster_pixels)
                        if raster_pixels < 1:
                            raise ValueError('The selected raster size is less than one pixel')
                    left, top = math.floor(bx), math.floor(by - pixels)
                    crop_width, crop_height = math.floor(next_x) - left, math.ceil(pixels) + 5
                    if not (0 < crop_width <= 512 and 0 < crop_height <= 1024):
                        raise ValueError('Invalid or unsupported glyph crop dimensions')
                    reference = images[page][top:top + crop_height, left:left + crop_width]
                    if reference.shape != (crop_height, crop_width, 3):
                        raise ValueError('Glyph crop extends outside the native PNG')
                    row = dict(case=case['name'], line=line_index, font=trace['font'],
                               fontSha256=sha256(path), glyphID=glyph_id, origin=[bx, by],
                               crop=[left, top, crop_width, crop_height], modes={})
                    if options.raster_size != 'authored':
                        row.update(fontSizePixels=pixels, rasterSizePixels=raster_pixels)
                    for quantize in [False, True]:
                        candidate = runtime.render(
                            path.read_bytes(), glyph_id, raster_pixels, (bx - left, by - top),
                            crop_width, crop_height, options.foreground, options.background, quantize,
                        )
                        delta = np.abs(candidate.astype(float) - reference)
                        row['modes']['quantized' if quantize else 'unquantized'] = dict(
                            mae=float(delta.mean()),
                            exactPixelFraction=float(np.all(candidate == reference, axis=2).mean()),
                        )
                    rows.append(row)
    finally:
        runtime.close()
    if any(sha256(path) != digest for path, digest in inputs.items()):
        raise RuntimeError('An input changed during the diagnostic; discarding measurements')
    summary = {}
    for family in sorted({row['font'] for row in rows}):
        group = [row for row in rows if row['font'] == family]
        summary[family] = dict(
            glyphs=len(group),
            quantizedMAE=float(np.mean([r['modes']['quantized']['mae'] for r in group])),
            unquantizedMAE=float(np.mean([r['modes']['unquantized']['mae'] for r in group])),
            quantizedGains=sum(r['modes']['quantized']['mae'] < r['modes']['unquantized']['mae']
                               for r in group),
        )
    return dict(
        schemaVersion=1, planningMode='observation-only', generatedAt=datetime.now(timezone.utc).isoformat(),
        toolSha256=inputs[Path(__file__).resolve()],
        platform=platform.platform(), glyph=options.glyph, foreground=options.foreground,
        rasterSize=options.raster_size,
        background=options.background, sourceSha256=sha256(folder / 'source.pptx'),
        casesSha256=sha256(folder / 'cases.json'), pdfSha256=sha256(folder / 'native.pdf'),
        fontProfileSha256=sha256(options.font_profile), nativePngSha256=native_hashes,
        protocol='native PNG/PDF crop at 96dpi; no image rescaling or alignment; CoreText smoothing enabled',
        summary=summary, rows=rows,
    )


def phase_sweep(options) -> dict:
    """Observe the native rasterizer directly; these are not acceptance scores."""
    if options.output.exists():
        raise FileExistsError(f'Preserving existing report: {options.output}')
    if len(options.glyph) != 1:
        raise ValueError('--glyph must contain one Unicode character')
    sizes = options.phase_size or [20, 24, 26.6666666667, 32, 36, 40, 42.6666666667, 48]
    if any(not math.isfinite(v) or not 1 <= v <= 512 for v in sizes):
        raise ValueError('Phase sizes must be finite CSS pixel sizes in [1, 512]')
    profile = json.loads(options.font_profile.read_text())
    script = Path(__file__).resolve()
    inputs = {options.font_profile: sha256(options.font_profile), script: sha256(script)}
    rows = []
    runtime = CoreText()
    try:
        for face in profile['fontFaces']:
            if options.family and face['family'] not in options.family:
                continue
            path = options.font_base / face['path']
            inputs[path] = sha256(path)
            with TTFont(path) as font:
                glyph_name = font.getBestCmap().get(ord(options.glyph))
                if not glyph_name:
                    continue
                glyph_id = font.getGlyphID(glyph_name)
                postscript_name = font['name'].getDebugName(6)
            data = path.read_bytes()
            for pixels in sizes:
                extent = math.ceil(pixels * 3 + 32)
                for quantized in [False, True]:
                    phases = []
                    for step in range(options.phase_steps):
                        phase = step / options.phase_steps
                        position = (pixels + 8, pixels * 2 + 8)
                        if options.phase_axis == 'x':
                            position = (position[0] + phase, position[1])
                        else:
                            position = (position[0], position[1] + phase)
                        bitmap = runtime.render(
                            data, glyph_id, pixels, position,
                            extent, extent, options.foreground, options.background, quantized,
                        )
                        ink = np.abs(bitmap.astype(int) - np.array(options.background)).max(axis=2)
                        yy, xx = np.where(ink > 2)
                        if not len(xx):
                            raise ValueError(f'No raster ink for {face["family"]}/{options.glyph}')
                        patch = bitmap[yy.min():yy.max() + 1, xx.min():xx.max() + 1]
                        phases.append(dict(
                            **{options.phase_axis: phase}, left=int(xx.min()), top=int(yy.min()),
                            shape=list(patch.shape[:2]),
                            maskSha256=hashlib.sha256(patch.tobytes()).hexdigest(),
                        ))
                    rows.append(dict(
                        family=face['family'], descriptors=face.get('descriptors', {}),
                        postscriptName=postscript_name,
                        path=str(path), fontSha256=inputs[path], glyphID=glyph_id,
                        pixels=pixels, quantized=quantized,
                        distinctMasks=len({p['maskSha256'] for p in phases}),
                        distinctStates=len({(p['left'], p['top'], p['maskSha256']) for p in phases}),
                        phases=phases,
                    ))
    finally:
        runtime.close()
    if not rows:
        raise ValueError('No configured face matches the requested families and glyph')
    if any(sha256(path) != digest for path, digest in inputs.items()):
        raise RuntimeError('An input changed during the phase sweep; discarding measurements')
    return dict(
        schemaVersion=1, planningMode='observation-only',
        generatedAt=datetime.now(timezone.utc).isoformat(), platform=platform.platform(),
        glyph=options.glyph, fontProfileSha256=inputs[options.font_profile],
        toolSha256=inputs[script],
        foreground=options.foreground, background=options.background,
        protocol=('fixed Y; X' if options.phase_axis == 'x' else 'fixed X; Y')
                 + ' phase in [0,1) CSS px; smoothing/subpixel positioning enabled; no image rescaling',
        rows=rows,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', type=Path, nargs='?', help='Native control matrix (required for PNG crop mode)')
    parser.add_argument('--font-profile', type=Path, required=True)
    parser.add_argument('--font-base', type=Path, default=Path(__file__).resolve().parents[1] / 'testdata')
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--glyph', default='H')
    parser.add_argument('--case', action='append', help='Repeatable exact/glob case filter')
    parser.add_argument('--foreground', type=rgb, default=(220, 20, 40))
    parser.add_argument('--background', type=rgb, default=(245, 245, 245))
    parser.add_argument('--phase-sweep', action='store_true', help='Probe native phase bins instead of PNG crops')
    parser.add_argument('--phase-axis', choices=['x', 'y'], default='x',
                        help='Phase sweep axis (default x); the other coordinate stays fixed')
    parser.add_argument('--raster-size', choices=['authored', 'nearest', 'floor', 'ceil'],
                        default='authored', help='PNG crop raster font size (default authored CSS pixels)')
    parser.add_argument('--phase-size', action='append', type=float, help='Repeatable CSS pixel font size')
    parser.add_argument('--phase-steps', type=int, choices=[4, 8, 16, 32, 64], default=16)
    parser.add_argument('--family', action='append', help='Repeatable exact configured family for phase sweeps')
    options = parser.parse_args()
    if not options.phase_sweep and options.directory is None:
        parser.error('directory is required unless --phase-sweep is selected')
    if options.phase_sweep and options.case:
        parser.error('--case selects PNG crop cases; use --family for a phase sweep')
    if options.phase_sweep and options.raster_size != 'authored':
        parser.error('--raster-size selects PNG crop paint; phase sweeps use --phase-size')
    if not options.phase_sweep and options.phase_axis != 'x':
        parser.error('--phase-axis requires --phase-sweep')
    report = phase_sweep(options) if options.phase_sweep else probe(options)
    options.output.parent.mkdir(parents=True, exist_ok=True)
    options.output.write_text(json.dumps(report, indent=2) + '\n')
    if options.phase_sweep:
        print(json.dumps([dict(family=r['family'], descriptors=r['descriptors'], pixels=r['pixels'],
                               distinctMasks=r['distinctMasks'], distinctStates=r['distinctStates'])
                          for r in report['rows'] if r['quantized']], indent=2))
    else:
        print(json.dumps(dict(glyphs=len(report['rows']), summary=report['summary']), indent=2))


if __name__ == '__main__':
    main()
