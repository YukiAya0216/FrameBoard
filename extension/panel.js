'use strict'
const $ = id => document.getElementById(id)
const video = $('movie'), note = $('note')
const tell = message => { $('status').textContent = message }
const element = (tag,text) => {
  const n = document.createElement(tag)
  if (text !== undefined) n.textContent = text
  return n
}
let db, project, source, anchor, presented, busy = false
const checked = new Set()
const chosen = () => project?.notes.filter(n => checked.has(n.id)) || []
const stamp = t => {
  const ms = Math.round(t * 1000)
  return String(Math.floor(ms/60000)).padStart(2,'0') + ':' +
    String(Math.floor(ms/1000)%60).padStart(2,'0') + '.' + String(ms%1000).padStart(3,'0')
}

// Only notes and stills are retained. A local video is played via a temporary blob URL.
function store(action,key,value) {
  return new Promise((resolve,reject) => {
    const tx = db.transaction(['projects','names'], action === 'get' || action === 'list' ? 'readonly' : 'readwrite')
    const records = tx.objectStore('projects'), names = tx.objectStore('names')
    let request
    if (action === 'put') {
      records.put(value,key)
      names.put({key,folder:value.folder||'',name:value.title,updated:Date.now()},key)
    } else if (action === 'reopen') {
      names.put({key,folder:value.folder||'',name:value.title,updated:Date.now()},key)
    } else if (action === 'archive') {
      // An unannotated file in the default folder might not have a record yet.
      const lookup=records.getKey(key)
      lookup.onsuccess=()=>{ if (lookup.result===undefined) records.add(value,key) }
      names.put({key,folder:value.folder||'',name:value.title,updated:Date.now(),removedAt:crypto.randomUUID()},key)
    } else if (action === 'restore' || action === 'dismiss') {
      // Update the history index only. Reopening the original can always recover its notes.
      for (const item of value) {
        const lookup=names.get(item.key)
        lookup.onsuccess=()=>{
          const row=lookup.result
          if (!row?.removedAt || row.removedAt!==item.removedAt) return
          if (action==='dismiss') names.delete(item.key)
          else {
            delete row.removedAt
            names.put(row,item.key)
          }
        }
      }
    } else if (action === 'delete') {
      names.delete(key)
      records.delete(key)
    } else request = action === 'list' ? names.getAll() : records.get(key)
    tx.oncomplete = () => resolve(request?.result)
    tx.onabort = () => reject(tx.error)
  })
}
let folder='', opening=false
const discarded=()=>JSON.parse(localStorage.panelTrash||'[]')
function folderNames(rows) {
  return [...new Set(['', ...JSON.parse(localStorage.panelFolders || '[]'), ...rows.map(r=>r.folder||'')])].filter(n=>!discarded().includes(n))
}
function remember(name) {
  folder=name
  localStorage.panelFolder=name
  if (name) {
    if (discarded().includes(name)) localStorage.panelTrash=JSON.stringify(discarded().filter(n=>n!==name))
    const saved=JSON.parse(localStorage.panelFolders || '[]')
    if (!saved.includes(name)) localStorage.panelFolders=JSON.stringify([...saved,name])
  }
  $('folders').value=name
}
async function library() {
  const rows = (await store('list')).sort((a,b) => b.updated-a.updated)
  $('folders').replaceChildren(...folderNames(rows).map(n=>new Option(n||'默认项目夹',n)))
  $('folders').value=folder
  const visible = rows.filter(r=>!r.removedAt && (r.folder||'')===folder)
  $('history').replaceChildren(new Option('选择记录',''),...visible.map(r => new Option(r.name,r.key)))
  $('history').value = project?.key || ''
  $('library').hidden = !visible.length
  return visible
}
async function enterFolder(name,key) {
  $('folders').value=folder
  if (!db || !canLeave()) return
  opening=true
  try {
    remember(name)
    switchProject(null)
    const rows=await library()
    if (rows.length) {
      const target=rows.find(r=>r.key===key)||rows[0]
      const record=await store('get',target.key)
      if (!note.value.trim() && record && (record.folder||'')===name) switchProject(record)
    }
  } catch { tell('项目夹读取失败，请重新打开侧栏。') }
  finally { opening=false }
}
$('folders').onchange=e=>enterFolder(e.target.value)
$('newFolder').onclick=()=>{
  if (!canLeave()) return
  $('folderForm').hidden=false
  $('folderName').focus()
}
$('cancelFolder').onclick=()=>{ $('folderForm').hidden=true; $('folderName').value='' }
$('folderForm').onsubmit=e=>{
  e.preventDefault()
  const name=$('folderName').value.trim()
  if (!name || !canLeave()) return
  $('cancelFolder').click()
  enterFolder(name)
}
async function commit(next) {
  project = next
  render()
  if (db) {
    try { await store('put',next.key,next); await library() }
    catch { tell('浏览器保存失败，批注仅在本次侧栏中可用。') }
  } else tell('本机存储不可用，关闭侧栏前请保存图文。')
}
function clearDraft() {
  note.value = ''
  anchor = null
  $('lock').textContent = '点击画面播放或暂停'
}
function canLeave() {
  if (opening || busy || $('save').disabled) return false
  if (!note.value.trim()) return true
  tell('请先添加或清空当前批注，草稿已保留。')
  return false
}
function switchProject(next,file) {
  if (next) remember(next.folder||'')
  $('still').removeAttribute('src')
  $('hint').textContent=''
  $('title').textContent=''
  $('count').textContent='批注 · 0'
  $('retryMovie').hidden=true
  clearTimeout(playDeadline)
  retryAt=null
  sound.reset(file)
  video.pause()
  video.removeAttribute('src')
  video.load()
  if (source) URL.revokeObjectURL(source)
  source = file ? URL.createObjectURL(file) : null
  presented = null
  if (source) { video.src = source; watchStart() }
  clearDraft()
  checked.clear()
  project = next
  $('player').hidden = !file
  $('preview').hidden = !!file || !next?.notes.length
  if (!$('preview').hidden) show(next.notes[0])
  $('history').value = next?.key || ''
  $('fps').value = next?.fps || 24
  $('backup').open = false
  tell('')
  render()
}
function noteLabel(n) {
  if (n.track!=='audio') return stamp(n.t)+(n.frame===undefined?'':' · F'+n.frame)
  return n.frame===n.endFrame ? '音频点 '+stamp(n.t) : '音频 '+stamp(n.t)+' – '+stamp(n.end)
}
function show(n) {
  if (source) {
    if (!canLeave()) return
    video.pause()
    clearDraft()
    sound.jump(n)
    $('player').scrollIntoView({block:'nearest'})
  } else {
    $('still').src = n.image
    $('hint').textContent = noteLabel(n) + (project.desktop ? ' · 桌面版帧图' : ' · 重新选择原视频即可继续播放')
  }
}
function updateSelection() {
  const rows = chosen()
  $('all').textContent = rows.length && rows.length === project.notes.length ? '取消全选' : '全选'
  $('insert').textContent = rows.length ? '放入当前对话 · ' + rows.length + ' 条' : '放入当前对话'
  $('insert').disabled = busy || !rows.length
  $('backup').hidden = !rows.length
  if ($('backup').open || !rows.length) manual()
}
function render() {
  $('welcomeTitle').textContent=folder||'把这一帧带进对话'
  $('welcome').hidden = !!project
  $('project').hidden = !project
  $('list').replaceChildren()
  if (project) {
    $('removeVideo').hidden=!!project.desktop
    $('title').textContent = project.title
    $('count').textContent = '批注 · ' + project.notes.length
    $('all').disabled = !project.notes.length
    if (!project.notes.length) $('list').append(element('p','停在需要修改的画面，写下第一条批注。'))
    project.notes.forEach(n => {
      const row = element('article'), check = element('input'), jump = element('button')
      check.type = 'checkbox'
      check.checked = checked.has(n.id)
      check.ariaLabel = '选择 ' + stamp(n.t)
      check.onchange = () => { check.checked ? checked.add(n.id) : checked.delete(n.id); updateSelection() }
      const thumb = element('img')
      thumb.src = n.image
      thumb.alt = stamp(n.t)
      jump.append(thumb)
      const body = element('button')
      row.classList.toggle('audio',n.track==='audio')
      body.append(element('time',noteLabel(n)),element('span',n.text))
      jump.onclick = body.onclick = () => show(n)
      const del = element('button','×')
      del.ariaLabel = '删除此条批注'
      del.className = 'lite'
      del.onclick = async () => {
        if (!confirm('从侧栏记录删除这条批注？')) return
        checked.delete(n.id)
        await commit({...project,notes:project.notes.filter(x => x !== n)})
        if (!source) {
          $('preview').hidden = !project.notes.length
          if (project.notes.length) show(project.notes[0])
        }
      }
      row.append(check,jump,body,del)
      $('list').append(row)
    })
  }
  updateSelection()
}
function parseReview(raw) {
  if (raw.format !== 'frameboard/1' || !Array.isArray(raw.notes) || !raw.notes.length ||
      typeof raw.title !== 'string' || raw.title.length>1024) throw Error('请选择帧记导出的审片单。')
  const notes = raw.notes.map(n => {
    const image = raw.frames?.[n.frame]
    if (!Number.isSafeInteger(n.frame) || n.frame < 0 || !Number.isSafeInteger(n.us) || n.us < 0 ||
        typeof n.text !== 'string' || !n.text.trim() || Array.from(n.text).length>(n.track==='audio'?6200:6000) ||
        typeof image !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(image))
      throw Error('审片单缺少有效的帧图或批注，请重新导出。')
    const row = {id:crypto.randomUUID(),t:n.us/1e6,frame:n.frame,text:n.text,image}
    if (n.track==='audio') {
      if (!Number.isSafeInteger(n.endFrame) || n.endFrame<n.frame ||
          !Number.isSafeInteger(n.endUs) || n.endUs<=n.us ||
          typeof n.comment!=='string' || !n.comment.trim() || Array.from(n.comment).length>6000)
        throw Error('音频批注的时间范围或文字无效。')
      Object.assign(row,{track:'audio',endFrame:n.endFrame,end:n.endUs/1e6,text:n.comment})
      if (Number.isSafeInteger(n.endShot) && Number.isSafeInteger(n.endShotFrame)) {
        row.endShot=n.endShot
        row.endShotFrame=n.endShotFrame
      }
    }
    if (Number.isSafeInteger(n.shot) && Number.isSafeInteger(n.shotFrame)) {
      row.shot = n.shot
      row.shotFrame = n.shotFrame
      row.estimated = n.estimated === true
    }
    if (Array.isArray(n.point) && n.point.length===2 && n.point.every(v => Number.isFinite(v) && v>=0 && v<=1))
      row.point = n.point
    return row
  })
  const name=typeof raw.project==='string' && raw.project.length<=1024 ? raw.project.trim() : ''
  return {key:crypto.randomUUID(),title:raw.title,folder:name||folder,desktop:true,notes}
}
function videoKey(name,file,signature) {
  const identity=[file.name,file.size,file.lastModified,...signature]
  return JSON.stringify(name?[name,identity]:identity)
}
async function openFile(file) {
  if (!file || !canLeave()) return
  opening=true
  try {
    if (/\.json$/i.test(file.name)) {
      if (file.size>128*1024*1024) throw Error('审片单超过 128 MB，请分批导出。')
      const parsed = parseReview(JSON.parse(await file.text()))
      if (note.value.trim()) return tell('请先保存草稿，再打开审片单。')
      switchProject(parsed)
      await commit(parsed)
      tell('已读取审片单，勾选要带入对话的批注。')
      return
    }
    if (!file.type.startsWith('video/') && !/\.(mp4|webm|mov|m4v|mkv)$/i.test(file.name))
      throw Error('请选择本机视频或帧记审片单。')
    const sample = new Blob([file.slice(0,65536),file.slice(-65536)])
    const signature = new Uint8Array(await crypto.subtle.digest('SHA-256',await sample.arrayBuffer()))
    // The original file key still resolves pre-folder records in the default folder.
    const key = videoKey(folder,file,signature)
    const old = db && await store('get',key)
    if (note.value.trim()) return tell('请先保存草稿，再打开视频。')
    const next=old || {key,folder,title:file.name,notes:[]}
    switchProject(next,file)
    if (old) {
      await store('reopen',key,next)
      await library()
    } else if (folder) await commit(next)
  } catch (e) { tell(e instanceof SyntaxError ? '审片单格式无效。' : e.message) }
  finally { opening=false }
}
$('pick').onclick = $('start').onclick = () => $('input').click()
$('input').onchange = () => { openFile($('input').files[0]); $('input').value = '' }
document.ondragover = e => e.preventDefault()
document.ondrop = e => { e.preventDefault(); openFile(e.dataTransfer.files[0]) }
$('history').onchange = async e => {
  if (!e.target.value || !canLeave()) { e.target.value = project?.key || ''; return }
  opening=true
  try {
    const next=await store('get',e.target.value)
    if (!note.value.trim() && (next?.folder||'')===folder) switchProject(next)
    else e.target.value=project?.key||''
  } finally { opening=false }
}
$('removeVideo').onclick=async()=>{
  if (!project || project.desktop || !canLeave()) return
  if (!db) return tell('本机记录不可用，请先保存批注。')
  if (!confirm('将「'+project.title+'」移到最近删除？保留原片和批注。')) return
  opening=true
  try {
    await store('archive',project.key,project)
    switchProject(null)
    await library()
    tell('已移至「项目夹 → 最近删除」')
  } catch { tell('无法更新夹内记录，请重试。') }
  finally { opening=false }
}
$('remove').onclick = async () => {
  if (!canLeave() || !confirm('清除这部影片在侧栏的全部批注和帧图？原视频与桌面版不受影响。')) return
  if (db) await store('delete',project.key)
  switchProject(null)
  if (db) await library()
}
$('all').onclick = () => {
  const all = checked.size === project.notes.length
  checked.clear()
  if (!all) project.notes.forEach(n => checked.add(n.id))
  render()
}
for (const rate of [23.976,24,25,29.97,30,48,50,59.94,60]) $('fps').add(new Option(rate+' fps',rate))
$('fps').value = '24'
// The side panel plays a local blob, so only guard the local decoder.
let retryAt=null,playDeadline
function watchStart(){
  clearTimeout(playDeadline)
  const current=source
  playDeadline=setTimeout(()=>{
    if (!current || source!==current || video.error || video.readyState>=3 || document.hidden) return
    $('retryMovie').hidden=false
    tell('视频读取较慢，可点「重新读取视频」。批注草稿会保留。')
  },8000)
}
video.onwaiting=watchStart
video.oncanplay=()=>{
  clearTimeout(playDeadline)
  if (!video.error && !$('retryMovie').hidden) {
    $('retryMovie').hidden=true
    tell('视频已就绪。')
  }
}
video.onloadedmetadata = () => {
  $('seek').max = video.duration
  sound.ready()
  if (retryAt!==null) video.currentTime=retryAt
}
video.onloadeddata=()=>{
  if (!video.error && retryAt!==null) {
    retryAt=null
    $('retryMovie').hidden=true
    tell('已重新读取视频，批注草稿仍在原处。')
  }
}
$('retryMovie').onclick=()=>{
  if (!source || opening) return
  retryAt=retryAt ?? video.currentTime
  presented=null
  video.src=source
  video.load()
  watchStart()
}
video.ontimeupdate = () => {
  $('seek').value = video.currentTime
  $('clock').textContent = stamp(video.currentTime)
  sound.draw()
}
video.onplay = () => { sound.playing(); $('play').textContent = 'Ⅱ' }
video.onpause = () => { $('play').textContent = '▶' }
video.onerror = () => {
  if (!source || !video.error) return
  sound.stop()
  $('retryMovie').hidden=false
  tell('视频读取中断 · E'+video.error.code+'。可重新读取，若仍失败请用桌面版打开。')
}
video.onseeking = () => { presented = null }
function onFrame(_,meta) {
  presented = meta.mediaTime
  if (!video.paused) sound.draw()
  video.requestVideoFrameCallback(onFrame)
}
video.requestVideoFrameCallback(onFrame)
video.onclick = $('play').onclick = () => {
  sound.stop()
  if (video.paused) video.play().catch(()=>tell('请确认视频可以播放。'))
  else { video.pause(); sound.follow() }
}
$('seek').oninput = () => { video.pause(); sound.seek(Number($('seek').value)) }
function step(direction) {
  if (!video.readyState) return
  video.pause()
  if (sound.active) return sound.step(direction)
  const rate = Number($('fps').value)
  const t = (presented ?? video.currentTime) + (direction + .002)/rate
  video.currentTime = Math.max(0,Math.min(t,video.duration-.001))
}
$('back').onclick = () => step(-1)
$('next').onclick = () => step(1)
function capture() {
  video.pause()
  if (video.seeking || video.readyState < 2 || !video.videoWidth) return null
  const canvas = document.createElement('canvas')
  const scale = Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight))
  canvas.width = Math.max(1,Math.round(video.videoWidth*scale))
  canvas.height = Math.max(1,Math.round(video.videoHeight*scale))
  canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height)
  const t = presented ?? video.currentTime
  $('lock').textContent = '已锁定 ' + stamp(t)
  return {t,image:canvas.toDataURL('image/jpeg',.94)}
}
note.onfocus = () => {
  if (sound.active) sound.lock()
  else if (!note.value.trim()) anchor = capture()
}
note.oninput = () => {
  if (sound.active) return
  if (!note.value) { clearDraft(); sound.saved() }
  else if (!anchor) anchor = capture()
}
note.onkeydown = e => {
  if ((e.ctrlKey || e.metaKey) && e.key==='Enter' && !e.isComposing) $('save').click()
}
$('save').onclick = async () => {
  if (!note.value.trim()) return tell('请先写下批注。')
  let saved = anchor
  if (sound.active) {
    $('save').disabled = true
    try { saved = await sound.snapshot() }
    finally { $('save').disabled = false }
    if (!saved || !note.value.trim()) return
  } else if (!anchor) {
    anchor = capture()
    return tell(anchor ? '已锁定当前画面，请确认后再次添加。' : '画面还未就绪，请稍后再试。')
  }
  const n = {...saved,id:crypto.randomUUID(),text:note.value.trim()}
  checked.add(n.id)
  clearDraft()
  sound.saved()
  tell('')
  await commit({...project,fps:Number($('fps').value),notes:[...project.notes,n].sort((a,b)=>a.t-b.t)})
}

