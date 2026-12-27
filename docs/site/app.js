let active, currentPath
const groups = [...new Set(docs.pages.map(p=>p.group))]
const restPages = ['api','events','endpoints','permissions']
const external = (url,title)=>`<a href="${url}" target="_blank" rel="noopener noreferrer">${title} ${icon('arrow-up-right',14)}</a>`
const introArt = $('#hero-art').innerHTML
const examples = [
  ['examples/ping.blood','Prefix command','A reusable ping handler that ignores bot messages.'],
  ['examples/offline.blood','Local replay','Dispatch synthetic events and inspect outgoing requests.'],
  ['examples/verify.blood','Login check','Authenticate once and exit at Ready without sending messages.'],
  ['examples/live.blood','Live bot','Combine the prefix command with native Gateway and REST.'],
  ['examples/board/client.blood','Idea board','Build a slash command with a form, buttons, and a select menu.'],
  ['examples/board/offline.blood','Board replay','Trace a complete interaction flow without a token.'],
  ['examples/board/live.blood','Guild commands','Register the board command in a test guild or run its client.']
]
function intro() {
  const lead = $('p',page)
  lead.outerHTML = `<div class="hero">
    <div class="intro-text">
      <h1 id="overview">Sanguicord</h1>
      <p>${lead.innerHTML}</p>
      <div class="actions">
        <a class="btn primary" href="#/installation">Get started ${icon('arrow-right',17)}</a>
        <a class="btn secondary" href="#/api">${icon('braces',17)}API reference</a>
      </div>
    </div>
    <div class="art">${introArt}</div>
  </div>`
}

function mountSlot(host,entry,params) {
  const slot = host.dataset.slot
  switch (slot) {
    case 'playground': return mountPlayground(host,params.get('demo'))
    case 'api': case 'endpoints': case 'events': return mountList(host,slot,params)
    case 'intents': case 'permissions': return mountBits(host,slot)
    case 'methods': return mountMethods(host,entry)
    case 'features':
      host.innerHTML = linkBox('first-bot','Build a ping bot and replay messages locally.') +
        linkBox('commands','Define a slash command and handle arguments.') +
        linkBox('messages','Send rich replies with embeds and buttons.') +
        linkBox('rest','Make requests with or without a Gateway client.')
      break
    case 'packages':
      host.innerHTML = `<div class="packages">
        <a href="#/source/core/package.blood">${icon('box',19)}<span><strong>sanguicord</strong><small>Core library · no system capabilities</small></span>${icon('chevron-right')}</a>
        <a href="#/source/live/package.blood">${icon('plug',19)}<span><strong>sanguicord.live</strong><small>Native HTTP and WebSocket transport</small></span>${icon('chevron-right')}</a>
      </div>`
      break
    case 'samples':
      host.innerHTML = examples.map(([file,title,desc])=>`<a href="#/source/${file}" class="sample"><span>${icon('file-code')}${title}${icon('arrow-up-right',15)}</span><p>${desc}</p><small>${file}</small></a>`).join('')
      break
    case 'versions':
      host.innerHTML = `<p>This snapshot documents Sanguicord <strong>v${docs.version}</strong> for Blood <strong>${docs.toolchain}</strong> and Discord API v10. ${docs.declarations?'This edition includes runnable examples and public declarations. Full source listings are available in the offline documentation with the repository.':'Its examples, source listings, and searchable index travel with this file.'}</p>
        <div class="quick-links">${pageLink('api',docs.api.length+' public symbols')}${pageLink('events',docs.events.length+' events')}${pageLink('endpoints',paths.length+' endpoints')}</div>`
      break
    case 'licenses':
      host.innerHTML = Object.entries(docs.licenses).map(([name,license])=>`<details><summary>${escapeHTML(name)}${icon('chevron-down',16)}</summary><pre>${escapeHTML(license)}</pre></details>`).join('')
      break
    default: throw new Error('Unrecognized page component '+slot)
  }
}

