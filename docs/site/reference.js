const compact = input => input.toLowerCase().replace(/^sanguicord\./,'').replace(/[^a-z0-9]/g,'')
const contains = (label, query) => {
  const clean = compact(label)
  return query.toLowerCase().replace(/^sanguicord\./,'').trim().split(/\s+/).every(word => clean.includes(compact(word)))
}
const kindNames = {struct:'Struct',enum:'Enum',fn:'Function',const:'Constant'}
const common = ['Client','Client.new','Action','Message','MessageCreate','Interaction','Command','Embed',
  'Button','Intents','Context','gateway.Session','rest.Request','live.RestClient','live.login']
const describe = item => item.summary

function relevantGuide(item) {
  const n = item.name
  if (item.method || /^(rest\.|live\.RestClient)/.test(n)) return 'rest'
  if (/^(Interaction\.(?:target_|.*_option)|Resolved|OptionValue|Command|Choice|Argument|Client\.on_(?:command|autocomplete)|ApplicationId\.(?:commands|delete_command|replace_commands))/.test(n)) return 'commands'
  if (/^(?:UserId|RoleId|ChannelId)\.mention$/.test(n)) return 'messages'
  if (/^(?:User|Guild|Channel|Application|Member|WebhookId|History|Invite)/.test(n) && item.kind==='fn') return n.endsWith('.permissions_for')?'permissions':'rest'
  if (n.startsWith('permissions.')) return 'permissions'
  if (/^(Context|State|Cache)/.test(n)) return 'cache'
  if (/^(live\.|gateway\.|Gateway|Ready|Status|Shard)/.test(n)) return 'gateway'
  if (n==='Client.command' || n==='Client.registrations') return 'commands'
  if (/^(Interaction|Deferred|Modal|Visibility|TextInput|Client\.on_(button|modal|select|interaction))/.test(n)) return 'interactions'
  if (/^(Panel|Layout|Menu|Media|Spacing|Accessory|RowItem|Client\.on_menu_action)/.test(n)) return 'components'
  if (/^(Message|Embed|Button|Reply|Poll|Attachment|Select|Upload)/.test(n)) return 'messages'
  if (/^(Client|Action|Prepared|Event|Intents)/.test(n)) return 'client'
  return 'events'
}

function symRow(item) {
  const detail = item.path ? item.method+' '+item.path : describe(item) || item.sig
  return `<a class="sym-row" href="#/api/${item.name}">
    <span class="kind k-${item.kind}">${kindNames[item.kind]}</span>
    <span><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(detail)}</small></span>${icon('chevron-right',16)}</a>`
}
function routeRow(item) {
  return `<a href="#/api/${item.name}" class="route-row">
    <span class="method m-${item.method}">${item.method}</span>
    <span><strong>${escapeHTML(item.path)}</strong><small>${item.name.slice('rest.routes.'.length)}</small></span>${icon('chevron-right',16)}</a>`
}
function eventRow(item) {
  return `<div class="event-row" tabindex="-1"><span>${item.name}</span>${symbolLink('Client.'+item.hook,item.hook)}${symbolLink(item.type)}</div>`
}

