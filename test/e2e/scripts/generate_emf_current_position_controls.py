"""Generate native EMF current-position observations without assuming a platform verdict.

Run from the repository root with the E2E Python environment. The generated
presentation is a local observation fixture, not a ranked capability oracle.
"""
import argparse
import io
import json
import struct
from itertools import product
from math import ceil
from pathlib import Path
from zipfile import ZipFile

from lxml import etree
from PIL import Image
from pptx import Presentation


def record(kind, payload=b''):
    payload += bytes(-len(payload) % 4)
    return struct.pack('<II', kind, len(payload) + 8) + payload


def integers(kind, *values):
    return record(kind, struct.pack('<' + 'i' * len(values), *values))


def font(handle, size, family='Arial', weight=400, escapement=0):
    data = bytearray(324)
    struct.pack_into('<Iiiiii', data, 0, handle, -size, 0, escapement, escapement, weight)
    data[27] = 1
    name = family.encode('utf-16-le')
    data[32:32 + len(name)] = name
    return record(82, data)


def text(x, y, value, advances=False, options=0, clip=(0, 0, 1279, 719)):
    encoded = value.encode('utf-16-le')
    count = len(encoded) // 2
    data = bytearray(68)
    struct.pack_into('<iiii', data, 0, 0, 0, 599, 159)
    offset_dx = 76 + len(encoded) + (-len(encoded) % 4) if advances else 0
    struct.pack_into('<IffiiIII', data, 16, 1, 1, 1, x, y, count, 76, options)
    struct.pack_into('<iiiiI', data, 48, *clip, offset_dx)
    suffix = encoded
    if advances:
        values = [21, 4] * count if options & 8192 else [21] * count
        suffix += bytes(-len(suffix) % 4) + struct.pack('<' + 'i' * len(values), *values)
    return record(84, bytes(data) + suffix)


