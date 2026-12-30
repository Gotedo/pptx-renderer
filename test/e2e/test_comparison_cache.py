from concurrent.futures import ThreadPoolExecutor
import json
import numpy as np
import pytest
from comparison_cache import ComparisonCache


def pair():
    a = np.full((24, 32, 3), 255, dtype=np.uint8)
    b = a.copy(); b[4:12, 6:18] = [120, 40, 20]
    return a, b


def calculator(calls):
    def compute(a, b):
        calls.append(1)
        return ({"ssim": .98, "mae": 2., "color_hist_corr": .9},
                {"fg_iou": .8, "fg_iou_tolerant": .9, "chamfer_score": .99})
    return compute


def test_pair_persists_and_reuses_metrics_and_all_images_after_restart(tmp_path):
    a, b = pair(); calls = []; scope = {"case": "sample", "slide": 0}
    cache = ComparisonCache(tmp_path)
    first = cache.compare(scope, a, b, calculator(calls))
    paths = [cache.image_path(first['version'], scope, name) for name in ['reference', 'candidate', 'diff']]
    stamps = [p.stat().st_mtime_ns for p in paths]
    second = ComparisonCache(tmp_path).compare(scope, a, b, calculator(calls))
    assert not first['hit'] and second['hit'] and calls == [1]
    assert second['visual'] == first['visual']
    assert [p.stat().st_mtime_ns for p in paths] == stamps


@pytest.mark.parametrize('change', ['reference', 'candidate', 'shape', 'page', 'source', 'algorithm'])
def test_versions_invalidate_independently(tmp_path, monkeypatch, change):
    import comparison_cache as module
    a, b = pair(); scope = {"case": "sample", "source": "default", "slide": 0}; calls=[]
    c=ComparisonCache(tmp_path); first=c.compare(scope,a,b,calculator(calls))
    if change == 'reference': a[0,0,0] = 1
    if change == 'candidate': b[0,0,0] = 1
    if change == 'shape': a=a.reshape(32,24,3)
    if change == 'page': scope={**scope, "slide": 1}
    if change == 'source': scope={**scope, "source": "windows"}
    if change == 'algorithm': monkeypatch.setattr(module,'algorithm_version',lambda:'updated')
    second=c.compare(scope,a,b,calculator(calls))
    assert first['version'] != second['version'] and not second['hit'] and len(calls)==2


@pytest.mark.parametrize('corrupt', ['json', 'diff', 'candidate', 'metric'])
def test_partial_or_corrupt_entry_is_regenerated(tmp_path, corrupt):
    a,b=pair();calls=[];c=ComparisonCache(tmp_path);r=c.compare('sample',a,b,calculator(calls))
    folder=tmp_path/'pairs'/r['version']
    if corrupt=='json': (folder/'metrics.json').write_text('{')
    elif corrupt=='metric':
        data=json.loads((folder/'metrics.json').read_text());data['visual']['ssim']=float('nan');(folder/'metrics.json').write_text(json.dumps(data))
    else: (folder/f'{corrupt}.png').write_bytes(b'broken')
    assert not c.compare('sample',a,b,calculator(calls))['hit'] and len(calls)==2


def test_concurrent_requests_compute_once_and_preserve_other_versions(tmp_path):
    a,b=pair();c=ComparisonCache(tmp_path);calls=[]
    with ThreadPoolExecutor(max_workers=4) as pool:
        results=list(pool.map(lambda _: c.compare('sample',a,b,calculator(calls)),range(4)))
    assert len(calls)==1 and sum(r['hit'] for r in results)==3
    assert c.image_path('../escape','sample') is None
    assert c.image_path(results[0]['version'],'other') is None


def test_complete_result_reuses_only_present_valid_pairs(tmp_path):
    a,b=pair();c=ComparisonCache(tmp_path);r=c.compare('sample',a,b,calculator([]));version='a'*64
    result={'cache':{'version':version},'evaluationErrorCount':0,'perSlide':[{'ssim':.98,'diffVersion':r['version']}]}
    c.save_evaluation(version,result);assert c.load_evaluation(version)==result
    (tmp_path/'pairs'/r['version']/'diff.png').unlink()
    assert c.load_evaluation(version) is None
