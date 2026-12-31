"""Generate native filled line-end geometry controls, including curved parents."""
from __future__ import annotations

import argparse
import json
from itertools import product
from pathlib import Path

from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


def generate(output: Path, curved: bool = False) -> None:
    output.mkdir(parents=True, exist_ok=True)
    if (output / 'source.pptx').exists():
        raise FileExistsError(f'Preserving existing source: {output / "source.pptx"}')
    deck = Presentation()
    deck.slide_width, deck.slide_height = Inches(1280 / 96), Inches(720 / 96)
    cases = []
    sizes = ['sm', 'lg'] if curved else ['sm', 'med', 'lg']
    orientations = ['curve', 'elbow'] if curved else ['horizontal', 'diagonal']
    matrix = product(['triangle', 'stealth'], [.75, 6], sizes, sizes, orientations)
    for i, (kind, points, width, length, orientation) in enumerate(matrix):
        if i % 4 == 0:
            slide = deck.slides.add_slide(deck.slide_layouts[6])
        x, y = 30.13 + i % 2 * 620, 25.17 + (i % 4 // 2) * 350
        start = [x + 50, y + 80]
        end = [x + 450, y + (200 if orientation in ['diagonal', 'curve', 'elbow'] else 80)]
        connector = (MSO_CONNECTOR.CURVE if orientation == 'curve' else
                     MSO_CONNECTOR.ELBOW if orientation == 'elbow' else MSO_CONNECTOR.STRAIGHT)
        line = slide.shapes.add_connector(connector, *[Inches(v / 96) for v in start + end])
        line.line.color.rgb = RGBColor(220, 20, 40)
        line.line.width = Pt(points)
        line._element.spPr.append(OxmlElement('a:effectLst'))
        for name in ['headEnd', 'tailEnd']:
            marker = OxmlElement('a:' + name)
            marker.set('type', kind)
            marker.set('w', width)
            marker.set('len', length)
            line._element.spPr.get_or_add_ln().append(marker)
        cases.append(dict(
            name=f'{kind}-{points}-{width}-{length}-{orientation}', slide=i // 4 + 1,
            kind=kind, pointWidth=points, w=width, len=length, orientation=orientation,
            start=start, end=end, positionPx=[x, y], sizePx=[580, 280],
        ))
    deck.save(output / 'source.pptx')
    (output / 'cases.json').write_text(json.dumps(dict(
        planningMode='observation-only', cases=cases,
    ), indent=2), encoding='utf-8')
    print(f'{len(cases)} controls on {len(deck.slides)} slides')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--curved', action='store_true', help='Generate curved and elbow parent cases')
    options = parser.parse_args()
    generate(options.output, options.curved)
