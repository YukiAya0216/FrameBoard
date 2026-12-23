// Executed in the active tab's isolated extension world only on a deliberate click.
function fillComposer(expectedURL, text, pictures) {
  if (document.hidden || location.origin !== 'https://chatgpt.com' || location.href !== expectedURL)
    return '对话已切换，请核对后再试。'
  const fields = [...document.querySelectorAll(
    '#prompt-textarea, form .ProseMirror[role="textbox"][contenteditable="true"]'
  )].filter(el => el.getClientRects().length && (el.isContentEditable ||
     (el instanceof HTMLTextAreaElement && !el.disabled && !el.readOnly)))
  if (fields.length > 1) return '检测到多个编辑框，请关闭其他编辑窗口后再试。'
  const editor = fields[0]
  if (!editor)
    return '找不到可用的对话输入框，请打开普通 ChatGPT 对话，或手动添加图文。'
  const candidates = [...document.querySelectorAll('input[type="file"]')].filter(node =>
    !node.disabled && !node.hasAttribute('webkitdirectory') && !node.hasAttribute('capture') &&
    (node.multiple || pictures.length === 1) && (!node.accept || /image|jpg|jpeg|\*\/\*/i.test(node.accept)))
  const input = candidates.find(n => n.id === 'upload-files') ||
    candidates.find(n => editor.closest('form')?.contains(n)) ||
    (candidates.length === 1 ? candidates[0] : null)
  if (input?.files.length) return '当前对话已有附件，请先处理这些附件，或用下方手动添加图文。'
  const data = new DataTransfer()
  for (const {name, image} of pictures) {
    const bytes = Uint8Array.from(atob(image.split(',')[1]), c => c.charCodeAt(0))
    data.items.add(new File([bytes], name, {type:'image/jpeg'}))
  }
  editor.focus()
  const area = editor instanceof HTMLTextAreaElement
  const hasText = area ? editor.value.length : editor.textContent.length
  if (area) editor.setSelectionRange(hasText, hasText)
  else {
    const range = document.createRange()
    range.selectNodeContents(editor)
    range.collapse(false)
    const selection = getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
  }
  if (!document.execCommand('insertText', false, (hasText ? '\n\n' : '') + text))
    return '无法写入草稿，请手动添加图文。'
  try {
    if (input) {
      input.files = data.files
      input.dispatchEvent(new Event('input', {bubbles:true}))
      input.dispatchEvent(new Event('change', {bubbles:true}))
    } else {
      const paste = new ClipboardEvent('paste', {clipboardData:data, bubbles:true, cancelable:true})
      if (editor.dispatchEvent(paste)) return '文字已填入，请检查画面，缺少的图片可在下方手动添加。'
    }
  } catch {
    return '文字已填入，请在下方手动添加图片。'
  }
  return '已填入草稿。请确认 ' + pictures.length + ' 张图片均已上传，再由你点发送。'
}
