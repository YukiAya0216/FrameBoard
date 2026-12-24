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
 const count=data.trash?.length||0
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
function showTrash(){
 popup('最近删除','<div id="restoreList"></div>')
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