function toMarkdown(entry) {
  if (entry.custom) return entry.source
  const fence = (code,lang='blood')=>'```'+lang+'\n'+code+'\n```'
  const fields = {
    playground:()=>docs.snippets.map(s=>'### '+demos[s.name][0]+'\n\n'+fence(s.code)).join('\n\n'),
    features:()=>['first-bot','commands','messages','rest'].map(k=>'- ['+pages.get(k).title+'](#/'+k+')').join('\n'),
    packages:()=>'[Core](core/package.blood) · [Native transport](live/package.blood)',
    samples:()=>examples.map(([file,title,desc])=>'- ['+title+']('+file+') — '+desc).join('\n'),
    versions:()=>'Sanguicord v'+docs.version+' · Blood '+docs.toolchain+' · Discord API v10',
    licenses:()=>Object.entries(docs.licenses).map(([name,text])=>'### '+name+'\n\n'+fence(text,'text')).join('\n\n'),
    events:()=>docs.events.map(e=>'- `'+e.name+'` → `Client.'+e.hook+'` ('+e.type+')').join('\n'),
    endpoints:()=>paths.map(e=>'- `'+e.method+' '+e.path+'` → `'+e.name+'`').join('\n'),
    api:()=>docs.api.map(s=>'- `'+s.name+'` — `'+s.sig+'`').join('\n'),
    intents:()=>fence($('.calc-code code',page).textContent),
    permissions:()=>fence($('.calc-code code',page).textContent)
  }
  return '# '+entry.title+'\n\n'+entry.source.replace(/\{\{(\w+)\}\}/g,(_,name)=>fields[name]())
}

const topicLink = p=>`<a href="#/${p.id}" data-nav="${p.id}">${icon(p.icon,16)}${escapeHTML(p.title)}</a>`
$('#nav').innerHTML = groups.map(group=>`<div class="nav-group">
  <div class="group-title">${group}</div>${docs.pages.filter(p=>p.group===group).map(topicLink).join('')}</div>`).join('')
$('#version-panel').innerHTML = `<strong>${icon('check',16)} Sanguicord v${docs.version}</strong>
  <span>Blood ${docs.toolchain} · Discord v10</span>
  <a href="#/about">${icon('info',16)}About this release</a>
  <a href="#/installation">${icon('download',16)}Installation</a>`
$('#page-options').innerHTML = `<button data-copy="page">${icon('copy',16)}<span>Copy Markdown</span></button>
  <button data-copy="link">${icon('link',16)}Copy page link</button>
  <button id="print">${icon('file-text',16)}Print or save PDF</button>`
$$('[data-icon]').forEach(n=>n.innerHTML = icon(n.dataset.icon,n.dataset.icon==='chevron-down'?14:n.classList.contains('icon-only')?19:16))

function mountFooter(entry) {
  const pos = docs.pages.indexOf(entry)
  const next = docs.pages[pos+1]
  const prev = docs.pages[pos-1]
  const order = pos<0 ? `<a href="#/${entry.id==='source'&&!isDeclaration(entry.file)?'examples':'api'}">${icon('arrow-left')}${entry.id==='source'&&!isDeclaration(entry.file)?'Examples':'API reference'}</a>`
    : `${prev ? `<a href="#/${prev.id}">${icon('arrow-left')}<span><small>Previous</small>${prev.title}</span></a>` : ''}
       ${next ? `<a class="next" href="#/${next.id}"><span><small>Next</small>${next.title}</span>${icon('arrow-right')}</a>` : ''}`
  $('#footer').innerHTML = `<nav class="pager" aria-label="Previous and next pages">${order}</nav>
    <div class="footnote"><span>Sanguicord v${docs.version}</span><a href="#/about#third-party-notices">Third-party notices</a><button class="quiet to-top">Back to top ${icon('arrow-up',14)}</button></div>`
}

