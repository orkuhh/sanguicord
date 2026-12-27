import assert from 'node:assert/strict'
import { existsSync,copyFileSync,mkdtempSync,unlinkSync,rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join,resolve,delimiter } from 'node:path'
import { fileURLToPath,pathToFileURL } from 'node:url'
import { launchBrowser } from './browser.mjs'
import { checkSamples } from './snippets.mjs'
import { read } from './catalog.mjs'

const dir = fileURLToPath(new URL('.',import.meta.url))
process.chdir(resolve(dir,'../..'))
if (process.platform==='win32') {
  const hints = [join(process.env.LOCALAPPDATA || '', 'Programs/Blood/bin'),
    join(process.env.USERPROFILE || '', 'scoop/apps/llvm/current/bin')]
  process.env.PATH = [process.env.PATH,...hints.filter(existsSync)].join(delimiter)
}
const hosted = process.argv.includes('--public')
// Test a single downloaded file, away from the source checkout. A missing
// embedded asset must never be masked by a relative path that happens to exist.
const downloadDir = mkdtempSync(join(tmpdir(),'Sanguicord docs '))
const standalone = join(downloadDir,'Sanguicord.html')
copyFileSync(hosted?'build/public/index.html':'docs/index.html',standalone)
const documentUrl = pathToFileURL(standalone).href
const browser = await launchBrowser()
const failures = [], calculatorSamples = []
let data
try {
  const context = await browser.newContext({viewport:{width:1440,height:940},reducedMotion:'reduce',offline:true})
  const p = await context.newPage()
  const $ = sel=>p.locator(sel)
  const click = sel=>$(sel).click()
  const text = sel=>$(sel).textContent()
  const navigate = async id => {
    await p.evaluate(id=>{
      history.replaceState(null,'','#/'+id)
      dispatchEvent(new HashChangeEvent('hashchange'))
    },id)
    assert.equal(await $('#article h1').count(),1,'Page missing: '+id)
    assert.notEqual(await text('#article h1'),'Page not found',id)
  }
  const routeIs = async target=>p.waitForFunction(t=>location.hash==='#/'+t,target)
  p.setDefaultTimeout(7500)
  p.on('pageerror',err=>failures.push(err.message))
  p.on('request',req=>{
    if (/^https?:/.test(req.url())) failures.push('Network request to '+new URL(req.url()).origin)
    if (req.url().startsWith('file:') && req.url().split('#')[0]!==documentUrl) failures.push('External file dependency')
  })
  // Capture what would have been sent to the OS without modifying its clipboard.
  await p.addInitScript(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.copied=text}}})
  })
  await p.goto(documentUrl)
  await p.evaluate(async()=>document.fonts.ready)
  data = JSON.parse(await text('#catalog'))
  assert.equal(!!data.declarations,hosted)
  assert.equal(data.files.LICENSE,read('LICENSE'))
  assert.ok(data.pages.find(p=>p.id==='about').html.includes('href="#/source/LICENSE"'))
  const install = data.pages.find(p=>p.id==='installation')
  const version = read('workspace.blood').match(/toolchain: "([^"]+)"/)[1]
  assert.equal(data.toolchain,version)
  assert.ok(read('README.md').includes('Blood '+version+' '),'Update the README toolchain')
  assert.ok(install.source.includes('https://github.com/anomalyco/blood/releases/tag/v'+version+')'),'Update the quickstart release link')
  assert.ok(install.source.includes('toolchain: "'+version+'"'),'Update the standalone package toolchain')
  const pins = [...install.source.matchAll(/url: "https:\/\/github\.com\/orkuhh\/sanguicord\.git", rev: "([a-f0-9]{40})", path: "(core|live)"/g)]
  assert.deepEqual(pins.map(m=>m[2]).sort(),['core','live'])
  assert.equal(pins[0][1],pins[1][1],'Pin both SDK packages to the same revision')
  assert.match(install.source,/git clone https:\/\/github\.com\/orkuhh\/sanguicord\.git\ncd sanguicord/)
  assert.doesNotMatch(install.source,/repository is private|url: "REPOSITORY"|rev: "COMMIT"/)
  if (hosted) assert.ok(data.pages.find(p=>p.id==='testing').html.includes('https://github.com/orkuhh/sanguicord/blob/main/live/loopback_tests.blood'))
  for (const [file,source] of Object.entries(data.files)) {
    if (hosted && data.declarations.includes(file)) {
      assert.ok(source.startsWith('// Public declarations · '+file+'\n'))
      assert.doesNotMatch(source,/^\s*(?:priv |test |let |return )/m)
      assert.notEqual(source,read(file))
    } else {
      assert.equal(read(file)===source,true,'Rebuild the site after editing '+file)
      if (hosted) assert.match(file,/^(?:LICENSE|examples\/(?!.*_tests\.)(?:board\/)?\w+\.blood|(?:(?:core|live)\/)?package\.blood|workspace\.blood|blood-lint\.json|docs\/discord-api-spec-license\.txt)$/)
    }
  }
  if (hosted) {
    assert.equal(await $('link[rel="canonical"]').getAttribute('href'),'https://sanguicord.cc/')
    assert.equal(data.declarations.length,new Set(data.api.map(item=>item.file)).size)
    assert.equal(await $('meta[property="og:image"]').getAttribute('content'),'https://sanguicord.cc/banner.png')
    assert.ok(!Object.hasOwn(data.files,'live/worker.blood'))
  }
  assert.equal(await text('h1'),'Sanguicord')
  assert.equal(data.snippets.length,4)
  assert.ok(data.api.every(s=>s.summary && s.summary.length>12))
  const shapeNames = new Set(Object.keys(data.schema.shapes))
  for (const [,name] of JSON.stringify(data.schema).matchAll(/"ref":"([^"]+)"/g)) {
    assert.ok(shapeNames.has(name),'Missing REST schema '+name)
  }
  assert.ok(data.events.length>=79 && data.api.length>=924)
  assert.ok(data.api.filter(s=>s.path).length>=245)
  assert.equal(await $('#nav a').count(),data.pages.length)
  assert.ok(await p.evaluate(()=>[...document.fonts].every(font=>font.status==='loaded')))
  await click('#copy-page')
  const md = await p.evaluate(()=>window.copied)
  assert.ok(md.includes('pub fn ping()') && md.includes('pub fn card()') && !md.includes('{{playground}}'))
  await click('.play-top .copy')
  assert.equal(await p.evaluate(()=>window.copied),data.snippets[0].code)
  await click('#page-more')
  await click('[data-copy=link]')
  assert.equal(await p.evaluate(()=>window.copied),documentUrl)
  await click('#version')
  await click('#version-panel a[href="#/about"]')
  await routeIs('about')
  await click('.brand')
  await routeIs('intro')
  await click('.actions .primary')
  await routeIs('installation')
  await p.goBack()
  await routeIs('intro')
  await click('#rail [data-for=quick-example]')
  await routeIs('intro#quick-example')
  assert.ok(await $('#quick-example').evaluate(e=>e.getBoundingClientRect().top>=60))
  const run = async () => {
    await click('.run')
    await $('.reply').waitFor({state:'visible'})
    assert.doesNotMatch(await text('.reply'),/couldn’t start|offline\.fake/)
  }
  const output = async()=>JSON.parse(await text('.reply pre code'))
  await run()
  assert.equal((await output()).content,'Pong!')
  assert.equal((await output()).message_reference.message_id,'12')
  assert.deepEqual((await output()).allowed_mentions.parse,[])
  assert.match(await text('.payload figcaption'),/POST \/api\/v10\/channels\/42\/messages/)
  await click('.payload summary')
  assert.equal(await $('.payload pre').isVisible(),true)
  await click('.bot-flag input')
  await run()
  assert.match(await text('.reply'),/Ignored/)
  await click('.bot-flag input')
  await $('.input-label input').fill('hello')
  await run()
  assert.match(await text('.reply'),/Ignored/)
  await click('#demo-ping')
  await p.keyboard.press('ArrowRight')
  assert.equal(await $('#demo-hello').getAttribute('aria-selected'),'true')
  await routeIs('intro?demo=hello#quick-example')
  await $('.input-label input').fill('Renée <b>🌟</b>')
  await run()
  assert.equal((await output()).data.content,'Hello, Renée <b>🌟</b>!')
  assert.equal((await output()).data.flags,64)
  assert.equal(await $('.reply b').count(),0)
  assert.match(await text('.payload figcaption'),/\{token\}\/callback/)
  await click('#demo-card')
  await run()
  assert.equal((await output()).data.embeds[0].title,'Welcome')
  assert.equal((await output()).data.components[0].components[0].custom_id,'wave')
  await click('.wave')
  await p.waitForFunction(()=>document.querySelector('.chat-text')?.textContent==='You waved!')
  assert.equal((await output()).type,7)
  await $('.input-label input').fill('wrong')
  await run()
  assert.match(await text('.reply'),/Ignored/)
  console.log('Offline WASM handlers, safe output, and clipboard passed.')

  await p.keyboard.press('Control+k')
  await $('#query').fill('sanguicord.MessageCreate')
  assert.equal(await text('#hit-0 strong'),'MessageCreate')
  await p.keyboard.press('ArrowDown')
  assert.equal(await $('#query').getAttribute('aria-activedescendant'),'hit-1')
  await p.keyboard.press('ArrowUp')
  await p.keyboard.press('Enter')
  await routeIs('api/MessageCreate')
  await $('.api-title').waitFor()
  await click('.related .source[href*="#L"]')
  await $('.line-focus').waitFor()
  assert.match(await text('.line-focus'),/pub struct MessageCreate/)
  if (hosted) assert.match(await text('.source-meta'),/Public declarations/)
  await navigate('api/Message.new')
  assert.match(await text('#article pre:not(.declaration pre) code'),/Message\.new\(\)/)
  await click('.try-link')
  await routeIs('examples?demo=card#interactive-examples')
  await $('#demo-card[aria-selected=true]').waitFor()
  await click('.play-top .copy')
  assert.equal(await p.evaluate(()=>window.copied),data.snippets.find(s=>s.name==='card').code)
  await p.keyboard.press('/')
  await $('#query').fill('get /channels')
  assert.match(await text('#hit-0 small'),/GET \/channels/)
  await p.keyboard.press('Escape')
  await navigate('events')
  await $('.filter-row input').fill('message_create')
  assert.equal(await $('.results .event-row:not(.table-head)').count(),1)
  await click('.event-row a:first-of-type')
  await routeIs('api/Client.on_message_create')
  await navigate('endpoints')
  await $('.filter-row select').selectOption({label:'POST'})
  await $('.filter-row input').fill('create_message')
  await click('.route-row[href="#/api/rest.routes.create_message"]')
  await routeIs('api/rest.routes.create_message')
  assert.match(await text('.api-route'),/POST\/api\/v10\/channels\/\{channel_id\}\/messages/)
  assert.match(await text('#article'),/application\/json/)
  await $('.shape-node>summary').filter({hasText:'embeds'}).first().click()
  await $('.shape-node[open] .shape-node>summary').first().click()
  await $('.shape-node[open] .shape-node[open] .shape-name').filter({hasText:'title'}).first().waitFor()
  await navigate('api/rest.routes.list_messages')
  await $('.shape-node>summary').filter({hasText:'limit'}).first().click()
  await p.waitForFunction(()=>document.querySelector('.shape-hint')?.textContent.includes('1 to 100'))
  await navigate('api/rest.routes.create_interaction_response')
  assert.match(await text('.api-route'),/\/\{token\}\/callback/)
  await navigate('api')
  await click('.show-more')
  assert.equal(await $('.sym-row').count(),80)
  await $('.filter-row input').fill('Client.new')
  await $('.filter-row select').selectOption({label:'Function'})
  assert.equal(await text('.sym-row:first-child strong'),'Client.new')
  await $('.filter-row input').fill('no_such_symbol_zz')
  await click('.reset')
  assert.equal(await $('.sym-row').count(),40)
  await click('.sym-row[href="#/api/Client"]')
  await routeIs('api/Client')
  await $('[data-slot=methods] input').fill('on_ready')
  assert.equal(await text('.sym-row strong'),'Client.on_ready')
  console.log('Search, history, source anchors, reference indexes, and method filters passed.')

  for (const type of ['intents','permissions']) {
    await navigate(type==='intents'?'client':'permissions')
    const mask = type==='intents'?'33281':'68608'
    const collect = async()=>calculatorSamples.push({type,code:await text('.calc-code code')})
    assert.equal(await text('.calc output'),mask)
    await click('[data-copy=mask]')
    assert.equal(await p.evaluate(()=>window.copied),mask)
    await collect()
    await click('.none')
    assert.equal(await text('.calc output'),'0')
    await collect()
    await $('.bits input').last().check()
    assert.equal(await text('.calc output'),String(1n << BigInt(data[type].at(-1).bit)))
    await collect()
    await p.evaluate(()=>{
      const flags = document.querySelectorAll('.bits input')
      for (const f of flags) f.checked=true
      flags[0].dispatchEvent(new Event('change',{bubbles:true}))
    })
    await collect()
    assert.equal(await text('.calc output'),String(data[type].reduce((a,b)=>a|(1n<<BigInt(b.bit)),0n)))
    await click('.ping')
    assert.equal(await text('.calc output'),mask)
  }

  await p.addScriptTag({path:join(dir,'node_modules/axe-core/axe.min.js')})
  const audit = async id => {
    const issues = await p.evaluate(async()=>{
      const r=await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}})
      return r.violations.map(v=>[v.id,v.nodes.slice(0,3).map(n=>n.target[0]),v.nodes[0].failureSummary])
    })
    if (issues.length) failures.push({id,issues})
  }
  const screen = (width,height=864)=>p.setViewportSize({width,height})
  const overflow = async (label)=>{
    const problems=await p.evaluate(()=>{
      const selectors=['body','.top','.page-head','[role=tablist]','.runner','.filter-row','.actions']
      const bad=selectors.filter(s=>[...document.querySelectorAll(s)].some(e=>e.scrollWidth>e.clientWidth+1))
      const shortcut=document.getElementById('shortcut')
      if (shortcut.offsetHeight>24) bad.push('shortcut wrap')
      return bad
    })
    if (problems.length) failures.push([label,problems])
  }
  const guides=data.pages.map(p=>p.id)
  const representative=[...guides,'api/Client','api/rest.routes.create_message','api/MessageCreate','source/examples/ping.blood']
  for (const width of [1440,390]) {
    await screen(width)
    for (const path of representative) {
      await navigate(path)
      await overflow(width+' '+path)
      if (width===1440 || ['intro','client','api','events','rest'].includes(path)) await audit(width+' '+path)
    }
  }
  for (const width of [320,360,600,768,899,900,1024,1139,1140,1280,1920]) {
    await screen(width)
    await navigate('intro')
    await overflow(width+' intro')
  }
  await screen(390,844)
  await click('.play-top .wrap')
  assert.ok(await $('#snippet pre').evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Wrapped example still scrolls')
  await click('#nav-toggle')
  await click('#nav [data-nav=messages]')
  await routeIs('messages')
  assert.equal(await $('#sidebar').isVisible(),false)
  await click('#mobile-toc summary')
  await click('#mobile-toc [data-for=polls-and-safe-defaults]')
  await routeIs('messages#polls-and-safe-defaults')
  assert.ok(await $('#polls-and-safe-defaults').isVisible())
  await click('#theme')
  await p.reload()
  await p.addScriptTag({path:join(dir,'node_modules/axe-core/axe.min.js')})
  assert.equal(await $('html').getAttribute('data-theme'),'light')
  await screen(1366)
  for (const id of ['intro','api','api/Client','client','endpoints','first-bot']) {
    await navigate(id)
    await audit('light '+id)
  }
  await click('#search-open')
  await audit('search')
  await p.keyboard.press('Escape')
  console.log('Checked responsive layouts, theme persistence, both calculators, and accessibility rules.')

  // Render every public API detail page, verify declared public source lines,
  // and validate internal destinations including dynamically generated links.
  await screen(1366)
  const broken=await p.evaluate(()=>{
    const d=JSON.parse(document.querySelector('#catalog').textContent)
    const points=new Set(d.pages.map(p=>p.id))
    for (const file of Object.keys(d.files)) points.add('source/'+file)
    for (const item of d.api) points.add('api/'+item.name)
    const errors = []
    const sources = Object.fromEntries(Object.entries(d.files).map(([k,v])=>[k,v.split('\n')]))
    for (const item of d.api) {
      if (!sources[item.file][item.line-1]?.startsWith('pub ')) errors.push('bad declaration '+item.name)
    }
    const check = id => {
      history.replaceState(null,'','#/'+id)
      dispatchEvent(new HashChangeEvent('hashchange'))
      const ids=[...document.querySelectorAll('[id]')].map(e=>e.id)
      if (new Set(ids).size!==ids.length) errors.push('duplicate id on '+id)
      for(const a of document.querySelectorAll('a[href^="#/"]')) {
        const [path,anchor]=a.hash.slice(2).split('#')
        const target=path.split('?')[0]
        if(!points.has(target)) errors.push(id+' → '+a.hash)
        if(anchor && target===id && !document.getElementById(anchor)) errors.push(id+' → '+a.hash)
      }
      if(id.startsWith('api/')) {
        const label=document.querySelector('.api-title')?.textContent
        if(!label || !id.slice(4).endsWith(label)) errors.push('wrong symbol '+id)
      }
    }
    for (const id of points) check(id)
    return errors.slice(0,10)
  })
  assert.deepEqual(broken,[])
  assert.deepEqual(failures,[])
  console.log('Rendered '+data.pages.length+' topics, '+data.api.length+' public API pages and '+Object.keys(data.files).length+' source pages offline without broken internal links.')
} finally {
  await browser.close()
  unlinkSync(standalone)
  rmdirSync(downloadDir)
}
if (!hosted) checkSamples({...data,pages:[...data.pages,{id:'README',source:read('README.md')}]},calculatorSamples)
console.log('Sanguicord documentation passed.')