function mountList(host,id,params) {
  const indexes = {
    api:{items:docs.api, placeholder:'Filter symbols or signatures…', options:['All kinds',...Object.values(kindNames)],
      order:item=>common.includes(item.name)?common.indexOf(item.name):common.length,
      haystack:item=>item.name+' '+item.sig,kind:item=>kindNames[item.kind],render:symRow},
    endpoints:{items:paths,placeholder:'Find a route or builder…', options:['All methods',...new Set(paths.map(i=>i.method).sort())],
      haystack:item=>item.method+' '+item.path+' '+item.name,kind:item=>item.method,render:routeRow},
    events:{items:docs.events,placeholder:'Find an event, handler, or type…',options:[],
      haystack:item=>item.name+' '+item.hook+' '+item.type,render:eventRow}
  }
  const spec = indexes[id]
  host.innerHTML = filterBox(spec.placeholder,spec.options)
  const input = $('input',host)
  const select = $('select',host)
  const meta = $('.result-meta',host)
  const list = $('.results',host)
  const more = document.createElement('button')
  more.className = 'btn secondary show-more'
  host.append(more)
  const limit = 40
  let shown = limit
  input.value = params.get('q') || ''
  if (select && spec.options.includes(params.get('kind'))) select.value = params.get('kind')
  function render() {
    const query = input.value.trim()
    const rows = spec.items.filter(item => (!select?.selectedIndex || select.value===spec.kind(item)) && contains(spec.haystack(item),query))
    if (spec.order) rows.sort((a,b) => {
      const score = item => query && compact(item.name) === compact(query) ? -2 :
        query && contains(item.name,query) ? -1 : spec.order(item)
      return score(a)-score(b)
    })
    meta.textContent = rows.length.toLocaleString('en') + ' of ' + spec.items.length + ' ' + ({api:'symbols',events:'events',endpoints:'endpoints'})[id]
    more.hidden = rows.length <= shown
    more.textContent = 'Show '+Math.min(rows.length-shown,limit)+' more'
    list.innerHTML = (rows.length && id==='events'?'<div class="event-row table-head"><span>Dispatch</span><span>Handler</span><span>Payload</span></div>':'') +
      (rows.length ? rows.slice(0,shown).map(spec.render).join('') :
        '<div class="empty">No results. Try a shorter query or <button class="reset">reset filters</button>.</div>')
    const reset = $('.reset',list)
    if (reset) reset.onclick = () => {
      input.value = ''
      if (select) select.selectedIndex = 0
      update()
      input.focus()
    }
  }
  function update() {
    shown = limit
    const params = new URLSearchParams()
    if (input.value) params.set('q',input.value)
    if (select?.selectedIndex) params.set('kind',select.value)
    history.replaceState(null,'','#/'+id+(params.size?'?'+params:''))
    currentPath = location.hash.slice(2)
    render()
  }
  more.onclick = () => {
    shown += limit
    render()
    list.children[shown-limit+(id==='events'?1:0)]?.focus({preventScroll:true})
  }
  input.oninput = update
  if (select) select.onchange = update
  input.onkeydown = e => { if (e.key==='Enter') $('a',list)?.click() }
  render()
}

function symbolPage(item) {
  const op=opFor(item)
  const members = docs.api.filter(a=>a.name.startsWith(item.name+'.'))
  const separator = item.name.lastIndexOf('.')
  const parent = item.name.slice(0,separator)
  const owner = separator > 0 && api.has(parent) ? parent : null
  const label = item.name.slice(separator+1)
  const ns = 'sanguicord.'+(owner ? parent.slice(0,parent.lastIndexOf('.')+1) : separator > 0 ? parent+'.' : '')
  const related = docs.events.filter(e=>e.type===item.name || 'Client.'+e.hook===item.name)
  const signature = item.sig + (item.value ? ' = '+item.value : '')
  const guide = relevantGuide(item)
  const detail = describe(item)
  const fields = item.fields || []
  const fieldsTitle = item.kind==='struct'?'Public fields':'Variants'
  const example = docs.snippets.find(s=>s.symbols.includes(item.name))
  const text = [
    `# sanguicord.${item.name}`,detail,
    '```blood\n'+signature+'\n```',
    item.path ? item.method+' /api/v10'+item.path : '',
    op ? operationText(op) : '',
    fields.length ? '## '+fieldsTitle+'\n\n'+fields.map(f=>'- `'+f+'`').join('\n') : '',
    example ? '## Example\n\n```blood\n'+example.code+'\n```' : '',
    members.length ? '## Methods\n\n'+members.map(m=>'- `'+m.sig+'`').join('\n'):'',
    isDeclaration(item.file) ? 'Public declarations in '+item.file : 'Source: '+item.file+':'+item.line
  ].filter(Boolean).join('\n\n')
  const path = item.path && `<div class="api-route"><span class="method m-${item.method}">${item.method}</span><code>/api/v10${escapeHTML(item.path)}</code></div>`
  const routeNote = item.credential ? '<p>This builder uses a separate path credential. Keep the token out of logs and diagnostics.</p>' : ''
  const html = `<div class="symbol-top"><span class="kind k-${item.kind}">${kindNames[item.kind]}</span>
      <span>${escapeHTML(ns)}</span></div>
    <h1 class="api-title">${owner?symbolLink(owner,parent.split('.').at(-1))+'.':''}${escapeHTML(label)}</h1>
    <p>${escapeHTML(detail).replace(/\b[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+\b/g,n=>api.has(n)&&n!==item.name?symbolLink(n):n)}</p>
    ${path||''}${routeNote}
    <figure class="codebox declaration"><figcaption><span>${icon('code-xml',16)}Blood</span>${copyButton('Copy signature')}</figcaption>
      <pre><code>${highlight(signature,'blood',true)}</code></pre>
    </figure>
    <div class="related">${sourceLink(item.file,item.line)}${pageLink(guide)}</div>
    ${op?renderOperation(op):''}
    ${related.length?heading('events','Gateway events')+`<div class="results">${related.map(eventRow).join('')}</div>`:''}
    ${fields.length?heading('fields',fieldsTitle)+`<ul class="fields">${fields.map(f=>`<li><code>${highlight(f,'blood',true)}</code></li>`).join('')}</ul>`:''}
    ${example?heading('example','Example')+codeBlock(example.code)+`<div class="related">${sourceLink('examples/playground.blood')}
      <a class="inline-link try-link" href="#/examples?demo=${example.name}#interactive-examples">Try this example ${icon('arrow-right',14)}</a></div>` : ''}
    ${members.length ? heading('methods','Methods') + `<div data-slot="methods">${members.length>10?filterBox('Filter methods…'):'<div class="results"></div>'}</div>`:''}`
  return {id:'api',title:item.name,group:'API reference',html,source:text,members,custom:true}
}