function mountToc(entry,path) {
  const header = $('h1',page)
  header.id = 'overview'
  const headings = $$('h2[id],h3[id]',page)
  const toc = [header,...headings].map((h,i)=>{
    const label = i===0 ? (entry.custom?'Overview':entry.title) : h.textContent
    const href = '#/'+path+'#'+h.id
    if (i!==0) h.insertAdjacentHTML('beforeend',`<a class="anchor" aria-label="Link to ${escapeHTML(label)}" href="${href}">${icon('link',16)}</a>`)
    return `<a class="toc-item ${h.tagName==='H3'?'sub':''}" href="${href}" data-for="${h.id}">${escapeHTML(label)}</a>`
  }).join('')
  const shortcuts = `<div class="rail-extras">
    ${external('https://blood-lang.org/','Blood language')}
    ${external('https://docs.discord.com/developers/intro','Discord docs')}
  </div>`
  const related = ['api','events','endpoints','permissions'].filter(id=>id!==entry.id)
  $('#rail').innerHTML = headings.length ? `<div class="toc-label">${icon('text-align-start',16)}On this page</div><nav aria-label="Sections">${toc}</nav>${shortcuts}` :
    `<div class="toc-label">${icon('book-open',16)}Related pages</div><nav aria-label="Related pages">${related.map(id=>`<a class="toc-item" href="#/${id}">${pages.get(id).title}</a>`).join('')}</nav>${shortcuts}`
  $('#mobile-toc').open = false
  $('#mobile-toc').hidden = !headings.length || entry.id==='intro'
  $('#mobile-toc nav').innerHTML = toc
}

let sections = []
function scrollSpy() {
  let current = 'overview'
  for (const section of sections) {
    if (section.getBoundingClientRect().top > 130) break
    current = section.id
  }
  if (scrollY>0 && scrollY+innerHeight+4 >= document.documentElement.scrollHeight && sections.length) current = sections.at(-1).id
  for (const item of $$('.toc-item[data-for]')) {
    if (item.dataset.for===current) item.setAttribute('aria-current','location')
    else item.removeAttribute('aria-current')
  }
}
function jump(anchor) {
  $('#mobile-toc').open=false
  const heading = document.getElementById(anchor)
  const previous = $('.line-focus',page)
  if (previous) previous.classList.remove('line-focus')
  if (heading && page.contains(heading) && /^L\d+$/.test(anchor)) {
    heading.classList.add('line-focus')
    heading.scrollIntoView({block:'center'})
  } else if (heading && page.contains(heading) && anchor!=='overview') heading.scrollIntoView({block:'start'})
  else window.scrollTo(0,0)
  scrollSpy()
}

