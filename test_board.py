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


def test_cli(mode, exe):
    # Exercise real argument parsing with a blank home. No model or review data is needed.
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)/'CLI 中文'
        os.environ['FRAME_DATA'] = str(base/'资料')
        import dispatch
        cwd = base/'新版'
        cwd.mkdir()
        env = {k:v for k,v in os.environ.items() if not k.startswith(('CODEX_', 'OPENAI_'))}
        env.update(HOME=str(base),USERPROFILE=str(base),CODEX_HOME=str(base))
        with (base/'诊断.log').open('wb') as err:
            cmd = dispatch.cli_command(exe,base,env,err)
        assert cmd[-1]=='-' and cmd[cmd.index('--sandbox')+1]=='workspace-write'
        assert cmd[cmd.index('-a')+1]=='never'
        assert {'--no-subagents','--ignore-user-config','--ephemeral'} <= set(cmd)
        flags = [cmd[i+1] for i,x in enumerate(cmd) if x=='--disable']
        assert sorted(flags)==['apps','browser_use','computer_use','plugins']
        config = []
        if mode=='legacy':
            assert '--web-search' not in cmd and '--strict-config' in cmd
            config = ['--config','web_search="disabled"']
            assert cmd[-3:-1]==config
        else:
            assert mode=='modern' and cmd[-3:-1]==['--web-search','disabled']
        def check(args):
            return subprocess.check_output(args,env=env,cwd=cwd,stdin=subprocess.DEVNULL,timeout=30)
        check([*cmd,'--help'])
        disabled = [arg for name in flags for arg in ('--disable',name)]
        rows = check([*exe,*config,*disabled,'features','list']).decode().splitlines()
        for feature in flags:
            assert any(line.split()[0]==feature and line.split()[-1]=='false' for line in rows if line.strip())
        print('PASS:',check([*exe,'--version']).decode().strip(),mode,'argument parsing and feature restrictions')


