import importlib.util
import json
from pathlib import Path
from zipfile import ZipFile

import pytest
from lxml import etree


@pytest.mark.parametrize("space_first_last_para", [False, True])
def test_fraction_controls_preserve_drawingml_paragraph_property_order(
    tmp_path: Path, space_first_last_para: bool
):
    path = Path(__file__).parent / "scripts" / "generate_fraction_font_controls.py"
    spec = importlib.util.spec_from_file_location("fraction_font_controls", path)
    assert spec is not None and spec.loader is not None
    generator = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(generator)
    generator.generate(tmp_path, space_first_last_para)

    cases = json.loads((tmp_path / "cases.json").read_text())
    assert cases["planningMode"] == "observation-only"
    assert len(cases["cases"]) == 104
    # CT_TextParagraphProperties sequence: line spacing precedes paragraph
    # margins, bullet choices, and default run properties. PowerPoint ignores
    # an out-of-order lnSpc even when a permissive XML reader can find it.
    schema_order = {name: i for i, name in enumerate(
        ["lnSpc", "spcBef", "spcAft", "buNone", "defRPr"]
    )}
    paragraphs = 0
    with ZipFile(tmp_path / "source.pptx") as package:
        for part in package.namelist():
            if not part.startswith("ppt/slides/slide") or not part.endswith(".xml"):
                continue
            root = etree.fromstring(package.read(part))
            for props in root.findall(".//{*}pPr"):
                names = [etree.QName(child).localname for child in props]
                assert set(names) == set(schema_order), (part, names)
                assert [schema_order[name] for name in names] == sorted(
                    schema_order[name] for name in names
                ), (part, names)
                assert props.find("{*}lnSpc/{*}spcPct").get("val") == "150000"
                paragraphs += 1
            for body in root.findall(".//{*}bodyPr"):
                assert body.get("spcFirstLastPara") == ("1" if space_first_last_para else None)
    assert paragraphs == 104