function mountRoute() {
  const [slug,anchor=''] = (location.hash.startsWith('#/')?location.hash.slice(2):'intro').split('#')
  const [path,query] = slug.split('?')
  const params = new URLSearchParams(query)
  closeMenu()
  closePopovers()
  if (currentPath===slug) return jump(anchor)
  const name = path.slice(path.indexOf('/')+1)
  let entry
  if (path.startsWith('api/') && api.has(name)) entry = symbolPage(api.get(name))
  else if (path.startsWith('source/') && Object.hasOwn(docs.files,name)) entry = sourcePage(name)
  else if (pages.has(path)) entry = pages.get(path)
  else entry = {id:'missing',title:'Page not found',group:'Docs',custom:true,source:'Page not found',
    html:`<h1>Page not found</h1><p>Check the link or search for a guide or public symbol.</p>${pageLink('intro','Back to the introduction')}`}
  active = entry
  currentPath = slug
  document.title = entry.title+' · Sanguicord Docs'
  const tab = restPages.includes(entry.id)||isDeclaration(entry.file) ? 'api' : entry.id==='examples'||entry.file?.startsWith('examples/') ? 'examples' : 'docs'
  for (const a of $$('[data-nav],[data-tab]')) {
    if (a.dataset.nav===entry.id || a.dataset.tab===tab) a.setAttribute('aria-current','page')
    else a.removeAttribute('aria-current')
  }
  const nav = $('#nav a[aria-current]')
  if (nav && nav.offsetParent) {
    const rect=nav.getBoundingClientRect()
    if (rect.bottom>innerHeight-12 || rect.top<73) $('#sidebar').scrollTop+=rect.top-innerHeight/2
  }
  const target = entry.custom ? entry.id==='api'||isDeclaration(entry.file)?'api':entry.file?.startsWith('examples/')?'examples':'intro' : docs.pages.find(p=>p.group===entry.group).id
  $('#crumbs').innerHTML = `<a href="#/${target}">${entry.group}</a>${icon('chevron-right',14)}<span>${escapeHTML(entry.title)}</span>`
  $('.page-actions #copy-page span:last-child').textContent = entry.file?'Copy file':'Copy page'
  $('#copy-page').title = entry.file?'Copy file':'Copy page as Markdown'
  $('#page-options [data-copy="page"] span').textContent = isDeclaration(entry.file)?'Copy declarations':entry.file?'Copy source':'Copy Markdown'
  page.className = 'page-'+entry.id
  page.innerHTML = (entry.custom||entry.id==='intro'?'':`<h1>${escapeHTML(entry.title)}</h1>`)+entry.html
  if (entry.id==='intro') intro()
  for (const pre of $$('pre:not(.codebox pre)',page)) {
    const code = $('code',pre)
    if (!code) continue
    const language = code.className.replace('language-','')||'text'
    pre.outerHTML = codeBlock(code.textContent,language)
  }
  // Make exact symbol references in the plain guides navigable without
  // changing their Markdown or linking arbitrary words in prose.
  for (const code of $$(':is(p,li,td)>code',page)) {
    const name=code.textContent.replace(/^sanguicord\./,'').replace(/\(\)$/,'')
    if (api.has(name)) code.outerHTML=`<a href="#/api/${name}">${code.outerHTML}</a>`
  }
  for (const slot of $$('[data-slot]',page)) mountSlot(slot,entry,params)
  for (const note of $$('blockquote',page)) note.insertAdjacentHTML('afterbegin',icon('triangle-alert',19))
  const demo = params.get('demo')
  const docPath = page.querySelector('.playground') && Object.hasOwn(demos,demo) ? path+'?demo='+demo : path
  mountToc(entry,entry.id==='missing'?'intro':docPath)
  sections = $$('h2[id],h3[id]',page)
  mountFooter(entry)
  if (document.activeElement?.closest('a') && !document.activeElement.closest('header')) $('#content').focus({preventScroll:true})
  jump(anchor)
  if (anchor) document.fonts.ready.then(()=>{if (active===entry && location.hash.endsWith('#'+anchor)) jump(anchor)})
}
const theme = $('#theme')
function setTheme(next) {
  document.documentElement.dataset.theme = next
  const label = next==='light'?'dark':'light'
  theme.innerHTML = icon(next==='light'?'moon':'sun',19)
  theme.title = 'Switch to '+label+' mode'
  theme.setAttribute('aria-label',theme.title)
  $('meta[name=theme-color]').content = next==='light'?'#ffffff':'#0b0b0d'
}
setTheme(document.documentElement.dataset.theme)
theme.onclick = () => {
  const next = document.documentElement.dataset.theme==='dark'?'light':'dark'
  setTheme(next)
  try { localStorage.setItem('sanguicord-theme',next) } catch {}
}

