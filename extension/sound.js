'use strict'
// Keep the local file and waveform in memory only. Frame ranges include both
// endpoints, while the playback stop time is the start of the next frame.
const sound = (() => {
  const wave = $('wave'), hint = $('waveHint'), listen = new Audio()
  const rate = () => Number($('fps').value)
  const last = () => Math.max(0,Math.ceil(video.duration*rate()-1e-5)-1)
  const frame = t => Math.max(0,Math.min(last(),Math.floor(t*rate()+.001)))
  const start = () => first/rate()
  const end = () => Math.min(video.duration,(final+1)/rate())
  const active = () => !$('soundTrack').hidden
  const valid = () => source && Number.isFinite(video.duration) && video.duration>0
  let file, peaks, loading, first=0, final=0, estimated=false, drag=null
  let revision=0, session=0, mode='', scanner, loop=false, draft, oldRate
  const cuts = new Set()
  let pendingDecode = Promise.resolve()
  const help = '点击定位 · 拖动选段 · Shift + 方向键调末帧'

  function reset(next) {
    hide()
    file = next
    peaks = loading = draft = null
    cuts.clear()
    listen.removeAttribute('src')
    listen.load()
    $('soundMode').disabled = true
    $('waveHint').textContent = ''
    $('seek').value = 0
    $('clock').textContent = stamp(0)
    loop = false
    $('loop').setAttribute('aria-pressed','false')
  }
  function ready() {
    $('soundMode').disabled = !valid()
    oldRate = rate()
  }
  function cancelScan() {
    if (!scanner) return
    scanner.abort()
    scanner = null
    $('shot').textContent = '本镜头'
  }
  function stop() {
    session++
    mode = ''
    listen.pause()
    $('solo').textContent = '单听'
    $('audition').textContent = '试听'
    draw()
  }
  function hide() {
    revision++
    drag = null
    cancelScan()
    stop()
    $('soundTrack').hidden = true
    $('pictureMode').setAttribute('aria-pressed','true')
    $('soundMode').setAttribute('aria-pressed','false')
    note.placeholder = '点这里暂停并写批注…'
    $('save').textContent = '添加批注'
  }
  function picture() {
    if (!active()) return
    draft = note.value.trim() ? {first,final,estimated,rate:rate()} : null
    hide()
    $('lock').textContent = anchor && note.value.trim() ? '已锁定 '+stamp(anchor.t) : '点击画面播放或暂停'
    if (!note.value.trim()) anchor = null
    else if (!anchor) anchor = capture()
    tell('')
  }
  function show() {
    if (!valid()) return
    $('soundTrack').hidden = false
    $('pictureMode').setAttribute('aria-pressed','false')
    $('soundMode').setAttribute('aria-pressed','true')
    note.placeholder = '写下这里的声音问题…'
    $('save').textContent = '添加音频批注'
    if (!loading && !peaks) {
      hint.textContent = '正在本机读取波形…'
      const target = file
      pendingDecode = pendingDecode.then(()=>{ if (file===target && active()) return loadWave() })
    }
  }
  function select(a,b=a,guess=false,seekVideo=true) {
    revision++
    cancelScan()
    video.pause()
    stop()
    first = Math.max(0,Math.min(last(),Math.min(a,b)))
    final = Math.max(first,Math.min(last(),Math.max(a,b)))
    estimated = guess
    if (seekVideo) video.currentTime = start()
    $('rangeLabel').textContent = stamp(start())+(first===final?'':' – '+stamp(end()))
    $('lock').textContent = (guess?'估计镜头':'音频')+' · F'+first+(first===final?'':' – F'+final)
    draw()
  }
  function activate() {
    if (!valid()) return
    if (active()) { lock(); note.focus(); return }
    const t = note.value.trim() && anchor ? anchor.t : (presented ?? video.currentTime)
    show()
    if (draft && note.value.trim() && draft.rate===rate()) select(draft.first,draft.final,draft.estimated)
    else select(frame(t))
    draft = null
    tell('')
  }
  function jump(n) {
    draft = null
    if (n.track==='audio') {
      if (n.rate && n.rate!==rate()) cuts.clear()
      if (n.rate) $('fps').value = oldRate = n.rate
      show()
      select(n.frame,n.endFrame,n.estimatedRange)
    } else { hide(); video.currentTime = n.t }
  }
  function seek(t) {
    if (active()) select(frame(t))
    else video.currentTime = t
  }
  function step(dir,extend=false) {
    const value = Math.min(last(),Math.max(extend?first:0,(extend?final:first)+dir))
    select(extend?first:value,value)
  }
  function playing() { cancelScan(); stop() }
  function follow() {
    if (active()) select(frame(video.currentTime))
  }
  function lock() {
    cancelScan()
    if (mode==='solo') select(frame(listen.currentTime))
    else if (!video.paused) follow()
    else stop()
  }
  async function snapshot() {
    lock()
    const token = revision
    if (!peaks && !video.webkitAudioDecodedByteCount) {
      await pendingDecode
      if (revision!==token) return null
    }
    if (Math.abs(video.currentTime-start())>.0001) video.currentTime = start()
    for (let i=0;i<120 && (video.seeking || video.readyState<2);i++) {
      await new Promise(r=>setTimeout(r,25))
      if (revision!==token) return null
    }
    if (revision!==token || !video.paused || mode || Math.abs(video.currentTime-start())>.001)
      return tell('位置已变化，请再次确认音频范围。')
    const still = capture()
    if (!still) return tell('起始帧还未就绪，请稍后再试。')
    return {...still,t:start(),end:end(),frame:first,endFrame:final,
      track:'audio',rate:rate(),estimatedRange:estimated}
  }
  function saved() {
    draft = null
    if (active()) select(first,final,estimated,false)
  }

  async function loadWave() {
    if (peaks || loading || !file) return
    // decodeAudioData requires the entire container. Keep large clips on
    // streaming playback, with a usable time ruler instead of a fake waveform.
    if (file.size>512*1024*1024 || video.duration>1200) {
      hint.textContent = '大片使用时间尺，仍可拖动选段试听'
      return
    }
    const input = file
    loading = input
    hint.textContent = '正在本机读取波形…'
    try {
      const bytes = await input.arrayBuffer()
      if (input!==file || !active()) return
      const pcm = await new OfflineAudioContext(1,1,8000).decodeAudioData(bytes)
      if (input!==file) return
      const values = new Float32Array(Math.max(1,Math.min(16000,Math.ceil(video.duration*100))))
      let max = .001
      for (let c=0;c<pcm.numberOfChannels;c++) {
        const samples = pcm.getChannelData(c), scale = values.length/(video.duration*pcm.sampleRate)
        for (let i=0;i<samples.length;i++) {
          const j = Math.floor(i*scale), value = Math.abs(samples[i])
          if (value>values[j]) values[j] = value
          if (value>max) max = value
        }
      }
      peaks = values.map(v=>v/max)
      hint.textContent = help
      draw()
    } catch {
      if (input!==file) return
      const stream = video.readyState>=2 && !video.webkitAudioDecodedByteCount && video.captureStream?.()
      const silent = stream && !stream.getAudioTracks().length
      if (stream) stream.getTracks().forEach(track=>track.stop())
      if (silent) {
        picture()
        $('soundMode').disabled = true
        tell('未检测到可播放的音轨，仍可写画面批注。')
      } else hint.textContent = '无法读取波形，可在时间尺拖动选段'
    } finally { if (input===file) loading = null }
  }
  function draw() {
    if (!active() || !valid()) return
    const w = wave.clientWidth, h = wave.clientHeight, d = devicePixelRatio
    if (!w) return
    if (wave.width!==Math.round(w*d) || wave.height!==Math.round(h*d)) {
      wave.width = Math.round(w*d)
      wave.height = Math.round(h*d)
    }
    const ctx = wave.getContext('2d')
    ctx.setTransform(d,0,0,d,0,0)
    ctx.clearRect(0,0,w,h)
    const x = t=>Math.min(w-1,t*w/video.duration)
    ctx.fillStyle = '#5bdac54d'
    ctx.fillRect(x(start()),0,Math.max(2,x(end())-x(start())),h)
    ctx.fillStyle = '#5baba0'
    if (peaks) {
      const m = peaks.length/w
      for (let i=0;i<w;i+=2) {
        let sum = 0, count = 0
        for (let j=Math.floor(i*m);j<Math.min(peaks.length,(i+2)*m);j++) {
          sum += peaks[j]
          count++
        }
        ctx.fillStyle = i>=x(start()) && i<=x(end()) ? '#adfff2' : '#5baba0'
        const r = Math.max(.6,sum/Math.max(1,count)*(h/2-3))
        ctx.fillRect(i,h/2-r,1.4,r*2)
      }
    } else for (let i=0;i<w;i+=6) ctx.fillRect(i,20,1,i%30?10:18)
    ctx.fillStyle = '#ffffff80'
    for (const c of cuts) ctx.fillRect(x(c/rate()),0,1,h)
    ctx.fillStyle = '#cfffee'
    ctx.fillRect(x(start()),0,1.5,h)
    if (final>first) ctx.fillRect(x(end()),0,1.5,h)
    ctx.fillStyle = '#ffc366'
    ctx.fillRect(x(mode?listen.currentTime:video.currentTime),0,2,h)
  }
  function pointer(e) {
    const rect = wave.getBoundingClientRect(), u = (e.clientX-rect.left)/rect.width
    const t = Math.max(0,Math.min(1,u))*video.duration
    let closest = 4, value = frame(t)
    if (!e.altKey) for (const cut of cuts) {
      const delta = Math.abs(cut/rate()-t)*rect.width/video.duration
      if (delta<closest) { value = cut; closest = delta }
    }
    return value
  }
  wave.onpointerdown = e => {
    if (e.button || !e.isPrimary) return
    wave.setPointerCapture(e.pointerId)
    wave.focus()
    drag = pointer(e)
    select(drag)
  }
  wave.onpointermove = e => {
    if (drag!==null && e.isPrimary) select(drag,pointer(e),false,false)
  }
  wave.onpointerup = e => {
    if (drag!==null && e.isPrimary) select(drag,pointer(e))
    drag = null
  }
  wave.onlostpointercapture = () => { drag = null }
  wave.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return
    e.preventDefault()
    step(e.key==='ArrowLeft'?-1:1,e.shiftKey)
  }
  new ResizeObserver(draw).observe(wave)

  async function play(which) {
    if (mode===which) return lock()
    video.pause()
    cancelScan()
    stop()
    const token = session
    if (listen.src!==source) listen.src = source
    mode = which
    const solo = which==='solo', pad = !solo && first===final ? 1 : 0
    const a = Math.max(0,start()-pad), b = solo ? video.duration : Math.min(video.duration,end()+pad)
    $(which).textContent = solo ? '停在此处' : '停止'
    function tick() {
      if (token!==session) return
      if (listen.ended || (!listen.seeking && listen.currentTime>=b)) {
        if (!loop || solo) return lock()
        listen.currentTime = a
        listen.play().catch(fail)
      }
      draw()
      requestAnimationFrame(tick)
    }
    function fail() {
      if (token===session) { stop(); tell('无法试听，请检查原视频音轨。') }
    }
    try {
      listen.currentTime = a
      await listen.play()
      tick()
    } catch { fail() }
  }

  // Estimate the two nearest cuts on demand, independently of the visible
  // player. Bounds keep long uncut takes from triggering a full-file scan.
  async function shot() {
    if (scanner) return cancelScan()
    lock()
    const probe = document.createElement('video')
    probe.muted = true
    probe.src = source
    const task = new AbortController()
    scanner = task
    $('shot').textContent = '取消估计'
    const canvas = document.createElement('canvas')
    canvas.width = 48
    canvas.height = 27
    const ctx = canvas.getContext('2d',{willReadFrequently:true})
    function wait(event) {
      return new Promise((resolve,reject)=>{
        const timer = setTimeout(fail,3000)
        function clean() {
          clearTimeout(timer)
          probe.removeEventListener(event,done)
          probe.removeEventListener('error',fail)
          task.signal.removeEventListener('abort',fail)
        }
        function done() { clean(); resolve() }
        function fail() { clean(); reject(Error()) }
        probe.addEventListener(event,done)
        probe.addEventListener('error',fail)
        task.signal.addEventListener('abort',fail)
      })
    }
    async function sample(i) {
      const ready = wait('seeked')
      probe.currentTime = Math.min((i+.2)/rate(),video.duration-.001)
      await ready
      ctx.drawImage(probe,0,0,48,27)
      return ctx.getImageData(0,0,48,27).data
    }
    function difference(a,b) {
      let sum = 0
      for (let j=0;j<a.length;j++) sum+=Math.abs(a[j]-b[j])
      return sum/(a.length*.75)
    }
    // Coarse samples skip quiet stretches. Verify possible cuts one frame
    // at a time before offering a boundary.
    async function edge(dir,previous) {
      const stride = Math.max(2,Math.round(rate()/6))
      const stopAt = dir<0 ? 0 : last()
      let pos = first
      while (pos!==stopAt && Math.abs(pos-first)<rate()*8) {
        const i = pos+dir*Math.min(Math.abs(stopAt-pos),stride)
        const pixels = await sample(i)
        if (difference(pixels,previous)>22) {
          for (let j=pos+dir;j!==i+dir;j+=dir) {
            const next = j===i ? pixels : await sample(j)
            if (difference(next,previous)>27) return dir<0 ? j+1 : j
            previous = next
          }
        }
        previous = pixels
        pos = i
      }
      return pos===stopAt ? (dir<0 ? 0 : last()+1) : null
    }
    try {
      await wait('loadeddata')
      const center = await sample(first)
      const a = await edge(-1,center), b = await edge(1,center)
      if (task.signal.aborted) return
      if (a===null || b===null) return tell('附近未找到完整镜头，请拖动波形选段。')
      if (a>0) cuts.add(a)
      if (b<=last()) cuts.add(b)
      select(a,b-1,true)
      tell('切点为估计，请核对。按住 Alt 可暂停吸附。')
    } catch { if (!task.signal.aborted) tell('未能估计镜头，请拖动波形选段。') }
    finally {
      probe.removeAttribute('src')
      probe.load()
      if (scanner===task) cancelScan()
    }
  }
  $('shot').onclick = shot
  $('solo').onclick = () => play('solo')
  $('audition').onclick = () => play('audition')
  $('loop').onclick = () => {
    loop = !loop
    $('loop').setAttribute('aria-pressed',String(loop))
  }
  $('fps').onchange = () => {
    cuts.clear()
    if (active()) select(frame(first/oldRate),first===final?frame(first/oldRate):Math.ceil((final+1)*rate()/oldRate)-1)
    oldRate = rate()
  }
  $('pictureMode').onclick = $('returnPicture').onclick = picture
  $('soundMode').onclick = activate
  document.addEventListener('keydown',e=>{
    if (active() && e.key==='Escape' && !e.isComposing) { e.preventDefault(); picture() }
  })
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) { video.pause(); stop(); cancelScan() }
  })
  return {reset,ready,jump,playing,stop,draw,seek,step,follow,lock,snapshot,saved,get active(){return active()}}
})()
