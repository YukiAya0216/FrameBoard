'use strict'
const $=id=>document.getElementById(id), v=$('video'), tl=$('timeline'), modal=$('modal'), box=$('body')
const paths={
 ...workspaceIcons,
 folder:'M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
 bell:'M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3zM10 20q2 2 4 0M12 3V2',
 plus:'M12 4v16M4 12h16',down:'M6 9l6 6 6-6',right:'M9 6l6 6-6 6',left:'M15 6l-6 6 6 6',
 keys:'M4 5h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V7q0-2 2-2M6 9h.3M10 9h.3M14 9h.3M18 9h.3M6 12h.3M10 12h.3M14 12h.3M18 12h.3M8 15h8',
 play:'M5 4.5q0-2 2-1l13 7.5q1.6 1 0 2L7 20.5q-2 1-2-1Z',pause:'M5 4h5v16H5zM14 4h5v16h-5z',
 prev:'M5 5v14M19 5l-10 7 10 7Z',next:'M19 5v14M5 5l10 7-10 7Z',
 sound:'M11 4 6 9H3v6h3l5 5zM15 8q4 4 0 8M18 5q7 7 0 14',silent:'M11 4 6 9H3v6h3l5 5zM16 9l6 6M22 9l-6 6',
 full:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',shrink:'M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5',
 film:'M4 4h16v16H4ZM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
 bubble:'M20.5 13.5a4 4 0 0 1-4 4H10L4 21v-4.5a4 4 0 0 1-1.5-3v-6a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z M7 9h9 M7 12.5h5',
 grid:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
 filter:'M3 6h18M6 12h12M9 18h6',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2',
 pin:'M19 10q0 5-7 12-7-7-7-12a7 7 0 0 1 14 0M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 10v2a7 7 0 0 0 14 0v-2M12 19v3M9 22h6',
 send:'M21 3 3 10l8 3 3 8zM11 13 21 3',close:'M6 6l12 12M6 18 18 6',check:'M4 12l5 5L20 6'
}
function icon(k){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+(['play','pause'].includes(k)?'currentColor':'none')+'" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="'+(['play','pause'].includes(k)?0:1.8)+'"><path d="'+paths[k]+'"/></svg>'}
document.querySelectorAll('b[data-icon]').forEach(b=>b.innerHTML=icon(b.dataset.icon))
const ico=k=>'<b>'+icon(k)+'</b>'
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const pad=(n,k=2)=>String(n).padStart(k,'0')
function stamp(us,full=true){
 let ms=Math.round(us/1000)
 return pad(Math.floor(ms/60000))+':'+pad(Math.floor(ms/1000)%60)+(full?'.'+pad(ms%1000,3):'')
}
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
let firstPlay=false
let data={clips:[],notes:[]},clip,idx,frame=0,shot=-1,tab='notes',openOnly=false,anchor=null,point=null,edit=null,pick=false,activeNote=null,loading=false,submitting=false,speed=1,timer
function say(text,duration=3200){
 clearTimeout(timer);$('toast').hidden=false;$('toast').textContent=text
 timer=setTimeout(()=>$('toast').hidden=true,duration)
}
async function api(path,options){
 const r=await fetch(path,options)
 const d=await r.json()
 if(!r.ok)throw new Error(d.error||'请检查本机服务')
 return d
}
const post=d=>api('/note',{method:'POST',headers:{'X-Frame-Board':'1','Content-Type':'application/json'},body:JSON.stringify(d)})
const projects=()=>(data.folders||[]).map(f=>f.name)
const notes=()=>data.notes.filter(n=>n.clip===clip.id).sort((a,b)=>a.frame-b.frame)
function versionOrder(a,b){
 const x=/^V(\d+)/i.exec(a.version),y=/^V(\d+)/i.exec(b.version)
 if(x&&y&&x[1]===y[1]&&a.version.length!==b.version.length)return a.version.length-b.version.length
 return b.version.localeCompare(a.version,'zh',{numeric:true})||b.added-a.added
}
const findClip=id=>data.clips.find(c=>c.id===id)||data.removedClips?.find(c=>c.id===id)
const group=project=>data.clips.filter(c=>c.project===project).sort(versionOrder)
function find(arr,value,fn=x=>x){
 let l=0,r=arr.length
 while(l+1<r){const m=(l+r)>>1;if(fn(arr[m])<=value)l=m;else r=m}
 return l
}
const atUs=t=>find(idx.times,t)
function tile(i){
 const rows=Math.ceil((idx.shots.length+16)/8)
 return 'url(/sheet/'+clip.id+') '+(i%8*100/7)+'% '+(Math.floor(i/8)*100/(rows-1))+'% / 800% '+rows*100+'%'
}
function drawAnchor(){
 $('at').textContent=stamp(idx.times[anchor??frame])
 $('locked').textContent=audioRange?(audioRange[0]===audioRange[1]?'已锁点':'已锁段'):anchor!==null?'已锁帧':''
 $('at').closest('.anchor').classList.toggle('audio',!!audioRange)
 $('locate').hidden=!!audioRange
 if(audioRange)$('at').textContent=audioLabel(audioRange)
 box.placeholder=audioRange?'写下这段声音需要修改的地方…':'写下这帧需要修改的地方…'
 renderSound()
 $('cancel').hidden=anchor===null&&!pick
 $('locate').classList.toggle('on',!!point||pick)
 $('locate').lastChild.textContent=point?'移除标记':pick?'取消标记':'标位置'
 $('screen').classList.toggle('picking',pick)
 $('send').innerHTML=(edit?'保存修改':audioRange?'添加音频批注':'添加批注')+ico('send')
 drawPin()
}
function drawPin(){
 const p=frame===anchor?point:activeNote?.frame===frame?activeNote.point:null
 $('pin').style.display=p?'block':'none'
 if(!p)return
 const [x,y,w,h]=rect()
 $('pin').style.left=x+w*p[0]+'px';$('pin').style.top=y+h*p[1]+'px'
}
function rect(){
 const w=v.clientWidth,h=v.clientHeight,r=clip.width/clip.height
 const a=Math.min(w,h*r),b=a/r
 return [(w-a)/2,(h-b)/2,a,b]
}
function display(i){
 frame=clamp(i,0,clip.count-1)
 const us=idx.times[frame]
 $('tc').textContent=stamp(us)
 $('frame').textContent='F'+pad(frame,4)
 tl.setAttribute('aria-valuenow',frame)
 if(!listening)wavePosition(frame)
 $('head').style.left='calc('+100*frame/Math.max(1,clip.count-1)+'% - 1px)'
 if(anchor===null)$('at').textContent=stamp(us)
 const j=find(idx.shots,frame,x=>x[0])
 if(j!==shot){
  shot=j
  const label=idx.shots[j][1]
  $('shot').textContent=(clip.kind==='自动估计'?'估计切段 ':'镜头 ')+pad(j+1)+' / '+idx.shots.length+(label?'  ·  '+label:'')
  if(tab==='shots')highlight()
 }
 drawPin()
}
// A paused video surface can disappear when its tab is suspended. Keep an
// independent still, keyed by clip + frame, without touching the draft or pin.
const still=$('pausedFrame')
let stillTimer,stillKey='',resumeTimer
// The media element owns sound and timing. Compatibility playback draws only
// indexed local images, independent of the browser's video presentation layer.
const motion=$('motion'),crop=$('crop'),compat=$('compat')
const sheets=new Map()
let sheetStart=0,shown=-1,primeTimer,buffering=false,refill=false
const playerKey='frameboard.playback'
const requestedPlayer=new URL(location.href).searchParams.get('player')
let frameMode=(requestedPlayer||localStorage.getItem(playerKey))==='frames'
// A ready media clock does not imply that a compatible frame is visible.
// Keep one deadline for the current operation, independent of preload requests.
let waiting=null,frameAttempt=0
// An image load for an identical URL can join the previous stalled request.
// Give both automatic and manual retries an independent resource identity.
const frameSuffix=()=>frameAttempt?'?attempt='+frameAttempt:''
const stillPath=()=>'/frame/'+clip.id+'/'+frame+frameSuffix()
const frameStatus=$('frameStatus')
function stopWaiting(kind){
 if(!waiting||kind&&waiting.kind!==kind)return
 clearTimeout(waiting.hint);clearTimeout(waiting.timeout)
 waiting=null
 frameStatus.hidden=true
 frameStatus.replaceChildren()
}
function watchFrame(kind){
 if(!idx||document.hidden||v.error||(!frameMode&&kind!=='media'))return
 if(waiting?.kind===kind&&waiting.frame===frame)return
 stopWaiting()
 const request=waiting={kind,frame}
 const hint=message=>{
  frameStatus.textContent=message
  frameStatus.hidden=false
 }
 request.hint=setTimeout(()=>hint(kind==='motion'?'正在缓冲画面…':'正在读取画面…'),650)
 request.timeout=setTimeout(()=>{
  if(waiting!==request||document.hidden||!idx||v.error)return stopWaiting(kind)
  if(kind==='media')return frameFault(kind)
  if((kind==='motion'&&!buffering)||(kind==='still'&&(!v.paused||!still.hidden)))return stopWaiting(kind)
  // Drop the queued images once. Keep the video, position and draft intact.
  frameAttempt++
  hint('正在重新读取画面…')
  if(kind==='motion'){resetMotion();fillBuffer(frame);paintMotion()}
  else {clearStill();holdFrame(0)}
  if(waiting===request)request.timeout=setTimeout(()=>frameFault(kind),3500)
 },kind==='media'?9000:3500)
}
function frameFault(kind){
 if(!idx||v.error||document.hidden)return stopWaiting()
 stopWaiting()
 frameAttempt++
 if(kind==='motion'){
  buffering=false;v.pause();playUI();resetMotion()
  if(still.hidden)holdFrame(0)
 }
 waiting={kind:'fault',failed:kind,frame}
 frameStatus.textContent=kind==='media'?'视频载入超时':'画面读取中断'
 const retry=document.createElement('button')
 retry.textContent=kind==='motion'?'重试播放':'重新读取'
 retry.onclick=e=>{
  e.stopPropagation()
  stopWaiting()
  if(kind==='media'){reloadVideo();return}
  frameAttempt++
  if(kind==='motion'){resetMotion();toggle();return}
  clearStill();holdFrame(0)
 }
 frameStatus.append(retry)
 frameStatus.hidden=false
}
function fitMotion(){
 if(!clip||motion.hidden)return
 const [x,y,w,h]=rect()
 Object.assign(crop.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px'})
}
new ResizeObserver(fitMotion).observe(v)
function dropSheet(start){
 const img=sheets.get(start)
 if(!img)return
 img.onload=img.onerror=null
 if(img.parentNode!==crop)img.removeAttribute('src')
 sheets.delete(start)
}
function resetMotion(){
 clearTimeout(primeTimer)
 for(const start of sheets.keys())dropSheet(start)
 motion.hidden=true
 crop.replaceChildren()
 shown=-1
 sheetStart=frame
}
function getSheet(start){
 if(start>=clip.count)return
 if(sheets.has(start))return sheets.get(start)
 const img=new Image(),requested=performance.now()
 img.alt=''
 img.draggable=false
 sheets.set(start,img)
 img.onload=()=>{
  img.readyAt=performance.now()
  img.loadMs=img.readyAt-requested
  if(sheets.get(start)!==img||document.hidden||!frameMode||loading)return
  if(!v.paused||buffering)paintMotion()
  else if(firstPlay?sheetStart===0:frame>=sheetStart&&frame<sheetStart+12){
   fillBuffer(firstPlay?0:frame,4)
  }
 }
 img.onerror=()=>{
  if(sheets.get(start)!==img)return
  // Defer a failed speculative request until that sheet is actually needed.
  if(start!==sheetStart){img.failed=true;return}
  dropSheet(start)
  if((!v.paused||buffering)&&frameMode){
   frameFault('motion')
  }
 }
 img.src='/motion/'+clip.id+'/'+start+frameSuffix()
 return img
}
// Keep at most four sheets paused or eight during playback. Request in order
// to reuse the local decoder. A late sheet must not chase a moving clock.
function fillBuffer(i,depth=8){
 const aligned=sheetStart+Math.floor((i-sheetStart)/12)*12
 sheetStart=sheets.has(aligned)?aligned:i
 for(const k of sheets.keys())if(k<sheetStart||k>=sheetStart+12*depth||(k-sheetStart)%12)dropSheet(k)
 if(sheets.get(sheetStart)?.failed)dropSheet(sheetStart)
 for(let n=0;n<depth;n++){
  const img=getSheet(sheetStart+n*12)
  if(!img||!img.complete||!img.naturalWidth)break
 }
 return sheets.get(sheetStart)
}
function startMedia(){
 stopWaiting()
 buffering=false
 v.play().catch(e=>{
  if(e.name==='AbortError')return
  playUI();holdFrame();say('无法播放，请检查源视频')
 })
}
function paintMotion(){
 if(!frameMode||!idx||loading||document.hidden||(v.paused&&!buffering)||v.seeking)return
 const i=atUs(Math.round(v.currentTime*1e6))
 const img=fillBuffer(i),start=sheetStart
 if(!img?.complete||!img.naturalWidth){
  if(!buffering){
   buffering=true
   refill=true
   v.pause()
   playUI()
  }
  return
 }
 if(buffering){
  // When cold decoding is slow or playback ran out, build a small reserve
  // before resuming. Never wait indefinitely for speculative images.
  const duration=((idx.times[start+12]??idx.end)-idx.times[i])/1000/speed
  const slow=img.loadMs>duration*.85
  if(performance.now()-img.readyAt<(slow||refill?750:315)){
   for(let n=1;n<=3;n++){
    const next=sheets.get(start+n*12)
    if(!next||next.failed)break
    if(!next.complete||!next.naturalWidth)return
   }
  }
  startMedia()
 }
 if(shown===i&&img.parentNode===crop&&!motion.hidden)return
 const offset=i-start
 img.style.left=-(offset%4)*100+'%'
 img.style.top=-Math.floor(offset/4)*100+'%'
 if(img.parentNode!==crop)crop.replaceChildren(img)
 if(motion.hidden){motion.hidden=false;fitMotion()}
 if(!still.hidden||stillKey)clearStill()
 shown=i
 if(i!==frame)display(i)
}
function primeMotion(){
 clearTimeout(primeTimer)
 if(!frameMode||!idx||document.hidden||buffering)return
 primeTimer=setTimeout(()=>{
  if(!frameMode||!v.paused||buffering||document.hidden||loading)return
  fillBuffer(firstPlay?0:frame,4)
 },100)
}
function setFrameMode(enabled){
 stopWaiting()
 frameMode=enabled
 localStorage.setItem(playerKey,enabled?'frames':'native')
 compat.setAttribute('aria-pressed',String(enabled))
 compat.title=enabled?'正在用本机解码画面，点击恢复原生播放':'播放黑屏时可切换为本机逐帧解码'
 if(!enabled){resetMotion();if(buffering)startMedia();if(!v.paused)clearStill();return}
 sheetStart=frame
 if(v.paused){holdFrame(0);primeMotion()}
 else paintMotion()
}
compat.onclick=()=>{
 if(!idx)return
 setFrameMode(!frameMode)
 say(frameMode?'兼容播放已开启 · 暂停仍显示原始分辨率':'已切换为原生播放')
}
setFrameMode(frameMode)
function resumeDisplay(){
 if(document.hidden)return
 if(loading&&idx)watchFrame('media')
 restoreFrame()
 if(frameMode)primeMotion()
}
function clearStill(){
 clearTimeout(stillTimer)
 stillKey=''
 still.hidden=true
 still.removeAttribute('src')
}
function holdFrame(delay=frameMode ? 45 : 140){
 if(!idx||!v.paused)return
 const key=stillPath()
 if(stillKey===key&&still.hasAttribute('src')){
  if(still.hidden&&!buffering&&waiting?.kind!=='fault')watchFrame('still')
  return
 }
 clearStill()
 stillKey=key
 stillTimer=setTimeout(()=>{
  if(stillKey!==key||!v.paused)return
  if(frameMode&&!buffering&&!v.error&&waiting?.kind!=='fault')watchFrame('still')
  still.src=key
 },delay)
}
still.onload=()=>{
 if(v.paused&&still.getAttribute('src')===stillKey&&stillKey===stillPath())
  {
   still.hidden=false;motion.hidden=true;shown=-1
   if(waiting?.failed==='still')stopWaiting()
   else stopWaiting('still')
   primeMotion()
  }
}
still.onerror=()=>{
 if(still.getAttribute('src')===stillKey){
  clearStill()
  if(waiting?.kind==='still')frameFault('still')
 }
}
// Recovery belongs to one media load. Never let a late probe reload another clip.
let loadEpoch=0,probing=false,attempts=[],retryTimer,seekTimer
function cancelRecovery(){
 frameAttempt=0
 stopWaiting()
 loadEpoch++;probing=false;attempts=[]
 clearTimeout(retryTimer);clearTimeout(seekTimer)
 $('notice').classList.remove('fault')
 $('notice').replaceChildren()
}
function reloadVideo(){
 if(!clip)return
 clearTimeout(retryTimer);clearTimeout(seekTimer)
 loadEpoch++;probing=false
 $('notice').hidden=true
 v.src='/movie/'+clip.id+'?retry='+Date.now()
 v.load();watchFrame('media')
}
function mediaReady(){
 if(!clip||v.error||v.readyState<2)return
 if(waiting?.failed==='media')stopWaiting()
 else stopWaiting('media')
 if(probing){loadEpoch++;probing=false;clearTimeout(retryTimer)}
 $('notice').hidden=true
 $('notice').classList.remove('fault')
 drawPin()
}
async function playbackFailed(){
 const error=v.error
 if(!error||!clip||probing)return
 const id=clip.id,epoch=++loadEpoch
 stopWaiting()
 probing=true;loading=false;buffering=false
 clearTimeout(seekTimer);clearTimeout(resumeTimer)
 v.pause();playUI();holdFrame(0)
 const valid=()=>epoch===loadEpoch&&clip?.id===id&&!!v.error
 // Ask for one byte on the same path. A browser decode error says nothing
 // about whether the file has moved.
 let message='',temporary='',available=false
 const controller=new AbortController()
 const deadline=setTimeout(()=>controller.abort(),3500)
 try{
  const result=await fetch('/movie/'+id,{cache:'no-store',headers:{Range:'bytes=0-0'},signal:controller.signal})
  if(result.status===503)temporary=(await result.json()).error||''
  else if(result.status===400)message=(await result.json()).error||''
  else if(result.status===206)available=(await result.arrayBuffer()).byteLength===1
  else await result.body?.cancel()
 }catch{}finally{clearTimeout(deadline)}
 if(!valid())return
 const now=Date.now()
 attempts=attempts.filter(t=>now-t<30000)
 if(!message&&attempts.length<2){
  attempts.push(now)
  retryTimer=setTimeout(()=>{if(valid())reloadVideo()},attempts.length===1?250:900)
  return
 }
 probing=false
 const notice=$('notice')
 notice.classList.add('fault')
 notice.textContent=message||temporary||(!available?'视频读取中断，请检查本机帧记服务。':
  error.code===3?'浏览器解码中断。':error.code===4?'文件可读，浏览器未能载入视频。':'视频传输中断。')
 const retry=document.createElement('button')
 retry.textContent='重试'
 retry.onclick=e=>{e.stopPropagation();if(valid()){attempts=[];reloadVideo()}}
 notice.append(retry)
 const status=document.createElement('small')
 status.textContent='F'+pad(frame,4)+' · E'+error.code
 notice.append(status)
 notice.hidden=false
}
function positionMedia(){
 if(!idx||!v.readyState||v.error)return
 const a=idx.times[frame],b=idx.times[frame+1]??idx.end
 v.currentTime=(a+(b-a)*.45)/1e6
}
function restoreFrame(){
 clearTimeout(resumeTimer)
 if(document.hidden||!idx||loading||!v.paused||buffering)return
 holdFrame(0)
 // Coalesce focus/pageshow/visibility events. Never reload the whole page.
 resumeTimer=setTimeout(()=>{
  if(document.hidden||!idx||loading||!v.paused||buffering)return
  if(v.error||probing)return
  if(!v.getAttribute('src'))reloadVideo()
  else if(v.readyState&&!v.seeking&&!v.ended){
   const a=idx.times[frame],b=idx.times[frame+1]??idx.end
   const fraction=(v.currentTime*1e6-a)<(b-a)*.5 ? .6 : .4
   v.currentTime=(a+(b-a)*fraction)/1e6
  }
  drawPin()
 },60)
}
function leaveBoard(){
 stopWaiting()
 clearTimeout(resumeTimer)
 if(!idx||loading)return
 freeze()
 clearTimeout(primeTimer)
 for(const k of sheets.keys())dropSheet(k)
 holdFrame(0)
}
document.addEventListener('visibilitychange',()=>document.hidden?leaveBoard():resumeDisplay())
window.addEventListener('pagehide',leaveBoard)
window.addEventListener('pageshow',resumeDisplay)
window.addEventListener('focus',resumeDisplay)
function seek(i,scrubbing=false){
 stopWaiting()
 stopListening()
 if(!idx)return
 if(audioRange&&i!==audioRange[0]&&!edit&&!box.value.trim()){
  audioRange=null;anchor=null;drawAnchor()
 }
 firstPlay=false
 if(buffering){buffering=false;playUI()}
 v.pause()
 display(i)
 holdFrame()
 primeMotion()
 clearTimeout(seekTimer)
 // Dragging updates the timecode immediately. Coalesce overlapping byte ranges.
 if(scrubbing)seekTimer=setTimeout(positionMedia,65)
 else positionMedia()
}
function freeze(){
 stopListening()
 if(buffering||!v.paused){
  v.pause()
  seek(frameMode&&!motion.hidden&&shown>=0 ? shown : atUs(Math.round(v.currentTime*1e6)))
 }
}
function toggle(){
 stopListening()
 if(!idx||loading)return
 if(v.error){if(!probing)reloadVideo();return}
 if(buffering||!v.paused){freeze();return}
 stopWaiting()
 if(pick){pick=false;drawAnchor()}
 if(firstPlay||frame===clip.count-1)seek(0)
 firstPlay=false
 v.playbackRate=speed
 if(!frameMode){startMedia();return}
 clearTimeout(primeTimer)
 refill=false
 buffering=true
 playUI()
 fillBuffer(frame)
 paintMotion()
}
function playUI(){
 if(buffering)watchFrame('motion')
 const playing=buffering||!v.paused
 $('play').innerHTML=ico(playing?'pause':'play')
 $('screen').classList.toggle('playing',playing)
}
v.onplay=playUI
v.onplaying=()=>{if(!v.paused){if(frameMode)paintMotion();else clearStill()}}
v.onpause=()=>{playUI();if(!loading&&!buffering)holdFrame()}
v.onended=()=>{if(!clip)return;buffering=false;display(clip.count-1);holdFrame();playUI()}
function track(){
 if(frameMode)paintMotion()
 else if(idx&&!v.paused&&!v.seeking){
  const i=atUs(Math.round(v.currentTime*1e6))
  if(i!==frame)display(i)
 }
 requestAnimationFrame(track)
}
track()
v.addEventListener('timeupdate',paintMotion)
$('play').onclick=toggle
$('prev').onclick=()=>seek(frame-1)
$('next').onclick=()=>seek(frame+1)
$('mute').onclick=()=>{v.muted=!v.muted;audition.muted=v.muted;$('mute').innerHTML=ico(v.muted?'silent':'sound')}
$('rate').onclick=()=>{
 const options=[.25,.5,.75,1,1.25,1.5,2]
 speed=options[(options.indexOf(speed)+1)%options.length]
 v.playbackRate=speed;audition.playbackRate=speed;$('rate').textContent=speed+'×'
}
function wide(on){document.body.classList.toggle('wide',on);$('full').innerHTML=ico(on?'shrink':'full');drawPin()}
$('full').onclick=()=>wide(!document.body.classList.contains('wide'))
window.onresize=()=>clip&&drawPin()
// Audio annotations use presentation frame indices. The last frame is
// inclusive, playback stops at the next frame's timestamp.
const wave=$('wave'),audition=$('audition'),trackToggle=$('trackToggle')
let wavePeaks=null,waveID='',waveRequest,audioRange=null,dragAudio=null,listening=false,listenFrom=0,listenTo=0,listenTick=0
const boundary=i=>idx.times[i]??idx.end
const leftPct=f=>100*f/Math.max(1,clip.count-1)
const audioLabel=([a,b])=>stamp(boundary(a))+(a===b?'':' – '+stamp(boundary(b+1)))
function wavePosition(f){
 if($('soundTrack').hidden)return
 $('waveHead').style.left=leftPct(f)+'%'
 wave.setAttribute('aria-valuenow',f)
 wave.setAttribute('aria-valuetext',stamp(idx.times[f]))
}
function tintRange(pair){
 const band=$('waveRange')
 band.hidden=!pair
 if(pair){
  const [a,b]=pair
  band.style.left=leftPct(a)+'%'
  band.style.width=(b===a?0:Math.min(100,leftPct(b+1))-leftPct(a))+'%'
 }
 $('soundTime').textContent=pair?audioLabel(pair):'点击定点 · 拖动选段'
}
function drawWave(){
 if(!idx||!wavePeaks?.length||$('soundTrack').hidden)return
 const canvas=$('peaks'),scale=Math.min(2,devicePixelRatio||1)
 const w=canvas.width=Math.round(wave.clientWidth*scale),h=canvas.height=Math.round(wave.clientHeight*scale)
 if(!w||!h)return
 const ctx=canvas.getContext('2d')
 ctx.fillStyle='#27403f';ctx.fillRect(0,h/2,w,1)
 const step=Math.max(2,Math.round(2*scale))
 ctx.fillStyle='#62cbbd'
 // Match the frame-based picture scrubber, even for variable frame rates.
 const bin=x=>{
  const f=clip.count*Math.min(1,x/w),i=Math.floor(f)
  const t=boundary(i)+(boundary(i+1)-boundary(i))*(f-i)
  return Math.floor(t*wavePeaks.length/idx.end)
 }
 for(let x=0;x<w;x+=step){
  const first=bin(x),stop=Math.max(first+1,bin(x+step))
  let peak=0
  for(let k=first;k<stop;k++)peak=Math.max(peak,wavePeaks[k]||0)
  const amp=Math.round(Math.pow(peak/65535,.8)*(h-10*scale))
  ctx.fillRect(x,(h-amp)/2,step-1,amp)
 }
 ctx.fillStyle='#b9f4ea80'
 for(const [cut] of idx.shots)if(cut)ctx.fillRect(Math.round(leftPct(cut)*w/100),0,scale,h)
}
new ResizeObserver(drawWave).observe(wave)
function renderSound(){
 if(!clip||!idx)return
 const show=!$('soundTrack').hidden,ready=!!wavePeaks?.length
 trackToggle.setAttribute('aria-expanded',show)
 for(const id of ['listen','repeatAudio','selectShot','audioNote'])$(id).disabled=!ready
 showMode()
 $('listen').classList.toggle('on',listening)
 $('listen').textContent=listening?'停止':audioRange?'试听':'单听'
 $('listen').title=audioRange?(audioRange[0]===audioRange[1]?'单听该点前后各一秒':'只听选中范围'):'只听声音，从当前帧开始'
 if(!show)return
 if(!listening)wavePosition(frame)
 tintRange(audioRange)
 $('waveNotes').replaceChildren()
 for(const n of notes().filter(n=>n.track==='audio')){
  const b=document.createElement('button')
  b.className=n.status
  b.title=audioLabel([n.frame,n.endFrame])+' · '+n.text
  b.setAttribute('aria-label',b.title)
  b.style.left=leftPct(n.frame)+'%'
  b.style.width=Math.max(0,Math.min(100,leftPct(n.endFrame+1))-leftPct(n.frame))+'%'
  b.onclick=()=>jump(n)
  $('waveNotes').append(b)
 }
}
async function openSound(){
 $('soundTrack').hidden=false
 wave.setAttribute('aria-valuemax',clip.count-1)
 renderSound()
 if(waveID===clip.id){drawWave();return waveRequest?.catch(()=>{})}
 const id=waveID=clip.id
 $('waveStatus').textContent='正在读取音轨…'
 try{
  waveRequest=api('/waveform/'+id)
  const result=await waveRequest
  if(waveID!==id)return
  wavePeaks=result.peaks
  $('waveStatus').textContent=wavePeaks.length?(wavePeaks.some(Boolean)?'':'音轨静音'):'当前视频没有音轨'
  drawWave();renderSound()
 }catch(e){
  if(waveID===id){waveID='';$('waveStatus').textContent='音轨读取失败，请收起后重试'}
 }
}
function resetSound(){
 stopListening()
 dragAudio=audioRange=wavePeaks=null;waveID=''
 $('soundTrack').hidden=true
 trackToggle.setAttribute('aria-expanded','false')
 $('peaks').width=1
 audition.removeAttribute('src');audition.load()
}
function stopListening(){
 if(!listening)return
 listening=false
 cancelAnimationFrame(listenTick)
 audition.pause()
 renderSound()
}
function stopAtSound(){
 const i=atUs(Math.round(audition.currentTime*1e6))
 stopListening()
 if(!audioRange)seek(i)
}
function audioTick(){
 if(!listening)return
 if(!audition.seeking&&(audition.ended||audition.currentTime>=listenTo)){
  if($('repeatAudio').getAttribute('aria-pressed')!=='true')return stopListening()
  audition.currentTime=listenFrom
  audition.play().catch(stopListening)
 }
 const us=Math.round(audition.currentTime*1e6)
 wavePosition(atUs(us))
 $('soundTime').textContent=stamp(us)+' / '+stamp(listenTo*1e6)
 listenTick=requestAnimationFrame(audioTick)
}
$('listen').onclick=()=>{
 if(listening)return stopAtSound()
 freeze()
 const [a,b]=audioRange||[frame,clip.count-1],single=audioRange&&a===b
 listenFrom=Math.max(0,boundary(a)/1e6-(single?1:0))
 listenTo=Math.min(idx.end/1e6,single?boundary(a)/1e6+1:boundary(b+1)/1e6)
 if(v.muted)say('当前已静音，点音量按钮可听到声音')
 if(!audition.hasAttribute('src'))audition.src='/movie/'+clip.id
 audition.currentTime=listenFrom
 audition.playbackRate=speed
 audition.muted=v.muted
 listening=true;renderSound()
 audition.play().then(audioTick).catch(e=>{
  if(e.name==='AbortError')return
  stopListening();say('试听失败，请确认原片可用')
 })
}
$('repeatAudio').onclick=()=>{
 const b=$('repeatAudio')
 b.setAttribute('aria-pressed',b.getAttribute('aria-pressed')!=='true')
}
function canSelectAudio(){
 if(!wavePeaks?.length)return false
 if(edit||point||pick||box.value.trim()){say('请先保存或取消正在写的批注');return false}
 return true
}
function chooseAudio(a,b){
 modeRequest++;loadingAudio=false;lastAudio=null
 freeze()
 activeNote=null;audioRange=[a,b];anchor=a
 seek(a);drawAnchor()
}
$('selectShot').onclick=()=>{
 if(!canSelectAudio())return
 if(listening)stopAtSound()
 freeze()
 chooseAudio(idx.shots[shot][0],(idx.shots[shot+1]?.[0]??clip.count)-1)
}
let modeRequest=0,loadingAudio=false,openedForNote=false,lastAudio=null
function showMode(){
 const audio=!!audioRange||loadingAudio
 $('pictureMode').setAttribute('aria-pressed',!audio)
 $('soundMode').setAttribute('aria-pressed',audio)
 $('soundMode').setAttribute('aria-busy',loadingAudio)
 $('composer').classList.toggle('soundMode',audio)
 $('soundMode').disabled=!!edit&&!audio
 $('pictureMode').disabled=!!edit&&audio
 $('clearAudio').hidden=!audio||!!edit
 $('audioNote').textContent=audioRange?'写音频批注':'音频批注'
}
function pictureMode(){
 if(!idx||loading||submitting||edit)return
 modeRequest++;loadingAudio=false
 if(!audioRange){
  if(openedForNote)$('soundTrack').hidden=true
  openedForNote=false;renderSound();return
 }
 stopListening()
 lastAudio=box.value.trim()?audioRange:null
 anchor=lastAudio?audioRange[0]:null
 audioRange=null;activeNote=null;pick=false
 if(openedForNote)$('soundTrack').hidden=true
 openedForNote=false
 drawAnchor()
}
async function soundMode(){
 if(!idx||loading||submitting||loadingAudio)return
 if(audioRange)return focusNote()
 if(edit||point||pick)return say('请先完成当前画面标记或编辑')
 if(listening)stopAtSound()
 freeze()
 const id=++modeRequest,target=anchor??frame
 const automatic=$('soundTrack').hidden
 openedForNote=automatic
 if(automatic||!wavePeaks){
  loadingAudio=true;showMode()
  await openSound()
  if(modeRequest!==id)return
  loadingAudio=false;showMode()
 }
 if(edit||point||pick||submitting)return
 if(!wavePeaks?.length){openedForNote=false;return say(wavePeaks?'当前视频没有音轨':'音轨暂不可用')}
 const prior=lastAudio&&lastAudio[0]===target&&box.value.trim()?lastAudio:null
 chooseAudio(target,prior?prior[1]:target)
 focusNote()
}
$('pictureMode').onclick=()=>{if(audioRange||loadingAudio)pictureMode();else focusNote()}
$('soundMode').onclick=$('audioNote').onclick=soundMode
$('clearAudio').onclick=pictureMode
trackToggle.onclick=()=>{
 if(!idx||loading||submitting)return
 if($('soundTrack').hidden)return openSound()
 if(edit&&audioRange)return say('请先保存或取消当前编辑')
 stopListening()
 if(audioRange||loadingAudio)pictureMode()
 $('soundTrack').hidden=true;renderSound()
}
function leaveAudio(){
 if((audioRange||loadingAudio)&&!edit){
  pictureMode()
  return true
 }
 return false
}
function soundCursor(e){
 const r=wave.getBoundingClientRect(),ratio=clamp((e.clientX-r.left)/r.width,0,1)
 const raw=ratio*(clip.count-1)
 let i=Math.round(raw),distance=4,cut=false
 if(!e.altKey)for(const [f] of idx.shots){
  const dx=Math.abs(f-raw)*r.width/Math.max(1,clip.count-1)
  if(dx<distance){i=f;cut=true;distance=dx}
 }
 $('waveHint').hidden=false
 $('waveHint').textContent=(cut?'切点 · ':'')+stamp(idx.times[i])
 $('waveHint').style.left=clamp(leftPct(i),12,88)+'%'
 return {i,cut}
}
function soundPair(a,b){
 if(a.i>b.i)return soundPair(b,a)
 return [a.i,Math.max(a.i,b.i-(b.cut?1:0))]
}
wave.onpointerdown=e=>{
 if(e.button||e.target.closest('button')||!canSelectAudio())return
 freeze()
 wave.setPointerCapture(e.pointerId)
 dragAudio=soundCursor(e)
 tintRange([dragAudio.i,dragAudio.i])
}
wave.onpointermove=e=>{
 if(!wavePeaks?.length)return
 const at=soundCursor(e)
 if(dragAudio)tintRange(soundPair(dragAudio,at))
}
wave.onpointerup=e=>{
 if(!dragAudio)return
 const pair=soundPair(dragAudio,soundCursor(e))
 dragAudio=null;$('waveHint').hidden=true
 chooseAudio(...pair)
}
wave.onpointercancel=()=>{dragAudio=null;tintRange(audioRange);$('waveHint').hidden=true}
wave.onpointerleave=()=>{$('waveHint').hidden=true}
wave.onkeydown=e=>{
 if(!['ArrowLeft','ArrowRight'].includes(e.key))return
 e.stopPropagation();e.preventDefault()
 if(!canSelectAudio())return
 const [a,b]=audioRange||[frame,frame],d=e.key==='ArrowRight'?1:-1
 const i=clamp(a+d,0,clip.count-1)
 if(e.shiftKey)chooseAudio(a,clamp(b+d,a,clip.count-1))
 else chooseAudio(i,i)
}

function mapTimeline(e){
 const r=tl.getBoundingClientRect(),f=clamp((e.clientX-r.left)/r.width,0,1)
 const i=Math.round((clip.count-1)*f)
 $('hover').style.display='block';$('hover').style.left=clamp(100*f,7,93)+'%'
 $('hover').textContent=stamp(idx.times[i])
 if(tl.hasPointerCapture(e.pointerId))seek(i,e.type==='pointermove')
}
tl.onpointerdown=e=>{if(idx&&!e.target.closest('button')){tl.setPointerCapture(e.pointerId);mapTimeline(e)}}
tl.onpointermove=e=>{if(idx)mapTimeline(e)}
tl.onpointerleave=()=>$('hover').style.display='none'
tl.onpointerup=e=>{
 if(idx&&tl.hasPointerCapture(e.pointerId))mapTimeline(e)
 $('hover').style.display='none'
}
function makeTimeline(){
 tl.setAttribute('aria-valuemax',clip.count-1)
 $('ticks').innerHTML=Array.from({length:6},(_,i)=>'<span>'+stamp(idx.end*i/5,false)+'</span>').join('')
 $('strip').innerHTML=Array.from({length:16},(_,i)=>'<i style="--tile:'+tile(i)+'"></i>').join('')
}
function makeCards(reveal=false){
 const list=group(clip.project)
 $('versions').textContent=list.length
 $('restoreCurrent').hidden=!clip.removedAt||clip.purged
 $('restoreCurrent').onclick=()=>moveClip(clip,'restore')
 $('version').textContent=clip.version+(clip.removedAt?' · 已移除':'')
 $('ver').title=clip.version+' · '+clip.title+' · 选择剪辑版本'
 const rail=$('cards'),left=rail.scrollLeft
 rail.innerHTML=list.map(c=>'<div class="versionCard"><button class="card '+(c.id===clip.id?'selected':'')+'" data-id="'+c.id+'" title="'+esc(c.title)+'"><span class="thumb"><img src="/cover/'+c.id+'" alt=""><span class="badge">'+esc(c.version)+'</span><small>'+stamp(c.end,false)+'</small></span><span class="caption"><span class="truncate">'+esc(c.title.replace(/^(?:第[^·]{1,12}集成片\s*·\s*)?V\d+\s+/i,'')||c.title)+'</span>'+ico('bubble')+'<small>'+data.notes.filter(n=>n.clip===c.id).length+'</small></span></button><button class="removeClip" title="移除此版本" aria-label="移除 '+esc(c.version+' '+c.title)+'">'+ico('close')+'</button></div>').join('')
 rail.querySelectorAll('.card').forEach((b,i)=>{
  b.onclick=()=>switchClip(b.dataset.id)
  b.nextElementSibling.onclick=()=>confirmRemoval(list[i])
 })
 rail.scrollLeft=left
 if(reveal){
  const sel=rail.querySelector('.selected')
  if(sel)rail.scrollLeft=sel.parentElement.offsetLeft-rail.firstChild.offsetLeft-rail.clientWidth/2+sel.clientWidth/2
 }
 arrows()
}
function arrows(){const a=$('cards');$('back').disabled=a.scrollLeft<2;$('forward').disabled=a.scrollLeft+a.clientWidth>=a.scrollWidth-2}
$('cards').onscroll=arrows
new ResizeObserver(arrows).observe($('cards'))
for(const [id,dir] of [['back',-1],['forward',1]])$(id).onclick=()=>$('cards').scrollBy({left:dir*$('cards').clientWidth*.85,behavior:'smooth'})
async function switchClip(id){
 if(!id||id===clip?.id||!canSwitch())return
 closeDrawer()
 const next=findClip(id)
 if(!next)return
 if(next.purged){
  if(!clip){
   emptyFolder(next.project)
   if(group(next.project).length){
    $('emptyHelp').textContent='此链接的视频副本已清理。'
    $('firstVideo').textContent='查看其他版本'
    $('firstVideo').onclick=()=>openFolder(next.project)
   }
  }
  showSavedNotes(next)
  return
 }
 stopListening()
 cancelRecovery();v.onerror=v.onloadeddata=v.oncanplay=null
 loading=true;buffering=false;v.pause();playUI()
 const same=clip&&clip.project===next.project&&clip.count===next.count&&clip.end===next.end
 const url=new URL(location.href)
 const requested=url.searchParams.get('frame')
 const direct=!clip&&url.hash==='#'+id&&/^\d{1,9}$/.test(requested)&&Number(requested)<next.count
 const i=direct?Number(requested):same?frame:next.start
 $('notice').hidden=false;$('notice').textContent='载入中…'
 try{
  const meta=await api('/index/'+id)
  if(!meta?.times?.length)throw Error('缺少视频索引，请检查资料目录')
  if(hasDraft()||submitting)throw Error('请先完成当前批注')
  folder=next.project
  folderScreen(false)
  clearStill();clearTimeout(resumeTimer);resetMotion();resetSound()
  clip=next;idx=meta;shot=-1;frame=i;activeNote=null;openOnly=false
  reset()
  $('project').textContent=folderLabel(clip.project);$('version').textContent=clip.version;$('title').textContent=clip.title
  $('end').textContent=' / '+stamp(clip.end)
  $('total').textContent=clip.shotCount
  $('meta').textContent=clip.width+' × '+clip.height+'   ·   '+clip.fps+' fps'
  makeTimeline();display(i);makeCards(true);render()
  url.searchParams.delete('frame')
  url.searchParams.delete('player')
  url.hash=clip.id
  history.replaceState(null,'',url)
  localStorage.setItem('folderClip:'+folder,clip.id)
  v.onerror=playbackFailed
  let initialLoad=true
  v.onloadedmetadata=()=>{
   if(clip?.id!==id||!v.readyState||v.error)return
   const fromPoster=initialLoad ? !direct&&!same&&i>0 : firstPlay
   initialLoad=false
   seek(frame);firstPlay=fromPoster;loading=false;v.playbackRate=speed
  }
  v.onloadeddata=v.oncanplay=mediaReady
  v.src='/movie/'+id
  v.load();watchFrame('media')
 }catch(e){v.onerror=playbackFailed;v.onloadeddata=v.oncanplay=mediaReady;say(e.message);loading=false;$('notice').hidden=true}
}
function highlight(){
 const rows=$('list').children
 for(let i=0;i<rows.length;i++)rows[i].classList.toggle('selected',i===shot)
 const el=rows[shot]
 if(el){const list=$('list'),y=el.offsetTop;if(y<list.scrollTop||y+el.offsetHeight>list.scrollTop+list.clientHeight)list.scrollTop=y-list.clientHeight/2+el.offsetHeight/2}
}
const empty='<svg viewBox="0 0 100 78" fill="none"><g stroke="#555963" stroke-width="2"><path d="M33 38q0-8 8-8h32q8 0 8 8v14q0 8-8 8v9L61 60H41q-8 0-8-8z" fill="#25272c"/><path d="M16 23q0-8 8-8h33q8 0 8 8v17q0 8-8 8H37L24 58V48q-8 0-8-8z" fill="#31343a"/></g><path stroke="#ffc366" stroke-width="2.6" stroke-linecap="round" d="M29 28h22M29 36h13M74 18l4-6m1 12 7-2M15 60l-3 4"/></svg>'
let dispatching=false
const active=j=>['queued','running','checking','stopping'].includes(j?.state)
const currentJob=()=>data.jobs?.[clip?.id]
const pendingNotes=()=>notes().filter(n=>n.status==='open'&&!n.needsInput)
const phases={queued:'等待启动',running:'Codex 处理中',checking:'技术检查',stopping:'正在停止',cancelled:'已停止',failed:'处理失败',done:'处理完成',attention:'有批注待补充'}
const taskRequest=(path,d)=>api(path,{method:'POST',headers:{'X-Frame-Board':'1','Content-Type':'application/json'},body:JSON.stringify(d)})
function incoming(){
 return liveJobs().find(j=>j.newClip===clip?.id)
}
function drawDecision(){
 const j=incoming()
 $('decision').hidden=!j
 if(!j)return
 $('reviewTitle').textContent=clip.version+' · '+reviewLabel(j)
 $('reviewDetail').onclick=()=>openProgress(j)
 for(const id of ['revise','approve'])$(id).hidden=j.decision!=='pending'
}
function decide(decision){
 const j=incoming(),yes=decision==='accepted'
 if(!j)return
 popup(yes?'确认验收通过？':'记录为需要再改？','<p>'+esc(clip.project)+' · '+esc(clip.version)+(yes?' 将标记为已验收，旧版本和批注继续保留。':' 将保留。请在本版继续标注需要修改的位置，写完后再提交。')+'</p><div class="bar"><span class="push"></span><button id="confirmReview" class="gold">确认</button></div>')
 $('confirmReview').onclick=async()=>{
  try{await taskRequest('/decision',{id:j.id,clip:clip.id,decision});modal.close();await sync();say(yes?'已确认通过':'请在本版添加新的批注')}
  catch(e){modal.close();say(e.message)}
 }
}
$('approve').onclick=()=>decide('accepted')
$('revise').onclick=()=>decide('revise')
function renderDispatch(){
 drawDecision()
 $('export').disabled=!notes().length
 const job=currentJob(),busy=active(job),n=pendingNotes().length
 const btn=$('submitReview'),info=$('jobInfo')
 const more=notes().filter(n=>n.needsInput).length
 const scope=clip.version+' · '+n+' 条待提交'
 info.textContent=job?(reviewLabel(job)||((job.state==='attention'&&!more)?'上次处理记录':phases[job.state]))+' ›':scope
 info.title=job?job.message:'仅提交当前版本已保存的待处理批注'
 info.disabled=!job
 info.className='plain small '+(busy?'working':job?.state||'')
 const blocked=dispatching||busy||!n
 btn.disabled=blocked
 btn.innerHTML=busy?'<i class="spinner"></i>'+job.notes.length+' 条处理中':dispatching?'正在提交…':ico('send')+'提交批注'+(job&&n?' · '+n:'')
 btn.title=busy?'点击左边查看处理进度':scope+'。反馈给来源对话、转到网页侧栏或选择其他操作。'
 $('viewNew').hidden=!job?.newClip
 $('viewNew').textContent=job?.newVersion?'预览 '+job.newVersion:''
 $('jobOutput').hidden=!job
 $('jobText').textContent=job?.newClip?handoff(job):job?.message||''
 $('jobText').title=job?.message||''
 $('progressTrack').hidden=!busy
 $('dispatch').classList.toggle('inflight',busy)
 if(busy){
  info.textContent=stage(job)+' ›'
  $('progressTrack').innerHTML=milestones(job)+'<div class="readout"><span id="liveLabel"></span><span>'+(job.reviewed?'已核对 '+job.reviewed+'/'+job.notes.length+' 条':'本批 '+job.notes.length+' 条')+'</span><span data-clock="'+job.id+'">'+elapsed(job)+'</span></div>'
  showConnection()
 }else $('progressTrack').replaceChildren()
}
// Job progress uses worker events. Only real timestamps and reported counts are shown.
const stageNames={...phases,queued:'启动中',reading:'读取审片单',working:'处理批注',render:'输出新版',checking:'技术检查与入库'}
function reviewLabel(j){
 if(!j?.newClip)return ''
 if(j.decision==='accepted')return '已验收'
 if(j.decision==='revise')return '需要再改'
 return '待你验收'
}
const stage=j=>reviewLabel(j)||stageNames[j.phase]||phases[j.state]
const liveJobs=()=>Object.values(data.jobs||{}).sort((a,b)=>b.updated.localeCompare(a.updated))
const jobClip=j=>findClip(j.clip)
const jobTitle=j=>{const c=jobClip(j);return c?c.project+' · '+c.version:'剪辑任务'}
const shortTime=s=>s?.slice(11,19)||''
let live=false,progressScreen='',notifier='',seen=new Set(),initial=true
const readKey='read-jobs-v1'
function readReceipts(){
 try{return JSON.parse(localStorage.getItem(readKey)||'[]')}catch{return []}
}
function receipt(j){
 if(!j||active(j))return
 localStorage.setItem(readKey,JSON.stringify([...new Set([...readReceipts(),j.id])].slice(-200)))
 if($('alertBox').dataset.id===j.id)$('alertBox').hidden=true
 renderBell()
}
function elapsed(j){
 const s=Math.max(0,Math.floor(((active(j)?Date.now():Date.parse(j.updated))-Date.parse(j.created))/1000))
 return (s>=3600?Math.floor(s/3600)+'小时 ':'')+pad(Math.floor(s/60)%60)+':'+pad(s%60)
}
function handoff(j){
 if(j.decision==='accepted')return j.newVersion+' 已由你确认通过'
 if(j.decision==='revise')return '已收到修改意见，保留当前版本'
 return j.newVersion+' 已就绪，打开新版查看修改并验收'
}
function summary(j){
 if(active(j))return stage(j)+(j.reviewed?' · 已核对 '+j.reviewed+'/'+j.notes.length+' 条':'')
 if(j.state==='done'||j.state==='attention'){
  const n=j.notes.length-j.applied
  return (j.newClip?j.newVersion+' · '+reviewLabel(j)+' · 已改 '+j.applied+' 条':'未生成新版')+(n?' · '+n+' 条待补充':'')
 }
 return phases[j.state]+' · 批注已保留'
}
function milestones(j){
 const steps=['queued','reading','working','render','checking']
 const passed=new Set((j.events||[]).map(e=>e.phase))
 const current=active(j)?j.phase:j.state
 return '<div class="stages" aria-label="任务阶段">'+steps.map((p,i)=>{
  const mode=p===current?'now':passed.has(p)?'past':''
  return '<span class="'+mode+'">'+['启动','读取','处理','输出','检查'][i]+'</span>'
 }).join('')+'</div>'
}
function renderBell(){
 const list=liveJobs(),running=list.filter(active).length
 const n=list.filter(j=>!active(j)&&!readReceipts().includes(j.id)).length
 $('unread').hidden=!n;$('unread').textContent=n
 $('running').hidden=!running
 $('running').textContent=running+' 项处理中'
 $('bell').classList.toggle('working',!!running)
 document.title=(n?'('+n+') ':'')+(running?'Codex 处理中 · ':'')+'帧记 · 私人审片板'
}
function announce(j){
 if(!data.nativeMac&&notifier==='enabled'&&document.hidden){
  try{
   const notice=new Notification(jobTitle(j),{body:summary(j),tag:'frameboard-'+j.id})
   notice.onclick=()=>{window.focus();if(!modal.open)openProgress(j)}
  }catch{}
 }
 const box=$('alertBox')
 box.dataset.id=j.id;box.hidden=false;box.className=j.state
 $('alertTitle').textContent=jobTitle(j)
 $('alertText').textContent=summary(j)
 $('alertJump').textContent=j.newClip?'预览 '+j.newVersion:'查看详情'
 $('alertJump').onclick=()=>{
  receipt(j)
  if(j.newClip&&!modal.open&&!point&&!edit&&!$('body').value.trim()){wide(false);switchClip(j.newClip)}
  else if(!modal.open)openProgress(j)
  else say('右上角的铃铛里可以查看任务结果')
 }
 $('alertClose').onclick=()=>receipt(j)
}
function observeJobs(){
 const list=liveJobs()
 for(const j of [...list].reverse()){
  if($('alertBox').dataset.id===j.id)$('alertText').textContent=summary(j)
  if(active(j)||seen.has(j.id))continue
  seen.add(j.id)
  if(!initial&&!readReceipts().includes(j.id))announce(j)
 }
 initial=false
 renderBell()
 if(progressScreen==='inbox'&&modal.open)paintInbox()
 else if(progressScreen&&modal.open){
  const job=list.find(j=>j.id===progressScreen)
  if(job)paintProgress(job)
 }
}
function openProgress(j){
 receipt(j)
 popup('Codex · '+stage(j),'')
 progressScreen=j.id
 paintProgress(j)
}
function paintProgress(j){
 const stop=['queued','running'].includes(j.state)
 const events=j.events||[{updated:j.updated,message:j.message,phase:j.state}]
 const results=j.results||[]
 const scroll=$('activity')?.scrollTop||0
 $('heading').textContent='Codex · '+stage(j)
 $('inside').innerHTML='<strong>'+esc(jobTitle(j))+'</strong><div class="detailmeta">'+esc(summary(j))+'<span data-clock="'+j.id+'">'+elapsed(j)+'</span></div>'+
 (active(j)?milestones(j):'')+(j.newClip?'<p>'+esc(handoff(j))+'</p>':'')+'<div id="activity">'+results.map(r=>'<div><time>'+esc(r.timecode)+'</time><span>'+esc(r.result)+'</span></div>').join('')+events.slice().reverse().map(e=>'<div><time>'+shortTime(e.updated)+'</time><span>'+esc(e.message)+'</span></div>').join('')+'</div>'+
 '<div class="bar"><button class="plain" id="backJobs">全部任务</button><span class="push"></span>'+(stop?'<button id="stopJob">停止本次任务</button>':'')+(j.newClip?'<button class="gold" id="goNew">查看 '+esc(j.newVersion)+'</button>':'')+'</div>'
 $('activity').scrollTop=scroll
 $('backJobs').onclick=openInbox
 if(stop)$('stopJob').onclick=async()=>{
  try{await taskRequest('/cancel',{clip:j.clip,id:j.id});modal.close();await sync()}
  catch(e){modal.close();say(e.message)}
 }
 if(j.newClip)$('goNew').onclick=()=>{modal.close();wide(false);switchClip(j.newClip)}
}
const permissions={enabled:'已开启浏览器通知',off:'仅在审片板内提醒',ask:'可开启浏览器通知',denied:'请在浏览器网站设置中允许通知',unavailable:'此浏览器仅支持板内提醒'}
async function notificationSetting(action){
 if(data.nativeMac){
  if(action==='status'&&!$('notifyWeb'))return
  try{notifier=(await taskRequest('/notifications',{action})).status}catch{notifier='error'}
  if(!$('notifyWeb'))return
  $('notifyStatus').textContent=({enabled:'Mac 通知已开启',off:'仅板内提醒',denied:'请在系统设置中允许帧记通知',ask:'可开启 Mac 通知'})[notifier]||'暂时无法使用 Mac 通知'
  $('notifyWeb').textContent=notifier==='enabled'?'关闭':notifier==='denied'?'重新检查':'开启通知'
  $('notifyWeb').onclick=()=>notificationSetting(notifier==='enabled'?'off':notifier==='denied'?'status':'enable')
  return
 }
 if(action==='off')localStorage.setItem('desktop','off')
 if(action==='enable'&&'Notification' in window){
  try{await Notification.requestPermission();localStorage.setItem('desktop','on')}catch{}
 }
 notifier= !('Notification' in window)?'unavailable':localStorage.getItem('desktop')==='off'?'off':
  ({granted:'enabled',default:'ask',denied:'denied'})[Notification.permission]
 if(!$('notifyWeb'))return
 $('notifyStatus').textContent=permissions[notifier]
 $('notifyWeb').disabled=notifier==='unavailable'
 $('notifyWeb').textContent=notifier==='enabled'?'关闭':notifier==='denied'?'重新检查':'开启通知'
 $('notifyWeb').onclick=()=>notificationSetting(notifier==='enabled'?'off':notifier==='denied'?'status':'enable')
}
function paintInbox(){
 const list=liveJobs()
 $('inside').innerHTML='<div id="perm"><span id="notifyStatus"></span><button id="notifyWeb" class="small"></button></div><p>任务完成后打开新版即可验收。'+(data.nativeMac?'开启 Mac 通知后，后台任务结束时可收到系统提醒。':'保留此页面可收到提醒，切换到其他标签页时可使用浏览器通知。')+'</p><div id="jobRows">'+(list.length?list.map(j=>'<button class="jobrow '+j.state+'"><span class="truncate">'+esc(jobTitle(j))+'</span><small>'+shortTime(j.updated)+'</small><strong>'+esc(summary(j))+'</strong><span data-clock="'+j.id+'">'+elapsed(j)+'</span></button>').join(''):'<p>暂时没有任务</p>')+'</div>'
 notificationSetting('status')
 Array.from($('jobRows').querySelectorAll('button')).forEach((b,i)=>b.onclick=()=>openProgress(list[i]))
}
function openInbox(){
 popup('任务与通知','')
 progressScreen='inbox';paintInbox()
 for(const job of liveJobs())receipt(job)
}
$('bell').onclick=$('running').onclick=openInbox
$('jobInfo').onclick=()=>{const j=currentJob();if(j)openProgress(j)}
modal.addEventListener('close',()=>{progressScreen=''})
function clockTick(){
 for(const e of document.querySelectorAll('[data-clock]')){
  const job=liveJobs().find(j=>j.id===e.dataset.clock)
  if(job)e.textContent=elapsed(job)
 }
}
function showConnection(){
 if(!$('liveLabel'))return
 $('liveLabel').textContent=live?'实时更新':'正在重连'
 $('liveLabel').classList.toggle('offline',!live)
}
// Use short revision checks. A permanent stream per tab can consume every
// HTTP/1.1 connection before the first compatible frame gets a socket.
function subscribe(){
 let revision='',checking=false,again=false,timer
 const schedule=ms=>{clearTimeout(timer);timer=setTimeout(check,ms)}
 async function check(){
  if(checking){again=true;return}
  checking=true
  const controller=new AbortController(),limit=setTimeout(()=>controller.abort(),5000)
  try{
   const stamp=await api('/changes',{signal:controller.signal,cache:'no-store'})
   if(stamp!==revision||!live||(liveJobs().some(active)&&Date.now()-lastSync>=15000)){
    await sync(controller.signal)
    revision=stamp
    lastSync=Date.now()
   }
   live=true
  }catch{live=false}
  finally{
   clearTimeout(limit)
   checking=false
   showConnection()
   schedule(again?0:!live?2600:document.hidden?(liveJobs().some(active)?2500:15000):850)
   again=false
  }
 }
 let lastSync=0
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)check()})
 window.addEventListener('pageshow',check)
 window.addEventListener('storage',e=>{if(e.key===readKey)renderBell()})
 setInterval(clockTick,1000)
 check()
}
$('viewNew').onclick=()=>switchClip(currentJob()?.newClip)
$('jobText').onclick=()=>$('jobInfo').click()
$('submitReview').onclick=async()=>{
 if(!clip||loading||dispatching||submitting||active(currentJob()))return
 if(box.value.trim()||edit||point){say('请先保存或取消输入框里的批注，再提交');return}
 const pending=pendingNotes()
 if(!pending.length)return
 const batch={clip:clip.id,previous:currentJob()?.id||null,revisions:Object.fromEntries(pending.map(n=>[n.id,n.updated]))}
 const summary=esc(clip.project)+' · '+esc(clip.version)+' · '+pending.length+' 条待处理'
 const key=new URL(location.href).searchParams.get('fromCodex')
 popup('提交批注','<p>'+summary+'</p>'+
  '<section id="feedbackBox"><strong>反馈给 Codex</strong><div id="recipient"></div><p id="feedbackDetail"></p><button class="gold" id="sendFeedback" hidden>发送反馈</button></section>'+
  '<button class="route" id="byChat"><strong>ChatGPT 网页侧栏</strong><small>把批注和帧图放到本机侧栏，由你勾选后发送。</small></button>'+
  '<details id="editOptions"><summary>其他操作</summary><button class="route" id="byVideo"><strong>Codex 自动修改视频</strong><small>另开剪辑任务，处理本版全部待处理批注并生成新版。</small></button></details>')
 const recipient=$('recipient'),detail=$('feedbackDetail'),send=$('sendFeedback')
 $('byVideo').onclick=()=>{
  if(!confirm('确定要直接修改视频吗？这会另开后台剪辑任务，将本版全部 '+pending.length+' 条待处理批注、画面和必要素材交给本机 Codex，使用账号额度生成新版。'))return
  modal.close()
  submitCodexBatch({...batch,mode:'video',confirmVideo:true},pending)
 }
 if(!key){
  recipient.textContent='当前页面没有关联对话'
  detail.textContent='请在要接收批注的 Codex 对话里说「打开审片板」，从它给出的链接进入。已保存的批注会保留。'
 }else{
  recipient.textContent='正在核对来源对话…'
  taskRequest('/feedback/preview',{...batch,key}).then(preview=>{
   if(!send.isConnected)return
   const count=preview.ids.length
   recipient.textContent='接收对话　'+preview.name
   if(!count){detail.textContent='本版批注已反馈给这个对话。新增或修改后可再发。';return}
   detail.textContent=(preview.uncertain?'上次送达未确认，请先查看原对话。':'')+
    (pending.length>count?'跳过已反馈的 '+(pending.length-count)+' 条。':'')+
    '只发送批注原文、时间码、点位和帧图。使用本机 Codex 账号额度，不会改片或标为已处理。'
   send.hidden=false
   send.textContent='发送 '+count+' 条反馈'
   send.onclick=async()=>{
    if(dispatching||!modal.open||!send.isConnected)return
    if(preview.uncertain&&!confirm('上次可能已经送达。确认原对话中缺少本批反馈，仍要重发吗？'))return
    dispatching=true;renderDispatch()
    send.disabled=$('byChat').disabled=$('byVideo').disabled=true
    send.textContent='正在发送…'
    detail.textContent='正在等待原对话确认，可以关闭此窗口。'
    try{
     const result=await taskRequest('/feedback/send',{...batch,key,preview,confirmed:true,retry:preview.uncertain})
     detail.textContent='已反馈 '+result.count+' 条。批注仍为待处理，请回到原对话继续。'
     if(!modal.open||!send.isConnected)say('已反馈给 '+result.name)
    }catch(e){
     detail.textContent=e.message
     if(!modal.open||!send.isConnected)say(e.message,5500)
    }finally{
     send.hidden=true
     dispatching=false
     if(clip)renderDispatch()
    }
   }
  }).catch(e=>{recipient.textContent='无法关联来源对话';detail.textContent=e.message})
 }
 $('byChat').onclick=async()=>{
  $('heading').textContent='ChatGPT 网页侧栏'
  $('inside').innerHTML='<p>'+summary+'</p><p id="delivery">正在连接本机侧栏…</p><div class="bar"><button id="goBack">返回</button><button id="saveReview" class="plain" hidden>另存审片单</button><span class="push"></span><button id="retryChat" class="gold" hidden>重试连接</button></div>'
  $('goBack').onclick=()=>{modal.close();$('submitReview').click()}
  const sendToPanel=async()=>{
   const message=$('delivery'),retry=$('retryChat'),back=$('goBack'),file=$('saveReview')
   retry.hidden=file.hidden=true
   back.disabled=true
   message.textContent='正在传给本机帧记侧栏…'
   try{
    const result=await taskRequest('/chatgpt',batch)
    message.textContent=result.count+' 条批注和对应画面已到达侧栏。请在 ChatGPT 网页勾选内容，点「放入当前对话」，核对附件后自己发送。'
    back.textContent='完成'
    back.onclick=()=>modal.close()
   }catch(e){
    message.textContent=e.message
    retry.hidden=file.hidden=false
   }finally{back.disabled=false}
  }
  $('retryChat').onclick=sendToPanel
  $('saveReview').onclick=async()=>{
   const btn=$('saveReview')
   btn.disabled=true
   try{
    const latest=await api('/state')
    const rows=latest.notes.filter(n=>n.clip===batch.clip&&n.status==='open'&&!n.needsInput)
    if(rows.length!==pending.length||rows.some(n=>batch.revisions[n.id]!==n.updated))throw Error('批注有变化，请重新打开提交窗口')
    const a=document.createElement('a')
    a.href='/export/'+batch.clip+'.frameboard.json'
    a.download='FrameBoard.frameboard.json'
    a.click()
   }catch(e){modal.close();say(e.message)}
   finally{btn.disabled=false}
  }
  await sendToPanel()
 }
}
async function submitCodexBatch(batch,pending){
 dispatching=true;renderDispatch()
 try{
  await taskRequest('/submit',batch)
  notificationSetting('status')
  say('已提交 '+pending.length+' 条批注，可在这里查看进度')
  tab='notes';openOnly=false
 }catch(e){say(e.message,4500)}
 finally{
  try{await sync()}catch{say('暂时无法读取任务状态，请检查本机服务')}
  dispatching=false;render()
 }
}

