from pathlib import Path
import os, io, hashlib, json, subprocess, tempfile, uuid, time
from platform_support import exclusive
import av
import functools
import threading
import numpy as np
from PIL import Image, ImageOps
import imageio_ffmpeg

BASE=Path(__file__).resolve().parent
HOME=Path(os.environ.get('LOCALAPPDATA') or Path.home()/'.local'/'share')/'FrameBoard'
DATA=Path(os.environ.get('FRAME_DATA',HOME/'资料')).resolve()
CACHE=DATA/'索引'
FRAMES=DATA/'批注帧'
INBOX=DATA.parent/'待审视频'
for d in (CACHE,FRAMES,INBOX):d.mkdir(parents=True,exist_ok=True)
DB=DATA/'批注.json'
LIB=DATA/'片库.json'
FF=imageio_ffmpeg.get_ffmpeg_exe()
def read(p,default=None):
    return json.loads(p.read_text(encoding='utf-8')) if p.exists() else default
def write(p,data):
    tmp=p.with_suffix('.'+uuid.uuid4().hex+'.tmp')
    with tmp.open('w',encoding='utf-8') as f:
        json.dump(data,f,ensure_ascii=False,indent=2)
        f.flush()
        os.fsync(f.fileno())
    # Short-lived readers (including Windows antivirus) may hold the destination.
    for i in range(31):
        try:
            os.replace(tmp,p)
            return
        except PermissionError:
            if i==30:raise
            time.sleep(.05)
def lock(name):
    return exclusive(DATA/(name+'.lock'))
def signature(p):
    s=p.stat()
    return [s.st_size,s.st_mtime_ns]
def digest(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1048576),b''):h.update(b)
    return h.hexdigest()
def file_identity(path):
    # Never follow a symbolic link, junction, or multi-link file during cleanup.
    import stat
    f=path.lstat()
    if (not stat.S_ISREG(f.st_mode) or f.st_nlink!=1 or
            getattr(f,'st_file_attributes',0)&0x400 or path.resolve()!=path):
        raise ValueError('文件位置或链接已改变')
    return [f.st_dev,f.st_ino,f.st_size,f.st_mtime_ns]

def playable(c):
    if c.get('purged'):raise ValueError('此版本的本机副本已清理，原片可重新导入')
    p=Path(c['path'])
    try:
        actual=signature(p)
    except FileNotFoundError:
        raise ValueError('原片路径不存在，请将文件放回登记位置。') from None
    if actual!=c['stat']:
        raise ValueError('原片大小或修改时间与登记时不同，请核对版本。')
    proxy=Path(c.get('proxy',p))
    if proxy!=p and not proxy.is_file():
        raise ValueError('播放副本缺失，请检查本机索引目录。')
    return proxy