def emf(cases):
    case = cases[0]
    records = [integers(18, 1), font(1, 14), font(2, case.get('fontSize', 28), case.get('fontFamily', 'Arial'), case.get('weight', 400), case.get('escapement', 0))]
    for index, case in enumerate(cases):
        x, y = 0, 0
        records += [integers(33), integers(22, 24), integers(37, 1),
                    integers(24, 0), text(x, y + 20, case['name'])]
        px, py = x + 30, y + 30
        records.append(integers(27, px, py))
        if case['position'] == 'line':
            records.append(integers(54, px + 10, py))
        elif case['position'] == 'polyline':
            records.append(integers(6, 0, 0, 1279, 719, 2, px + 10, py, px + 20, py))
        elif case['position'] == 'restore':
            records += [integers(33), integers(27, px + 80, py + 20), integers(34, -1)]
        records += [integers(37, 2), integers(22, case['alignment'] | case['updateCp']),
                    integers(24, 0x000000dd), integers(25, 0x0000eeee)]
        clip = (x, y + 30, x + 400, y + 155)
        samples = case.get('samples', ['Hgp', 'ABC'])
        records.append(text(x + 160, py, samples[0], case['advances'], case['options'], clip))
        records += [integers(24, 0x00dd0000),
                    text(x + 160, py + 30, samples[1], case['advances'], case['options'], clip),
                    integers(34, -1)]
    records.append(integers(14, 0, 0, 20))
    header = bytearray(108)
    struct.pack_into('<II', header, 0, 1, 108)
    struct.pack_into('<iiii', header, 8, 0, 0, 599, 159)
    struct.pack_into('<iiii', header, 24, 0, 0, 15875, 4233)
    struct.pack_into('<IIIIHH', header, 40, 0x464d4520, 0x10000,
                     108 + sum(map(len, records)), 1 + len(records), 8, 0)
    struct.pack_into('<iiii', header, 72, 960, 960, 254, 254)
    struct.pack_into('<ii', header, 100, 254000, 254000)
    return bytes(header) + b''.join(records)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', nargs='?', type=Path, default=Path('docs/agent-tmp/teach-music/emf-cp-matrix'))
    parser.add_argument('--font-spacing', action='store_true', help='Observe explicit versus natural advances across five fonts, two sizes, and weights')
    parser.add_argument('--shaping', action='store_true', help='Observe Latin kerning and ligature candidates across the font-spacing matrix')
    parser.add_argument('--script-controls', action='store_true', help='Observe alignment, scripts, rotation, vertical advances and glyph-index calls')
    parser.add_argument('--fractions', action='store_true', help='Observe literal fraction-slash digits, ASCII slashes and precomposed fractions')
    args = parser.parse_args()
    out = args.output
    out.mkdir(parents=True, exist_ok=True)
    if (out / 'source.pptx').exists():
        raise SystemExit('Refusing to overwrite an existing control presentation')
    cases = []
    for alignment, cp, advances in product([0, 2, 6, 8, 24], [0, 1], [False, True]):
        cases.append(dict(alignment=alignment, updateCp=cp, advances=advances, options=0, position='move'))
    for cp, options in product([0, 1], [0, 2, 4, 6]):
        cases.append(dict(alignment=0, updateCp=cp, advances=True, options=options, position='move'))
    for cp, position in product([0, 1], ['move', 'line', 'polyline', 'restore']):
        cases.append(dict(alignment=0, updateCp=cp, advances=True, options=0, position=position))
    if args.font_spacing or args.shaping:
        cases = [dict(alignment=0, updateCp=0, advances=advances, options=0, position='move',
                      fontFamily=family, fontSize=size, weight=weight)
                 for family, size, weight, advances in product(
                     ['Arial', 'Avenir Next LT Pro Light', 'Segoe UI', 'Trebuchet MS', 'Aptos Narrow'],
                     [20, 32], [400, 700], [False, True])]
    if args.shaping:
        for case in cases:
            case['samples'] = ['AV To Wa YA', 'fi fl ffi office']
    if args.fractions:
        cases = [dict(alignment=0, updateCp=0, advances=advances, options=0, position='move',
                      fontFamily=family, fontSize=size, weight=weight,
                      samples=['1\u204416 1\u204432', '1/16 ½ ⅛'])
                 for family, size, weight, advances in product(
                     ['Arial', 'Aptos Narrow', 'Calibri', 'Cambria Math'],
                     [20, 36], [400, 700], [False, True])]
    if args.script_controls:
        from fontTools.ttLib import TTFont
        font_file = TTFont('test/e2e/testdata/font-profiles/teach-music/arial.ttf')
        cmap = font_file.getBestCmap()
        indices = [''.join(chr(font_file.getGlyphID(cmap[ord(c)])) for c in s) for s in ['AV To', 'fi fl']]
        cases = []
        variants = [
            ('latin', ['AV To Wa', 'fi fl ffi'], 0, 0, 0),
            ('combining', ['A\u0301 e\u0301 n\u0303', 'Cafe\u0301'], 0, 0, 0),
            ('hebrew', ['אבג אב', 'ABC אבג'], 0, 0, 0),
            ('arabic', ['سلام عربي', 'ABC سلام'], 0, 0, 0),
            ('rtl-options', ['אבג אב', 'سلام'], 128, 0, 0),
            ('rtl-align', ['אבג אב', 'سلام'], 0, 256, 0),
            ('right', ['AV To Wa', 'fi fl ffi'], 0, 2, 0),
            ('center', ['AV To Wa', 'fi fl ffi'], 0, 6, 0),
            ('glyph-index', indices, 16, 0, 0),
            ('vertical-advances', ['AV To', 'fi fl'], 8192, 0, 0),
            ('rotated', ['AV To', 'fi fl'], 0, 0, 300),
            ('clipped', ['AV To Wa', 'fi fl ffi'], 4, 0, 0),
        ]
        for name, samples, options, alignment, escapement in variants:
            for advances in [False, True]:
                if options == 8192 and not advances: continue
                cases.append(dict(alignment=alignment, updateCp=0, advances=advances, options=options,
                                  position='move', fontFamily='Arial', fontSize=32, weight=400,
                                  samples=samples, escapement=escapement, variant=name))
    for index, case in enumerate(cases):
        case['name'] = (f"{case['variant']} dx{int(case['advances'])}" if args.script_controls else
                       f"{case['fontFamily']} {case['fontSize']} w{case['weight']} dx{int(case['advances'])}" if args.font_spacing or args.shaping or args.fractions else
                        f"align{case['alignment']} cp{case['updateCp']} dx{int(case['advances'])} opts{case['options']} {case['position']}")
        case['slide'] = index // 8 + 1
        case['positionPx'] = [20 + index % 2 * 640, 15 + index % 8 // 2 * 175]
        case['sizePx'] = [600, 160]

    presentation = Presentation()
    presentation.slide_width, presentation.slide_height = 12192000, 6858000
    for slide_index in range(ceil(len(cases) / 8)):
        slide = presentation.slides.add_slide(presentation.slide_layouts[6])
        for index, case in enumerate(cases[slide_index * 8:slide_index * 8 + 8]):
            placeholder = io.BytesIO()
            Image.new('RGB', (16, 16), (index + slide_index * 8, 255, 255)).save(placeholder, format='PNG')
            placeholder.seek(0)
            x, y = case['positionPx']
            slide.shapes.add_picture(placeholder, int(x * 9525), int(y * 9525), width=5715000, height=1524000)
    stream = io.BytesIO()
    presentation.save(stream)
    with ZipFile(stream) as source, ZipFile(out / 'source.pptx', 'w') as target:
        for entry in source.infolist():
            if entry.filename.startswith('ppt/media/image') and entry.filename.endswith('.png'):
                continue
            data = source.read(entry.filename)
            if entry.filename.startswith('ppt/slides/_rels/slide'):
                for image_index in range(1, len(cases) + 1):
                    data = data.replace(f'image{image_index}.png'.encode(), f'image{image_index}.emf'.encode())
            if entry.filename == '[Content_Types].xml':
                tree = etree.fromstring(data)
                etree.SubElement(tree, '{http://schemas.openxmlformats.org/package/2006/content-types}Default',
                                 Extension='emf', ContentType='image/x-emf')
                data = etree.tostring(tree, encoding='UTF-8', xml_declaration=True, standalone=True)
            target.writestr(entry, data)
        for index, case in enumerate(cases):
            data = emf([case])
            (out / f'control{index + 1}.emf').write_bytes(data)
            target.writestr(f'ppt/media/image{index + 1}.emf', data)
    (out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'Generated {len(cases)} current-position observations on {ceil(len(cases) / 8)} slides')


if __name__ == '__main__':
    main()
