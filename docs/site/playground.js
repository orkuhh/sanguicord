// These are the only three imports permitted by build.mjs. A fresh instance
// gives every replay a separate heap and a single, finite input stream.
let compiled
async function compilePlayground() {
  const packed = Uint8Array.from(atob($('#blood-wasm').textContent),c=>c.charCodeAt(0))
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'))
  return WebAssembly.compile(await new Response(stream).arrayBuffer())
}
async function runBlood(frame) {
  if (!compiled) compiled = compilePlayground().catch(err => { compiled = undefined; throw err })
  const module = await compiled
  let cursor = 0
  const input = new TextEncoder().encode(JSON.stringify(frame))
  const output = []
  const exit = new Error('exit')
  const instance = new WebAssembly.Instance(module,{wasi_snapshot_preview1:{
    fd_read(fd,vec,n,actual) {
      if (fd !== 0) return 8
      const buf = instance.exports.memory.buffer
      const view = new DataView(buf)
      const start = cursor
      for (let i=0; i<n && cursor<input.length; i++) {
        const base = vec + i*8
        const part = input.subarray(cursor,cursor+view.getUint32(base+4,true))
        new Uint8Array(buf,view.getUint32(base,true),part.length).set(part)
        cursor += part.length
      }
      view.setUint32(actual,cursor-start,true)
      return 0
    },
    fd_write(fd,vec,n,actual) {
      if (fd !== 1 && fd !== 2) return 8
      const buf = instance.exports.memory.buffer
      const view = new DataView(buf)
      let total = 0
      for (let i=0; i<n; i++) {
        const base = vec + i*8
        const len = view.getUint32(base+4,true)
        if (fd === 1) output.push(new Uint8Array(buf,view.getUint32(base,true),len).slice())
        total += len
      }
      view.setUint32(actual,total,true)
      return 0
    },
    proc_exit(code) {
      if (code !== 0) throw new Error('Blood exited with code ' + code)
      throw exit
    }
  }})
  try { instance.exports._start() }
  catch (error) { if (error !== exit) throw error }
  return new Blob(output).text()
}

const demos = {
  ping: ['Message','message-square','Message','!ping','first-bot'],
  hello: ['Slash command','terminal','Username','Lin','commands'],
  card: ['Embed','layers','Username','Lin','messages'],
  button: ['Button','mouse-pointer-click','Button ID','wave','interactions']
}
function demoFrame(name,input,bot) {
  const user = {id:'9',username:'Lin',bot}
  if (name==='ping') {
    return {op:0,s:2,t:'MESSAGE_CREATE',d:{id:'12',channel_id:'42',author:user,content:input}}
  }
  const button = name==='button'
  if (!button) user.username = input || 'Lin'
  return {op:0,s:2,t:'INTERACTION_CREATE',d:{
    id:'81',token:'offline.fake',application_id:'42',type:button?3:2,user,
    data:button?{component_type:2,custom_id:input}:{name,type:1}
  }}
}

function displayReply(raw) {
  if (!raw) return `<div class="ignored">${icon('circle-dot')}<strong>Ignored</strong> No outgoing request.</div>`
  const start = raw.indexOf('\n')
  const route = raw.slice(0,start)
  const json = JSON.parse(raw.slice(start+1))
  const msg = json.data || json
  const card = msg.embeds?.[0]
  const button = msg.components?.[0]?.components?.[0]
  return `<div class="chat">
      <div class="avatar">${$('.brand svg').outerHTML}</div>
      <div><div class="sender">Sanguicord <span>APP</span>${msg.flags & 64 ? '<small>Only you can see this</small>':''}</div>
      ${msg.content ? `<div class="chat-text">${escapeHTML(msg.content)}</div>` : ''}
      ${card?`<div class="embed"><strong>${escapeHTML(card.title)}</strong><div>${escapeHTML(card.description)}</div></div>`:''}
      ${button?`<button class="wave">${escapeHTML(button.label)}</button>`:''}
      </div>
    </div>
    <details class="payload"><summary>${icon('chevron-right',15)} Request payload</summary>
      ${codeBlock(JSON.stringify(json,null,2),'json',route)}
    </details>`
}

