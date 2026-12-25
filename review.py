"""帧记 · local review board and Codex handoff."""
import feedback
import dispatch, io, zipfile
import threading, hashlib
import argparse, datetime, http.server, re, socket, urllib.parse, traceback
from media import (waveform, motion_sheet, decode_frame, BASE, DB, LIB, DATA, FRAMES, CACHE, INBOX, add, getclip, index, restore_clip, digest, file_identity,
                   playable, capture, stamp, read, write, lock, Path, time, json, uuid, os)

FOLDERS=DATA/'项目夹.json'

def folder_id(name):
    return hashlib.sha256(name.encode()).hexdigest()[:20]

def folders(clips):
    # Older libraries remain untouched. A folder can exist before the first clip.
    saved=read(FOLDERS, {})
    names=dict.fromkeys(saved.get('names',[])+[c['project'] for c in clips])
    trash=list(dict.fromkeys(saved.get('trash',[])))
    hidden=set(trash)
    def entry(n):
        return dict(name=n,id=folder_id(n))
    return dict(home=saved.get('home',''),folders=[entry(n) for n in names if n not in hidden],
                trash=[entry(n) for n in trash if n in names])

def select_folder(name,action='open'):
    if not isinstance(name,str) or not name.strip() or action not in ('open','trash','restore'):
        raise ValueError('请选择有效的项目夹')
    name=name.strip()
    with lock('folders'):
        saved=read(FOLDERS,{})
        names=list(dict.fromkeys(saved.get('names',[])+[c['project'] for c in read(LIB,[])]))
        trash=list(dict.fromkeys(saved.get('trash',[])))
        if name not in names:
            if action!='open' or len(name)>120 or not name.isprintable():
                raise ValueError('请选择已有项目夹或输入 120 字以内的单行项目名')
            names.insert(0,name)
        if action=='trash':
            if name not in trash:trash.insert(0,name)
            if saved.get('home')==name:saved['home']=''
        else:
            if name in trash:trash.remove(name)
            if action=='open':saved['home']=name
        # Only the folder index changes. Direct links, originals and notes stay valid.
        saved.update(names=names,trash=trash)
        write(FOLDERS,saved)
    return dict(name=name,id=folder_id(name))

def now():return datetime.datetime.now().astimezone().isoformat(timespec='milliseconds')
def state():
    with lock('notes'):
        return snapshot(dispatch.jobs())
def copy_kind(c):
    if c.get('origin')=='upload' and c.get('copyIdentity'):return 'managed'
    # Older builds had no provenance marker. A directory name alone is not proof.
    if ('origin' not in c and not c.get('source') and c['kind']=='自动估计'
            and Path(c['path']).parent==INBOX):return 'legacy'
    return 'linked'

def verify_original(value,c):
    # An optional, read-only comparison for legacy imports. Never use this
    # user-supplied path as a deletion target or store it in the library.
    raw=value.strip().strip('"')
    original=Path(raw)
    if not original.is_absolute() or raw.startswith(('\\\\','//')) or original.suffix.lower() not in ('.mp4','.mov','.webm','.m4v','.mkv'):
        raise ValueError('请粘贴本机原片的完整路径')
    original=original.resolve(strict=True)
    if INBOX.resolve() in original.parents or DATA.resolve() in original.parents or original.samefile(c['path']):
        raise ValueError('请选择帧记资料目录外的独立原片')
    before=file_identity(original)
    if before[2]!=c['stat'][0] or digest(original)!=c['sha256'] or file_identity(original)!=before:
        raise ValueError('原片内容与旧副本不一致')
    return original,before

