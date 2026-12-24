'use strict'
;(()=>{
const $=id=>document.getElementById(id)
const icons={monitor:'M3 4h18v13H3zM12 17v4M8 21h8',close:'M6 6l12 12M18 6L6 18'}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>'
function btn(parent,title,fn){
 const b=document.createElement('button')
 b.type='button';b.title=title;b.onclick=fn;parent.append(b)
 return b
}
Object.assign(icons,{sun:'M16 12a4 4 0 1 1-8 0a4 4 0 1 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',moon:'M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14Z',contrast:'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 3V21M15 5V19M18 7V17'})
const sys=matchMedia('(prefers-color-scheme: dark)')
const defaults={
 light:[['浅色','#FFFFFF','#0D0D0D','#0285FF',45],['暖白','#FBF8F2','#302B25','#C06A15',44],['薄荷','#F1F8F5','#172E28','#078368',48],['雾紫','#F7F5FE','#2A2241','#7854D6',48]],
 dark:[['深色','#181818','#FFFFFF','#339CFF',60],['帧记','#202020','#F6F5F2','#FFCA78',58],['松林','#142321','#EBF9F2','#60D7B8',60],['夜蓝','#161927','#F1F1FA','#A39BFF',62]]
}
const fresh=(mode,i=0)=>{const [label,base,text,brand,contrast]=defaults[mode][i];return {label,base,text,brand,contrast,shade:true,size:14}}
let pref={mode:'system',light:fresh('light'),dark:fresh('dark')}
const prefKey='frameboard.ui.appearance.1'
const hex=c=>typeof c==='string'&&/^#[a-fA-F0-9]{6}$/.test(c)
const mode=()=>pref.mode==='system'?(sys.matches?'dark':'light'):pref.mode
function lum(color){
 const c=color.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
 return .2126*c[0]+.7152*c[1]+.0722*c[2]
}
function ratio(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
function ink(c){return ratio(c,'#ffffff')>ratio(c,'#111111')?'#ffffff':'#111111'}
function mix(a,b,t){return '#'+[1,3,5].map(i=>Math.round((1-t)*parseInt(a.slice(i,i+2),16)+t*parseInt(b.slice(i,i+2),16)).toString(16).padStart(2,'0')).join('')}
try{
 const saved=JSON.parse(localStorage.getItem(prefKey))
 if(saved&&['light','dark','system'].includes(saved.mode)&&[saved.light,saved.dark].every(x=>x&&[x.text,x.base,x.brand].every(hex)&&ratio(x.text,x.base)>=4.5&&Number.isInteger(x.contrast)&&x.contrast>=0&&x.contrast<=100&&[13,14,15,16].includes(x.size)))pref=saved
}catch{}
const appearance=document.createElement('dialog')
appearance.id='themeBox'
appearance.setAttribute('aria-labelledby','appearanceTitle')
document.body.append(appearance)
appearance.innerHTML=`
<div class="row"><h2 id="appearanceTitle">外观</h2><button id="themeClose" class="push" aria-label="关闭外观">${icon('close')}</button></div>
<div class="setting"><h3>主题</h3><div class="choices" id="modes"></div></div>
<div class="stack"><h3 id="skinLabel"></h3><div class="presets" id="presets"></div></div>
<div class="stack tuning">
<div class="setting tight accent"><h3>强调色</h3><div id="palette" class="palette"></div><label class="pick"><input type="color" aria-label="强调色" id="brand"><span class="hex" id="valbrand"></span></label></div>
<div class="setting tight"><h3>背景色</h3><label class="pick"><input type="color" aria-label="背景色" id="base"><span class="hex" id="valbase"></span></label></div>
<div class="setting tight"><h3>文字色</h3><label class="pick"><input type="color" aria-label="文字色" id="text"><span class="hex" id="valtext"></span></label></div>
<small id="tip" role="status" hidden></small>
<div class="setting tight"><h3>界面对比度</h3><div class="row"><input id="contrast" aria-label="界面对比度" type="range" min="0" max="100"><output id="strength"></output></div></div>
<div class="setting tight"><label for="shade"><h3>侧栏底色</h3></label><input id="shade" type="checkbox"></div>
<div class="setting tight"><h3>界面字号</h3><div class="choices" id="sizes"></div></div>
</div>
<div class="setting bottom"><button id="restoreTheme">恢复默认</button><span class="muted" id="storageHint">仅更改界面，不影响原片</span><button id="finishTheme">完成</button></div>`
const quick=$('quickTheme')
quick.onclick=openTheme
if($('themeOpen')){
 $('themeOpen').onclick=openTheme
 $('themeOpen').innerHTML=icon('contrast')+'外观<span class="swatch"></span>'
}
for(const [k,title,ic] of [['light','浅色','sun'],['dark','深色','moon'],['system','跟随系统','monitor']]){
 const b=btn($('modes'),title,()=>{pref.mode=k;applyTheme()})
 b.innerHTML=icon(ic)+title;b.dataset.value=k
}
for(const n of [13,14,15,16]){
 const b=btn($('sizes'),'字号 '+n,()=>{pref[mode()].size=n;applyTheme()})
 b.textContent=n;b.dataset.value=n
}
for(const [label,c] of [['蓝','#339CFF'],['琥珀','#FFBD58'],['绿','#31B785'],['紫','#9473FF'],['玫红','#EB6995'],['橙','#F57946']]){
 const b=btn($('palette'),label,()=>{pref[mode()].brand=b.dataset.value;applyTheme()})
 b.dataset.value=c;b.style.setProperty('--tone',c);b.setAttribute('aria-label',label)
}
function openTheme(){
 if(appearance.open)return
 applyTheme()
 appearance.showModal()
}
function selected(b,active){b.classList.toggle('on',active);b.setAttribute('aria-pressed',String(active))}
function applyTheme(){
 const m=mode(),t=pref[m],root=document.documentElement
 root.dataset.skin=m
 for(const k of ['brand','base','text']){
  root.style.setProperty('--'+k,t[k]);$(k).value=t[k];$('val'+k).textContent=t[k].toUpperCase()
 }
 root.style.setProperty('--shade',(6+t.contrast*.13)+'%')
 root.style.setProperty('--fontSize',t.size+'px')
 root.style.setProperty('--onBrand',ink(t.brand))
 let accent=t.brand
 for(let i=0;i<10&&ratio(accent,t.base)<4.7;i++)accent=mix(accent,t.text,.14)
 root.style.setProperty('--accent',accent)
 document.body.classList.toggle('flat',!t.shade)
 quick.innerHTML=icon(m==='dark'?'moon':'sun')
 $('skinLabel').textContent=m==='dark'?'深色':'浅色'
 const blue=$('palette').firstElementChild
 blue.dataset.value=defaults[m][0][3];blue.style.setProperty('--tone',blue.dataset.value)
 for(const [id,value] of [['modes',pref.mode],['sizes',String(t.size)],['palette',t.brand]])for(const b of $(id).children)selected(b,b.dataset.value===value)
 $('presets').replaceChildren()
 defaults[m].forEach(([label,base,text,brand],i)=>{
  const b=btn($('presets'),label,()=>{pref[m]={...fresh(m,i),size:t.size,shade:t.shade};applyTheme()})
  b.innerHTML='<span class="sample"><i></i></span>'+label
  for(const [k,c] of [['paper',base],['pen',text],['tone',brand]])b.style.setProperty('--'+k,c)
  selected(b,t.brand===brand&&t.base===base&&t.text===text)
 })
 $('shade').checked=t.shade;$('contrast').value=t.contrast;$('strength').textContent=t.contrast
 $('tip').hidden=true
 try{localStorage.setItem(prefKey,JSON.stringify(pref))}catch{$('storageHint').textContent='仅本次有效'}
}
for(const k of ['brand','base','text'])$(k).oninput=e=>{
 const t=pref[mode()],value=e.target.value.toUpperCase()
 if(k!=='brand'&&ratio(value,t[k==='base'?'text':'base'])<4.5){
  e.target.value=t[k];$('tip').textContent='文字与背景太接近，已保留原配色。';$('tip').hidden=false;return
 }
 t[k]=value;applyTheme()
}
$('contrast').oninput=e=>{pref[mode()].contrast=Number(e.target.value);applyTheme()}
$('shade').onchange=e=>{pref[mode()].shade=e.target.checked;applyTheme()}
$('restoreTheme').onclick=()=>{pref[mode()]=fresh(mode());applyTheme()}
$('themeClose').onclick=$('finishTheme').onclick=()=>appearance.close()
appearance.onclick=e=>{if(e.target===appearance){const r=appearance.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)appearance.close()}}
appearance.addEventListener('keydown',e=>e.stopPropagation())
sys.addEventListener('change',()=>{if(pref.mode==='system')applyTheme()})
applyTheme()

})()
