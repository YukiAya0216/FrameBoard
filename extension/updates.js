'use strict'
// Only release numbers are cached. No remote code, markup or download URL is accepted.
function releaseNumber(tag) {
  const m = /^v(\d{1,5})\.(\d{1,5})\.(\d{1,5})(?:-preview\.(\d{1,7}))?$/.exec(tag)
  return m && [+m[1], +m[2], +m[3], m[4] ? +m[4] : Infinity]
}
function newer(a,b) {
  const x = releaseNumber(a), y = releaseNumber(b)
  if (!x || !y) return false
  for (let i=0;i<x.length;i++) if (x[i]!==y[i]) return x[i]>y[i]
  return false
}
function setupUpdates() {
  const manifest = chrome.runtime.getManifest()
  const current = 'v'+(manifest.version_name || manifest.version)
  const repo = 'YukiAya0216/FrameBoard'
  const base = 'https://github.com/'+repo+'/releases/'
  const day = 86400000
  const auto = $('autoCheck'), check = $('checkUpdate'), box = $('upgrade')
  const result = $('checkResult')
  $('version').textContent = '侧栏 '+current
  // An unpacked copy can have updated files but still use the old manifest.
  const reloadNeeded = () => {
    $('release').textContent = '新版文件已就绪'
    $('how').textContent = '请先保存批注，打开 chrome://extensions，在帧记卡片点「重新加载」。请勿卸载。'
    $('download').hidden = $('changes').hidden = true
    box.hidden = false
    box.scrollIntoView({block:'nearest'})
  }
  if (!manifest.version_name || !manifest.content_security_policy.extension_pages.includes('https://raw.githubusercontent.com')) {
    auto.checked = false
    auto.disabled = true
    check.onclick = reloadNeeded
    $('later').onclick = () => { box.hidden = true }
    reloadNeeded()
    return
  }
  auto.checked = localStorage.autoUpdateCheck!=='off'
  function show(tag,manual) {
    if (!newer(tag,current)) {
      box.hidden = true
      if (manual) result.textContent = '已是最新版'
      return
    }
    if (!manual && localStorage.laterTag===tag && Number(localStorage.laterUntil)>Date.now()) return
    $('release').textContent = '有新版 '+tag
    $('how').textContent = '先保存批注，再解压覆盖原插件目录。在 chrome://extensions 点「重新加载」。请勿卸载，以免记录丢失。'
    $('download').href = base+'download/'+tag+'/FrameBoard-ChatGPT-Chrome.zip'
    $('changes').href = base+'tag/'+tag
    box.hidden = false
    if (manual) box.scrollIntoView({block:'nearest'})
  }
  async function refresh(manual) {
    if (check.disabled || (!manual && !auto.checked)) return
    if (!manual) {
      show(localStorage.latestPanel,false)
      const elapsed = Date.now()-Number(localStorage.checkedAt)
      if (elapsed>=0 && elapsed<day) return
    }
    check.disabled = true
    if (manual) result.textContent = '正在检查…'
    try {
      const r = await fetch('https://raw.githubusercontent.com/'+repo+'/published/extension/manifest.json',{
        credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(10000)
      })
      if (!r.ok) throw Error()
      const published = await r.json()
      const tag = 'v'+published.version_name
      if (published.key!==manifest.key || !releaseNumber(tag) ||
          tag.slice(1).split('-')[0]!==published.version) throw Error('Invalid release')
      localStorage.latestPanel = tag
      localStorage.checkedAt = Date.now()
      result.textContent = ''
      if (manual || auto.checked) show(tag,manual)
    } catch {
      if (manual) result.textContent = '暂时无法检查，请稍后再试。'
      else localStorage.checkedAt = Date.now()-day+3600000
    } finally { check.disabled = false }
  }
  $('later').onclick = () => {
    localStorage.laterTag = localStorage.latestPanel
    localStorage.laterUntil = Date.now()+day
    box.hidden = true
  }
  auto.onchange = () => {
    localStorage.autoUpdateCheck = auto.checked ? 'on' : 'off'
    if (!auto.checked) box.hidden = true
    else refresh(false)
  }
  check.onclick = () => refresh(true)
  refresh(false)
  setInterval(()=>refresh(false),3600000)
}
setupUpdates()
