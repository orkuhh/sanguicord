// Render the same bundled fonts and original vector art as the docs. GitHub
// can display the resulting PNG without a font request or a remote badge.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { launchBrowser } from './browser.mjs'

const asset = path => new URL(path,import.meta.url)
const read = path => readFileSync(asset(path),'utf8')
const font = path => 'data:font/woff2;base64,'+readFileSync(asset('node_modules/'+path)).toString('base64')
const blood = read('../../workspace.blood').match(/toolchain: "([^"]+)"/)[1]
const browser = await launchBrowser()
try {
  const p = await browser.newPage({viewport:{width:1200,height:360},deviceScaleFactor:2,offline:true})
  await p.setContent(`<!doctype html><meta charset="utf-8"><style>
    @font-face { font-family:Anton;src:url("${font('@fontsource/anton/files/anton-latin-400-normal.woff2')}") }
    @font-face { font-family:Mono;src:url("${font('@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2')}");font-weight:100 800 }
    @font-face { font-family:Inter;src:url("${font('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')}");font-weight:100 900 }
    * { box-sizing:border-box }
    body{margin:0;color:#f6f5f6;background:#0b0b0d;display:flex;align-items:center;height:360px;overflow:hidden}
    main{position:relative;margin-left:68px}
    .meta{display:flex;align-items:center;gap:15px;letter-spacing:1.75px;font:550 16px/1.35 Mono;color:#c6c4ca}
    .meta svg{height:24px;width:22px}
    .meta b{color:#ef2943;font-weight:700}
    h1{margin:19px 0 19px -3px;font:400 142px/1.1 Anton;color:#f22240;letter-spacing:-.018em}
    p{margin:0;font:470 31px/1.3 Inter;letter-spacing:-.9px;color:#e3e1e6}
    .art{position:absolute;right:47px;width:408px;display:grid;place-items:center}
    .art:before{content:"";position:absolute;inset:-70px;background:linear-gradient(#ff304a1c 1px,transparent 1px),linear-gradient(90deg,#ff304a1c 1px,transparent 1px),radial-gradient(#ff304a1e,transparent 68%);background-size:27px 27px,27px 27px,100% 100%;mask-image:radial-gradient(ellipse closest-side,#000 20%,transparent 100%)}
    .art svg{position:relative;width:100%}
  </style><main><div class="meta">${read('mark.svg')}BLOOD ${blood} <b>/</b> DISCORD API v10</div>
    <h1>SANGUICORD</h1><p>Build Discord bots in native Blood.</p></main>
    <div class="art">${read('mascot.svg')}</div>`)
  await p.evaluate(()=>document.fonts.ready)
  if (!await p.evaluate(()=>[...document.fonts].every(font=>font.status==='loaded') &&
      document.querySelector('main').getBoundingClientRect().right < document.querySelector('.art').getBoundingClientRect().left))
    throw new Error('Check banner fonts or spacing')
  await p.screenshot({path:fileURLToPath(asset('../banner.png'))})
} finally { await browser.close() }