const drawer = $('#sidebar')
const narrow = matchMedia('(max-width: 899px)')
function closeMenu() {
  document.body.classList.remove('drawer-open')
  $('#nav-toggle').setAttribute('aria-expanded','false')
  $('#scrim').hidden = true
  $('#content').inert=false
  $('#header').inert=false
  drawer.inert=narrow.matches
}
function openMenu() {
  drawer.inert=false
  $('#scrim').hidden = false
  document.body.classList.add('drawer-open')
  $('#nav-toggle').setAttribute('aria-expanded','true')
  $('#content').inert = true
  $('#header').inert = true
  $('#nav-close').focus()
  $('#nav [aria-current]')?.scrollIntoView({block:'nearest'})
}
$('#nav-toggle').onclick = openMenu
$('#nav-close').onclick = $('#scrim').onclick = () => { closeMenu(); $('#nav-toggle').focus() }
narrow.addEventListener('change',closeMenu)
function closePopovers() {
  for (const pop of $$('[popover]:popover-open')) pop.hidePopover()
}
$$('[popovertarget]').forEach(button=>{
  const pop = document.getElementById(button.getAttribute('popovertarget'))
  pop.addEventListener('beforetoggle',ev=>{
    if (ev.newState==='open') {
      const rect = button.getBoundingClientRect()
      pop.style.top = rect.bottom+8+'px'
      pop.style.left = Math.max(12,Math.min(innerWidth-238,pop.id==='page-options'?rect.right-224:rect.left))+'px'
    }
  })
})
$('#print').onclick = () => {closePopovers(); window.print()}
$('#skip').onclick = e=>{ e.preventDefault(); $('#content').focus() }
let toastTimer
function toast(text) {
  const bar=$('#toast')
  clearTimeout(toastTimer)
  bar.innerHTML=icon('check',16)+escapeHTML(text)
  bar.classList.add('show')
  toastTimer = setTimeout(()=>bar.classList.remove('show'),2100)
}
async function copyText(value,message) {
  let ok = false
  try { await navigator.clipboard.writeText(value); ok = true }
  catch {
    const field = document.createElement('textarea')
    field.value = value
    field.className='copy-target'
    document.body.append(field)
    field.select()
    try { ok = document.execCommand('copy') } catch {}
    field.remove()
  }
  if (ok) toast(message)
  else {
    const field = $('#clipboard textarea')
    field.value = value
    $('#clipboard').showModal()
    field.select()
  }
}
function copyPage() { copyText(toMarkdown(active),isDeclaration(active.file)?'Declarations copied':active.file?'Source copied':'Page copied as Markdown') }
$('#copy-page').onclick = copyPage
document.addEventListener('click',ev=>{
  const wrap=ev.target.closest('.wrap')
  if (wrap) {
    const box=wrap.closest('.codebox,.playground')
    const enabled=box.classList.toggle('wrapped')
    wrap.setAttribute('aria-pressed',String(enabled))
    wrap.title=enabled?'Disable line wrapping':'Wrap lines'
    return
  }
  const button = ev.target.closest('[data-copy]')
  if (button) {
    closePopovers()
    if (button.dataset.copy==='page') copyPage()
    if (button.dataset.copy==='code') copyText($('pre code',button.closest('.codebox,.playground')).textContent,'Code copied')
    if (button.dataset.copy==='link') copyText(location.href,'Page link copied')
    if (button.dataset.copy==='mask') copyText($('output',button.closest('.calc')).value,'Mask copied')
    return
  }
  if (ev.target.closest('.to-top')) {
    if (location.hash.includes('#',1)) location.hash = location.hash.split('#').slice(0,2).join('#')
    else jump()
  }
  const a = ev.target.closest('a[href^="#/"]')
  if (a && !ev.defaultPrevented && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && !ev.altKey) {
    closeMenu()
    closePopovers()
    if (location.hash===a.hash) { ev.preventDefault(); mountRoute() }
  }
})
window.addEventListener('hashchange',mountRoute)
window.addEventListener('scroll',scrollSpy,{passive:true})
window.addEventListener('resize',()=>{ closePopovers(); scrollSpy() })

