import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
import server
from evaluation_progress import EvaluationProgressStore


def test_progress_endpoint_is_scoped_to_case_source_and_request(monkeypatch):
    store = EvaluationProgressStore()
    monkeypatch.setattr(server, "_eval_progress", store)
    key = server._cache_key("sample", None)
    store.begin(key, "request1", 2, {"native": True}, [{"slideIdx": 0, "ssim": .9912}])
    client = TestClient(server.app)
    r = client.get('/api/evaluation-progress/sample?evaluation_id=request1')
    assert r.status_code == 200
    assert r.json()["completedSlideCount"] == 1
    assert r.json()["provenance"] == {"native": True}
    assert client.get('/api/evaluation-progress/sample?evaluation_id=request2').status_code == 404
    assert client.get('/api/evaluation-progress/other?evaluation_id=request1').status_code == 404
    assert client.get('/api/evaluation-progress/sample?evaluation_id=request1&source=windows').status_code == 404


@pytest.mark.parametrize("value", ["", "../escape", "x" * 65, "résumé", "https://example.com"])
def test_invalid_progress_ids_are_rejected(value):
    with pytest.raises(HTTPException) as exc:
        server._validate_evaluation_id(value)
    assert exc.value.status_code == 400
