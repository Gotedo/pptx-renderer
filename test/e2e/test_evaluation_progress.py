from evaluation_progress import EvaluationProgressStore
import pytest


def test_completed_rows_are_visible_before_the_full_result_and_keep_provenance():
    store = EvaluationProgressStore()
    rows = []
    provenance = {"sourceHash": "original", "fontProfileHash": "native"}
    store.begin("song", "request1", 2, provenance, rows)
    assert store.snapshot("song", "request1")["completedSlideCount"] == 0
    rows.append({"slideIdx": 0, "ssim": 0.9912})
    snapshot = store.snapshot("song", "request1")
    assert snapshot["status"] == "running"
    assert snapshot["perSlide"] == [{"slideIdx": 0, "ssim": 0.9912}]
    assert snapshot["provenance"] == provenance
    rows.append({"slideIdx": 1, "error": "capture failed"})
    assert len(snapshot["perSlide"]) == 1
    store.finish("song", "request1", {"perSlide": rows, "evaluationErrorCount": 1})
    final = store.snapshot("song", "request1")
    assert final["status"] == "complete"
    assert final["completedSlideCount"] == 2
    assert final["evaluationErrorCount"] == 1
    assert final["evaluationId"] == "request1"


def test_case_source_and_request_ids_do_not_mix():
    store = EvaluationProgressStore()
    store.begin("song", "first", 2, {}, [{"slideIdx": 0, "ssim": .9}])
    store.begin("windows:song", "first", 1, {}, [])
    store.begin("song", "second", 1, {}, [])
    assert store.snapshot("song", "first")["completedSlideCount"] == 1
    assert store.snapshot("windows:song", "first")["completedSlideCount"] == 0
    assert store.snapshot("song", "second")["completedSlideCount"] == 0
    assert store.snapshot("song", "absent") is None
    with pytest.raises(ValueError, match="already in use"):
        store.begin("song", "first", 1, {}, [])


def test_progress_retention_is_bounded():
    store = EvaluationProgressStore(capacity=2)
    for request in ["old", "middle", "latest"]:
        store.begin("song", request, 1, {}, [])
    assert store.snapshot("song", "old") is None
    assert store.snapshot("song", "middle") is not None
    assert store.snapshot("song", "latest") is not None
    store.finish("song", "old", {})  # An evicted request must not replace another run.
    assert store.snapshot("song", "latest")["status"] == "running"