function render(){
 renderDispatch()
 renderSound()
 const list=$('list'),ns=notes()
 $('count').textContent=ns.length
 $('comments').classList.toggle('active',tab==='notes')
 $('shots').classList.toggle('active',tab==='shots')
 $('filter').hidden=tab!=='notes'
 $('filter').classList.toggle('on',openOnly)
 $('filter').title=openOnly?'显示全部批注':'只看待处理'
 $('marks').innerHTML=ns.map(n=>'<button class="'+n.status+(n.track==='audio'?' audio':'')+'" data-id="'+n.id+'" title="'+n.timecode+' · '+esc(n.text)+'"></button>').join('')
 Array.from($('marks').children).forEach((b,i)=>{b.style.left=100*ns[i].frame/Math.max(1,clip.count-1)+'%';b.onclick=()=>jump(ns[i])})
 if(tab==='shots'){
  if(list.dataset.shotsFor===clip.id&&list.children.length===idx.shots.length){highlight();return}
  list.dataset.shotsFor=clip.id
  list.innerHTML=idx.shots.map(([f,name],i)=>'<button class="shotrow"><i style="background:'+tile(i+16)+'"></i><span>'+'镜头 '+pad(i+1)+(name?' · '+esc(name):clip.kind==='自动估计'?' · 估计切点':'')+'<small>'+stamp(idx.times[f])+'　F'+pad(f,4)+'</small></span></button>').join('')
  Array.from(list.children).forEach((r,i)=>r.onclick=()=>seek(idx.shots[i][0]))
  highlight();return
 }
 delete list.dataset.shotsFor
 list.replaceChildren()
 const visible=ns.filter(n=>!openOnly||n.status==='open')
 if(!visible.length)list.innerHTML='<div class="empty">'+empty+'<strong>'+(openOnly?'没有待处理的批注':'还没有批注')+'</strong><span>'+(openOnly?'点击右上角筛选，查看全部批注':'暂停画面，按 C 给这一帧写批注')+'</span></div>'
 for(const n of visible){
  const el=document.createElement('div'),done=n.status==='done'
  el.className='note '+n.status+(n.track==='audio'?' audio':'');el.id='n'+n.id
  el.innerHTML='<div class="notehead"><button>'+n.timecode+'</button> F'+pad(n.frame,4)+(n.point?ico('pin'):'')+'<span class="push"></span>'+(done?'已处理':'待处理')+'</div><p>'+esc(n.text)+'</p>'+(n.result?'<div class="result">'+esc(n.result)+'</div>':'')+'<div class="actions"><button class="plain small">'+(done?'重新打开':'标为已处理')+'</button><span class="push"></span><button class="plain small">编辑</button><button class="plain small">删除</button></div>'
  if(n.track==='audio'){
   const detail=document.createElement('div')
   detail.className='audioDetail'
   detail.textContent=(n.frame===n.endFrame?'音频点':'音频段 · 至 '+n.endTimecode+' / F'+pad(n.endFrame,4))+' · 镜头 '+n.shot+(n.endShot!==n.shot?'–'+n.endShot:'')
   el.querySelector('.notehead').after(detail)
  }
  const [go,status,modify,remove]=el.querySelectorAll('button')
  const job=currentJob()
  const held=active(job)&&job.notes.includes(n.id)
  if(held||n.needsInput){
   el.querySelector('.notehead').lastChild.textContent=held?'处理中':'待补充'
   el.classList.add('attention')
  }
  if(held)status.disabled=modify.disabled=remove.disabled=true
  if(n.needsInput)modify.textContent='补充说明'
  go.onclick=()=>jump(n)
  status.onclick=()=>update(n,done?'open':'done')
  modify.onclick=()=>{
   if(box.value.trim()||point)return say('请先提交或取消当前批注')
   jump(n);edit=n;anchor=n.frame;point=n.point;box.value=n.text;drawAnchor();box.focus()
  }
  remove.onclick=()=>{
   popup('删除这条批注？','<p>'+esc(n.text)+'</p><div class="bar"><span class="push"></span><button id="keep">取消</button><button id="yes" class="gold">删除</button></div>')
   $('keep').onclick=()=>modal.close()
   $('yes').onclick=()=>{modal.close();update(n,'deleted')}
  }
  list.append(el)
 }
}
function jump(n){
 showNotes(true)
 modeRequest++;loadingAudio=false
 if(!box.value.trim()&&!point&&!edit){
  pick=false
  audioRange=n.track==='audio'?[n.frame,n.endFrame]:null
  anchor=audioRange?n.frame:null
  if(audioRange)openSound()
  drawAnchor()
 }
 activeNote=n;seek(n.frame)
 if(tab!=='notes'||openOnly&&n.status==='done'){tab='notes';openOnly=false;render()}
 $('n'+n.id)?.scrollIntoView({block:'nearest'})
}
$('shots').onclick=$('where').onclick=()=>{if(clip){showNotes(true);wide(false);tab='shots';render()}}
$('comments').onclick=()=>{if(clip){tab='notes';render()}}
$('filter').onclick=()=>{if(clip){openOnly=!openOnly;render()}}
function reset(){
 modeRequest++;loadingAudio=false;lastAudio=null;openedForNote=false
 stopListening();audioRange=null;anchor=null;point=null;edit=null;pick=false;box.value='';box.blur();drawAnchor()
}
function focusNote(){
 firstPlay=false
 if(!idx)return
 if(listening&&!audioRange&&anchor===null){stopAtSound();chooseAudio(frame,frame)}
 showNotes(true);wide(false);freeze();box.focus()
}
box.onfocus=()=>{if(idx){firstPlay=false;if(listening&&!audioRange&&anchor===null){stopAtSound();chooseAudio(frame,frame)}freeze();if(anchor===null)anchor=frame;drawAnchor()}}
box.oninput=()=>{if(idx&&anchor===null){freeze();anchor=frame;drawAnchor()}}
box.onblur=()=>{setTimeout(()=>{if(!audioRange&&!edit&&!pick&&!point&&!box.value&&document.activeElement!==box&&idx){anchor=null;drawAnchor()}},100)}
$('cancel').onclick=()=>{activeNote=null;reset()}
$('locate').onclick=()=>{
 if(!idx||edit)return edit&&say('编辑只更改文字，原来的位置会保留')
 freeze()
 if(anchor===null)anchor=frame
 seek(anchor);activeNote=null
 if(point)point=null
 else pick=!pick
 drawAnchor()
}
$('screen').onclick=e=>{
 if(!idx)return
 if(!pick&&!e.altKey)return toggle()
 if(audioRange)return say('请先保存或取消音频批注')
 freeze()
 if(anchor!==null&&frame!==anchor){seek(anchor);return say('已回到锁定帧，请重新点选')}
 const [x,y,w,h]=rect(),r=v.getBoundingClientRect(),a=(e.clientX-r.left-x)/w,b=(e.clientY-r.top-y)/h
 if(a<0||a>1||b<0||b>1)return say('请点选画面内部')
 if(edit)return
 activeNote=null;point=[a,b];anchor=frame;pick=false;drawAnchor();focusNote()
}
let refreshQueue=Promise.resolve()
function sync(signal){
 refreshQueue=refreshQueue.catch(()=>{}).then(async()=>{
  const d=await api('/state',{signal})
  const changed=JSON.stringify(d)!==JSON.stringify(data)
  if(!changed)return
  const visual=JSON.stringify(d.notes)!==JSON.stringify(data.notes)||JSON.stringify(d.clips)!==JSON.stringify(data.clips)||
     JSON.stringify(d.removedClips)!==JSON.stringify(data.removedClips)||
     active(currentJob())!==active(d.jobs?.[clip?.id])
  data=d
  renderFolders()
  observeJobs()
  if(clip&&visual){
   const scroll=$('list').scrollTop
   const updated=findClip(clip.id)
   if(updated?.purged&&!clip.purged&&!changing&&!hasDraft()&&!submitting&&!modal.open&&!loading){
    await openFolder(folder,true)
    say('另一窗口已清理此版本的本机副本')
    return
   }
   clip=updated||clip
   makeCards();render()
   if(tab==='notes')$('list').scrollTop=scroll
  }else if(clip)renderDispatch()
  else if(started){
   if(folder&&!changing&&!uploading&&!modal.open&&group(folder).length)await openFolder(folder)
  }
 })
 return refreshQueue
}
async function update(n,action){
 try{await post({action,id:n.id,updated:n.updated});if(edit?.id===n.id||(activeNote?.id===n.id&&audioRange&&!box.value.trim()))reset();if(activeNote?.id===n.id)activeNote=null;drawPin();await sync()}
 catch(e){say(e.message)}
}
$('send').onclick=async()=>{
 if(!clip||dispatching||changing||loading)return
 if(loadingAudio)return say('音轨读取中，请稍候')
 if(!box.value.trim()){focusNote();return}
 if(submitting)return
 submitting=true;box.disabled=true;$('send').disabled=true
 try{
  const d=await post(edit?{action:'edit',id:edit.id,updated:edit.updated,text:box.value}:{action:'new',clip:clip.id,frame:anchor??frame,text:box.value,point,track:audioRange?'audio':'video',endFrame:audioRange?.[1]})
  reset();openOnly=false;tab='notes';await sync();render()
  const n=data.notes.find(n=>n.id===d.id)
  if(n){jump(n);if(n.track==='audio')reset()}
  say('已保存到本机 · '+(n?.timecode||''),1850)
 }catch(e){say(e.message)}
 finally{box.disabled=false;submitting=false;$('send').disabled=false}
}
$('dictate').onclick=()=>{focusNote();say(data.nativeMac?'使用 Mac 听写快捷键开始口述，详见系统设置中的键盘与听写。':'按 Win + H 启动 Windows 语音输入，可能需要联网。',5500)}
function popup(title,html){
 progressScreen='';freeze();$('inside').innerHTML=html;$('heading').textContent=title;modal.showModal()
}
$('close').onclick=()=>modal.close()
let folder='',changing=false,uploading=false,started=false
function hasDraft(){return !!(box.value.trim()||edit||point||pick)}
function canSwitch(){
 if(loading||changing||uploading||submitting||dispatching)return false
 if(hasDraft()){closeDrawer();showNotes(true);wide(false);say('请先保存或取消当前批注，草稿仍在原处');return false}
 return true
}
window.addEventListener('beforeunload',e=>{
 if(hasDraft()||submitting||uploading){e.preventDefault();e.returnValue=true}
})
function folderRows(target){
 target.replaceChildren()
 for(const name of projects()){
  const b=document.createElement('button')
  b.className='folderRow'+(name===folder?' on':'')
  b.innerHTML=ico('folder')+'<span>'+esc(name)+'</span><small>'+group(name).length+' 版</small>'
  b.onclick=()=>{modal.close();chooseFolder(name)}
  target.append(b)
 }
 if(!target.children.length)target.innerHTML='<p>还没有项目夹</p>'
}
function folderScreen(empty){
 document.querySelector('.stage').hidden=empty
 document.querySelector('.shelf').hidden=empty
 $('emptyFolder').hidden=!empty
 $('ver').hidden=$('notesToggle').hidden=empty
 $('project').textContent=folderLabel(folder)||'选择项目夹'
 renderFolders()
 $('projects').title=folder?folder+' · 切换项目夹':'切换项目夹'
}
function emptyFolder(name){
 buffering=false;v.pause()
 cancelRecovery()
 v.onerror=v.onloadedmetadata=v.onloadeddata=v.oncanplay=null
 clearTimeout(resumeTimer);clearStill();resetMotion();resetSound()
 if(idx)reset()
 v.removeAttribute('src');v.load()
 clip=idx=activeNote=null;frame=0;shot=-1;tab='notes';openOnly=firstPlay=false
 folder=name
 wide(false)
 for(const id of ['cards','list','ticks','strip','marks','waveNotes','version','title','total','shot','meta','frame','end','at','jobText','viewNew','reviewTitle'])$(id)?.replaceChildren()
 for(const id of ['count','versions'])$(id).textContent='0'
 for(const id of ['decision','jobOutput','notice'])if($(id))$(id).hidden=true
 if($('export'))$('export').disabled=true
 $('submitReview').disabled=true
 folderScreen(true)
 $('emptyTitle').textContent=name||'选择或新建项目夹'
 $('emptyHelp').textContent=name?'还没有视频。添加第一版后，画面和批注会显示在这里。':'每集一个项目夹，分别保存剪辑版本和批注。'
 $('firstVideo').innerHTML=ico('plus')+(name?'添加第一版视频':'新建项目夹')
 $('firstVideo').onclick=()=>$(name?'import':'newFolder').click()
 const url=new URL(location.href)
 url.searchParams.delete('frame');url.searchParams.delete('player')
 const item=allFolders().find(f=>f.name===name)
 url.hash=item?'folder-'+item.id:''
 history.replaceState(null,'',url)
}
async function openFolder(name,force=false){
 if(!force&&name===folder&&clip)return
 emptyFolder(name)
 const versions=group(name)
 const last=localStorage.getItem('folderClip:'+name)
 const next=versions.find(c=>c.id===last)||versions[0]
 if(next){
  $('emptyHelp').textContent='正在打开 '+next.version+'…'
  await switchClip(next.id)
  if(!clip){
   $('emptyHelp').textContent='无法读取该版本，请检查索引或选择其他项目夹。'
   $('firstVideo').innerHTML=ico('plus')+'添加视频'
  }
 }
}
async function chooseFolder(name,preferred){
 closeDrawer()
 if(!canSwitch())return
 changing=true
 try{
  const saved=await taskRequest('/folder',{name})
  await sync()
  changing=false
  if(!canSwitch())return
  if(preferred)await switchClip(preferred)
  else await openFolder(saved.name)
 }catch(e){say(e.message)}
 finally{changing=false}
}
function createFolder(){
 if(!canSwitch())return
 closeDrawer()
 popup('新建项目夹','<form id="createFolder"><label>项目夹名称<input id="folderName" required maxlength="120" placeholder="例如 第四集 · 初夏" autocomplete="off"></label><p>可以先建空项目夹，稍后再添加视频。同名项目夹会直接打开。</p><div class="bar"><span class="push"></span><button class="gold">创建并打开</button></div></form>')
 $('folderName').focus()
 $('createFolder').onsubmit=e=>{
  e.preventDefault()
  const name=$('folderName').value.trim()
  if(!name)return $('folderName').focus()
  modal.close();chooseFolder(name)
 }
}
$('newFolder').onclick=createFolder
$('projects').onclick=async()=>{
 if(!canSwitch())return
 try{await sync()}catch(e){return say(e.message)}
 if(!canSwitch())return
 popup('切换项目夹','<div id="folderOptions"></div><div class="bar"><button id="addFolder">'+ico('plus')+'新建项目夹</button></div>')
 folderRows($('folderOptions'))
 $('addFolder').onclick=()=>{modal.close();createFolder()}
}
$('help').onclick=()=>{
 popup('快捷键与听写',[
 ['播放或暂停','空格'],['逐帧移动','←　→'],['首帧 / 末帧','Home　End'],['跳转一秒','⇧ ←　⇧ →'],['写批注并锁定当前帧','C'],['标记画面位置',data.nativeMac?'Option + 点击画面':'Alt + 点击画面'],['保存单条批注',data.nativeMac?'⌘ Return':'Ctrl + Enter'],['放大审片 / 退出','F　Esc'],['静音','M']
 ].map(([s,k])=>'<div class="bar">'+s+'<span class="push"></span><kbd>'+k+'</kbd></div>').join('')+'<p>点进批注框，'+(data.nativeMac?'使用 Mac 听写快捷键。':'按 Win + H 开始 Windows 语音输入。')+'</p><p>帧号从 F0000 开始。点批注时间码可回到原帧。写完后点「提交批注」。选择「ChatGPT 网页侧栏」将本版待处理批注和帧图直达 Chrome 侧栏，在那里勾选图文并手动发送。从 Codex 对话打开时，先核对接收对话，再点发送反馈。批注仍为待处理。要直接改片，在「其他操作」中选择「Codex 自动修改视频」并确认。可点进度查看详情或停止。新版生成后打开新版，在顶部验收。没有明确改法的条目可补充说明后再提交。</p>')
}
$('export').onclick=()=>{
 if(!clip||!notes().length)return
 popup('导出批注','<p>'+esc(clip.project)+' · '+esc(clip.version)+'，共 '+notes().length+' 条。ZIP 内有可直接阅读的文本和 JSON，包含时间码、帧号、点位与处理说明。分享前请先检查内容。</p><label><input type="checkbox" id="includeFrames">附上对应帧图（可能包含敏感画面）</label><div class="bar"><span class="push"></span><button id="download" class="gold">下载 ZIP</button></div>')
 $('download').onclick=()=>{
  const a=document.createElement('a')
  a.href='/export/'+clip.id+'.zip'+($('includeFrames').checked?'?frames=1':'')
  a.download='FrameBoard-'+clip.version+'-notes.zip'
  a.click();modal.close()
 }
}
$('import').onclick=()=>{
 if(!canSwitch())return
 popup('添加视频','<label for="file">视频文件</label><div class="fileChoice"><input id="file" type="file" accept="video/*,.mkv,.mov,.m4v"><button id="clearFile" class="plain" title="清除已选视频" aria-label="清除已选视频" hidden>'+ico('close')+'</button></div><label>所属项目夹<select id="dest"><option value="">新建项目夹</option>'+projects().map(p=>'<option value="'+esc(p)+'">'+esc(p)+'</option>').join('')+'</select></label><input id="name" maxlength="120" placeholder="项目名称，默认使用文件名"><p id="message">将视频复制到本机「待审视频」文件夹。添加到已有项目会生成新版本，保留旧版批注。</p><div class="bar"><span class="push"></span><button class="gold" id="upload">开始添加</button></div>')
 const file=$('file'),hint=$('message').textContent
 file.onchange=()=>{
  $('clearFile').hidden=!file.files.length
  $('message').textContent=hint
 }
 $('clearFile').onclick=()=>{file.value='';file.onchange();file.focus()}
 function lockUpload(lock){
  for(const id of ['file','clearFile','upload','close','dest','name'])$(id).disabled=lock
  modal.oncancel=lock?e=>e.preventDefault():null
 }
 $('dest').onchange=()=>$('name').hidden=!!$('dest').value
 if(folder&&!projects().includes(folder))$('dest').add(new Option(folder+'（添加后恢复）',folder))
 $('dest').value=folder
 $('dest').onchange()
 $('upload').onclick=async()=>{
  const f=$('file').files[0]
  if(!f){$('message').textContent='请先选择视频';return}
  uploading=true;lockUpload(true)
  $('message').textContent='正在保存视频并逐帧建立索引，请稍候…'
  try{
   const d=await api('/upload',{method:'POST',body:f,headers:{'X-Frame-Board':'1','X-Filename':encodeURIComponent(f.name),'X-Project':encodeURIComponent($('dest').value||$('name').value.trim())}})
   await sync()
   const added=data.clips.find(c=>c.id===d.id)
   modal.close();uploading=false
   if(added)await chooseFolder(added.project,d.id)
  }catch(e){$('message').textContent=e.message}
  finally{uploading=false;lockUpload(false)}
 }
}
document.addEventListener('keydown',e=>{
 if(modal.open||document.querySelector('dialog[open]')||e.isComposing||!idx||!$('folderMenu').hidden)return
 if(e.target===box){
  if(e.key==='Enter'&&(e.metaKey||e.ctrlKey)){e.preventDefault();$('send').click()}
  if(e.key==='Escape'){if(!leaveAudio())box.blur();e.preventDefault()}
  return
 }
 if(e.metaKey||e.ctrlKey||e.altKey)return
 const key=e.key.toLowerCase()
 if(key===' '){e.preventDefault();if(listening)stopAtSound();else toggle()}
 if(key==='arrowleft'||key==='arrowright'){
  e.preventDefault();const dir=key==='arrowleft'?-1:1
  seek(e.shiftKey?atUs(idx.times[frame]+dir*1e6+1):frame+dir)
 }
 if(key==='home'||key==='end'){e.preventDefault();seek(key==='home'?0:clip.count-1)}
 if(key==='c'){e.preventDefault();focusNote()}
 if(key==='m')$('mute').click()
 if(key==='f')$('full').click()
 if(key==='escape'){if(leaveAudio())return;stopListening();wide(false);pick=false;drawAnchor()}
})
window.addEventListener('hashchange',async e=>{
 const hash=location.hash.slice(1)
 const direct=findClip(hash)
 const name=hash?allFolders().find(f=>'folder-'+f.id===hash)?.name:data.home
 if(!canSwitch()||modal.open||(!direct&&!name)){
  history.replaceState(null,'',e.oldURL)
  return
 }
 if(direct)await switchClip(direct.id)
 else await openFolder(name)
})
async function start(){
 await sync()
 if(data.nativeMac){
  $('dictate').title='使用 Mac 听写'
  $('send').title='保存批注  ⌘ Return'
 }
 notificationSetting('status')
 const hash=location.hash.slice(1)
 const direct=findClip(hash)
 const name=hash?allFolders().find(f=>'folder-'+f.id===hash)?.name:data.home
 if(direct)await switchClip(direct.id)
 else{
  await openFolder(name||(!hash&&!data.trash?.length&&projects().length===1?projects()[0]:''))
  if(hash&&!name)say('没有找到链接中的项目夹或版本，请从列表选择')
 }
 started=true
 subscribe()
}
initWorkspace()
start().catch(e=>say(e.message))
