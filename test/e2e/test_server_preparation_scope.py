import asyncio
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import server
from review_preparation import ReviewPreparer, selected_review_files
from test_server_comparison_cache import setup_case


@pytest.mark.parametrize('value', [None, '', '  '])
def test_unset_filter_keeps_all_eligible_documents(value):
    assert selected_review_files(value) is None


def test_exact_comma_separated_document_stems():
    assert selected_review_files(' teach-music-2026-projector, biotherm-brand-logo-2021, teach-music-2026-projector, ') == frozenset({'teach-music-2026-projector', 'biotherm-brand-logo-2021'})


@pytest.mark.parametrize('value', [', ,', '../case', '/case', 'case\\other', '.', '..', 'case\x00other'])
def test_invalid_filter_does_not_fall_back_to_unrestricted_preparation(value):
    with pytest.raises(ValueError, match='PPTX_E2E_PREWARM_FILES'):
        selected_review_files(value)


def discovery(monkeypatch, tmp_path):
    sources = {None: ['teach-music-2026-projector', 'biotherm-brand-logo-2021', 'oracle-unused'], 'windows': ['teach-music-2026-projector']}
    inspected = []
    monkeypatch.setattr(server.tdp, 'list_cases', lambda source: sources[source])
    def references(name, source):
        inspected.append((name, source))
        return True
    monkeypatch.setattr(server.tdp, 'has_png_ground_truth', references)
    monkeypatch.setattr(server.tdp, 'ground_truth_pdf', lambda *_: tmp_path / 'missing.pdf')
    monkeypatch.setattr(server, '_watched_review_cases', {('biotherm-brand-logo-2021', None), ('oracle-watched', None)})
    return inspected


def test_default_discovery_retains_regular_documents_and_opted_in_oracles(monkeypatch, tmp_path):
    discovery(monkeypatch, tmp_path)
    monkeypatch.delenv('PPTX_E2E_PREWARM_FILES', raising=False)
    assert asyncio.run(server._discover_review_cases()) == {
        ('teach-music-2026-projector', None), ('teach-music-2026-projector', 'windows'),
        ('biotherm-brand-logo-2021', None), ('oracle-watched', None),
    }


def test_filter_applies_to_discovered_and_explicitly_watched_cases_before_inspection(monkeypatch, tmp_path):
    inspected = discovery(monkeypatch, tmp_path)
    monkeypatch.setenv('PPTX_E2E_PREWARM_FILES', 'teach-music-2026-projector')
    expected = {('teach-music-2026-projector', None), ('teach-music-2026-projector', 'windows')}
    assert asyncio.run(server._discover_review_cases()) == expected
    assert set(inspected) == expected


def test_explicit_filter_can_select_an_oracle_without_visiting_it_first(monkeypatch, tmp_path):
    discovery(monkeypatch, tmp_path)
    monkeypatch.setenv('PPTX_E2E_PREWARM_FILES', 'oracle-unused')
    assert asyncio.run(server._discover_review_cases()) == {('oracle-unused', None)}


def test_unknown_filter_never_prepares_an_unrelated_document(monkeypatch, tmp_path):
    inspected = discovery(monkeypatch, tmp_path)
    monkeypatch.setenv('PPTX_E2E_PREWARM_FILES', 'not-installed-yet')
    assert asyncio.run(server._discover_review_cases()) == set()
    assert inspected == []


def test_unselected_source_changes_and_visits_do_not_generate_work(monkeypatch, tmp_path):
    discovery(monkeypatch, tmp_path)
    monkeypatch.setenv('PPTX_E2E_PREWARM_FILES', 'teach-music-2026-projector')
    async def run():
        versions = {('teach-music-2026-projector', None): '1', ('teach-music-2026-projector', 'windows'): '1'}
        checked, evaluated = [], []
        async def version(key):
            checked.append(key)
            return versions[key]
        async def evaluate(key):
            evaluated.append(key)
            return {'evaluationErrorCount': 0}
        p = ReviewPreparer(server._discover_review_cases, version, evaluate, debounce=0)
        await p.tick(0)
        await p.tick(1)
        server._watched_review_cases.add(('oracle-unused', None))
        server._watched_review_cases.add(('biotherm-brand-logo-2021', 'windows'))
        await p.tick(2)
        assert set(checked) == set(versions)
        assert set(evaluated) == set(versions)
        assert len(evaluated) == 2
        versions[('teach-music-2026-projector', None)] = '2'
        await p.tick(3)
        assert evaluated[-1] == ('teach-music-2026-projector', None)
        assert len(evaluated) == 3
    asyncio.run(run())


def test_readiness_identifies_excluded_documents_as_manual_without_hashing_them(monkeypatch):
    monkeypatch.setenv('PPTX_E2E_PREWARM_FILES', 'teach-music-2026-projector')
    monkeypatch.setattr(server, '_review_preparer', SimpleNamespace(states={}))
    client = TestClient(server.app)
    response = client.get('/api/review-readiness/biotherm-brand-logo-2021')
    assert response.status_code == 200
    assert response.json() == {'status': 'manual', 'backgroundEnabled': False}
    assert client.get('/api/review-readiness/teach-music-2026-projector').json()['backgroundEnabled'] is True


def test_manual_evaluation_still_works_for_an_excluded_document(tmp_path, monkeypatch):
    _, _, _, _, calls, _ = setup_case(tmp_path, monkeypatch)
    monkeypatch.setenv('PPTX_E2E_PREWARM_FILES', 'teach-music-2026-projector')
    result = asyncio.run(server.evaluate_file('sample', None))
    assert result['evaluationErrorCount'] == 0
    assert calls == [0, 1]
