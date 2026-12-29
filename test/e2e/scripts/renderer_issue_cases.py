"""Small reproducible native PowerPoint fixtures for renderer issues and document regressions."""
from copy import deepcopy
from itertools import product

from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_AUTO_SIZE, MSO_VERTICAL_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt
from lxml import etree


def _label(shapes, text, x, y, w=3.0, h=0.8, preset=MSO_SHAPE.RECTANGLE,
           anchor=MSO_VERTICAL_ANCHOR.MIDDLE):
    shape = shapes.add_shape(preset, Inches(x), Inches(y), Inches(w), Inches(h))
    shape.fill.solid()
    shape.fill.fore_color.rgb = RGBColor(0xEF, 0xF5, 0xFB)
    shape.line.color.rgb = RGBColor(0x44, 0x72, 0xC4)
    tf = shape.text_frame
    tf.auto_size = MSO_AUTO_SIZE.NONE
    tf.word_wrap = True
    tf.vertical_anchor = anchor
    p = tf.paragraphs[0]
    p.text = text
    p.alignment = PP_ALIGN.CENTER
    p.font.name = "Arial"
    p.font.size = Pt(18)
    p.font.color.rgb = RGBColor(0x10, 0x10, 0x10)
    return shape


def _hidden(shape, value):
    shape._element.xpath(".//p:cNvPr")[0].set("hidden", value)
    return shape