function packet() {
  const pictures = [], byImage = new Map()
  const lines = ['以下是我的审片反馈，图号与时间码对应。请先确认收到，等待我的后续要求。', '影片  ' + project.title]
  for (const n of chosen()) {
    if (!byImage.has(n.image)) {
      const id = String(pictures.length+1).padStart(2,'0')
      byImage.set(n.image,id)
      pictures.push({name:'FrameBoard-'+id+'-'+stamp(n.t).replace(/[:.]/g,'-')+'.jpg',image:n.image})
    }
    let line = '图 '+byImage.get(n.image)+' · '+stamp(n.t)
    if (n.track==='audio') {
      line += n.frame===n.endFrame ? ' · 音频点 F'+n.frame :
        ' 至 '+stamp(n.end)+' · 音频段 F'+n.frame+'–F'+n.endFrame+'（含末帧）'
      if (n.rate) line += ' · 按 '+n.rate+' fps 估算帧号'
      if (n.estimatedRange) line += ' · 镜头范围为估计'
      if (n.endShot!==undefined && n.frame!==n.endFrame) line += ' · 末帧在镜头 '+n.endShot+' 内第 '+n.endShotFrame+' 帧'
      line += ' · 帧号从 0 起，未附声音'
    } else if (n.frame !== undefined) line += ' · F'+n.frame+'（从 0 起）'
    if (n.shot !== undefined) line += ' · 镜头 '+n.shot+' 内第 '+n.shotFrame+' 帧（从 0 起'+(n.estimated?'，切点为估计':'')+'）'
    if (n.point) line += ' · 从左 '+(n.point[0]*100).toFixed(1)+'%，从上 '+(n.point[1]*100).toFixed(1)+'%'
    lines.push(line+'\n'+n.text)
  }
  return {text:lines.join('\n\n'),pictures}
}
function manual() {
  $('pictures').replaceChildren()
  $('prompt').value = ''
  if (!chosen().length) return
  const {text,pictures} = packet()
  $('prompt').value = text
  for (const p of pictures) {
    const a = element('a',p.name)
    a.download = p.name
    a.href = p.image
    $('pictures').append(a)
  }
}
$('backup').ontoggle = manual
$('prompt').onclick = () => $('prompt').select()
$('insert').onclick = async () => {
  if (busy || !chosen().length) return
  if (note.value.trim()) return tell('请先添加或清空尚未保存的批注。')
  const selection = project
  const {text,pictures} = packet()
  if (pictures.reduce((sum,p)=>sum+p.image.length,0)>40*1024*1024)
    return tell('所选画面较大，请分批放入对话。')
  busy = true
  updateSelection()
  try {
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true})
    if (!tab?.url || new URL(tab.url).origin !== 'https://chatgpt.com')
      return tell('请在 chatgpt.com 的目标对话中再点一次工具栏帧记图标，授权当前标签页。')
    if (project !== selection || packet().text !== text) return tell('选择已变化，请重新核对。')
    const [response] = await chrome.scripting.executeScript({
      target:{tabId:tab.id},func:fillComposer,args:[tab.url,text,pictures]
    })
    tell(response?.result || '请检查当前草稿，未成功时可手动添加图文。')
  } catch { tell('无法写入对话，请在目标标签页重新点击扩展图标，或用下方手动添加。') }
  finally { busy = false; updateSelection() }
}
const openDB = indexedDB.open('FrameBoard',1)
openDB.onupgradeneeded = () => {
  openDB.result.createObjectStore('projects')
  openDB.result.createObjectStore('names')
}
openDB.onsuccess = async () => {
  db = openDB.result
  if (!project && !opening) await enterFolder(localStorage.panelFolder||'')
  else await library()
  $('browse').disabled=$('newFolder').disabled=$('folders').disabled=false
}
openDB.onerror = () => tell('本机记录不可用，关闭侧栏前请保存图文。')