def test():
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)/'Test 中文'
        os.environ['FRAME_DATA'] = str(base/'资料')
        import review
        import dispatch
        import media
        from platform_support import alive
        assert alive(os.getpid())
        assert dispatch.search_args('  --web-search <MODE>')==['--web-search','disabled']
        for help_text in ['', '  -c, --config <key=value>', 'See --web-search for details']:
            try:
                dispatch.search_args(help_text)
            except ValueError as exc:
                assert str(exc)==dispatch.CLI_INCOMPATIBLE
            else:
                raise AssertionError('Unsupported CLI accepted')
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
            for asset in ['board.js','workspace.js','appearance.js','appearance.css','style.css']:
                assert asset.encode() in request('/') and request('/'+asset)
            for bad in ['', '  ', 'a\nb', 'a'*121, None]:
                try:
                    api('/folder',dict(name=bad))
                    raise AssertionError('Invalid folder accepted')
                except urllib.error.HTTPError as exc:
                    assert exc.code==400
            revision=api('/changes')
            assert api('/changes')==revision
            with client.open(url+'/events',timeout=2) as legacy:
                assert legacy.status==204 and legacy.read()==b''
            folder=api('/folder',dict(name=' 第二集 '))
            assert api('/changes')!=revision
            assert api('/folder',dict(name='第二集'))==folder
            empty=api('/state')
            assert empty['folders']==[folder] and empty['home']=='第二集' and empty['clips']==[]
            assert not media.LIB.exists()

            try:
                api('/submit',{},Origin='https://example.invalid')
                raise AssertionError('Unexpected origin accepted')
            except urllib.error.HTTPError as exc:
                assert exc.code == 403
            cid = api('/upload',sample.read_bytes(),**{'X-Filename':urllib.parse.quote(sample.name),'X-Project':urllib.parse.quote('第二集')})['id']
            clip = media.getclip(cid)
            assert clip['version']=='V1' and clip['count']==48
            assert request('/movie/'+cid,Range='bytes=10-20')==sample.read_bytes()[10:21]
            assert api('/index/'+cid)['times'][36]==1500000
            large=base/'range.mp4'
            content=bytes(range(256))*4400
            large.write_bytes(content)
            with patch.object(review,'playable',return_value=large):
                assert request('/movie/'+cid,Range='bytes=11-')==content[11:]
                for kind in ('video','audio'):
                    chunks=[]
                    for i in range(0,len(content),524288):
                        req=urllib.request.Request(url+'/movie/'+cid,headers={'Sec-Fetch-Dest':kind,'Range':f'bytes={i}-'})
                        with client.open(req,timeout=5) as resp:
                            assert resp.status==206
                            block=resp.read()
                            assert 0<len(block)<=524288
                            assert resp.headers['Content-Range']==f'bytes {i}-{i+len(block)-1}/{len(content)}'
                            chunks.append(block)
                    assert b''.join(chunks)==content
            assert request('/movie/'+cid+'?retry=1',Range='bytes=0-0')==sample.read_bytes()[:1]
            # A short sharing violation should not turn into a permanent player error.
            real_open=Path.open
            denied=[]
            def temporary_busy(path,*args,**kwargs):
                if path==Path(clip['path']) and len(denied)<2:
                    denied.append(1)
                    raise PermissionError()
                return real_open(path,*args,**kwargs)
            with patch.object(Path,'open',temporary_busy):
                assert request('/movie/'+cid,Range='bytes=0-0')==sample.read_bytes()[:1]
                assert len(denied)==2
            for bad,reason in [(dict(clip,path=str(base/'missing.mp4')),'路径不存在'),
                               (dict(clip,stat=[0,0]),'修改时间'),
                               (dict(clip,proxy=str(base/'missing.mp4')),'播放副本')]:
                with patch.object(review,'getclip',return_value=bad):
                    try:request('/movie/'+cid,Range='bytes=0-0')
                    except urllib.error.HTTPError as exc:
                        assert exc.code==400 and reason in json.load(exc)['error']
                    else:raise AssertionError('unavailable media served')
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
            # Separate HTTP requests should share the sequential decoder.
            # Count preview decodes only, not the full-resolution checks below.
            with patch.object(media,'indexed_frames',wraps=media.indexed_frames) as decoded:
                for start in [7, 19, 31, 43, 46]:
                    with Image.open(io.BytesIO(request(f'/motion/{cid}/{start}'))) as sheet:
                        assert sheet.format=='JPEG' and sheet.size==(1280,540)
                        for offset in range(min(12,48-start)):
                            x,y=offset%4*320,offset//4*180
                            tile=sheet.crop((x,y,x+320,y+180))
                            expected=media.decode_frame(clip,start+offset)
                            diff=ImageChops.difference(tile,expected)
                            assert max(ImageStat.Stat(diff).mean)<10
                starts=[call.args[1] for call in decoded.call_args_list if len(call.args)>3]
                assert starts==[7,46],starts
                assert not media._motion_idle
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
            bundle = api('/export/'+cid+'.frameboard.json')
            assert bundle['format']=='frameboard/1' and len(bundle['notes'])==1
            assert bundle['project']==clip['project']=='第二集'
            # Stale dialogs must not dismiss a later removal or a restored clip.
            saved=media.DB.read_bytes()
            api('/clip',dict(id=cid,action='trash'))
            hidden=api('/state')
            assert hidden['clips']==[] and hidden['folders']==[folder]
            first=hidden['removedClips'][0]
            assert first['id']==cid and 'path' not in first
            stale={'entries':{cid:first['removedAt']}}
            api('/clip',dict(id=cid,action='restore'))
            assert not api('/clip/clear',stale)['cleared']
            time.sleep(.01)
            api('/clip',dict(id=cid,action='trash'))
            assert not api('/clip/clear',stale)['cleared']
            second=api('/state')['removedClips'][0]
            assert api('/clip/clear',{'entries':{cid:second['removedAt']}})['cleared']==1
            assert api('/state')['removedClips'][0]['dismissed']
            assert request('/movie/'+cid,Range='bytes=0-0')==sample.read_bytes()[:1]
            assert api('/export/'+cid+'.frameboard.json')==bundle
            assert media.add(clip['path'],'第二集')['id']==cid
            assert api('/state')['removedClips']==[] and media.DB.read_bytes()==saved
            # One source path can be shared without moving or reassigning its notes.
            original=media.LIB.read_bytes()
            # Recovery uses only the folder index, including for a project with notes.
            saved_notes=media.DB.read_bytes()
            api('/folder',dict(name='第二集',action='trash'))
            hidden=api('/state')
            assert hidden['folders']==[] and hidden['trash']==[folder] and hidden['home']==''
            assert api('/index/'+cid)['times'][36]==1500000
            api('/folder',dict(name='第二集',action='restore'))
            assert api('/state')['folders']==[folder] and api('/state')['trash']==[]
            assert media.DB.read_bytes()==saved_notes
            api('/folder',dict(name='第三集'))
            assert original==media.LIB.read_bytes() and api('/state')['notes']==[note]
            other=media.add(clip['path'],'第三集')
            assert other['id']!=cid and other['version']=='V1'
            assert media.add(clip['path'],'第二集')['id']==cid
            assert api('/state')['notes']==[note]
            entry=bundle['notes'][0]
            assert entry['frame']==36 and entry['us']==1500000 and entry['point']==[.2,.5]
            assert entry['text']=='降低亮度' and set(bundle['frames'])=={'36'}
            import base64
            assert base64.b64decode(bundle['frames']['36'].split(',')[1])==request('/still/'+noteid)
            assert str(base) not in json.dumps(bundle,ensure_ascii=False) and 'path' not in entry
            assert api('/state')['notes']==[note] and not api('/state')['jobs']
            # The extension may receive only user-submitted snapshots. It cannot submit a job.
            import uuid
            client_id=str(uuid.uuid4())
            def poll(ack=None):
                return api('/chatgpt/receive',dict(client=client_id,ack=ack),Origin=review.PANEL_ORIGIN)
            def rejected(path,payload,code,**kw):
                try: api(path,payload,**kw)
                except urllib.error.HTTPError as exc: assert exc.code==code
                else: raise AssertionError('Invalid request accepted')
            assert api('/waveform/'+cid)['peaks']==[]
            sound=dict(action='new',clip=cid,frame=7,endFrame=18,track='audio',text='检查同步')
            rejected('/note',sound,400)
            with patch.object(review,'waveform',return_value=[1]):
                rejected('/note',dict(sound,endFrame=6),400)
                rejected('/note',dict(sound,endFrame=48),400)
                rejected('/note',dict(sound,point=[.1,.2]),400)
                soundid=api('/note',sound)['id']
                saved=next(n for n in api('/state')['notes'] if n['id']==soundid)
                assert saved['endFrame']==18 and saved['endUs']==api('/index/'+cid)['times'][19]
                assert saved['track']=='audio' and saved['endTimecode']=='00:00.792'
                row=api('/export/'+cid+'.frameboard.json')['notes'][0]
                assert row['track']=='audio' and row['comment']==sound['text']
                for field in ('frame','us','endFrame','endUs','endShot','endShotFrame'):
                    assert row[field]==saved[field]
                assert '音频' in row['text'] and saved['endTimecode'] in row['text']
                with zipfile.ZipFile(io.BytesIO(request('/export/'+cid+'.zip'))) as z:
                    assert json.loads(z.read('notes.json'))['notes'][0]['endFrame']==18
                api('/note',dict(action='deleted',id=soundid,updated=saved['updated']))
            revisions={noteid:note['updated']}
            batch=dict(clip=cid,revisions=revisions)
            rejected('/chatgpt/receive',dict(client=client_id),403,Origin='https://chatgpt.com')
            rejected('/submit',batch,403,Origin=review.PANEL_ORIGIN)
            rejected('/chatgpt',batch,400)
            assert poll()=={'ready':True}
            rejected('/chatgpt',dict(clip=cid,revisions={}),400)
            received=[]
            sender=threading.Thread(target=lambda:received.append(api('/chatgpt',batch)))
            sender.start()
            for _ in range(80):
                delivery=poll()
                if 'id' in delivery: break
                time.sleep(.05)
            assert delivery['review']==bundle
            assert poll()=={'ready':True}
            assert poll(delivery['id'])=={'ready':True}
            sender.join(timeout=4)
            assert received==[{'count':1}] and review.PANEL.pending is None
            assert api('/state')['notes']==[note] and not api('/state')['jobs']
            assert api('/chatgpt/receive',dict(client=str(uuid.uuid4())),Origin=review.PANEL_ORIGIN)=={'ready':True}
            rejected('/chatgpt',batch,400)
            import feedback
            rejected('/submit',batch,400)
            rejected('/submit',dict(batch,mode='video'),400)
            rejected('/feedback/send',batch,400)
            rejected('/feedback/send',batch,403,Origin=review.PANEL_ORIGIN)
            a,b=str(uuid.uuid4()),str(uuid.uuid4())
            def source(thread):
                with patch.dict(os.environ,CODEX_THREAD_ID=thread):
                    bound=feedback.link(srv.server_port,cid,required=True,player='frames')
                    assert thread not in bound and bound.endswith('#'+cid) and 'player=frames' in bound
                    return urllib.parse.parse_qs(urllib.parse.urlsplit(bound).query)['fromCodex'][0]
            first,second=source(a),source(b)
            assert feedback.origin(first)==a and feedback.origin(second)==b
            with patch.object(feedback.time,'time',return_value=time.time()+feedback.TTL+10):
                rejected('/feedback/preview',dict(batch,key=first),400)
            fixture=base/'conversation.py'
            fixture.write_text("""
import sys,json
from pathlib import Path
expected,mode=sys.argv[1:3]
assert 'app-server' in sys.argv and 'sandbox_mode="read-only"' in sys.argv
def emit(obj):print(json.dumps(obj),flush=True)
for line in sys.stdin.buffer:
    msg=json.loads(line)
    method=msg['method']
    if method=='initialized':continue
    params=msg['params']
    if method=='initialize':
        result={}
    else:
        assert params['threadId']==expected
        if method in ('thread/read','thread/resume'):
            if method=='thread/resume':
                assert params['sandbox']=='read-only' and params['approvalPolicy']=='never'
            result=dict(thread=dict(id='wrong' if mode=='wrong' else expected,name='Test',status=dict(type='idle')))
        else:
            assert method=='turn/start'
            inputs=params['input']
            assert len(inputs)==2 and inputs[1]['type']=='localImage' and Path(inputs[1]['path']).is_file()
            prompt=inputs[0]['text']
            data=json.loads(prompt.splitlines()[1]+' '+ ' '.join(prompt.splitlines()[2:]))
            row=data['notes'][0]
            assert row['text']=='降低亮度' and row['point']==[.2,.5] and row['frame']==36
            assert '导演' not in prompt and 'review.mp4' not in prompt
            assert 'path' not in row and 'source' not in row and 'still' not in row
            result=dict(turn=dict(id='abc'))
    emit(dict(id=msg['id'],result=result))
    if method=='turn/start':
        emit(dict(method='turn/completed',params=dict(threadId=expected,turn=dict(id='abc' if mode=='ok' else 'other',status='completed'))))
        break
""",encoding='utf-8')
            def target(thread,mode='ok'):
                return patch.object(dispatch,'executable',return_value=[sys.executable,str(fixture),thread,mode])
            one=dict(batch,key=first)
            two=dict(batch,key=second)
            with target(a,'wrong'):
                rejected('/feedback/preview',one,400)
            with target(a):
                preview=api('/feedback/preview',one)
                assert preview['ids']==[noteid] and preview['name'].endswith(a[-6:])
                rejected('/feedback/send',dict(one,preview=preview),400)
                rejected('/feedback/send',dict(one,preview=preview,confirmed=True,revisions={}),400)
                delivery=dict(one,preview=preview,confirmed=True)
                assert api('/feedback/send',delivery)['count']==1
                rejected('/feedback/send',delivery,400)
                assert not api('/feedback/preview',dict(batch,key=source(a)))['ids']
            with target(b,'incomplete'):
                rejected('/feedback/send',dict(delivery,key=second),400)
                other_preview=api('/feedback/preview',two)
                assert other_preview['ids']==[noteid] and not other_preview['uncertain']
                rejected('/feedback/send',dict(two,confirmed=True,preview=other_preview),400)
            with target(b):
                uncertain=api('/feedback/preview',two)
                assert uncertain['uncertain']
                rejected('/feedback/send',dict(two,confirmed=True,preview=uncertain),400)
            assert api('/state')['notes']==[note] and not api('/state')['jobs']
            print('PASS exact conversation, read-only feedback, revisions, duplicate and interrupted delivery')
            mock = base/'fixture.py'
            mock.write_text("""
import sys, json, subprocess
from pathlib import Path
if '--help' in sys.argv:
    assert '--web-search' not in sys.argv
    if 'unsupported' in sys.argv: sys.exit(2)
    print('  -c, --config <key=value>')
    print('      --strict-config')
    sys.exit(0)
assert '--web-search' not in sys.argv
assert sys.argv[-4:]==['--strict-config','--config','web_search="disabled"','-']
assert sys.stdin.buffer.read()
print(json.dumps({'type':'turn.started'}),flush=True)
subprocess.run([sys.argv[1],'-v','error','-i',sys.argv[2],'-vf','eq=brightness=-0.05','-c:v','libx264','review.mp4'],check=True)
out = Path(sys.argv[sys.argv.index('-o')+1])
out.write_text(json.dumps(dict(summary='ok',title='preview',items=[dict(id=sys.argv[3],status='done',result='adjusted')])),encoding='utf-8')
""",encoding='utf-8')
            def submit_and_wait(mode,previous=None):
                command=[sys.executable,str(mock),media.FF,str(sample),noteid,mode]
                with patch.object(dispatch,'executable',return_value=command):
                    jobid=api('/submit',dict(clip=cid,revisions={noteid:note['updated']},previous=previous,mode='video',confirmVideo=True))['id']
                for _ in range(300):
                    state=api('/state')
                    job=state['jobs'][cid]
                    if job['state'] not in dispatch.ACTIVE:
                        return jobid,job,state
                    time.sleep(.2)
                raise AssertionError('Worker timeout')

            failed,job,state=submit_and_wait('unsupported')
            assert job['state']=='failed' and job['message']==dispatch.CLI_INCOMPATIBLE
            assert state['notes']==[note] and not (dispatch.JOBS/failed/'运行.jsonl').read_bytes()
            jobid,job,state=submit_and_wait('legacy',failed)
            if job['state']!='done':
                folder = dispatch.JOBS/jobid
                for name in ['服务.log','诊断.log']:
                    if (folder/name).exists():
                        print((folder/name).read_bytes()[-2000:])
                raise AssertionError(job)
            assert state['notes'][0]['status']=='done'
            try:
                request('/export/'+cid+'.frameboard.json')
                raise AssertionError('Completed notes exported')
            except urllib.error.HTTPError as exc:
                assert exc.code==400
            assert job['newVersion']=='V2' and job['decision']=='pending'
            api('/decision',dict(id=jobid,clip=job['newClip'],decision='accepted'))
            assert api('/state')['jobs'][cid]['decision']=='accepted'
            assert media.digest(sample)==clip['sha256']
            # A purge acts only on confirmed copies, never on a linked source,
            # a stale removal, a substituted file or another project's dependency.
            def upload_copy(file=sample):
                header={'X-Filename':urllib.parse.quote(file.name),'X-Project':'cleanup'}
                key=api('/upload',file.read_bytes(),**header)['id']
                return media.getclip(key)
            def trash(c):
                api('/clip',dict(id=c['id'],action='trash'))
                return {c['id']:media.getclip(c['id'])['removedAt']}
            def purge(entries,proof=None):
                return api('/clip/clear',dict(entries=entries,deleteCopies=True,originals=proof or {}))
            external=media.add(sample,'linked')
            item=upload_copy()
            target=Path(item['path'])
            assert item['origin']=='upload' and target.parent==media.INBOX and not target.samefile(sample)
            historical=api('/note',dict(action='new',clip=item['id'],frame=6,text='history'))['id']
            notes_before=media.DB.read_bytes()
            old_removal=trash(item)
            api('/clip',dict(action='restore',id=item['id']))
            assert not purge(old_removal)['cleared'] and target.exists()
            entries=trash(item)
            assert not purge(old_removal)['cleared'] and target.exists()
            with patch.object(Path,'unlink',side_effect=PermissionError()):
                assert purge(entries)['failed'] and target.exists()
            assert not media.getclip(item['id']).get('dismissed')
            with patch.object(dispatch,'ACTIVE',('done',)):
                with patch.object(review,'read',side_effect=lambda p,*a: {item['id']:{'state':'done'}} if p==dispatch.TABLE else media.read(p,*a)):
                    assert review.clear_recent(entries,True)['failed'] and target.exists()
            result=purge({**entries,**trash(external)})
            assert result==dict(cleared=2,deletedBytes=sample.stat().st_size,deletedCopies=1,failed=[])
            assert not target.exists() and media.digest(sample)==clip['sha256']
            assert media.DB.read_bytes()==notes_before and request('/still/'+historical).startswith(b'\xff\xd8')
            with zipfile.ZipFile(io.BytesIO(request('/export/'+item['id']+'.zip?frames=1'))) as z:
                assert 'frames/F000006.jpg' in z.namelist()
            rejected('/clip',dict(action='restore',id=item['id']),400)
            again=upload_copy()
            assert again['id']!=item['id'] and again['version']=='V1' and again['path']!=str(target)
            assert not purge(entries)['cleared'] and Path(again['path']).exists()
            shared=media.add(again['path'],'other project')
            assert purge(trash(again))['failed'] and Path(shared['path']).exists()
            linked_inside=media.INBOX/'source.mp4'
            linked_inside.write_bytes(sample.read_bytes())
            linked=media.add(linked_inside,'linked inside')
            assert purge(trash(linked),{linked['id']:str(sample)})['deletedBytes']==0 and linked_inside.exists()
            legacy=upload_copy()
            lib=media.read(media.LIB)
            row=next(x for x in lib if x['id']==legacy['id'])
            del row['origin'],row['copyIdentity']
            media.write(media.LIB,lib)
            legacy_entries=trash(legacy)
            assert purge(legacy_entries,{legacy['id']:legacy['path']})['failed']
            wrong=base/'wrong.mp4'
            wrong.write_bytes(b'not the original')
            assert purge(legacy_entries,{legacy['id']:str(wrong)})['failed']
            assert Path(legacy['path']).exists() and wrong.read_bytes()==b'not the original'
            assert purge(legacy_entries,{legacy['id']:str(sample)})['deletedCopies']==1
            assert not Path(legacy['path']).exists() and media.digest(sample)==clip['sha256']
            replaced=upload_copy()
            removed=trash(replaced)
            replaced_path=Path(replaced['path'])
            with replaced_path.open('r+b') as f:f.write(b'changed')
            st=replaced_path.stat()
            os.utime(replaced_path,ns=(st.st_atime_ns,replaced['stat'][1]))
            assert purge(removed)['failed'] and replaced_path.exists()
            hard=upload_copy()
            os.link(hard['path'],base/'alias.mp4')
            assert purge(trash(hard))['failed'] and Path(hard['path']).exists()
            if os.name!='nt':
                link=upload_copy()
                Path(link['path']).unlink()
                Path(link['path']).symlink_to(sample)
                assert purge(trash(link))['failed'] and Path(link['path']).is_symlink()
            non_native=base/'proxy.mkv'
            subprocess.run([media.FF,'-v','error','-i',str(sample),'-c','copy',str(non_native)],check=True)
            proxy_clip=upload_copy(non_native)
            proxy=Path(proxy_clip['proxy'])
            proxy_size=proxy.stat().st_size
            result=purge(trash(proxy_clip))
            assert result['deletedBytes']==proxy_size+non_native.stat().st_size and not proxy.exists()
            assert not Path(proxy_clip['path']).exists() and non_native.exists() and media.digest(sample)==clip['sha256']
            print('PASS: protected originals, shared files, stale, locked, modified, legacy, proxy, notes and reimport')
            srv.shutdown()
            for _ in range(50):
                if not alive(media.read(dispatch.TABLE)[cid]['pid']):
                    break
                time.sleep(.1)
    print('PASS: upload, range, paused frames, playback sheets, notes, export, ChatGPT direct handoff and acknowledgement, failed preflight, retry, worker, output validation, acceptance')


if __name__=='__main__':
    if len(sys.argv)>1:
        test_cli(sys.argv[1],sys.argv[2:])
    else:
        test()