def checked_files(c,clips,original):
    path=Path(c['path'])
    if (not re.fullmatch('[a-f0-9]{20}',c['id']) or path.parent!=INBOX or
            path.suffix.lower() not in ('.mp4','.mov','.webm','.m4v','.mkv') or c.get('source')):
        raise ValueError('无法确认副本归属')
    expected=c.get('copyIdentity')
    if copy_kind(c)=='legacy':
        if not original:raise ValueError('旧版副本需要核对原片')
        expected=file_identity(path)
    if not expected or expected[2:]!=c['stat']:raise ValueError('文件信息与登记时不一致')
    targets=[(path,expected,c['sha256'])]
    if c.get('proxyIdentity'):
        proxy=CACHE/(c['id']+'.mp4')
        if str(proxy)!=c.get('proxy'):raise ValueError('转码文件位置发生变化')
        targets.append((proxy,c['proxyIdentity'],c['proxyDigest']))
    checked=[]
    for target,identity,sha in targets:
        if target.parent.resolve()!=target.parent or target.parent.is_symlink():
            raise ValueError('存储目录发生变化')
        if any(Path(x[k])==target for x in clips if x is not c
               for k in ('path','proxy','source') if x.get(k)):
            raise ValueError('其他版本仍在使用这个文件')
        try:actual=file_identity(target)
        except FileNotFoundError:
            if target!=path or c.get('purged'):continue
            raise
        if actual!=identity or digest(target)!=sha or file_identity(target)!=identity:
            raise ValueError('文件已被修改或替换')
        checked.append((target,identity))
    return checked

def clear_recent(entries,delete_copies=False,originals=None):
    # A stale dialog cannot clear a later removal, nor can an old client that
    # only requests dismissal ever delete media.
    if not isinstance(entries,dict) or not entries:raise ValueError('请选择要清除的记录')
    if originals is None:originals={}
    if not isinstance(originals,dict) or not all(isinstance(v,str) for v in originals.values()):
        raise ValueError('原片核对信息无效')
    result={'cleared':0,'deletedBytes':0,'deletedCopies':0,'failed':[]}
    with lock('library'):
        clips=read(LIB,[])
        for c in clips:
            uid=c['id']
            if not c.get('removedAt') or c.get('dismissed') or entries.get(uid)!=c['removedAt']:continue
            kind=copy_kind(c)
            proof=originals.get(uid,'').strip()
            remove=delete_copies and (kind=='managed' or (kind=='legacy' and proof))
            try:
                if remove:
                    original=verify_original(proof,c) if kind=='legacy' else None
                    targets=checked_files(c,clips,original)
                    if original and file_identity(original[0])!=original[1]:raise ValueError('原片发生变化')
                    with lock('notes'):
                        jobs=read(dispatch.TABLE,{})
                        if any(j.get('state') in dispatch.ACTIVE and uid in (key,j.get('clip'),j.get('newClip')) for key,j in jobs.items()):
                            raise ValueError('任务正在使用此版本')
                        # Persist a tombstone before unlinking. If a write fails,
                        # the original file remains. Interrupted cleanup can retry.
                        was_purged=c.get('purged')
                        if not was_purged:
                            c['purged']=True
                            try:write(LIB,clips)
                            except OSError:
                                c.pop('purged')
                                raise
                        try:
                            for target,identity in targets:
                                if file_identity(target)!=identity:raise ValueError('文件发生变化')
                                target.unlink()
                                result['deletedBytes']+=identity[2]
                                if target==Path(c['path']):result['deletedCopies']+=1
                        except (ValueError,OSError,RuntimeError):
                            if not was_purged and Path(c['path']).exists():
                                c.pop('purged')
                                write(LIB,clips)
                            raise
                c['dismissed']=True
                result['cleared']+=1
            except (ValueError,OSError,RuntimeError) as exc:
                message=str(exc) if isinstance(exc,ValueError) else '文件缺失、被占用或无法核对，请检查后重试'
                result['failed'].append({'id':uid,'reason':message})
        if result['cleared'] or result['deletedBytes']:write(LIB,clips)
    return result

def move_clip(uid,action):
    if action not in ('trash','restore'):raise ValueError('请选择移除或恢复')
    with lock('library'),lock('notes'):
        clips=read(LIB,[])
        c=next((x for x in clips if x['id']==uid),None)
        if not c:raise ValueError('找不到这个版本')
        if c.get('purged'):raise ValueError('本机副本已清理，无法恢复')
        if action=='trash':
            if c.get('removedAt'):raise ValueError('此版本已移除')
            if read(dispatch.TABLE,{}).get(uid,{}).get('state') in dispatch.ACTIVE:
                raise ValueError('此版本正在处理，请等任务结束后再移除')
            c['removedAt']=time.time()
        else:
            if not c.get('removedAt'):raise ValueError('此版本已恢复')
            restore_clip(clips,c)
        write(LIB,clips)
        return {'id':uid}

