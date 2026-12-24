// Runs only against the temporary board and generated test video from test_playback.py.
const {chromium}=require('playwright-core'),assert=require('node:assert/strict')
;(async()=>{
const b=await chromium.launch({channel:process.env.TEST_BROWSER||'chrome',headless:true,args:['--mute-audio']})
const url='http://127.0.0.1:'+process.argv[2]+'/'
const p=await b.newPage({viewport:{width:1250,height:840}}),errors=[]
p.on('pageerror',e=>{console.log(e);errors.push(e.message)})
p.setDefaultTimeout(14000)
const video=process.argv[3]
const ready=()=>p.waitForFunction(()=>!loading&&!!clip&&!v.error&&v.readyState>=2&&!v.seeking&&$('notice').hidden)
async function upload(){
 await p.click('#import')
 await p.setInputFiles('#file',video)
 await p.click('#upload')
 await p.waitForFunction(()=>!modal.open&&!changing&&!uploading)
 await ready()
}
try{
 await p.goto(url)
 await p.waitForSelector('#emptyFolder')
 await p.click('#newFolder');await p.fill('#folderName','故障测试');await p.press('#folderName','Enter')
 await p.waitForFunction(()=>folder==='故障测试')
 await upload()
 await upload()
 assert.equal(await p.innerText('#version'),'V2')
 await p.evaluate(()=>{window.seeks=0;v.addEventListener('seeking',()=>seeks++)})
 const r=await p.locator('#strip').boundingBox()
 await p.mouse.move(r.x+1,r.y+10);await p.mouse.down()
 for(const fx of [.9,.25,.88,.36,.92,.5])await p.mouse.move(r.x+fx*r.width,r.y+10,{steps:12})
 await p.mouse.up()
 await ready()
 const result=await p.evaluate(()=>[frame,v.currentTime,seeks])
 console.log('72 drag events:',result)
 assert(Math.abs(result[0]-24)<=1 && result[2]<60)
 await p.fill('#body','正在编辑的草稿')
 const before=await p.evaluate(()=>[clip.id,frame,anchor,box.value])
 let n=0,fail=false,missing=false
 await p.route('**/movie/**',async route=>{
  const req=route.request()
  if(req.resourceType()==='media'){
   n++
   if(fail||req.url().includes('broken'))return route.abort('connectionreset')
  }
  if(missing)return route.fulfill({status:400,json:{error:'原片路径不存在，请将文件放回登记位置。'}})
  return route.continue()
 })
 const interrupt=async()=>p.evaluate(()=>{v.src='/movie/'+clip.id+'?broken=1';v.load()})
 await interrupt();await p.waitForFunction(()=>v.src.includes('retry='))
 await ready()
 assert.deepEqual(await p.evaluate(()=>[clip.id,frame,anchor,box.value]),before)
 console.log('PASS transient interruption, recovered exact draft anchor')
 fail=true;await interrupt()
 await p.waitForSelector('#notice.fault button')
 console.log('bounded fault',n,await p.innerText('#notice'))
 assert(n<=10)
 fail=false;await p.click('#notice button');await ready()
 assert.deepEqual(await p.evaluate(()=>[clip.id,frame,anchor,box.value]),before)
 missing=true;await interrupt()
 await p.waitForSelector('#notice.fault button')
 assert.match(await p.innerText('#notice'),/路径不存在/)
 missing=false;await p.click('#notice button');await ready()
 await p.click('#cancel')
 await interrupt();await p.waitForFunction(()=>probing)
 await p.locator('#cards .card').last().evaluate(b=>b.click())
 await p.waitForFunction(()=>!loading&&clip.version==='V1');await ready();await p.waitForTimeout(1150)
 assert(await p.evaluate(()=>clip.version==='V1'&&v.src.includes(clip.id)&&!v.error&&$('notice').hidden))
 assert.deepEqual(errors,[])
 console.log('PASS persistent failure, retry, missing file and switch during recovery')
} catch(e){console.log(await p.evaluate(()=>[loading,frame,clip?.id,probing,v.readyState,v.error?.message,$('notice').innerText,v.src]));throw e}finally{await b.close()}
})()
