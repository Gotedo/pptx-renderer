"""Generate native PNG image-fill alpha and compositing controls."""
from __future__ import annotations

import argparse
import json
from io import BytesIO
from itertools import product
from pathlib import Path

from PIL import Image
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_AUTO_SHAPE_TYPE
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches


def generate(output: Path, theme_effects: bool = False) -> None:
    output.mkdir(parents=True, exist_ok=True)
    if (output / 'source.pptx').exists():
        raise FileExistsError(f'Refusing to overwrite {output / "source.pptx"}')
    colors = [(245, 130, 31), (6, 20, 38), (127, 155, 123), (109, 190, 151),
              (0, 0, 0), (255, 255, 255), (66, 66, 66), (128, 128, 128)]
    alphas = [255, 192, 128, 64, 1, 0]
    swatches = Image.new('RGBA', (256, 96))
    pixels = swatches.load()
    for y in range(96):
        for x in range(256):
            pixels[x, y] = (*colors[x // 32], alphas[y // 16])
    buffer = BytesIO()
    swatches.save(buffer, format='PNG')
    image = buffer.getvalue()
    (output / 'swatches.png').write_bytes(image)
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = []
    matrix = product(['FFFFFF', '102030'], [0, 2000, 10000, 50000, 100000],
                     ['identity', 'scale', 'fractional'], ['rect', 'ellipse'])
    for i, (background, amount, transform, geometry) in enumerate(matrix):
        if i % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30.13 + i % 2 * 620, 25.17 + (i % 4 // 2) * 350
        back = slide.shapes.add_shape(
            MSO_AUTO_SHAPE_TYPE.RECTANGLE, Inches(x / 96), Inches(y / 96),
            Inches(580 / 96), Inches(280 / 96),
        )
        back.fill.solid()
        back.fill.fore_color.rgb = RGBColor.from_string(background)
        back.line.fill.background()
        width, height = {'identity': (256, 96), 'scale': (512, 192),
                         'fractional': (507.23, 200.17)}[transform]
        image_x, image_y = x + 10.23, y + 24.14
        shape = slide.shapes.add_shape(
            MSO_AUTO_SHAPE_TYPE.RECTANGLE if geometry == 'rect' else MSO_AUTO_SHAPE_TYPE.OVAL,
            Inches(image_x / 96), Inches(image_y / 96), Inches(width / 96), Inches(height / 96),
        )
        shape.fill.background()
        shape.line.fill.background()
        _, relationship = slide.part.get_or_add_image_part(BytesIO(image))
        properties = shape._element.spPr
        properties.remove(properties.find('{http://schemas.openxmlformats.org/drawingml/2006/main}noFill'))
        fill = OxmlElement('a:blipFill')
        blip = OxmlElement('a:blip')
        blip.set('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed', relationship)
        alpha = OxmlElement('a:alphaModFix')
        alpha.set('amt', str(amount))
        blip.append(alpha)
        fill.append(blip)
        stretch = OxmlElement('a:stretch')
        stretch.append(OxmlElement('a:fillRect'))
        fill.append(stretch)
        properties.insert(2, fill)
        if not theme_effects:
            for target in [back, shape]:
                target._element.spPr.append(OxmlElement('a:effectLst'))
        cases.append(dict(
            name=f'{background}-{amount}-{transform}-{geometry}', slide=i // 4 + 1,
            background=background, amount=amount, transform=transform, geometry=geometry,
            positionPx=[x, y], sizePx=[580, 280], imagePx=[image_x, image_y, width, height],
        ))
    deck.save(output / 'source.pptx')
    (output / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only', colors=colors, alphas=alphas, cases=cases,
    ), indent=2), encoding='utf-8')
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--theme-effects', action='store_true',
                        help='Retain the template effectRef for composition regression checks')
    options = parser.parse_args()
    generate(options.output, options.theme_effects)