def snapshot(jobs):
    clips=read(LIB,[])
    def summary(c):
        row={k:c[k] for k in ('id','project','version','title','fps','width','height','end','count','shotCount','kind','start','added')}
        if c.get('removedAt'):
            row['removedAt']=c['removedAt']
            if c.get('purged'):row['purged']=True
            if not c.get('dismissed'):
                row['copyKind']=copy_kind(c)
                if row['copyKind']!='linked':
                    row['copyBytes']=c['stat'][0]+(c.get('proxyIdentity') or [0,0,0])[2]
                    row['copyName']=Path(c['path']).name
        if c.get('dismissed'):row['dismissed']=True
        row['version']=c.get('recovery',c['version'])
        return row
    return {**folders(clips), 'nativeMac':os.environ.get('FRAME_MAC')=='1','jobs':{k:{a:b for a,b in j.items() if a!='pid'} for k,j in jobs.items()}, 'clips':[summary(c) for c in clips if not c.get('removedAt')],
             'removedClips':[summary(c) for c in clips if c.get('removedAt')],
             'notes':[{k:v for k,v in n.items() if k not in ('path','source','still','sha256','engineering','history')}
                      for n in read(DB,[]) if n['status']!='deleted'] }
def change(d):
    with lock('notes'):
        notes=read(DB,[])
        cmd=d['action']
        if cmd in ('new','edit'):
            body=d['text'].strip()
            if not 0<len(body)<=6000: raise ValueError('请填写 1 到 6000 字的批注')
        if cmd=='new':
            c=getclip(d['clip'])
            if c.get('purged'):raise ValueError('本机副本已清理，草稿仍在原处')
            i=d['frame']
            if type(i)!=int or i<0 or i>=c['count']:raise ValueError('帧号超出范围')
            meta=index(c)
            t=meta['times'][i]
            shots=meta['shots']
            j=max(j for j,s in enumerate(shots) if s[0]<=i)
            a,name=shots[j]
            b=shots[j+1][0] if j+1<len(shots) else c['count']
            point=d.get('point')
            if point is not None and not (len(point)==2 and all(0<=v<=1 for v in point)):raise ValueError('标记超出画面')
            track=d.get('track','video')
            if track not in ('video','audio'):raise ValueError('无效批注类型')
            audio={}
            if track=='audio':
                last=d.get('endFrame',i)
                if type(last)!=int or not i<=last<c['count'] or point is not None:
                    raise ValueError('音频范围有误')
                if not waveform(c):raise ValueError('当前视频没有音轨')
                end=meta['times'][last+1] if last+1<c['count'] else meta['end']
                end_shot=max(k for k,cut in enumerate(shots) if cut[0]<=last)
                audio=dict(endFrame=last,endUs=end,endTimecode=stamp(end),
                           endShot=end_shot+1,endShotFrame=last-shots[end_shot][0])
            still=capture(c,i)
            engineering=Path(c['path']).parent/'工程'
            note=dict(id=uuid.uuid4().hex[:12],clip=c['id'],project=c['project'],version=c['version'],
                      title=c['title'],path=c['path'],sha256=c['sha256'],fps=c['fps'],frame=i,
                      us=t,timecode=stamp(t),shot=j+1,shotName=name,shotRange=[a,b-1],shotFrame=i-a,
                      shotTime=stamp(t-meta['times'][a]),basis=c['kind'],source=c['source'],
                      engineering=str(engineering) if engineering.exists() else '',
                      point=point,text=body,still=str(still),created=now(),status='open',result='',history=[])
            note.update(track=track,**audio)
            notes.append(note)
        else:
            note=next((n for n in notes if n['id']==d['id']),None)
            if not note:raise ValueError('未找到这条批注')
            if dispatch.busy(dispatch.jobs().get(note['clip']),note['id']):
                raise ValueError('这条批注已提交，请等本次处理结束后再编辑')
            note.pop('needsInput',None)
            note.pop('job',None)
            if 'updated' in d and d['updated']!=note['updated']:raise ValueError('这条批注有变化，请刷新后再试')
            note['history'].append({k:note[k] for k in ('updated','text','status','result')})
            if cmd=='edit':
                note.update(text=body,status='open',result='')
            elif cmd in ('open','done','deleted'):
                note.update(status=cmd,result=d.get('result',''))
            else:raise ValueError('无效操作')
        note['updated']=now()
        write(DB,notes)
        return note['id']