function mountPlayground(host,initialDemo) {
  const tabs = docs.snippets.map(({name})=>
    `<button type="button" role="tab" id="demo-${name}" data-demo="${name}" aria-controls="snippet" aria-label="${demos[name][0]}">${icon(demos[name][1],16)}<span>${name==='hello'?'Slash<span class="tab-extra"> command</span>':demos[name][0]}</span></button>`)
  host.innerHTML = `<div class="playground">
    <div class="play-top"><div role="tablist" aria-label="Blood examples">${tabs.join('')}</div>${codeTools()}</div>
    <div id="snippet" role="tabpanel"></div></div>
    <div class="play-note">${icon('cpu',15)}<span>Runs locally with WebAssembly</span><a href="#/source/examples/playground.blood">View source ${icon('arrow-up-right',14)}</a></div>`
  const panel = $('#snippet',host)
  const buttons = $$('[role=tab]',host)
  function show(name,remember=true) {
    if (remember) {
      const id = active.id
      const key = id+(name==='ping'?'':'?demo='+name)
      const section = id==='intro'?'quick-example':'interactive-examples'
      try {
        history.replaceState(null,'','#/'+key+'#'+section)
        currentPath=key
      } catch { /* An embedded preview may not own its location. */ }
      for (const a of $$('.toc-item[data-for],#article .anchor')) {
        a.href='#/'+key+'#'+a.hash.split('#').at(-1)
      }
    }
    for (const tab of buttons) {
      const current = name===tab.dataset.demo
      tab.setAttribute('aria-selected',current)
      tab.tabIndex = current ? 0 : -1
    }
    const [label,,field,initial,guide] = demos[name]
    const code = docs.snippets.find(s=>s.name===name).code
    panel.setAttribute('aria-labelledby','demo-'+name)
    panel.innerHTML = `<pre tabindex="0" aria-label="${label} example"><code>${numbered(code)}</code></pre>
      <form class="runner">
        <label class="input-label">${field}<input aria-label="${field}" maxlength="64" spellcheck="false" autocomplete="off" value="${initial}"></label>
        ${name==='ping'?'<label class="bot-flag"><input type="checkbox"> Bot author</label>':''}
        <button type="submit" class="btn run">${icon('play',14)}Run example</button>
      </form>
      <div class="reply" aria-live="polite" hidden></div>`
    const input = $('.input-label input',panel)
    const form = $('form',panel)
    const run = $('.run',panel)
    const reply = $('.reply',panel)
    const bot = $('.bot-flag input',panel)
    const watch = () => { reply.hidden = true }
    form.oninput = watch
    form.onsubmit = async ev => {
      ev.preventDefault()
      run.disabled = true
      const frame = demoFrame(name,input.value,bot?.checked || false)
      try {
        const result = await runBlood(frame)
        if (!form.isConnected) return
        reply.innerHTML = displayReply(result)
        const wave = $('.wave',reply)
        if (wave) wave.onclick = () => {
          show('button')
          $('form',panel).requestSubmit()
          $('.run',panel).focus({preventScroll:true})
        }
      } catch {
        if (!form.isConnected) return
        reply.innerHTML = `<p>This browser couldn’t start the local Blood example. Use a current browser with WebAssembly and gzip support, or ${pageLink(guide,'read the guide')}.</p>`
      } finally { run.disabled = false }
      reply.hidden = false
      if (reply.getBoundingClientRect().bottom > innerHeight - 24) reply.scrollIntoView({block:'nearest'})
    }
  }
  buttons.forEach((tab,i)=>{
    tab.onclick = () => show(tab.dataset.demo)
    tab.onkeydown = ev => {
      const next = {ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:buttons.length-1}[ev.key]
      if (next === undefined) return
      ev.preventDefault()
      const chosen = buttons[(next+buttons.length)%buttons.length]
      chosen.click()
      chosen.focus()
    }
  })
  show(Object.hasOwn(demos,initialDemo)?initialDemo:'ping',false)
}
