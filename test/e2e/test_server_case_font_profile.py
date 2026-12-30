from pathlib import Path
import json

import pytest

import server


def configure_case(tmp_path, monkeypatch, source=None, profile="font-profiles/native.json"):
    monkeypatch.delenv("PPTX_E2E_FONT_PROFILE", raising=False)
    folder = tmp_path / ("windows-cases" if source == "windows" else "cases") / "sample"
    folder.mkdir(parents=True)
    (folder / "render-config.json").write_text(json.dumps({"version": 1, "fontProfile": profile}))
    monkeypatch.setattr(server, "TESTDATA_DIR", tmp_path)
    return folder


@pytest.mark.parametrize("source", [None, "windows"])
def test_case_font_profile_is_shared_by_viewer_endpoint_and_screenshot(tmp_path, monkeypatch, source):
    configure_case(tmp_path, monkeypatch, source)
    assert server._case_font_profile_ref("sample", source) == "font-profiles/native.json"
    assert server.render_profile("sample", source) == {"fontProfile": "font-profiles/native.json"}
    assert "fontProfile=font-profiles%2Fnative.json" in server._render_slide_url("sample", 2, source)


def test_explicit_runtime_profile_takes_precedence(tmp_path, monkeypatch):
    configure_case(tmp_path, monkeypatch)
    monkeypatch.setenv("PPTX_E2E_FONT_PROFILE", "font-profiles/runtime.json")
    assert server.render_profile("sample", None) == {"fontProfile": "font-profiles/runtime.json"}


def test_unconfigured_case_keeps_existing_host_fonts(tmp_path, monkeypatch):
    folder = configure_case(tmp_path, monkeypatch)
    (folder / "render-config.json").unlink()
    assert server.render_profile("sample", None) == {"fontProfile": None}


@pytest.mark.parametrize("profile", ["../escape.json", "/absolute.json", "https://example.com/font.json", 42])
def test_invalid_case_profile_fails_instead_of_silently_comparing_other_fonts(tmp_path, monkeypatch, profile):
    configure_case(tmp_path, monkeypatch, profile=profile)
    with pytest.raises(ValueError):
        server._case_font_profile_ref("sample", None)


def test_capture_url_can_pin_the_profile_for_an_evaluation(tmp_path, monkeypatch):
    configure_case(tmp_path, monkeypatch)
    assert "fontProfile=font-profiles%2Fcaptured.json" in server._render_slide_url("sample", 0, None, font_profile_ref="font-profiles/captured.json")
    assert server._render_slide_url("sample", 0, None, font_profile_ref=None).endswith("&fontProfile=")