def export(uid,include_frames):
    clip=getclip(uid)
    notes=sorted((n for n in state()['notes'] if n['clip']==uid),key=lambda n:n['frame'])
    fields=('id','track','us','timecode','frame','endFrame','endUs','endTimecode','endShot','endShotFrame','shot','shotFrame','basis','point','text','status','result')
    rows=[{k:n.get(k) for k in fields} for n in notes]
    report={k:clip[k] for k in ('project','version','fps','sha256')}
    report['notes']=rows
    lines=[clip['project']+' · '+clip['version'], '帧号从 0 开始，坐标按画面左上角为原点。','']
    buf=io.BytesIO()
    with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
        for n in rows:
            lines.append(f"{n['timecode']}  F{n['frame']:04d}  镜头 {n['shot']}（{n['basis']}）")
            if n['track']=='audio':
                lines.append('音频点' if n['frame']==n['endFrame'] else
                             f"音频至 {n['endTimecode']}，末帧 F{n['endFrame']}，镜头 {n['endShot']}")
            if n['point']:lines.append('位置  横向 {:.1%}  纵向 {:.1%}'.format(*n['point']))
            lines.extend([n['text'],n['result'],''])
        if include_frames:
            for frame in sorted(set(n['frame'] for n in rows)):
                z.write(capture(clip,frame),f'frames/F{frame:06d}.jpg')
        z.writestr('notes.txt',('\r\n'.join(lines)).encode('utf-8-sig'))
        z.writestr('notes.json',json.dumps(report,ensure_ascii=False,indent=2).encode())
    return buf.getvalue()

# Only an explicitly submitted batch crosses this in-memory, short-lived mailbox.
PANEL_ORIGIN='chrome-extension://bbfgeielgpdcojhpnebmaiccbilkkaip'
class PanelBridge:
    def __init__(self):
        self.guard=threading.Lock()
        self.pending=None
        self.clients={}

    def receive(self,client,ack):
        if not re.fullmatch('[a-f0-9-]{36}',client):raise ValueError('侧栏标识无效')
        with self.guard:
            self.clients[client]=time.monotonic()
            job=self.pending
            if job and job['client']==client:
                if ack==job['id']:
                    job['received'].set()
                elif not job['sent']:
                    job['sent']=True
                    return {'id':job['id'],'review':job['review']}
            return {'ready':True}

    def send(self,review):
        with self.guard:
            now=time.monotonic()
            self.clients={k:v for k,v in self.clients.items() if now-v<7}
            if not self.clients:raise ValueError('请先在 ChatGPT 网页打开帧记侧栏，点「连接桌面版」，再重试。')
            if len(self.clients)>1:raise ValueError('检测到多个侧栏，请只保留目标窗口的侧栏，稍等几秒再试。')
            if self.pending:raise ValueError('正在传递上一批，请稍后再试。')
            job=dict(id=uuid.uuid4().hex,client=next(iter(self.clients)),review=review,
                     received=threading.Event(),sent=False)
            self.pending=job
        try:
            if not job['received'].wait(12):
                raise ValueError('未收到侧栏确认，请先检查侧栏和未保存的批注，避免重复提交。')
            return {'count':len(review['notes'])}
        finally:
            with self.guard:self.pending=None

PANEL=PanelBridge()

