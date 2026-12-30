import asyncio
import json
from zipfile import ZipFile

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

import server


def setup_case(tmp_path, monkeypatch):
    project=tmp_path/'project';(project/'src').mkdir(parents=True)
    code=project/'src/sample.ts';code.write_text('version1')
    data=project/'test/e2e/testdata';folder=data/'cases/sample';(folder/'slides').mkdir(parents=True)
    source=folder/'source.pptx'
    with ZipFile(source,'w') as package:package.writestr('_rels/.rels','<Relationships/>')
    images=[np.full((24,32,3),255,dtype=np.uint8) for _ in range(2)]
    for i,a in enumerate(images):
        a[4:12,6:18]=[10+i*80,20,90];Image.fromarray(a).save(folder/f'slides/slide{i+1}.png')
    calls=[]
    class Browser:version='test-browser-1'
    async def browser():return Browser()
    async def capture(_browser,_case,index,*args,**kwargs):calls.append(index);return images[index].copy()
    monkeypatch.setattr(server,'PROJECT_ROOT',project)
    monkeypatch.setattr(server,'TESTDATA_DIR',data)
    monkeypatch.setattr(server,'REPORTS_DIR',project/'reports');server.REPORTS_DIR.mkdir()
    monkeypatch.setattr(server,'host_font_files',lambda:[])
    monkeypatch.setattr(server.tdp,'source_pptx',lambda *_:source)
    monkeypatch.setattr(server.tdp,'ground_truth_pdf',lambda *_:folder/'ground-truth.pdf')
    monkeypatch.setattr(server.tdp,'has_png_ground_truth',lambda *_:True)
    monkeypatch.setattr(server.tdp,'slide_png',lambda _case,n,*_:folder/f'slides/slide{n}.png')
    monkeypatch.setattr(server,'get_browser',browser)
    monkeypatch.setattr(server,'build_slide_to_pdf_mapping',lambda *_:[0,1])
    monkeypatch.setattr(server,'screenshot_slide',capture)
    monkeypatch.setattr(server,'_evaluation_lock',asyncio.Lock())
    server._eval_cache.clear()
    return source,code,folder,images,calls,Browser


def test_complete_cache_skips_rendering_and_versions_only_changed_pairs(tmp_path,monkeypatch):
    source,code,folder,images,calls,Browser=setup_case(tmp_path,monkeypatch)
    async def run():
        first=await server.evaluate_file('sample',None,'cache-first')
        assert first['evaluationErrorCount']==0 and not first['cache']['hit'] and calls==[0,1]
        second=await server.evaluate_file('sample',None,'cache-second')
        assert second['cache']['hit'] and calls==[0,1]
        assert server.evaluation_progress('sample','cache-second',None)['status']=='complete'
        before=[r['diffVersion']for r in first['perSlide']]
        # A renderer edit captures the new version; unchanged pages reuse their comparison.
        code.write_text('version2');images[0][0,0]=[20,30,40]
        third=await server.evaluate_file('sample',None)
        assert not third['cache']['hit'] and calls==[0,1,0,1]
        assert third['perSlide'][0]['diffVersion']!=before[0]
        assert third['perSlide'][1]['diffVersion']==before[1]
        assert third['perSlide'][1]['comparisonCacheHit']
        # Change the original reference only, then change the PPTX version only.
        Image.fromarray(images[0]).save(folder/'slides/slide1.png')
        fourth=await server.evaluate_file('sample',None)
        assert fourth['cache']['version']!=third['cache']['version']
        assert fourth['perSlide'][0]['diffVersion']!=third['perSlide'][0]['diffVersion']
        with ZipFile(source,'a')as package:package.writestr('updated.xml','version2')
        fifth=await server.evaluate_file('sample',None)
        assert fifth['cache']['version']!=fourth['cache']['version']
        assert all(r['comparisonCacheHit']for r in fifth['perSlide'])
        Browser.version='test-browser-2'
        sixth=await server.evaluate_file('sample',None)
        assert sixth['cache']['version']!=fifth['cache']['version']
        return first
    first=asyncio.run(run());client=TestClient(server.app)
    response=client.get(f"/api/diff/sample/0?v={first['perSlide'][0]['diffVersion']}")
    assert response.status_code==200 and 'immutable'in response.headers['cache-control']
    assert client.get(f"/api/diff/other/0?v={first['perSlide'][0]['diffVersion']}").status_code==404
    assert client.get('/api/diff/sample/0?v=invalid').status_code==404


def test_font_changes_and_corrupt_cached_output_force_preparation(tmp_path,monkeypatch):
    source,code,folder,images,calls,Browser=setup_case(tmp_path,monkeypatch)
    font=folder/'font.ttf';font.write_bytes(b'font-version-1')
    profile=folder/'fonts.json';profile.write_text(json.dumps({'version':1,'id':'fixture','fontFaces':[{'family':'Fixture','path':'cases/sample/font.ttf'}]}))
    (folder/'render-config.json').write_text(json.dumps({'version':1,'fontProfile':'cases/sample/fonts.json'}))
    async def run():
        first=await server.evaluate_file('sample',None)
        font.write_bytes(b'font-version-2')
        second=await server.evaluate_file('sample',None)
        assert second['cache']['version']!=first['cache']['version'] and len(calls)==4
        path=server.REPORTS_DIR/'comparison-cache/pairs'/second['perSlide'][0]['diffVersion']/'diff.png'
        path.write_bytes(b'corrupt')
        third=await server.evaluate_file('sample',None)
        assert not third['cache']['hit'] and len(calls)==6
        assert not third['perSlide'][0]['comparisonCacheHit']
    asyncio.run(run())