function mountMethods(host,entry) {
  const input = $('input',host)
  const render = () => {
    const rows = entry.members.filter(m=>contains(m.name,input?.value || ''))
    $('.results',host).innerHTML = rows.map(symRow).join('') || '<div class="empty">No methods match.</div>'
    if (input) $('.result-meta',host).textContent = rows.length + ' of ' + entry.members.length + ' methods'
  }
  if (input) input.oninput = render
  render()
}

function sourcePage(file) {
  const text = docs.files[file]
  const lang = file.endsWith('.blood')?'blood':file.endsWith('.json')?'json':'text'
  const code = codeBlock(text,lang,file,true)
  const title = file.split('/').at(-1)
  const group = isDeclaration(file) ? 'Public declarations' : 'Source'
  const entries = docs.api.filter(s=>s.file===file)
  const html = `<h1 class="source-title">${escapeHTML(title)}</h1><p class="source-meta">${group} · ${escapeHTML(file)} · ${text.split('\n').length} lines</p>
    ${entries.length ? `<details class="file-index"><summary>${entries.length} public declarations ${icon('chevron-down',16)}</summary>
      <div>${entries.map(s=>symbolLink(s.name)).join('')}</div></details>`:''}
    <div class="file-body">${code}</div>`
  return {id:'source',title,group,html,source:text,custom:true,file}
}

function mountBits(host,id) {
  const intents = id==='intents'
  const bits = docs[id]
  const start = intents ? ['guilds','guild_messages','message_content'] : ['VIEW_CHANNEL','READ_MESSAGE_HISTORY','SEND_MESSAGES']
  const warning = intents ? ['guild_presences','guild_members','message_content'] : ['ADMINISTRATOR']
  const warnLabel = intents ? 'Privileged':'Grants all'
  host.innerHTML = `<div class="calc">
    <div class="calc-head"><span>${intents?'Intent mask':'Permissions'}</span>
      <output aria-label="Bitmask"></output><button type="button" class="icon-only" data-copy="mask" title="Copy mask" aria-label="Copy mask">${icon('copy',16)}</button></div>
    <div class="settings">
      <button class="quiet ping">${icon('bot',15)}Ping bot</button><button class="quiet none">Clear all</button>
      <span class="count"></span></div>
    <div class="bits">${bits.map(({name,bit})=>`<label>
      <input type="checkbox" value="${name}" data-bit="${bit}">
      <span>${name}${warning.includes(name)?` <small>${warnLabel}</small>`:''}</span>
    </label>`).join('')}</div>
    <div class="calc-code"></div></div>`
  const flags = $$('input',host)
  const recalc = () => {
    const selected = flags.filter(f=>f.checked)
    const mask = selected.reduce((total,f)=>total | (1n << BigInt(f.dataset.bit)),0n)
    $('output',host).value = String(mask)
    $('.count',host).textContent = selected.length+' selected'
    const code = intents ? (selected.length ?
      'let bot = sanguicord.Client.new(\n'+selected.map(f=>'    '+f.value+': true,').join('\n')+'\n)' :
      'let bot = sanguicord.Client.new(sanguicord.Intents {})')
      : selected.length ? 'let permissions = '+selected.map(f=>'sanguicord.permissions.'+f.value).join('\n    | ') : 'let permissions: u64 = 0'
    $('.calc-code',host).innerHTML = codeBlock(code,'blood','Blood')
  }
  const reset = list => {
    flags.forEach(f=>f.checked = list.includes(f.value))
    recalc()
  }
  $('.ping',host).onclick = () => reset(start)
  $('.none',host).onclick = () => reset([])
  host.onchange = recalc
  reset(start)
}