def chatgpt_review(uid,revisions=None):
    """Collect only pending notes and their stored JPEGs, with no source paths."""
    import base64
    clip=getclip(uid)
    with lock('notes'):
        notes=[n for n in read(DB,[]) if n['clip']==uid and n['status']=='open' and not n.get('needsInput')]
    if revisions is not None and revisions!={n['id']:n['updated'] for n in notes}:
        raise ValueError('批注有变化，请重新打开提交窗口')
    if not notes:raise ValueError('当前版本没有待提交的批注')
    frames={}
    rows=[]
    size=0
    for n in sorted(notes,key=lambda n:n['frame']):
        frame=n['frame']
        if n['sha256']!=clip['sha256']:raise ValueError('批注和原片不匹配')
        if frame not in frames:
            path=FRAMES/(uid+f'-F{frame:06d}.jpg')
            if not path.is_file() or path.is_symlink():raise ValueError('缺少对应帧图，请检查资料目录')
            size+=path.stat().st_size
            if size>90*1024**2:raise ValueError('画面超过 90 MB，请在侧栏直接打开原视频')
            frames[frame]='data:image/jpeg;base64,'+base64.b64encode(path.read_bytes()).decode('ascii')
        text=n['text']
        # Older panels read the fallback text. New panels retain the structured range.
        audio={}
        if n.get('track')=='audio':
            audio=dict(track='audio',endFrame=n['endFrame'],endUs=n['endUs'],
                       endShot=n['endShot'],endShotFrame=n['endShotFrame'],comment=text)
            label='音频点' if n['endFrame']==frame else f"音频至 {n['endTimecode']}，末帧 F{n['endFrame']}，镜头 {n['endShot']}"
            text=f'【{label}，未附声音】{text}'
        rows.append(dict(frame=frame,us=n['us'],text=text,point=n['point'],shot=n['shot'],
                         shotFrame=n['shotFrame'],estimated=n['basis']=='自动估计',**audio))
    return dict(format='frameboard/1',project=clip['project'],title=clip['project']+' · '+clip['version'],notes=rows,frames=frames)

