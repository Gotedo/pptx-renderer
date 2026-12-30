import asyncio
from pathlib import Path
from review_preparation import ReviewPreparer, file_state, renderer_identity


def test_debounce_serial_preparation_and_change_during_render():
    async def run():
        versions={'a':'1','b':'1'};calls=[];active=0
        async def discover():return list(versions)
        async def version(k):return versions[k]
        async def evaluate(k):
            nonlocal active
            active+=1;assert active==1;calls.append((k,versions[k]))
            if k=='a' and len(calls)==1:versions[k]='2'
            active-=1;return {'evaluationErrorCount':0}
        p=ReviewPreparer(discover,version,evaluate,debounce=2)
        await p.tick(0);await p.tick(1);assert calls==[]
        await p.tick(2);assert calls==[('a','1')]
        await p.tick(3);assert calls[-1]==('b','1')
        await p.tick(5);assert calls[-1]==('a','2')
        await p.tick(7);assert len(calls)==3
        versions['b']='2';await p.tick(8);await p.tick(9);assert len(calls)==3
        await p.tick(10);assert calls[-1]==('b','2')
    asyncio.run(run())


def test_failures_back_off_and_worker_stops_cleanly():
    async def run():
        calls=[]
        async def discover():return ['a']
        async def version(k):return '1'
        async def evaluate(k):calls.append(k);raise RuntimeError('Vite unavailable')
        p=ReviewPreparer(discover,version,evaluate,interval=.01,debounce=0,retry=30)
        await p.tick(asyncio.get_running_loop().time());assert calls==['a']
        await p.tick(asyncio.get_running_loop().time()+1);assert calls==['a']
        p.start();await asyncio.sleep(.03);await p.stop();assert p.task is None
    asyncio.run(run())


def test_renderer_version_tracks_actual_dirty_code_and_page_files(tmp_path, monkeypatch):
    import review_preparation as module
    monkeypatch.setattr(module,'host_font_files',lambda:[])
    (tmp_path/'src').mkdir();(tmp_path/'test/pages').mkdir(parents=True)
    a=tmp_path/'src/a.ts';a.write_text('first');p=tmp_path/'test/pages/render-slide.html';p.write_text('page')
    first=renderer_identity(tmp_path)
    a.write_text('second');assert renderer_identity(tmp_path)!=first
    second=renderer_identity(tmp_path);p.write_text('new page');assert renderer_identity(tmp_path)!=second
    before=file_state([a]);a.unlink();assert file_state([a])!=before


def test_review_ui_edits_do_not_invalidate_slide_capture(tmp_path,monkeypatch):
    import review_preparation as module
    monkeypatch.setattr(module,'host_font_files',lambda:[])
    (tmp_path/'test/pages').mkdir(parents=True)
    capture=tmp_path/'test/pages/render-slide.html';capture.write_text('capture')
    review=tmp_path/'test/pages/e2e-compare.html';review.write_text('review1')
    first=renderer_identity(tmp_path);review.write_text('review2')
    assert renderer_identity(tmp_path)==first
    capture.write_text('capture2');assert renderer_identity(tmp_path)!=first
