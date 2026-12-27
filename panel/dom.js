export const $ = id => document.getElementById(id)

export function el(tag,cls,text) {
  const node = document.createElement(tag)
  node.className = cls
  if (text != null) node.textContent = text
  return node
}

export function button(cls,text,action) {
  const node = el('button',cls,text)
  node.onclick = action
  return node
}

export function active(node,on) {
  node.classList.toggle('active',on)
  node.setAttribute('aria-pressed',String(on))
}