class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(self,*args):pass
    def reply(self,data,status=200,mime='application/json'):
        if not isinstance(data,bytes):data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        if self.command!='HEAD':self.wfile.write(data)
    def movie(self,p):
        size=p.stat().st_size
        start,end=0,size-1
        r=self.headers.get('Range')
        if r:
            match=re.fullmatch(r'bytes=(\d*)-(\d*)',r)
            if not match or not any(match.groups()):return self.reply({},416)
            first,last=match.groups()
            if first:
                start=int(first)
                if last:end=min(end,int(last))
            else:start=max(0,size-int(last))
            if start>end:return self.reply({},416)
        # Open before sending 206. Windows can temporarily deny access to a new file.
        for attempt in range(3):
            try:
                stream=p.open('rb')
                break
            except PermissionError:
                if attempt==2:raise
                time.sleep(.08)
        with stream as f:
            self.send_response(206 if r else 200)
            self.send_header('Content-Type','video/mp4')
            self.send_header('Content-Length',str(end-start+1))
            self.send_header('Accept-Ranges','bytes')
            self.send_header('Cross-Origin-Resource-Policy','same-origin')
            if r:self.send_header('Content-Range',f'bytes {start}-{end}/{size}')
            self.end_headers()
            if self.command=='HEAD':return
            f.seek(start)
            while start<=end:
                block=f.read(min(256*1024,end-start+1))
                if not block:break
                self.wfile.write(block)
                start+=len(block)
    def events(self):
        # Only broadcast invalidation. The client re-reads a consistent locked snapshot.
        self.close_connection=True
        self.send_response(200)
        self.send_header('Content-Type','text/event-stream')
        self.send_header('Cache-Control','no-store')
        self.send_header('Connection','close')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.end_headers()
        last=None
        heartbeat=time.monotonic()
        while True:
            sig=tuple(p.stat().st_mtime_ns if p.exists() else 0 for p in (dispatch.TABLE,LIB,FOLDERS,DB))
            if sig!=last:
                self.wfile.write(b'retry: 1700\ndata: update\n\n')
                last=sig
            elif time.monotonic()-heartbeat>=12:
                self.wfile.write(b': keepalive\n\n')
            else:
                time.sleep(.35)
                continue
            self.wfile.flush()
            heartbeat=time.monotonic()
    def handle_req(self):
        port=self.server.server_port
        host=self.headers.get('Host','')
        if self.path=='/chatgpt/receive':
            self.close_connection=True
            if (self.command!='POST' or host!=f'127.0.0.1:{port}' or
                    self.headers.get('Origin')!=PANEL_ORIGIN):return self.reply({},403)
            length=int(self.headers.get('Content-Length',0))
            if not 0<length<=256:return self.reply({},413)
            req=json.loads(self.rfile.read(length))
            return self.reply(PANEL.receive(req.get('client',''),req.get('ack')))
        if host not in [f'127.0.0.1:{port}',f'localhost:{port}'] or (self.headers.get('Sec-Fetch-Site')=='cross-site' and self.path!='/'):
            return self.reply({},403)
        path=urllib.parse.urlsplit(self.path).path
        if self.command=='POST':
            self.close_connection=True
            if self.headers.get('Origin')!='http://'+host or self.headers.get('X-Frame-Board')!='1':return self.reply({},403)
            length=int(self.headers.get('Content-Length',0))
            if path=='/upload':
                if not 0<length<=16*1024**3:raise ValueError('请选择 16 GB 以内的非空视频')
                name=Path(urllib.parse.unquote(self.headers['X-Filename'])).name
                if not name.lower().endswith(('.mp4','.mov','.m4v','.mkv','.webm')):raise ValueError('不支持这个格式')
                if ':' in name or Path(name).is_reserved() or len(name)>120:
                    raise ValueError('请使用较短的普通视频文件名')
                # An explicit empty header means “new folder from filename”.
                project=(urllib.parse.unquote(self.headers['X-Project']).strip() if 'X-Project' in self.headers
                         else read(FOLDERS,{}).get('home',''))
                dest=INBOX/name
                # Never reuse a path from history, including a previously purged import.
                reserved={Path(c['path']) for c in read(LIB,[])}
                if dest.exists() or dest in reserved:dest=INBOX/(dest.stem+'-'+uuid.uuid4().hex[:12]+dest.suffix)
                tmp=INBOX/(uuid.uuid4().hex+'.part')
                try:
                    with tmp.open('xb') as out:
                        while length:
                            block=self.rfile.read(min(length,1024*1024))
                            if not block:raise ValueError('文件传输中断')
                            out.write(block)
                            length-=len(block)
                    upload=file_identity(tmp)
                    if os.name=='nt':os.rename(tmp,dest)
                    else:os.link(tmp,dest)
                finally:tmp.unlink(missing_ok=True)
                try:
                    c=add(dest,project or Path(name).stem,title=Path(name).stem,upload=upload)
                except Exception:
                    if dest.exists() and file_identity(dest)==upload:dest.unlink()
                    raise
                return self.reply({'id':c['id']})
            if not 0<length<=80000:return self.reply({},413)
            data=json.loads(self.rfile.read(length))
            if path=='/notifications' and os.environ.get('FRAME_MAC')=='1':
                import reminders
                return self.reply(reminders.configure(data.get('action')))
            if path=='/decision':return self.reply(dispatch.decide(data))
            if path=='/clip/clear':return self.reply(clear_recent(data.get('entries'),data.get('deleteCopies') is True,data.get('originals',{})))
            if path=='/clip':return self.reply(move_clip(data.get('id'),data.get('action')))
            if path=='/folder':return self.reply(select_folder(data.get('name'),data.get('action','open')))
            if path=='/chatgpt':
                return self.reply(PANEL.send(chatgpt_review(data['clip'],data.get('revisions',{}))))
            if path in ('/feedback/preview','/feedback/send'):
                return self.reply(feedback.handle(data,path=='/feedback/send'))
            if path=='/submit':return self.reply(dispatch.submit(data),202)
            if path=='/cancel':return self.reply(dispatch.cancel(data))
            if path=='/note':return self.reply({'id':change(data)})
        if path=='/events' and self.command=='GET':return self.events()
        if path=='/ping':return self.reply({'app':'frame-board-portable-1'})
        if path=='/state':return self.reply(state())
        m=re.fullmatch(r'/export/([a-f0-9]{20})[.]frameboard[.]json',path)
        if m:return self.reply(chatgpt_review(m[1]))
        m=re.fullmatch(r'/waveform/([a-f0-9]{20})',path)
        if m:return self.reply({'peaks':waveform(getclip(m[1]))})
        m=re.fullmatch(r'/motion/([a-f0-9]{20})/([0-9]{1,9})',path)
        if m:
            sheet=motion_sheet(getclip(m[1]),int(m[2]))
            buf=io.BytesIO()
            sheet.save(buf,'JPEG',quality=88)
            return self.reply(buf.getvalue(),mime='image/jpeg')
        m=re.fullmatch(r'/frame/([a-f0-9]{20})/([0-9]{1,9})',path)
        if m:
            # Serve the indexed presentation frame without creating a note or a disk cache.
            im=decode_frame(getclip(m[1]),int(m[2]))
            buf=io.BytesIO()
            im.save(buf,'PNG',compress_level=1)
            return self.reply(buf.getvalue(),mime='image/png')
        m=re.fullmatch('/export/([a-f0-9]{20})[.]zip',path)
        if m:
            return self.reply(export(m.group(1),urllib.parse.urlsplit(self.path).query=='frames=1'),mime='application/zip')
        if path in ('/appearance.js','/appearance.css'):
            mime='text/javascript' if path.endswith('.js') else 'text/css'
            return self.reply((BASE/'extension'/path[1:]).read_bytes(),mime=mime+'; charset=utf-8')
        if path in ('/','/board.js','/workspace.js','/style.css','/logo.svg'):
            file='index.html' if path=='/' else path[1:]
            mime={'html':'text/html; charset=utf-8','js':'text/javascript; charset=utf-8','css':'text/css; charset=utf-8','svg':'image/svg+xml'}[file.split('.')[-1]]
            return self.reply((BASE/'web'/file).read_bytes(),mime=mime)
        m=re.fullmatch('/(movie|index|sheet|cover|still)/([a-f0-9]+)',path)
        if m:
            what,uid=m.groups()
            if what=='still':
                n=next(n for n in read(DB,[]) if n['id']==uid and n['status']!='deleted')
                return self.reply(Path(n['still']).read_bytes(),mime='image/jpeg')
            c=getclip(uid)
            if what=='movie':
                try:return self.movie(playable(c))
                except PermissionError:return self.reply({'error':'暂时无法读取视频，请检查文件权限或占用。'},503)
            if what=='index':return self.reply(index(c))
            return self.reply((CACHE/(uid+'-'+what+'.jpg')).read_bytes(),mime='image/jpeg')
        self.reply({},404)
    def do_GET(self):
        try:self.handle_req()
        except (ConnectionError,socket.timeout):pass
        except ValueError as e:self.reply({'error':str(e)},400)
        except Exception:
            traceback.print_exc()
            self.reply({'error':'处理失败，请检查视频文件或服务日志'},500)
    do_HEAD=do_POST=do_GET