def test_inputs_changed_during_render_are_not_published_as_ready(tmp_path,monkeypatch):
    source,code,folder,images,calls,Browser=setup_case(tmp_path,monkeypatch)
    async def capture(*args,**kwargs):code.write_text('new while rendering');return images[0]
    monkeypatch.setattr(server,'screenshot_slide',capture)
    client=TestClient(server.app)
    assert client.post('/api/evaluate/sample').status_code==409
    assert not list((server.REPORTS_DIR/'comparison-cache/evaluations').glob('*.json'))


def test_cold_reviewer_shares_background_progress_and_capture(tmp_path,monkeypatch):
    source,code,folder,images,calls,Browser=setup_case(tmp_path,monkeypatch)
    async def run():
        second_started=asyncio.Event();release=asyncio.Event()
        async def capture(_browser,_case,index,*args,**kwargs):
            calls.append(index)
            if index==1:
                second_started.set();await release.wait()
            return images[index].copy()
        monkeypatch.setattr(server,'screenshot_slide',capture)
        background=asyncio.create_task(server.evaluate_file('sample',None))
        await second_started.wait()
        probe=await server.evaluate_file('sample',None,prepared_only=True)
        assert probe.status_code==204 and calls==[0,1]
        reviewer=asyncio.create_task(server.evaluate_file('sample',None,'cold-reviewer'))
        await asyncio.sleep(.01)
        snapshot=server.evaluation_progress('sample','cold-reviewer',None)
        assert snapshot['status']=='running' and snapshot['completedSlideCount']==1
        assert snapshot['perSlide'][0]['ssim']==1
        release.set();first,second=await asyncio.gather(background,reviewer)
        assert not first['cache']['hit'] and second['cache']['hit']
        assert calls==[0,1]
        assert server.evaluation_progress('sample','cold-reviewer',None)['status']=='complete'
    asyncio.run(run())


def test_prepared_only_misses_do_not_render_and_image_versions_are_available(tmp_path,monkeypatch):
    source,code,folder,images,calls,Browser=setup_case(tmp_path,monkeypatch)
    client=TestClient(server.app)
    assert client.post('/api/evaluate/sample?prepared_only=true').status_code==204
    assert calls==[]
    first=client.post('/api/evaluate/sample').json()
    assert first['evaluationErrorCount']==0 and calls==[0,1]
    response=client.post('/api/evaluate/sample?prepared_only=true')
    assert response.status_code==200 and response.json()['cache']['hit'] and calls==[0,1]
    row=first['perSlide'][0]
    assert row['captureSize']=={'width':32,'height':24}
    for kind in ['pdf','html']:
        image=client.get(f"/api/screenshot/{kind}/sample/0?v={row['diffVersion']}")
        assert image.status_code==200 and 'immutable' in image.headers['cache-control']
        assert client.get(f"/api/screenshot/{kind}/sample/0?v=bad").status_code==404


def test_preserved_mtime_and_size_cannot_reuse_an_older_content_hash(tmp_path):
    import os
    from oracle.provenance import fingerprint_file
    path=tmp_path/'source.pptx';path.write_bytes(b'first-version')
    previous=path.stat();first=fingerprint_file(path,tmp_path)
    path.write_bytes(b'other-version')
    os.utime(path,ns=(previous.st_atime_ns,previous.st_mtime_ns))
    assert path.stat().st_size==previous.st_size
    assert fingerprint_file(path,tmp_path)['sha256']!=first['sha256']


@pytest.mark.parametrize('changed', [('revision-one', False), ('revision-two', False), ('revision-two', True)])
def test_git_metadata_alone_keeps_prepared_rasters_available(tmp_path, monkeypatch, changed):
    _, code, _, _, calls, _ = setup_case(tmp_path, monkeypatch)
    original_provenance = server.collect_evaluation_provenance
    git_state = ['revision-one', True]

    def provenance(**kwargs):
        return original_provenance(**kwargs, renderer_revision=git_state[0], renderer_dirty=git_state[1])

    monkeypatch.setattr(server, 'collect_evaluation_provenance', provenance)

    async def run():
        first = await server.evaluate_file('sample', None)
        git_state[:] = changed
        # Commits and unrelated working-tree changes do not alter renderer bytes.
        second = await server.evaluate_file('sample', None, prepared_only=True)
        assert isinstance(second, dict), 'prepared cache must remain available after committing'
        assert second['cache']['hit'] and second['cache']['version'] == first['cache']['version']
        assert calls == [0, 1]
        # Provenance describes the capture that produced these actual images.
        assert second['provenance']['renderer']['revision'] == 'revision-one'
        assert second['provenance']['renderer']['dirty'] is True
        assert second['provenance']['renderer']['content'] == first['provenance']['renderer']['content']
        code.write_text('changed-renderer-bytes')
        miss = await server.evaluate_file('sample', None, prepared_only=True)
        assert miss.status_code == 204 and calls == [0, 1]
        third = await server.evaluate_file('sample', None)
        assert not third['cache']['hit'] and calls == [0, 1, 0, 1]
        assert third['provenance']['renderer']['revision'] == changed[0]
        assert third['provenance']['renderer']['dirty'] == changed[1]

    asyncio.run(run())
