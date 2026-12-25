'use strict'
const workspaceIcons={
 download:'M4 16v4h16v-4M12 3v12m-5-5 5 5 5-5',
 panel:'M3 5Q3 3 5 3H19Q21 3 21 5V19Q21 21 19 21H5Q3 21 3 19ZM9 3V21',
 new:'M13 5H5Q3 5 3 7V19Q3 21 5 21H17Q19 21 19 19V11M10 11L19 2L22 5L13 14L9 15Z',
 search:'M18 10.5a7.5 7.5 0 1 1-15 0a7.5 7.5 0 0 1 15 0M16 16l6 6',
 trash:'M4 6H20M9 6V3H15V6M6 6L7 21H17L18 6M10 10V17M14 10V17',
 more:'M5 12H5.1M12 12H12.1M19 12H19.1'
}
const compactNav=matchMedia('(max-width:1040px)')
const allFolders=()=>[...(data.folders||[]),...(data.trash||[])]
const folded=new Set()
function navigation(open){
 document.body.classList.toggle('closed',!open)
 $('scrim').hidden=!open||!compactNav.matches
 $('folderMenu').hidden=true
}
function closeDrawer(){if(compactNav.matches)navigation(false)}
function showNotes(open){
 document.body.classList.toggle('noNotes',!open)
 $('notesToggle').setAttribute('aria-pressed',String(open))
 if(open&&tab==='shots')requestAnimationFrame(()=>{if(clip&&tab==='shots')highlight()})
}
// Group matching series names for display only. Storage always uses the original name.
function splitName(name){
 const m=name.match(/^(.+?)\s+·\s+(.+)$/)
 return m?[m[1].replace(/^《(.+)》$/,'$1'),m[2].replace(/^第[一二三四五六七八九十百零〇两0-9 ]+集\s*《(.+)》$/,'$1')]:['',name]
}
function folderLabel(name){
 const [prefix,label]=splitName(name)
 return prefix&&projects().filter(n=>splitName(n)[0]===prefix).length>1?label:name
}
function renderFolders(){
 const list=$('folderList'),names=projects()
 const blocks=new Map()
 for(const name of names){
  const key=splitName(name)[0]||Symbol()
  if(!blocks.has(key))blocks.set(key,[])
  blocks.get(key).push(name)
 }
 const top=list.scrollTop
 list.replaceChildren()
 for(const [prefix,items] of blocks){
  let target=list
  if(items.length>1){
   const b=document.createElement('button')
   b.className='series'
   b.innerHTML=ico('folder')+'<span>'+esc(prefix)+'</span>'+ico('down')
   target=document.createElement('div')
   target.className='episodes'
   target.hidden=folded.has(prefix)
   b.setAttribute('aria-expanded',String(!target.hidden))
   b.onclick=()=>{
    target.hidden=!target.hidden
    if(target.hidden)folded.add(prefix)
    else folded.delete(prefix)
    b.setAttribute('aria-expanded',String(!target.hidden))
   }
   list.append(b,target)
  }
  for(const name of items){
   const row=document.createElement('div')
   row.className='folderEntry'
   const b=document.createElement('button')
   b.className='folderRow'+(name===folder?' current':'')
   b.title=name
   b.innerHTML=(target===list?ico('folder'):'')+'<span>'+esc(folderLabel(name))+'</span><small>'+group(name).length+'</small>'
   if(name===folder)b.setAttribute('aria-current','true')
   b.onclick=()=>chooseFolder(name)
   const more=document.createElement('button')
   more.className='more';more.innerHTML=ico('more')
   more.setAttribute('aria-label',name+'的项目夹选项')
   more.setAttribute('aria-haspopup','menu')
   row.oncontextmenu=more.onclick=e=>folderMenuFor(e,name,row)
   row.append(b,more);target.append(row)
  }
 }
 list.scrollTop=top
 const count=(data.trash?.length||0)+recentClips().length
 $('trash').hidden=!count
 $('trash').querySelector('small').textContent=count
 if(!names.length)list.innerHTML='<p>暂无项目夹</p>'
}
function folderMenuFor(e,name,row){
 e.preventDefault()
 const menu=$('folderMenu'),r=row.getBoundingClientRect()
 menu.hidden=false
 menu.style.left=clamp(e.clientX||r.right-20,6,innerWidth-menu.offsetWidth-6)+'px'
 menu.style.top=clamp(e.clientY||r.bottom,6,innerHeight-menu.offsetHeight-6)+'px'
 $('trashFolder').onclick=()=>{
  menu.hidden=true
  if(!canSwitch())return
  popup('删除项目夹？','<p>「'+esc(name)+'」有 '+group(name).length+' 个剪辑版本。移到「最近删除」后可以恢复，原片、批注和任务都会保留。</p><div class="bar"><span class="push"></span><button id="keepFolder">取消</button><button id="confirmRemove">删除项目夹</button></div>')
  $('keepFolder').onclick=()=>modal.close()
  $('confirmRemove').onclick=()=>moveFolder(name,'trash')
 }
 $('trashFolder').focus({preventScroll:true})
}
async function moveFolder(name,action,reopen=false){
 if(!canSwitch())return
 const current=folder===name
 changing=true
 if(modal.open)modal.close()
 try{
  await taskRequest('/folder',{name,action})
  await sync()
  changing=false
  if(action==='trash'){
   if(current&&!hasDraft())emptyFolder('')
   say('已移至最近删除',6500)
   const undo=document.createElement('button')
   undo.id='undo';undo.textContent='撤销'
   undo.onclick=()=>moveFolder(name,'restore',current&&!folder)
   $('toast').append(undo)
  }else{
   if((reopen||!folder)&&!hasDraft())await chooseFolder(name)
   say('已恢复「'+name+'」')
  }
 }catch(e){say(e.message)}
 finally{changing=false}
}
function confirmRemoval(c){
 if(!canSwitch())return
 if(active(data.jobs?.[c.id]))return say('此版本正在处理，请等任务结束后再移除')
 const n=data.notes.filter(x=>x.clip===c.id).length
 popup('移除此版本？','<strong>'+esc(c.version+' · '+c.title)+'</strong><p>移到「最近删除」后可恢复。原片'+(n?'和 '+n+' 条批注':'')+'会保留。新视频按剩余版本编号。</p><div class="bar"><span class="push"></span><button id="keepClip">取消</button><button class="gold" id="confirmClip">移除视频</button></div>')
 $('keepClip').onclick=()=>modal.close()
 $('confirmClip').onclick=()=>moveClip(c,'trash')
}
async function moveClip(c,action,reopen=false){
 if(!canSwitch())return
 const current=clip?.id===c.id
 changing=true
 if(modal.open)modal.close()
 try{
  await taskRequest('/clip',{id:c.id,action})
  await sync()
  changing=false
  if(action==='trash'){
   if(current&&!hasDraft())await openFolder(c.project,true)
   say(c.version+' 已移至最近删除',6500)
   const undo=document.createElement('button')
   undo.id='undo';undo.textContent='撤销'
   undo.onclick=()=>moveClip(c,'restore',current&&folder===c.project)
   $('toast').append(undo)
  }else{
   if(!hasDraft()&&folder===c.project&&(reopen||!clip))await switchClip(c.id)
   say('已恢复「'+c.title+'」')
  }
 }catch(e){say(e.message)}
 finally{changing=false}
}
const recentClips=()=>(data.removedClips||[]).filter(c=>!c.dismissed).sort((a,b)=>b.removedAt-a.removedAt)
function fileSize(bytes){
 const unit=bytes>=1073741824?3:bytes>=1048576?2:bytes>=1024?1:0
 return (bytes/1024**unit).toFixed(unit?1:0)+' '+['B','KB','MB','GB'][unit]
}
function showSavedNotes(c){
 const saved=data.notes.filter(n=>n.clip===c.id).sort((a,b)=>a.frame-b.frame)
 popup('本机副本已清理','<strong>'+esc(c.project+' · '+c.version+' · '+c.title)+'</strong><p>如需播放，请重新导入原片。已保留 '+saved.length+' 条历史批注。</p><div id="savedNotes"></div>')
 for(const n of saved){
  const row=document.createElement('div')
  row.className='savedNote'
  row.innerHTML='<a target="_blank" rel="noopener" href="/still/'+esc(n.id)+'"><img loading="lazy" alt="查看帧图" src="/still/'+esc(n.id)+'"></a><span><small>'+esc(n.timecode+(n.endTimecode?' – '+n.endTimecode:''))+'</small>'+esc(n.text)+(n.result?'<small>'+esc(n.result)+'</small>':'')+'</span>'
  $('savedNotes').append(row)
 }
}
function confirmClear(rows,all){
 if(!canSwitch()){modal.close();return}
 const title=all?'清空 '+rows.length+' 条视频记录？':'清除这条视频记录？'
 const copies=rows.filter(c=>['managed','legacy'].includes(c.copyKind))
 const legacy=copies.filter(c=>c.copyKind==='legacy')
 const amount=copies.reduce((n,c)=>n+c.copyBytes,0)
 const options=copies.length?'<label class="copyOption"><input type="checkbox" id="deleteCopies" checked>同时删除本机副本 · 约 '+fileSize(amount)+'</label><div id="copyDetail"><p>将永久删除 '+copies.length+' 份导入副本及已核实的转码副本。旧链接仍可查看批注和帧图，播放需重新导入。</p><div id="verifyOld"></div></div>':''
 const linked=rows.length-copies.length
 popup(title,(all?'':'<strong>'+esc(rows[0].title)+'</strong>')+options+
  '<p>'+(linked?linked+' 条原位登记的视频只清记录。':'')+'原片、批注和项目夹保留。清除后无法从「最近删除」恢复。</p><div id="cleanStatus" role="status"></div><div class="bar"><span class="push"></span><button id="keepRecent">取消</button><button id="confirmClear" class="gold">只清记录</button></div>')
 const check=$('deleteCopies'),confirm=$('confirmClear'),cancel=$('keepRecent')
 if(legacy.length){
  $('verifyOld').innerHTML='<strong>核对旧版副本</strong><p>旧版未标记来源，请粘贴原片的完整路径。仅在本机比对文件内容，不会改动原片。取消上方勾选可只清记录。</p>'
  for(const c of legacy){
   const label=document.createElement('label')
   label.innerHTML=esc('待审视频 / '+c.copyName)+'<input type="text" autocomplete="off" spellcheck="false" placeholder="粘贴原片完整路径">'
   $('verifyOld').append(label)
  }
 }
 if(check){
  check.onchange=()=>{
   $('copyDetail').hidden=!check.checked
   confirm.textContent=check.checked?'清除并删除副本':'只清记录'
   confirm.classList.toggle('destructive',check.checked)
  }
  check.onchange()
 }
 cancel.onclick=showTrash
 confirm.onclick=async()=>{
  const originals={},remove=!!check?.checked
  if(remove){
   const inputs=$('verifyOld').querySelectorAll('input')
   for(const [i,c] of legacy.entries()){
    if(!inputs[i].value.trim()){
     $('cleanStatus').textContent='请填写原片路径，或取消勾选以保留副本。'
     inputs[i].focus()
     return
    }
    originals[c.id]=inputs[i].value.trim()
   }
  }
  const entries=Object.fromEntries(rows.map(c=>[c.id,c.removedAt]))
  changing=true
  confirm.disabled=cancel.disabled=$('close').disabled=true
  if(check)check.disabled=true
  modal.oncancel=e=>e.preventDefault()
  $('cleanStatus').textContent=remove?'正在核对文件并清理…':'正在清除记录…'
  let result
  try{
   result=await taskRequest('/clip/clear',{entries,deleteCopies:remove,originals})
   await sync()
  }catch(e){$('cleanStatus').textContent=e.message;return}
  finally{
   changing=false
   confirm.disabled=cancel.disabled=$('close').disabled=false
   if(check)check.disabled=false
   modal.oncancel=null
  }
  modal.close()
  if(clip&&findClip(clip.id)?.purged&&!hasDraft())await openFolder(folder,true)
  const remaining=recentClips().length||data.trash?.length
  const summary='已清除 '+result.cleared+' 条记录'+(result.deletedBytes?' · 已删除副本 '+fileSize(result.deletedBytes):'')
  if(result.failed?.length){
   popup('部分文件未清理','<p>'+summary+'</p>'+result.failed.map(f=>'<p>'+esc(findClip(f.id)?.title||'视频')+' · '+esc(f.reason)+'</p>').join('')+'<p>未完成的记录仍在「最近删除」。</p><div class="bar"><span class="push"></span><button id="backRecent">返回最近删除</button></div>')
   $('backRecent').onclick=showTrash
  }else if(remaining){
   showTrash()
   $('restoreList').insertAdjacentHTML('afterbegin','<p role="status">'+summary+'</p>')
  }else say(summary,5500)
 }
}
function showTrash(){
 popup('最近删除','<div id="restoreList"></div>')
 const rows=recentClips(),list=$('restoreList')
 if(rows.length){
  list.innerHTML='<div class="recentHead"><strong>视频 · '+rows.length+'</strong><span class="push"></span><button id="clearClips" class="plain">清空视频记录</button></div>'
  $('clearClips').onclick=()=>confirmClear(rows,true)
  for(const c of rows){
   const row=document.createElement('div')
   row.className='recentClip'
   row.innerHTML='<img alt="" loading="lazy" src="/cover/'+c.id+'"><span class="truncate">'+esc(c.version+' · '+c.title)+'<small class="truncate">'+esc(c.project)+'</small></span><button class="plain recover">恢复</button><button class="plain dismiss">清除</button>'
   const info=c.copyKind==='managed'?fileSize(c.copyBytes)+' 副本':c.copyKind==='legacy'?'旧版副本待核对':'原位登记'
   row.querySelector('small').textContent=info+' · '+c.project
   row.querySelector('.recover').hidden=!!c.purged
   row.querySelector('.recover').onclick=()=>moveClip(c,'restore')
   row.querySelector('.dismiss').onclick=()=>confirmClear([c],false)
   list.append(row)
  }
  if(data.trash?.length)list.insertAdjacentHTML('beforeend','<div class="recentHead"><strong>项目夹</strong></div>')
 }
 for(const {name} of data.trash||[]){
  const b=document.createElement('button')
  b.className='folderRow'
  b.innerHTML=ico('folder')+'<span>'+esc(name)+'</span><small>恢复</small>'
  b.onclick=()=>moveFolder(name,'restore')
  $('restoreList').append(b)
 }
}
function versionMenu(global){
 if(!canSwitch())return
 closeDrawer()
 popup(global?'搜索版本':'剪辑版本','<input id="query" type="search" aria-label="搜索版本" placeholder="搜索项目夹、版本或说明" autocomplete="off"><div id="results"></div>')
 const input=$('query'),results=$('results')
 function refresh(){
  const query=input.value.trim().toLowerCase()
  results.replaceChildren()
  for(const name of global?projects():[folder])for(const c of group(name)){
   if(![name,c.version,c.title].join(' ').toLowerCase().includes(query))continue
   const b=document.createElement('button')
   b.className='versionRow'+(c.id===clip?.id?' current':'')
   b.innerHTML='<img loading="lazy" src="/cover/'+c.id+'" alt=""><span><strong>'+esc(c.version)+'</strong> '+esc(c.title)+'<small>'+esc(name)+'</small></span>'
   b.onclick=()=>{modal.close();if(name===folder)switchClip(c.id);else chooseFolder(name,c.id)}
   results.append(b)
  }
  if(!results.children.length)results.textContent='没有匹配的版本'
 }
 input.oninput=refresh
 input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)results.querySelector('button')?.click()}
 refresh();input.focus()
}
function initWorkspace(){
 new ResizeObserver(()=>{if(clip)drawPin()}).observe(v)
 navigation(!compactNav.matches&&localStorage.getItem('navClosed')!=='1')
 compactNav.onchange=()=>navigation(!compactNav.matches&&localStorage.getItem('navClosed')!=='1')
 for(const id of ['hideNav','showNav','scrim'])$(id).onclick=()=>{
  const open=id==='showNav'
  navigation(open)
  if(!compactNav.matches)localStorage.setItem('navClosed',open?'0':'1')
 }
 $('notesToggle').onclick=()=>showNotes(document.body.classList.contains('noNotes'))
 $('search').onclick=()=>versionMenu(true)
 $('ver').onclick=$('allVersions').onclick=()=>versionMenu(false)
 $('trash').onclick=showTrash
 const menu=$('folderMenu')
 document.addEventListener('pointerdown',e=>{if(!menu.contains(e.target))menu.hidden=true},true)
 document.addEventListener('keydown',e=>{
  if(e.key!=='Escape'||document.querySelector('dialog[open]'))return
  if(!menu.hidden)menu.hidden=true
  else if(!$('scrim').hidden)closeDrawer()
  else return
  e.stopImmediatePropagation()
 },true)
 window.addEventListener('blur',()=>menu.hidden=true)
 window.addEventListener('resize',()=>menu.hidden=true)
 $('folderList').onscroll=()=>menu.hidden=true
}