class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address=os.name!='nt'
    def server_bind(self):
        if os.name=='nt':self.socket.setsockopt(socket.SOL_SOCKET,socket.SO_EXCLUSIVEADDRUSE,1)
        super().server_bind()
    request_queue_size=32
    def handle_error(self,request,client_address):
        import sys
        if not isinstance(sys.exc_info()[1],ConnectionError):super().handle_error(request,client_address)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('cmd',nargs='?',default='serve',choices=['serve','pending','all','done','open','add','folder','link'])
    parser.add_argument('arg',nargs='?')
    parser.add_argument('--result',default='')
    parser.add_argument('--project',default='')
    parser.add_argument('--version',default='')
    parser.add_argument('--title',default='')
    parser.add_argument('--cuts',type=Path,help='JSON array of [startFrame, shotName]')
    parser.add_argument('--source',default='')
    parser.add_argument('--port',type=int,default=17337)
    parser.add_argument('--player',choices=['frames'])
    args=parser.parse_args()
    if args.cmd=='serve':
        with Server(('127.0.0.1',args.port),Handler) as srv:srv.serve_forever()
    elif args.cmd=='link':
        anchor=args.arg or ''
        if anchor and not re.fullmatch(r'(folder-)?[0-9a-f]{20}',anchor):parser.error('链接需要版本或项目夹 ID')
        try:print(feedback.link(args.port,anchor,required=True,player=args.player))
        except ValueError as e:parser.error(str(e))
    elif args.cmd=='folder':
        folder=select_folder(args.arg)
        print(feedback.link(args.port,'folder-'+folder['id'],player=args.player))
    elif args.cmd=='add':
        cuts=read(args.cuts) if args.cuts else None
        if args.cuts and not cuts:parser.error('缺少有效的切点表')
        c=add(args.arg,args.project or read(FOLDERS,{}).get('home',''),args.version,args.title,cuts,kind='工程分镜' if cuts else '自动估计',source=args.source)
        print(feedback.link(args.port,c['id'],player=args.player))
    elif args.cmd in ('pending','all'):
        print(json.dumps([{k:v for k,v in n.items() if k!='history'} for n in read(DB,[])
                          if n['status']=='open' or args.cmd=='all' and n['status']!='deleted'],ensure_ascii=False,indent=2))
    else:print(change(dict(action=args.cmd,id=args.arg,result=args.result)))
