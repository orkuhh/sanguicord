const $ = (selector, root = document) => root.querySelector(selector)
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]
const docs = JSON.parse($('#catalog').textContent)
const pages = new Map(docs.pages.map(p => [p.id, p]))
const api = new Map(docs.api.map(s => [s.name, s]))
const paths = docs.api.filter(s => s.path)
const page = $('#article')
const escapeHTML = value => String(value).replace(/[&<>"']/g,
  char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]))
const icon = (name,size=17) => {
  if (!Object.hasOwn(docs.icons,name)) throw new Error('Missing icon ' + name)
  return `<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${docs.icons[name]}</svg>`
}
const symbolLink = (name, label = name) => `<a class="sym-link" href="#/api/${encodeURIComponent(name)}">${escapeHTML(label)}</a>`
const isDeclaration = file => docs.declarations?.includes(file) ?? false
const sourceLink = (file, line, label) => `<a class="source" href="#/source/${file}${line ? '#L'+line : ''}">${icon('file-code',15)}${escapeHTML(label || (isDeclaration(file) ? 'Declarations · '+file : file+(line ? ':'+line : '')))}${icon('arrow-up-right',14)}</a>`
const copyButton = (title='Copy code') => `<button type="button" class="icon-only copy" data-copy="code" title="${title}" aria-label="${title}">${icon('copy',16)}</button>`
const codeTools = () => `<div class="code-tools"><button type="button" class="icon-only wrap" title="Wrap lines" aria-label="Wrap lines" aria-pressed="false">${icon('wrap-text',16)}</button>${copyButton()}</div>`
const titleForLanguage = lang => ({blood:'Blood',powershell:'PowerShell',text:'Output',json:'JSON',shell:'Terminal',wasm:'WebAssembly'})[lang] || lang

const kw = new Set(('pub priv namespace fn struct enum test let if else match move mut for return true false while loop ' +
  'type const defer impl linear assert fails fail try catch break continue needs provide as is in where use').split(' '))
const literalTypes = new Set('u8 u16 u32 u64 str bool f64 i64 i32 f32'.split(' '))
const lexeme = /r#"[\s\S]*?"#|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/.*|0x[\dA-Fa-f]+|\b\d+(?:\.\d+)?(?:u64|i64)?\b|@[\w.]+|\$[\w:]+|[\p{L}_][\p{L}\d_]*|=>|->|==|!=|&&|\|\||[.?<>=!&|:+\-]/gu
function highlight(text, lang='blood', linkTypes=false) {
  if (lang === 'text') return escapeHTML(text)
  let out = '', pos = 0
  for (const match of text.matchAll(lexeme)) {
    const t = match[0], i = match.index
    out += escapeHTML(text.slice(pos,i))
    pos = i+t.length
    let css = ''
    if (t.startsWith('//')) css = 'comment'
    else if (/^["']|^r#/.test(t)) css = 'string'
    else if (t.startsWith('@') || t.startsWith('$')) css = 'var'
    else if (kw.has(t) || (lang === 'powershell' && t === 'blood')) css = 'kw'
    else if (/^[0-9]/.test(t)) css = 'number'
    else if (/^[A-Z]/.test(t) || literalTypes.has(t)) css = 'type'
    else if (text[pos] === '(' || text.slice(pos,pos+2) === ' {' && text[i-1] === '.') css = 'fn'
    else if (/^[!=<>?&|]/.test(t)) css = 'op'
    let token = escapeHTML(t)
    if (linkTypes && css === 'type') {
      const prefix = text.slice(0,i).match(/(?:^|[\s,(<:])(?:sanguicord\.)?((?:rest|gateway|live)\.)$/)?.[1] || ''
      const name = prefix + t
      if (api.has(name)) token = symbolLink(name,t)
    }
    out += css ? `<span class="tok-${css}">${token}</span>` : token
  }
  return out + escapeHTML(text.slice(pos))
}

function numbered(text,lang='blood',anchors=false) {
  return text.replace(/\n$/,'').split('\n').map((line,i) =>
    `<span class="ln" data-n="${i+1}"${anchors?' id="L'+(i+1)+'"':''}>${highlight(line,lang)}</span>`).join('\n')
}

function codeBlock(text,lang='blood',title='',anchors=false) {
  const name = title || titleForLanguage(lang)
  return `<figure class="codebox"><figcaption><span>${icon(lang==='powershell'?'terminal':'code-xml',16)}${escapeHTML(name)}</span>${codeTools()}</figcaption><pre tabindex="0" aria-label="${escapeHTML(name)}"><code>${numbered(text,lang,anchors)}</code></pre></figure>`
}

function heading(id,label) {
  return `<h2 id="${id}">${escapeHTML(label)}</h2>`
}
function pageLink(id,label) {
  const entry = pages.get(id)
  return `<a class="inline-link" href="#/${id}">${escapeHTML(label || entry.title)}${icon('arrow-right',14)}</a>`
}
function filterBox(placeholder,options = []) {
  return `<div class="filter-row"><label>${icon('search',17)}<input type="search" aria-label="${placeholder}" autocomplete="off" spellcheck="false" placeholder="${placeholder}"></label>
    ${options.length ? `<select aria-label="Filter by category">${options.map(o=>`<option>${o}</option>`).join('')}</select>` : ''}</div>
    <div class="result-meta" aria-live="polite"></div><div class="results"></div>`
}
function linkBox(id, desc, title = pages.get(id).title) {
  const item = pages.get(id)
  return `<a href="#/${id}" class="guide-link"><span class="guide-title">${icon(item.icon,19)}${escapeHTML(title)}${icon('arrow-up-right',16)}</span><span class="guide-desc">${escapeHTML(desc)}</span></a>`
}
