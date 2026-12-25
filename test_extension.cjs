// Run the shipped scripts with DOM and network stubs. No user data or external requests.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const manifest = require('./extension/manifest.json')
const read = name => fs.readFileSync(__dirname+'/extension/'+name+'.js','utf8')
test('update reminders require a valid release and respect the local preferences', async()=>{
  const nodes = {}, localStorage={autoUpdateCheck:'off'}
  const $ = id=>nodes[id]??={hidden:true,scrollIntoView(){}}
  let calls=0, published=manifest
  const ctx = vm.createContext({
    $, localStorage, chrome:{runtime:{getManifest:()=>manifest}}, AbortSignal, setInterval(){},
    async fetch(url,options) {
      assert.equal(url,'https://raw.githubusercontent.com/YukiAya0216/FrameBoard/published/extension/manifest.json')
      assert.equal(options.credentials,'omit')
      assert.equal(options.referrerPolicy,'no-referrer')
      calls++
      return {ok:true,json:async()=>published}
    }
  })
  vm.runInContext(read('updates'),ctx)
  assert.equal(calls,0)
  assert(ctx.newer('v1.0.0-preview.10','v1.0.0-preview.9'))
  assert(ctx.newer('v1.0.0','v1.0.0-preview.9'))
  assert(!ctx.newer('v1.0.0-preview.11','v1.0.0'))
  assert(!ctx.newer('v1.0.0/other','v0.1.0'))
  await $('checkUpdate').onclick()
  assert.equal($('checkResult').textContent,'已是最新版')
  published={...manifest,version:'999.0.0',version_name:'999.0.0-preview.12'}
  await $('checkUpdate').onclick()
  assert.equal($('upgrade').hidden,false)
  assert.equal($('download').href,'https://github.com/YukiAya0216/FrameBoard/releases/download/v999.0.0-preview.12/FrameBoard-ChatGPT-Chrome.zip')
  $('later').onclick()
  assert($('upgrade').hidden)
  localStorage.autoUpdateCheck='on'
  ctx.setupUpdates()
  assert.equal(calls,2)
  assert($('upgrade').hidden)
  published={...published,key:'invalid'}
  await $('checkUpdate').onclick()
  assert.match($('checkResult').textContent,/无法检查/)
  assert($('upgrade').hidden)
})
test('desktop audio range survives import, keeps the start frame, and shares one JPEG with picture notes',()=>{
  const nodes={}
  const ctx=vm.createContext({
    document:{getElementById:id=>nodes[id]??={add(){},requestVideoFrameCallback(){}}},
    crypto:require('node:crypto').webcrypto, Option:class{},indexedDB:{open:()=>({})},
    chrome:{permissions:{onRemoved:{addListener(){}},contains:()=>({then(){}})}},setInterval(){}
  })
  vm.runInContext(read('panel'),ctx)
  const image='data:image/jpeg;base64,/9j/AA=='
  const picture={frame:6,us:250000,text:'画面'}
  const audio={...picture,track:'audio',text:'兼容说明',comment:'检查对白',endUs:750000,endFrame:17}
  const raw={format:'frameboard/1',title:'测试',notes:[picture,audio],frames:{6:image}}
  assert.equal(ctx.parseReview(raw).folder,'')
  assert.equal(ctx.parseReview({...raw,project:'第二集'}).folder,'第二集')
  const file={name:'a.mp4',size:8,lastModified:42}
  assert.equal(ctx.videoKey('',file,[4,5]),JSON.stringify(['a.mp4',8,42,4,5]))
  assert.notEqual(ctx.videoKey('第一集',file,[4,5]),ctx.videoKey('第二集',file,[4,5]))
  ctx.inputReview=raw
  const out=vm.runInContext('project=parseReview(inputReview); project.notes.forEach(n=>checked.add(n.id)); packet()',ctx)
  assert.equal(out.pictures.length,1)
  assert.equal(out.pictures[0].image,image)
  assert.match(out.text,/00:00.250 至 00:00.750 · 音频段 F6–F17/)
  assert.match(out.text,/检查对白/)
  assert.match(out.text,/审片反馈/)
  assert.doesNotMatch(out.text,/修改方案|导演/)
  assert.doesNotMatch(out.text,/兼容说明/)
  assert.throws(()=>ctx.parseReview({...raw,notes:[{...audio,endFrame:5}]}))
  assert.throws(()=>ctx.parseReview({...raw,notes:[{...audio,endUs:1}]}))
})
