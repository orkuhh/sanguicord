import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { delimiter, join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { explain } from './explain.mjs'
import { read, blood, sources, catalog } from './catalog.mjs'

const dir = fileURLToPath(new URL('.', import.meta.url))
process.chdir(resolve(dir, '../..'))
if (process.platform === 'win32') {
  const hints = [join(process.env.LOCALAPPDATA || '', 'Programs/Blood/bin'),
    join(process.env.USERPROFILE || '', 'scoop/apps/llvm/current/bin')]
  process.env.PATH = [process.env.PATH,...hints.filter(existsSync)].join(delimiter)
}
const { makePages } = await import('./pages.mjs')
const site = path => read(join(dir,path))
const pkg = path => join(dir,'node_modules',path)
const dependency = name => read(pkg(name + '/LICENSE'))
const version = read('core/package.blood').match(/version: "([^"]+)"/)[1]
const toolchain = read('workspace.blood').match(/toolchain: "([^"]+)"/)[1]
const compiler = blood(['--version']).trim()
if (!compiler.includes('blood ' + toolchain + ' ')) throw new Error('Expected Blood ' + toolchain)
const files = sources()
files['LICENSE'] = read('LICENSE')
files['blood-lint.json'] = read('blood-lint.json')
const data = catalog(files)
explain(data,site('notes.md'))
const pages = makePages(files)
const schema = JSON.parse(site('schema.json'))
const restGuide = read('docs/rest.md')
if (!restGuide.includes(schema.sha256) || !restGuide.includes(schema.source)) throw new Error('Refresh the pinned route schema')
const endpoints = data.api.filter(s=>s.method)
if (Object.keys(schema.operations).length!==endpoints.length) throw new Error('REST schema coverage differs from the library')
for (const item of endpoints) {
  const op = schema.operations[item.name.split('.').at(-1)]
  if (op?.method!==item.method || op.path!==item.path) throw new Error('REST schema mismatch for '+item.name)
}
const symbols = new Set(data.api.map(item => item.name))
const anchors = new Map(pages.map(page => [page.id, new Set(page.toc.map(h=>h.id))]))
for (const page of pages) {
  for (const match of page.html.matchAll(/href="#\/([^"]+)"/g)) {
    const [dest,anchor] = match[1].split('#')
    if (dest.startsWith('api/') && symbols.has(dest.slice(4))) continue
    if (dest.startsWith('source/') && Object.hasOwn(files,dest.slice(7))) continue
    if (!anchors.has(dest) || (anchor && !anchors.get(dest).has(anchor)))
      throw new Error('Invalid link in ' + page.id + ' → ' + match[1])
  }
}

const names = new Set(('search moon sun monitor copy clipboard-check check chevron-down chevron-right ' +
  'chevron-left chevrons-up-down chevron-up arrow-left arrow-right arrow-up-right arrow-up arrow-down ' +
  'menu x panel-left hash book-open book-open-text text-align-start list link external-link file-code ' +
  'code-xml play terminal square-terminal mouse-pointer-click layers command circle-help circle-alert ' +
  'message-square messages-square message-circle square-mouse-pointer box boxes shield shield-check ' +
  'braces bot cpu globe earth cable plug wifi-off network webhook send send-horizontal circle-check ' +
  'flask-conical info filter zap file-text file-search file-braces circle-dot dot slash book text ' +
  'file-box folder folder-open database route activity corner-down-left loader circle-x settings-2 ' +
  'triangle-alert archive list-filter scroll-text at-sign refresh-cw baseline keyboard pencil-line ' +
  'layout-panel-top panels-top-left panel-top align-left expand wrap-text book-marked type ' +
  'layers-2 shapes grip-vertical package package-open brackets function-square square-function ' +
  'inbox radio sparkles minus plus undo-2 message-square-reply square-code tag binary toggle-right')
  .split(' ').concat(pages.map(p => p.icon)))
const icons = {}
for (const name of names) {
  const path = pkg('lucide-static/icons/' + name + '.svg')
  if (existsSync(path)) icons[name] = read(path).split(/<svg[^>]*>/)[1].split('</svg>')[0].trim()
}
const fonts = {
  mono:'@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2',
  body:'@fontsource-variable/inter/files/inter-latin-wght-normal.woff2',
  display:'@fontsource/anton/files/anton-latin-400-normal.woff2'
}
const licenses = {
  'Discord API specification': files['docs/discord-api-spec-license.txt'],
  'Lucide icons':dependency('lucide-static'), 'Anton':dependency('@fontsource/anton'),
  'Inter':dependency('@fontsource-variable/inter'), 'JetBrains Mono':dependency('@fontsource-variable/jetbrains-mono')
}

// Only ship code that is reachable from the offline entry. Any unexpected
// import (including network, files, environment or clock) fails the build.
mkdirSync('build', {recursive:true})
const wasmPath = 'build/sanguicord-docs-playground.wasm'
const inputs = Object.entries(files).filter(([file])=>file.endsWith('.blood') || file === 'package.lock')
const key = createHash('sha256').update(compiler + JSON.stringify(inputs)).digest('hex')
const keyPath = wasmPath + '.key'
if (!existsSync(wasmPath) || !existsSync(keyPath) || read(keyPath) !== key || process.argv.includes('--rebuild')) {
  console.log(blood(['build','sanguicord.examples.playground.main','--target','wasm32-wasip1','--release','-o',wasmPath]))
  writeFileSync(keyPath,key)
}
const bytes = readFileSync(wasmPath)
const imports = WebAssembly.Module.imports(new WebAssembly.Module(bytes))
if (imports.some(i => i.module !== 'wasi_snapshot_preview1' || !['fd_read','fd_write','proc_exit'].includes(i.name)))
  throw new Error('Unexpected WebAssembly host import')
const wasm = gzipSync(bytes,{level:9}).toString('base64')
const style = site('docs.css').replaceAll(/@font\((\w+)\)/g, (_,id) =>
  'data:font/woff2;base64,' + readFileSync(pkg(fonts[id])).toString('base64'))
const logo = site('mark.svg')
const art = site('mascot.svg')
const browser = ['shared.js','playground.js','schema.js','reference.js','app.js'].map(site).join('\n')
const payload = {...data, version, toolchain, pages, files, icons, licenses, schema}
const values = {
  CSS:style, MARK:logo, FAVICON:'data:image/svg+xml;base64,'+ Buffer.from(logo).toString('base64'),
  MASCOT:art, CATALOG:JSON.stringify(payload).replaceAll('<','\\u003c'),
  WASM:wasm, SCRIPT:browser.replace(/<\/script/gi,'<\\/script'), VERSION:version
}
const html = site('template.html').replace(/@@([A-Z]+)@@/g, (_,key) => {
  if (!Object.hasOwn(values,key)) throw new Error('Missing template asset ' + key)
  return values[key]
})
writeFileSync('docs/index.html',html + '\n')
console.log('Wrote docs/index.html (' + Math.round(Buffer.byteLength(html) / 1024) + ' KiB)')
console.log(pages.length + ' topics, ' + data.api.length + ' declarations, ' + data.events.length +
  ' events, ' + data.api.filter(s=>s.method).length + ' routes')