// The local bridge receives only batches explicitly handed off by the desktop user.
const localAccess = {origins:['http://127.0.0.1/*']}
const client = crypto.randomUUID()
let connected = false, polling = false
async function receive(port,ack) {
  const res = await fetch('http://127.0.0.1:'+port+'/chatgpt/receive',{
    method:'POST',credentials:'omit',cache:'no-store',redirect:'error',
    body:JSON.stringify({client,ack}),signal:AbortSignal.timeout(8000)
  })
  if (!res.ok) return false
  const data = await res.json()
  if (data.ready) return true
  if ($('browser').open || !connected || !data.review || !data.id || !db || !canLeave() || !$('folderForm').hidden) return false
  const incoming = parseReview(data.review)
  incoming.key = 'received-'+data.id
  await store('put',incoming.key,incoming)
  if (!$('browser').open && connected && canLeave() && $('folderForm').hidden) switchProject(incoming)
  await library()
  tell('已收到 '+incoming.notes.length+' 条桌面批注。请勾选要带入当前对话的内容。')
  await receive(port,data.id)
  return true
}
async function poll() {
  if (!connected || polling || !db) return
  if (note.value.trim()) {
    $('desktop').textContent = '添加批注后继续接收'
    return
  }
  polling = true
  try {
    const results = await Promise.allSettled([17327,17337,17339].map(p=>receive(p)))
    if (!connected) return
    const online = results.some(r=>r.value)
    $('desktop').textContent = online ? '已连接本机帧记' : '等待桌面版启动…'
    $('desktop').classList.toggle('online',online)
  } finally { polling = false }
}
function connection(enabled) {
  connected = enabled
  $('connect').textContent = enabled ? '断开连接' : '连接桌面版'
  $('desktop').textContent = enabled ? '正在连接…' : '桌面版未连接'
  $('desktop').classList.remove('online')
  if (enabled) poll()
}
$('connect').onclick = async () => {
  try {
    if (connected) {
      connection(false)
      await chrome.permissions.remove(localAccess)
    } else {
      const allowed = await chrome.permissions.request(localAccess)
      connection(allowed)
      if (!allowed) tell('未允许访问本机帧记，仍可直接打开本机视频。')
    }
  } catch { tell('请在扩展设置中允许访问本机 127.0.0.1 后重试。') }
}
chrome.permissions.onRemoved.addListener(p=>{ if (p.origins?.includes(localAccess.origins[0])) connection(false) })
chrome.permissions.contains(localAccess).then(connection)
setInterval(poll,2000)