def _build_hidden_nodes(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for index, value in enumerate([None, "0", "false"]):
        _label(slide.shapes, f"VISIBLE {value or 'absent'}", 0.8 + index * 4, 0.6)
    for index, value in enumerate(["1", "true"]):
        _hidden(_label(slide.shapes, f"HIDDEN shape {value}", 0.8 + index * 4, 1.8), value)
        group = slide.shapes.add_group_shape()
        _label(group.shapes, f"HIDDEN group {value}", 0.8 + index * 4, 3.0)
        _hidden(group, value)
    _label(slide.shapes, "VISIBLE sibling", 8.8, 3.0)
    for index, template in enumerate([slide.slide_layout, slide.slide_layout.slide_master]):
        source = _hidden(_label(slide.shapes, "HIDDEN template", 0.8 + index * 4, 4.8), "true")
        element = deepcopy(source._element)
        element.xpath(".//p:cNvPr")[0].set("id", str(5000 + index))
        template._element.find("{http://schemas.openxmlformats.org/presentationml/2006/main}cSld").find("{http://schemas.openxmlformats.org/presentationml/2006/main}spTree").insert_element_before(element, "p:extLst")
        source._element.getparent().remove(source._element)


def _build_preset_text_rectangles(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    _label(slide.shapes, "Sample text", 0.8, 0.7, h=1.5, preset=MSO_SHAPE.FLOWCHART_DOCUMENT)
    _label(slide.shapes, "Sample text", 4.8, 0.7, h=2.5, preset=MSO_SHAPE.FLOWCHART_DOCUMENT)
    _label(slide.shapes, "Sample text", 8.8, 0.7, h=1.5)
    for index, anchor in enumerate([MSO_VERTICAL_ANCHOR.TOP, MSO_VERTICAL_ANCHOR.MIDDLE, MSO_VERTICAL_ANCHOR.BOTTOM]):
        _label(slide.shapes, "Anchor text", 0.8 + index * 4, 4.5, h=1.8,
               preset=MSO_SHAPE.FLOWCHART_DOCUMENT, anchor=anchor)
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for index, preset in enumerate([MSO_SHAPE.FLOWCHART_MULTIDOCUMENT, MSO_SHAPE.WAVE, MSO_SHAPE.CLOUD]):
        _label(slide.shapes, "Sample text", 0.8 + index * 4, 1.0, h=2.5, preset=preset)
    group = slide.shapes.add_group_shape()
    _label(group.shapes, "Grouped text", 0.8, 4.5, h=1.5, preset=MSO_SHAPE.FLOWCHART_DOCUMENT)
    group.width = Inches(4.5)
    group.height = Inches(2.0)


def _kerning_sample(shapes, name, x, y, size, kern, *, fit="noAutofit", wrap="none"):
    shape = shapes.add_textbox(Inches(x), Inches(y), Inches(3.7), Inches(1.2))
    shape.name = name
    tf = shape.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    body_pr = tf._txBody.find(qn("a:bodyPr"))
    body_pr.set("wrap", wrap)
    for child in list(body_pr):
        if child.tag in {qn("a:noAutofit"), qn("a:spAutoFit"), qn("a:normAutofit")}:
            body_pr.remove(child)
    etree.SubElement(body_pr, qn(f"a:{fit}"))
    p = tf.paragraphs[0]
    p.font.name = "Arial"
    p.font.size = Pt(size)
    p.font.color.rgb = RGBColor(0, 0, 0)
    # Every explicit zero must override this inherited, positive threshold.
    p.font._element.set("kern", "1200")
    run = p.add_run()
    run.text = "AVATAR To WA" if wrap == "none" else "AVATAR To WA AVATAR To WA AVATAR To WA"
    if kern is not None:
        run.font._element.set("kern", str(kern))
    run.font._element.set("spc", "100")
    return shape


def _build_kerning_thresholds(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for row, size in enumerate([10, 12, 24]):
        for column, kern in enumerate([0, 1, 1200, 2400]):
            _kerning_sample(slide.shapes, f"{size}pt kern={kern}",
                            0.35 + column * 3.25, 0.5 + row * 2.1, size, kern)
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for column, fit in enumerate(["noAutofit", "spAutoFit", "normAutofit"]):
        for row, kern in enumerate([0, None]):
            group = slide.shapes.add_group_shape()
            _kerning_sample(group.shapes, f"{fit} inherited={kern is None}",
                            0.4 + column * 4.25, 0.5 + row * 3.0, 24, kern,
                            fit=fit, wrap="square")


def _bullet_metrics_sample(shapes, name, x, y, *, alignment, bullet_font="Arial",
                           bullet_size=100000, fit="noAutofit", wrapped=False):
    shape = shapes.add_textbox(Inches(x), Inches(y), Inches(3.7), Inches(2.2))
    shape.name = name
    tf = shape.text_frame
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = MSO_VERTICAL_ANCHOR.MIDDLE
    body_pr = tf._txBody.find(qn("a:bodyPr"))
    body_pr.set("wrap", "square")
    for child in list(body_pr):
        if child.tag in {qn("a:noAutofit"), qn("a:spAutoFit"), qn("a:normAutofit")}:
            body_pr.remove(child)
    etree.SubElement(body_pr, qn(f"a:{fit}"))
    for index, text in enumerate(["First instruction", "Bullet instruction" + (
            " wraps through several words in this paragraph" if wrapped else ""),
            "Following instruction"]):
        p = tf.paragraphs[0] if index == 0 else tf.add_paragraph()
        p.text = text
        p.alignment = alignment
        p.line_spacing = 1.3
        p.font.name = "Arial"
        p.font.size = Pt(12)
        p.font.color.rgb = RGBColor(0, 0, 0)
        props = p._p.get_or_add_pPr()
        if index == 1:
            props.set("marL", "171450")
            props.set("indent", "-171450")
            for tag, key, value in [("buSzPct", "val", str(bullet_size)),
                                    ("buFont", "typeface", bullet_font),
                                    ("buChar", "char", "•")]:
                element = etree.Element(qn(f"a:{tag}"))
                element.set(key, value)
                props.insert_element_before(element, "a:defRPr")
        else:
            props.insert_element_before(etree.Element(qn("a:buNone")), "a:defRPr")


def _build_bullet_line_metrics(prs):
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for row, alignment in enumerate([PP_ALIGN.CENTER, PP_ALIGN.RIGHT]):
        for column, (font, size) in enumerate([("Arial", 100000),
                                                ("Times New Roman", 100000),
                                                ("Arial", 200000)]):
            _bullet_metrics_sample(slide.shapes, f"Bullet {font} {size} {alignment}",
                                   0.4 + column * 4.25, 0.6 + row * 3.1,
                                   alignment=alignment, bullet_font=font, bullet_size=size)
    slide = prs.slides.add_slide(prs.slide_layouts[6])
    for column, fit in enumerate(["noAutofit", "spAutoFit", "normAutofit"]):
        for row, alignment in enumerate([PP_ALIGN.LEFT, PP_ALIGN.CENTER]):
            group = slide.shapes.add_group_shape()
            _bullet_metrics_sample(group.shapes, f"Grouped bullet {fit} {alignment}",
                                   0.4 + column * 4.25, 0.6 + row * 3.1,
                                   alignment=alignment, bullet_size=200000,
                                   fit=fit, wrapped=True)


def _build_glyph_rasterization(prs):
    # Avoid a 1279.968px source being stretched to a 1280px native PNG.
    prs.slide_width = Inches(40 / 3)
    prs.slide_height = Inches(7.5)
    # Keep advances, pixel font-em rounding and paint color independently visible.
    # Repeated straight stems expose placement changes without relying on SSIM alone.
    for page, sizes in enumerate([(10, 25), (10.25, 25.25)]):
        slide = prs.slides.add_slide(prs.slide_layouts[6])
        samples = product(["Arial", "Times New Roman"], sizes,
                          ["FF0000", "000000"], [0, 100])
        for index, (family, size, color, spacing) in enumerate(samples):
            column, row = divmod(index, 8)
            shape = slide.shapes.add_textbox(
                Inches(0.2 + column * 6.65), Inches(0.15 + row * 0.84),
                Inches(6.35), Inches(0.78))
            shape.name = f"Glyph {page}-{index:02d} {family} {size}pt {color} spc={spacing}"
            tf = shape.text_frame
            tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
            tf.auto_size = MSO_AUTO_SIZE.NONE
            tf.word_wrap = False
            body_pr = tf._txBody.find(qn("a:bodyPr"))
            body_pr.set("horzOverflow", "overflow")
            body_pr.set("vertOverflow", "overflow")
            paragraph = tf.paragraphs[0]
            paragraph.alignment = PP_ALIGN.LEFT
            run = paragraph.add_run()
            run.text = f"G{index:02d} HHHH IIII AVATAR To WA"
            run.font.name = family
            run.font.size = Pt(size)
            run.font.bold = run.font.italic = False
            run.font.color.rgb = RGBColor.from_string(color)
            run.font._element.set("kern", "0")
            run.font._element.set("spc", str(spacing))


def issue_case_definitions():
    return [
        {
            "name": "oracle-pypptx-composite-0021-hidden-nodes",
            "build_fn": _build_hidden_nodes,
            "coverage": {
                "oracle": "native-powerpoint",
                "requiredFonts": ["Arial"],
                "features": ["node.hidden.true-false", "node.hidden.group-subtree", "node.hidden.layout-master"],
            },
        },
        {
            "name": "oracle-pypptx-text-0064-preset-text-rectangles",
            "build_fn": _build_preset_text_rectangles,
            "slide_count": 2,
            "coverage": {
                "oracle": "native-powerpoint",
                "requiredFonts": ["Arial"],
                "features": ["text.preset-rectangle", "text.anchor.top-center-bottom", "text.preset-rectangle.group-scale"],
            },
        },
        {
            "name": "oracle-pypptx-text-0065-kerning-thresholds",
            "build_fn": _build_kerning_thresholds,
            "slide_count": 2,
            "coverage": {
                "oracle": "native-powerpoint",
                "requiredFonts": ["Arial"],
                "features": ["text.kerning.zero-disables", "text.kerning.positive-threshold",
                             "text.kerning.inherited-override", "text.kerning.group-wrap-autofit"],
            },
        },
        {
            "name": "oracle-pypptx-text-0066-bullet-line-metrics",
            "build_fn": _build_bullet_line_metrics,
            "slide_count": 2,
            "coverage": {
                "oracle": "native-powerpoint",
                "requiredFonts": ["Arial", "Times New Roman"],
                "features": ["text.bullet.font-independent-line-height",
                             "text.bullet.oversized-marker", "text.bullet.center-right-gutter",
                             "text.bullet.group-wrap-autofit"],
            },
        },
        {
            "name": "oracle-pypptx-text-0067-glyph-advance-rasterization",
            "build_fn": _build_glyph_rasterization,
            "slide_count": 2,
            "coverage": {
                "oracle": "native-powerpoint",
                "requiredFonts": ["Arial", "Times New Roman"],
                "features": ["text.glyph.advance-grid", "text.glyph.fractional-font-em",
                             "text.glyph.color-antialiasing", "text.glyph.tracking-after-advance"],
            },
        },
    ]
