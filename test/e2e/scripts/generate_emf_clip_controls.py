"""Native observations of clipping for PATCOPY, rectangles and text in GDI/dual EMF."""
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

from generate_emf_current_position_controls import font, integers, record, text


def plus_record(kind, flags=0, data=b''):
    return struct.pack('<HHII', kind, flags, len(data) + 12, len(data)) + data


def plus_comment(*records):
    data = b'EMF+' + b''.join(records)
    return record(70, struct.pack('<I', len(data)) + data)


def drawing(case):
    bx, by = case.get('boundsOrigin', [0, 0])
    records = []
    if case['dual']:
        records += [plus_comment(plus_record(0x4001, 1, struct.pack('<IIII', 0xDBC01002, 1, 144, 144))),
                    plus_comment(plus_record(0x4022, 4), plus_record(0x401E, 9),
                                 plus_record(0x4024, 1), plus_record(0x4030, 2, struct.pack('<f', 1)),
                                 plus_record(0x4021, 7), plus_record(0x4004))]
    records += [font(1, 14), font(2, 36), integers(37, 1), integers(22, 24),
                integers(24, 0), integers(18, 1), text(5 + bx, 20 + by, case['name']), integers(33)]
    scale = case.get('mapScale', 1)
    x, y, width, height = (30, 30, 200, 40) if 'mapScale' in case else (30, 40, 300, 105)
    if 'mapScale' in case:
        records += [integers(17, 8), integers(9, 600, 160), integers(11, int(600 * scale), int(160 * scale))]
    x += bx
    y += by
    inset = case['inset']
    if inset is not None:
        records.append(integers(30, x + inset, y + inset, x + width - inset, y + height - inset))
    records += [integers(39, 3, 0, 0x000000dd, 0), integers(37, 3),
                integers(37, -2147483640), integers(24, 0x000000dd)]
    if case['kind'] == 'patcopy':
        data = bytearray(92)
        struct.pack_into('<iiiiiiiiI', data, 0, x, y, x + width - 1, y + height - 1, x, y, width, height, 0x00F00021)
        struct.pack_into('<6f', data, 44, 1, 0, 0, 1, 0, 0)
        records.append(record(76, data))
    elif case['kind'] == 'rectangle':
        records.append(integers(43, x, y, x + width, y + height))
    else:
        records += [integers(37, 2), integers(22, 0), text(x, y, 'AgQp clipping')]
    records.append(integers(34, -1))
    if case['dual']:
        records.append(plus_comment(plus_record(0x4002)))
    records.append(integers(14, 0, 0, 20))
    header = bytearray(108)
    struct.pack_into('<II', header, 0, 1, 108)
    struct.pack_into('<iiii', header, 8, bx, by, bx + 599, by + 159)
    fx, fy = [round(value * 25400 / 960) for value in case.get('frameOrigin', [0, 0])]
    struct.pack_into('<iiii', header, 24, fx, fy, fx + 15875, fy + 4233)
    struct.pack_into('<IIIIHH', header, 40, 0x464d4520, 0x10000,
                     108 + sum(map(len, records)), len(records) + 1, 5, 0)
    struct.pack_into('<iiii', header, 72, 960, 960, 254, 254)
    struct.pack_into('<ii', header, 100, 254000, 254000)
    return bytes(header) + b''.join(records)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, nargs='?', default=Path('docs/agent-tmp/teach-music/emf-clip-control'))
    parser.add_argument('--mapping', action='store_true', help='Observe clip offsets at 0.5, 1 and 2 logical-to-device scale')
    parser.add_argument('--origins', action='store_true', help='Observe nonzero/negative bounds and physical frame origins')
    args = parser.parse_args()
    out = args.output
    out.mkdir(parents=True, exist_ok=True)
    if (out / 'source.pptx').exists():
        raise SystemExit('Refusing to overwrite an existing control')
    cases = []
    for kind, inset, dual in product(['patcopy', 'rectangle', 'text'], [None, 0, 1, 20], [False, True]):
        i = len(cases)
        cases.append(dict(name=f'{kind} inset{inset} dual{dual}', kind=kind, inset=inset,
                          dual=dual, slide=i // 8 + 1,
                          positionPx=[20 + i % 2 * 640, 15 + i % 8 // 2 * 175], sizePx=[600, 160]))
    if args.mapping:
        cases = []
        for kind, inset, scale in product(['patcopy', 'rectangle', 'text'], [None, 1, 10], [.5, 1, 2]):
            i = len(cases)
            cases.append(dict(name=f'{kind} inset{inset} scale{scale}', kind=kind, inset=inset,
                              dual=False, mapScale=scale, slide=i // 8 + 1,
                              positionPx=[20 + i % 2 * 640, 15 + i % 8 // 2 * 175], sizePx=[600, 160]))
    if args.origins:
        cases = []
        for bounds_origin, frame_origin, inset in product([[0, 0], [1, 1], [40, 10], [-20, -10]], [[0, 0], [20, 15]], [None, 20]):
            i = len(cases)
            cases.append(dict(name=f'B{bounds_origin} F{frame_origin} clip{inset}', kind='patcopy', inset=inset,
                              dual=False, boundsOrigin=bounds_origin, frameOrigin=frame_origin, slide=i // 8 + 1,
                              positionPx=[20 + i % 2 * 640, 15 + i % 8 // 2 * 175], sizePx=[600, 160]))
    p = Presentation()
    p.slide_width, p.slide_height = 12192000, 6858000
    for slide_index in range(ceil(len(cases) / 8)):
        slide = p.slides.add_slide(p.slide_layouts[6])
        for i, case in enumerate(cases[slide_index * 8:slide_index * 8 + 8]):
            placeholder = io.BytesIO()
            Image.new('RGB', (16, 16), (i + slide_index * 8, 255, 255)).save(placeholder, format='PNG')
            placeholder.seek(0)
            x, y = case['positionPx']
            slide.shapes.add_picture(placeholder, x * 9525, y * 9525, width=5715000, height=1524000)
    stream = io.BytesIO()
    p.save(stream)
    with ZipFile(stream) as source, ZipFile(out / 'source.pptx', 'w') as target:
        for entry in source.infolist():
            if entry.filename.startswith('ppt/media/image') and entry.filename.endswith('.png'):
                continue
            data = source.read(entry.filename)
            if entry.filename.startswith('ppt/slides/_rels/slide'):
                for i in range(1, len(cases) + 1):
                    data = data.replace(f'image{i}.png'.encode(), f'image{i}.emf'.encode())
            if entry.filename == '[Content_Types].xml':
                tree = etree.fromstring(data)
                etree.SubElement(tree, '{http://schemas.openxmlformats.org/package/2006/content-types}Default',
                                 Extension='emf', ContentType='image/x-emf')
                data = etree.tostring(tree, encoding='UTF-8', xml_declaration=True, standalone=True)
            target.writestr(entry, data)
        for i, case in enumerate(cases):
            data = drawing(case)
            (out / f'control{i + 1}.emf').write_bytes(data)
            target.writestr(f'ppt/media/image{i + 1}.emf', data)
    (out / 'cases.json').write_text(json.dumps(dict(planningMode='observation-only', cases=cases), indent=2))
    print(f'Generated {len(cases)} native clipping observations')


if __name__ == '__main__':
    main()