// Folder removal never deletes IndexedDB records. Keep the default folder accessible.
$('closeBrowser').onclick=()=>$('browser').close()
$('browser').onkeydown=e=>e.stopPropagation()
$('browse').onclick=async()=>{
  if (!db || !canLeave()) return
  let rows=await store('list')
  const dialog=$('browser'), input=$('query')
  const display=n=>n||'默认项目夹'
  function open(name,key) {
    dialog.close()
    if (!canLeave() || name===folder && (!key || key===project?.key)) return
    enterFolder(name,key)
  }
  async function archive(name) {
    if (!name || !canLeave() || !confirm('将「'+name+'」移至最近删除？原片和批注保留，可以恢复。')) return
    localStorage.panelTrash=JSON.stringify([...new Set([name,...discarded()])])
    if (name===folder) {
      remember('')
      switchProject(null)
    }
    refresh()
    await library()
  }
  async function moveVideos(items,action) {
    if (action==='dismiss' && !confirm('清除 '+items.length+' 条视频记录？侧栏不保存整段视频副本。原片和桌面片库不受影响。重新选择原视频可找回批注。')) return
    try {
      await store(action,null,items)
      rows=await store('list')
      refresh()
      await library()
    } catch { tell('无法更新记录，请重试。') }
  }
  function refresh() {
    rows.sort((a,b)=>b.updated-a.updated)
    const q=input.value.trim().toLowerCase(), list=$('matches'), recent=$('recent')
    list.replaceChildren()
    recent.replaceChildren()
    for (const name of folderNames(rows)) {
      const entries=rows.filter(r=>!r.removedAt && (r.folder||'')===name)
      const hits=entries.filter(r=>r.name.toLowerCase().includes(q))
      if (!display(name).toLowerCase().includes(q) && !hits.length) continue
      const row=element('div'), pick=element('button',display(name)+' · '+entries.length)
      row.className='row'
      pick.className=name===folder?'current':''
      pick.onclick=()=>open(name)
      row.append(pick)
      if (name) {
        const remove=element('button','删除')
        remove.className='lite'
        remove.onclick=()=>archive(name)
        row.oncontextmenu=e=>{e.preventDefault();archive(name)}
        row.append(remove)
      }
      list.append(row)
      if (q) for (const r of hits) {
        const b=element('button',r.name)
        b.className='record'
        b.onclick=()=>open(name,r.key)
        list.append(b)
      }
    }
    if (!list.children.length) list.textContent='没有匹配的记录'
    const removed=rows.filter(r=>r.removedAt)
    if (removed.length || discarded().length) recent.append(element('strong','最近删除'))
    if (removed.length) {
      const clear=element('button','清空视频记录')
      clear.id='clearClips'
      clear.onclick=()=>moveVideos(removed,'dismiss')
      recent.append(clear)
      for (const item of removed) {
        const row=element('div'), restore=element('button','恢复'), dismiss=element('button','清除')
        row.className='row recentClip'
        restore.onclick=()=>moveVideos([item],'restore')
        dismiss.onclick=()=>moveVideos([item],'dismiss')
        row.append(element('span',display(item.folder)+' · '+item.name),restore,dismiss)
        recent.append(row)
      }
    }
    for (const name of discarded()) {
      const b=element('button','恢复 · '+name)
      b.onclick=async()=>{
        localStorage.panelTrash=JSON.stringify(discarded().filter(n=>n!==name))
        refresh()
        await library()
      }
      recent.append(b)
    }
  }
  input.value=''
  input.oninput=refresh
  refresh()
  dialog.showModal()
  input.focus()
}