def scan(p,shots,cover,key):
    # Decode display timestamps instead of assuming a constant frame rate.
    with av.open(str(p)) as container, tempfile.TemporaryFile(dir=CACHE) as thumbs:
        s=container.streams.video[0]
        s.codec_context.thread_count=3
        times=[]
        offsets=[]
        scores=[]
        rate=float(s.average_rate or s.guessed_rate or 30)
        last=None
        for i,f in enumerate(container.decode(s)):
            if i==0:
                w,h=f.width,f.height
                if abs(f.rotation)==90:w,h=h,w
                rotate=f.rotation
            times.append(round(float(f.time)*1000000))
            thumb=f.reformat(144,80,format='rgb24').to_ndarray()
            if shots is None:
                a=thumb[::3,::3].astype('int16')
                scores.append(float(abs(a-last).mean()) if last is not None else 0)
                last=a
            # Compress and spool thumbnails so long clips do not fill RAM.
            offsets.append(thumbs.tell())
            Image.fromarray(thumb).save(thumbs,'JPEG',quality=88)
            if i==cover or i==0:
                still=f.to_image()
                if rotate:still=still.rotate(rotate,expand=True)
                still.thumbnail((600,400))
                still.save(CACHE/(key+'-cover.jpg'),quality=90)
        if not times or any(b<=a for a,b in zip(times,times[1:])):
            raise ValueError('视频时间戳异常，请导出标准 MP4 再添加')
        if not shots:
            cuts=[0]
            for i,v in enumerate(scores):
                window=scores[max(0,i-5):i+6]
                if v>27 and v==max(window) and v>2.3*np.median(window) and i-cuts[-1]>=4:cuts.append(i)
            shots=[[i,''] for i in cuts]
        if shots[0][0]!=0 or shots[-1][0]>=len(times) or sorted(set(t[0] for t in shots))!=[t[0] for t in shots]:
            raise ValueError('分镜表与视频不匹配')
        samples=[min(len(times)-1,int((j+.5)*len(times)/16)) for j in range(16)]
        samples.extend((a+(shots[j+1][0] if j+1<len(shots) else len(times))-1)//2 for j,(a,_) in enumerate(shots))
        sheet=Image.new('RGB',(144*8,80*((len(samples)+7)//8)))
        for j,i in enumerate(samples):
            thumbs.seek(offsets[i])
            end_offset=offsets[i+1] if i+1<len(offsets) else offsets[i]+65536
            im=Image.open(io.BytesIO(thumbs.read(end_offset-offsets[i])))
            if rotate:im=im.rotate(rotate,expand=True)
            sheet.paste(ImageOps.fit(im,(144,80)),(j%8*144,j//8*80))
        sheet.save(CACHE/(key+'-sheet.jpg'),quality=88)
        end=times[-1]+round(1e6/rate)
        write(CACHE/(key+'.json'),dict(times=times,shots=shots,end=end))
        return dict(width=w,height=h,fps=round(rate,3),count=len(times),end=end,shotCount=len(shots))

def restore_clip(lib,c):
    if c.get('purged'):raise ValueError('副本已清理，请重新导入原片')
    # Preserve the original version and all note references. Resolve a reused
    # number with a display label only, never by relabelling the replacement.
    c.pop('removedAt',None)
    c.pop('dismissed',None)
    c.pop('recovery',None)
    used={x.get('recovery',x['version']) for x in lib
          if x is not c and x['project']==c['project'] and not x.get('removedAt')}
    label=c['version']
    if label in used:
        n=1
        while True:
            candidate=label+' 恢复'+(str(n) if n>1 else '')
            if candidate not in used:break
            n+=1
        c['recovery']=candidate

def add(path,project='',version='',title='',shots=None,cover=None,kind='自动估计',source='',start=0,upload=None):
    p=Path(path).resolve()
    if not p.is_file() or p.suffix.lower() not in ('.mp4','.m4v','.mov','.webm','.mkv'):
        raise ValueError('请选择 MP4、MOV、M4V、WebM 或 MKV 视频')
    with lock('library'):
        lib=read(LIB,[])
        project=project.strip() or p.parent.name
        sig=signature(p)
        if upload and (file_identity(p)!=upload or any(c['path']==str(p) for c in lib)):
            raise ValueError('导入目标已变化，请重试')
        for c in lib:
            if not c.get('purged') and c['project']==project and c['path']==str(p) and c['stat']==sig:
                if c.get('removedAt'):
                    restore_clip(lib,c)
                    write(LIB,lib)
                return c
        sha=digest(p)
        # Keep legacy IDs. The same original can be reviewed independently in two folders.
        for c in lib:
            if not c.get('purged') and c['project']==project and c['path']==str(p) and c['sha256']==sha:
                if c.get('removedAt'):restore_clip(lib,c)
                c['stat']=sig
                write(LIB,lib)
                return c
        uid=hashlib.sha256(json.dumps([str(p),sha,project]).encode()).hexdigest()[:20]
        if any(c['id']==uid for c in lib):uid=uuid.uuid4().hex[:20]
        versions=[int(c['version'][1:]) for c in lib if not c.get('removedAt') and c['project']==project and c['version'].startswith('V') and c['version'][1:].isdigit()]
        version=version.strip() or 'V'+str(1+max(versions,default=0))
        title=title.strip() or p.stem
        c=dict(id=uid,project=project,version=version,title=title,path=str(p),stat=sig,sha256=sha,
               source=source,kind=kind,start=start,added=time.time())
        c['origin']='upload' if upload else 'linked'
        if upload:c['copyIdentity']=upload
        with av.open(str(p)) as m:
            s=m.streams.video[0]
            native=(p.suffix.lower() in ('.mp4','.m4v','.mov') and s.codec_context.name=='h264'
                    and s.pix_fmt=='yuv420p' and all(a.codec_context.name=='aac' for a in m.streams.audio))
            if cover is None:cover=min(45,s.frames//4)
        if not native:
            proxy=CACHE/(uid+'.mp4')
            subprocess.run([FF,'-v','error','-y','-i',str(p),'-map','0:v:0','-map','0:a:0?',
                '-vf','scale=trunc(iw/2)*2:trunc(ih/2)*2','-c:v','libx264','-threads','3','-crf','17',
                '-preset','veryfast','-pix_fmt','yuv420p','-fps_mode','passthrough','-c:a','aac',
                '-b:a','256k','-movflags','+faststart',str(proxy)],check=True)
            c['proxy']=str(proxy)
            if upload:
                c['proxyIdentity']=file_identity(proxy)
                c['proxyDigest']=digest(proxy)
        c.update(scan(playable(c),shots,cover,uid))
        if not native:
            with av.open(str(p)) as original:
                stream=original.streams.video[0]
                if stream.frames and stream.frames!=c['count']:
                    raise ValueError('预览和原片帧数不一致，未入库。请提供原帧率的 H.264 MP4')
        if start>=c['count']:c['start']=0
        playable(c)
        if upload and file_identity(p)!=upload:raise ValueError('导入期间文件发生变化')
        lib.append(c)
        write(LIB,lib)
        print('已索引',p.name,c['count'],c['shotCount'],flush=True)
        return c

def index(c):return read(CACHE/(c['id']+'.json'))
def stamp(us):
    s,ms=divmod((us+500)//1000,1000)
    return f'{s//60:02d}:{s%60:02d}.{ms:03d}'
def getclip(uid):
    c=next((c for c in read(LIB,[]) if c['id']==uid),None)
    if not c:raise ValueError('找不到这个版本')
    return c
def capture(c,i):
    dest=FRAMES/(c['id']+f'-F{i:06d}.jpg')
    if dest.is_symlink():raise ValueError('帧图路径异常')
    if c.get('purged') and dest.is_file():return dest
    playable(c)
    if dest.exists():return dest
    im=decode_frame(c,i)
    tmp=dest.with_suffix('.'+uuid.uuid4().hex+'.tmp')
    im.save(tmp,'JPEG',quality=96,subsampling=0)
    os.replace(tmp,dest)
    return dest

def indexed_frames(c,i,count,limit=None):
    if not 0<=i<c['count']:raise ValueError('帧号超出范围')
    path=playable(c)
    times=index(c)['times']
    stop=min(i+count,len(times))
    with av.open(str(path)) as m:
        stream=m.streams.video[0]
        stream.codec_context.thread_count=3 if limit else 2
        if limit:
            stream.thread_type='AUTO'
            scaler=av.video.reformatter.VideoReformatter()
        m.seek(round(times[i]/1e6/stream.time_base),stream=stream,backward=True)
        for f in m.decode(stream):
            us=round(f.time*1e6)
            if us<times[i]:continue
            if us!=times[i]:break
            rotation=f.rotation
            if limit and max(f.width,f.height)>limit:
                scale=limit/max(f.width,f.height)
                f=scaler.reformat(f,max(1,round(f.width*scale)),max(1,round(f.height*scale)),
                                  format='rgb24',interpolation='FAST_BILINEAR')
            im=f.to_image()
            if rotation:im=im.rotate(rotation,expand=True)
            yield im
            i+=1
            if i==stop:return
    raise ValueError('无法核对这一帧，请重试')


# Waveforms are derived from the first playable audio stream. Keep only
# bounded peak envelopes in RAM. Audio itself stays in the original movie.
@functools.lru_cache(maxsize=8)
def _peaks(path,stat,end):
    size=max(1,min(16384,round(end/2000)))
    peaks=np.zeros(size,dtype=np.float32)
    with av.open(path) as movie:
        if not movie.streams.audio:return []
        stream=movie.streams.audio[0]
        stream.codec_context.thread_count=1
        cursor=0
        for f in movie.decode(stream):
            if not f.samples:continue
            start=round(f.time*1e6) if f.time is not None else cursor
            cursor=start+round(f.samples*1e6/f.sample_rate)
            if cursor<=0 or start>=end:continue
            data=f.to_ndarray()
            # Preserve peaks from both channels, including out-of-phase audio.
            samples=data.astype(np.float32,copy=False)
            if data.dtype.kind in 'iu':
                scale=2**(data.dtype.itemsize*8-1)
                samples=samples/scale-(1 if data.dtype.kind=='u' else 0)
            samples=np.abs(samples)
            if samples.size!=f.samples:
                samples=(samples.reshape(-1,f.samples).max(axis=0) if f.format.is_planar
                         else samples.reshape(f.samples,-1).max(axis=1))
            bins=((start+np.arange(f.samples)*(1e6/f.sample_rate))*(size/end)).astype(np.int64)
            np.maximum.at(peaks,bins.clip(0,size-1),samples.ravel())
    return np.rint(peaks.clip(0,1)*65535).astype(np.int32).tolist()

def waveform(c):
    path=playable(c)
    return _peaks(str(path),tuple(signature(path)),c['end'])

def decode_frame(c,i):
    return list(indexed_frames(c,i,1))[0]

# Each idle iterator is positioned at an exact presentation frame. Pop it
# before decoding so concurrent requests never share a live codec context.
_motion_lock=threading.Lock()
_motion_idle={}

def _expire_motion(key):
    with _motion_lock:
        cached=_motion_idle.get(key)
        if not cached or cached[1] is not threading.current_thread():return
        del _motion_idle[key]
    cached[0].close()

def motion_sheet(c,i):
    if not 0<=i<c['count']:raise ValueError('帧号超出范围')
    path=playable(c)
    source=(c['id'],str(path),*signature(path))
    with _motion_lock:
        cached=_motion_idle.pop((source,i),None)
    if cached:
        frames,timer=cached
        timer.cancel()
    else:
        frames=indexed_frames(c,i,c['count']-i,960)
    stop=min(i+12,c['count'])
    try:
        for j in range(stop-i):
            im=next(frames)
            if j==0:
                w,h=im.size
                sheet=Image.new('RGB',(w*4,h*3))
            sheet.paste(im,(j%4*w,j//4*h))
    except Exception:
        frames.close()
        raise
    if stop==c['count']:
        frames.close()
    else:
        key=(source,stop)
        # At most two warm decoders, even after rapid seeks or tab changes.
        timer=threading.Timer(3,_expire_motion,args=(key,))
        timer.daemon=True
        with _motion_lock:
            old=_motion_idle.pop(key,None)
            if len(_motion_idle)>=2:
                old=_motion_idle.pop(next(iter(_motion_idle)))
            _motion_idle[key]=(frames,timer)
            timer.start()
        if old:
            old[1].cancel()
            old[0].close()
    return sheet