// Search titles, guide sections, dispatch names, signatures, and REST paths in
// memory. Empty queries surface good starting points even on a first visit.
const search = $('#search'), query = $('#query'), hits = $('#hits')
const index = []
function addHit(title,detail,href,glyph,body='') {
  index.push({title,detail,href,glyph,label:compact(title),all:compact(title+' '+body)})
}
for (const p of docs.pages) {
  const sections = p.source.split(/^#{2,3} .*$/m)
  addHit(p.title,p.group,'#/'+p.id,p.icon,sections[0])
  p.toc.forEach((h,i)=>addHit(h.label,p.title,'#/'+p.id+'#'+h.id,'hash',sections[i+1]||''))
}
for (const e of docs.events) addHit(e.name,'Gateway event · '+e.type,'#/api/Client.'+e.hook,'activity',e.hook+' '+e.type)
for (const item of docs.api) addHit(item.name,
  item.method?item.method+' '+item.path:kindNames[item.kind]+' · '+item.file,'#/api/'+item.name,
  item.method?'route':item.kind==='fn'?'braces':item.kind==='const'?'binary':'box',
  [item.sig,item.method,item.path,describe(item)].join(' '))
const defaults = ['installation','first-bot','commands','api/Client','events','endpoints'].map(id=>index.find(item=>item.href==='#/'+id))
let selected = 0
function selectHit(idx) {
  const items = $$('[role=option]',hits)
  if (!items.length) { query.removeAttribute('aria-activedescendant');return }
  selected = (idx+items.length)%items.length
  items.forEach((el,i)=>el.setAttribute('aria-selected',i===selected))
  const row = items[selected]
  query.setAttribute('aria-activedescendant',row.id)
  if (row.offsetTop<hits.scrollTop) hits.scrollTop=row.offsetTop
  if (row.offsetTop+row.offsetHeight>hits.scrollTop+hits.clientHeight) hits.scrollTop=row.offsetTop+row.offsetHeight-hits.clientHeight
}
function searchFor(value) {
  const raw = value.trim().toLowerCase().replace(/^sanguicord\./,'')
  const phrase=compact(raw)
  if (!phrase) return defaults
  const words=raw.split(/\s+/).map(compact).filter(Boolean)
  const scored = []
  for (const item of index) {
    if (!words.every(word=>item.all.includes(word))) continue
    const score = item.title.toLowerCase()===raw?0:item.label===phrase?1:item.label.startsWith(phrase)?2:
      item.label.includes(phrase)?3:words.every(w=>item.label.includes(w))?4:item.all.includes(phrase)?5:6
    scored.push({item,score})
  }
  return scored.sort((a,b)=>a.score-b.score || a.item.title.length-b.item.title.length).map(s=>s.item)
}
function renderHits() {
  const results = searchFor(query.value)
  hits.innerHTML = results.length ? results.slice(0,40).map(({title,detail,href,glyph},i)=>
    `<a role="option" aria-selected="false" tabindex="-1" href="${href}" id="hit-${i}">${icon(glyph,18)}
      <span><strong>${escapeHTML(title)}</strong><small>${escapeHTML(detail)}</small></span>${icon('corner-down-left',15)}</a>`).join('')
    : '<div class="empty">No results. Try a type, event name, or REST path.</div>'
  $('#matches').textContent = compact(query.value) ? results.length+' result'+(results.length===1?'':'s') : 'Suggested'
  hits.scrollTop=0
  selectHit(0)
}
function startSearch() {
  closeMenu()
  closePopovers()
  query.value=''
  if (!search.open) search.showModal()
  renderHits()
  query.focus()
}
$('#search-open').onclick=startSearch
$('#search-close').onclick=()=>search.close()
if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#shortcut').textContent='⌘ K'
query.oninput=renderHits
hits.onclick = e=>{ if (e.target.closest('a')) search.close() }
search.onclick = e=>{ if (e.target===search) search.close() }
document.addEventListener('keydown',e=>{
  if (e.isComposing || $('#clipboard').open) return
  const typing = e.target.closest('input,textarea,select,[contenteditable="true"]')
  if (((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='k') ||
      (e.key==='/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey)) {
    e.preventDefault()
    if (search.open) search.close()
    else startSearch()
  } else if (search.open && e.target===query) {
    if (e.key==='ArrowDown' || e.key==='ArrowUp') {
      e.preventDefault()
      selectHit(selected+(e.key==='ArrowDown'?1:-1))
    } else if (e.key==='Enter') {
      e.preventDefault()
      $('[aria-selected="true"]',hits)?.click()
    }
  } else if (e.key==='Escape' && document.body.classList.contains('drawer-open')) $('#nav-close').click()
})
mountRoute()
