"""Exercise the application with an isolated library and a local stand-in for the Codex CLI."""
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from unittest.mock import patch


def test():
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)/'Test 中文'
        os.environ['FRAME_DATA'] = str(base/'资料')
        import review
        import dispatch
        import media
        from platform_support import alive
        assert alive(os.getpid())
        assert media.DATA == (base/'资料').resolve()
        sample = base/'试片.mp4'
        subprocess.run([media.FF, '-v','error','-f','lavfi','-i','testsrc2=size=320x180:rate=24',
                        '-frames:v','48','-c:v','libx264','-pix_fmt','yuv420p',str(sample)],check=True)
        with review.Server(('127.0.0.1',0),review.Handler) as srv:
            threading.Thread(target=srv.serve_forever,daemon=True).start()
            url = 'http://127.0.0.1:'+str(srv.server_port)
            client = urllib.request.build_opener(urllib.request.ProxyHandler({}))

            def request(route, body=None, **extra):
                if isinstance(body, dict):
                    body = json.dumps(body).encode()
                headers = {'Origin':url,'X-Frame-Board':'1',**extra}
                with client.open(urllib.request.Request(url+route,body,headers),timeout=20) as r:
                    return r.read()

            def api(*args, **kwargs):
                return json.loads(request(*args, **kwargs))

            assert api('/state')['clips'] == []
            assert b'board.js' in request('/')
            try:
                api('/submit',{},Origin='https://example.invalid')
                raise AssertionError('Unexpected origin accepted')
            except urllib.error.HTTPError as exc:
                assert exc.code == 403
            cid = api('/upload',sample.read_bytes(),**{'X-Filename':urllib.parse.quote(sample.name)})['id']
            clip = media.getclip(cid)
            assert clip['version']=='V1' and clip['count']==48
            assert request('/movie/'+cid,Range='bytes=10-20')==sample.read_bytes()[10:21]
            assert api('/index/'+cid)['times'][36]==1500000
            # Compare the independently served pause images to sequential decoding.
            from PIL import Image
            with media.av.open(str(sample)) as movie:
                for i, frame in enumerate(movie.decode(video=0)):
                    if i in (0, 36, 47):
                        data = request(f'/frame/{cid}/{i}')
                        with Image.open(io.BytesIO(data)) as still:
                            assert still.format=='PNG'
                            assert still.tobytes()==frame.to_image().tobytes()
            # Confirm the 4x3 compatibility previews use the correct presentation frames.
            from PIL import ImageChops, ImageStat
            for start in [7, 46]:
                with Image.open(io.BytesIO(request(f'/motion/{cid}/{start}'))) as sheet:
                    assert sheet.format=='JPEG' and sheet.size==(1280,540)
                    for offset in range(min(12,48-start)):
                        x,y=offset%4*320,offset//4*180
                        tile=sheet.crop((x,y,x+320,y+180))
                        expected=media.decode_frame(clip,start+offset)
                        diff=ImageChops.difference(tile,expected)
                        assert max(ImageStat.Stat(diff).mean)<10
            assert not list(media.FRAMES.iterdir()) and api('/state')['notes']==[]
            try:
                request(f'/frame/{cid}/48')
                raise AssertionError('Out-of-range frame accepted')
            except urllib.error.HTTPError as exc:
                assert exc.code==400
            noteid = api('/note',dict(action='new',clip=cid,frame=36,point=[.2,.5],text='降低亮度'))['id']
            note = api('/state')['notes'][0]
            assert note['timecode']=='00:01.500' and note['point']==[.2,.5]
            assert request('/still/'+noteid).startswith(b'\xff\xd8')
            for frames in [False, True]:
                content = request('/export/'+cid+'.zip'+('?frames=1' if frames else ''))
                with zipfile.ZipFile(io.BytesIO(content)) as z:
                    assert ('frames/F000036.jpg' in z.namelist()) == frames
                    assert 'path' not in json.loads(z.read('notes.json'))['notes'][0]
                    assert '降低亮度' in z.read('notes.txt').decode('utf-8-sig')
            mock = base/'fixture.py'
            mock.write_text("""
import sys, json, subprocess
from pathlib import Path
sys.stdin.buffer.read()
print(json.dumps({'type':'turn.started'}),flush=True)
subprocess.run([sys.argv[1],'-v','error','-i',sys.argv[2],'-vf','eq=brightness=-0.05','-c:v','libx264','review.mp4'],check=True)
out = Path(sys.argv[sys.argv.index('-o')+1])
out.write_text(json.dumps(dict(summary='ok',title='preview',items=[dict(id=sys.argv[3],status='done',result='adjusted')])),encoding='utf-8')
""",encoding='utf-8')
            with patch.object(dispatch,'executable',return_value=[sys.executable,str(mock),media.FF,str(sample),noteid]):
                jobid = api('/submit',dict(clip=cid,revisions={noteid:note['updated']}))['id']
            for _ in range(300):
                state = api('/state')
                job = state['jobs'][cid]
                if job['state'] not in dispatch.ACTIVE:
                    break
                time.sleep(.2)
            if job['state']!='done':
                folder = dispatch.JOBS/jobid
                for name in ['服务.log','诊断.log']:
                    if (folder/name).exists():
                        print((folder/name).read_bytes()[-2000:])
                raise AssertionError(job)
            assert state['notes'][0]['status']=='done'
            assert job['newVersion']=='V2' and job['decision']=='pending'
            api('/decision',dict(id=jobid,clip=job['newClip'],decision='accepted'))
            assert api('/state')['jobs'][cid]['decision']=='accepted'
            assert media.digest(sample)==clip['sha256']
            srv.shutdown()
            for _ in range(50):
                if not alive(media.read(dispatch.TABLE)[cid]['pid']):
                    break
                time.sleep(.1)
    print('PASS: upload, range, paused frames, playback sheets, notes, export, worker, output validation, acceptance')


if __name__=='__main__':
    test()
