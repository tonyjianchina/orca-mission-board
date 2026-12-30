export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Some isolated panels allow gesture-driven copy but not async clipboard access.
    const active = document.activeElement
    const field = document.createElement('textarea')
    field.readOnly = true
    field.value = text
    field.style.cssText = 'position:fixed;top:0;left:-9999px'
    document.body.append(field)
    try {
      field.select()
      return document.execCommand('copy')
    } catch { return false }
    finally {
      field.remove()
      active?.focus({preventScroll:true})
    }
  }
}
