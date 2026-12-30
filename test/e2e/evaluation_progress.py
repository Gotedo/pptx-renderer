"""Bounded, request-scoped snapshots for the interactive comparison page."""
from collections import OrderedDict


class EvaluationProgressStore:
    def __init__(self, capacity=32):
        self.capacity = capacity
        self._runs = OrderedDict()

    def begin(self, case_key, evaluation_id, slide_count, provenance, per_slide, *, replace_existing=False):
        key = (case_key, evaluation_id)
        if key in self._runs and not replace_existing:
            raise ValueError("Evaluation ID is already in use")
        while len(self._runs) >= self.capacity:
            self._runs.popitem(last=False)
        self._runs[key] = {
            "evaluationId": evaluation_id, "status": "running",
            "slideCount": slide_count, "provenance": provenance,
            "perSlide": per_slide,
        }

    def snapshot(self, case_key, evaluation_id):
        state = self._runs.get((case_key, evaluation_id))
        if state is None:
            return None
        rows = list(state["perSlide"])
        return {**state, "perSlide": rows, "completedSlideCount": len(rows)}

    def finish(self, case_key, evaluation_id, result):
        state = self._runs.get((case_key, evaluation_id))
        if state is not None:
            state.update(result)
            state["status"] = "complete"
