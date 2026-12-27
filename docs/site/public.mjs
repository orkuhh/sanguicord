// The offline manual embeds a checkout. Generate a separate, self-contained
// public site without shipping that checkout or installing the Blood compiler.
import { readFileSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

process.chdir(fileURLToPath(new URL('../..',import.meta.url)))
const html = readFileSync('docs/index.html','utf8').replaceAll('\r\n','\n')
const catalog = /(<script id="catalog" type="application\/json">)([\s\S]+?)(<\/script>)/g
const matches = [...html.matchAll(catalog)]
if (matches.length!==1) throw new Error('Expected exactly one offline catalog')
const data = JSON.parse(matches[0][2])
if (data.declarations) throw new Error('Expected the offline manual as input')

// Only these complete files are meant to be distributed. A newly added
// package, example, test, or tool must never become public by accident.
const examples = [
  'examples/ping.blood','examples/offline.blood','examples/verify.blood',
  'examples/live.blood','examples/playground.blood','examples/board/client.blood',
  'examples/board/offline.blood','examples/board/live.blood'
]
const files = Object.create(null)
for (const name of [...examples,'workspace.blood','package.blood','core/package.blood',
  'live/package.blood','blood-lint.json','docs/discord-api-spec-license.txt']) {
  if (!data.files[name]) throw new Error('Missing public file '+name)
  files[name] = data.files[name]
}

// Recreate linked declaration views exclusively from public compiler metadata.
// Keep their line anchors independent of changes to the implementation.
const groups = Map.groupBy(data.api,item=>item.file)
data.declarations = [...groups.keys()]
for (const [file,items] of groups) {
  if (!/^(core|live)\/[\w/]+\.blood$/.test(file) || files[file] || file.endsWith('_tests.blood'))
    throw new Error('Unexpected public declaration path '+file)
  const lines = ['// Public declarations · '+file]
  for (const item of items.sort((a,b)=>a.line-b.line)) {
    if (!item.sig.startsWith('pub ') || item.sig.includes('\n')) throw new Error('Invalid signature '+item.name)
    lines.push('')
    item.line = lines.length+1
    if (item.fields?.length) {
      lines.push(item.sig+' {')
      for (const field of item.fields) lines.push('    '+(item.kind==='struct'?'pub ':'')+field+',')
      lines.push('}')
    } else {
      lines.push(item.sig+(item.value ? ' = '+item.value : ''))
    }
  }
  files[file] = lines.join('\n')
}
data.files = files
for (const page of data.pages) {
  // Preserve the label of references to files available only in the checkout.
  page.html = page.html.replace(/<a href="#\/source\/([^"]+)">(.+?)<\/a>/g,
    (link,name,label)=>files[name] ? link : label)
  page.source = page.source.replace(/\[([^\]]+)\]\((?:\.\.\/)?((?:core|live|tools)\/[\w/]+\.blood)\)/g,
    (link,label,name)=>files[name] ? link : label)
  if (page.id==='installation') {
    const access = 'The SDK repository is private. Local setup requires a checkout. You can run the interactive examples here without a token or repository access.'
    page.html = '<p>'+access.replace('interactive examples','<a href="#/examples">interactive examples</a>')+'</p>\n'+page.html
    page.source = access+'\n\n'+page.source
  }
  for (const [,path] of page.html.matchAll(/href="#\/source\/([^"#]+)"/g)) {
    if (!files[path]) throw new Error('Unknown file link '+path)
  }
}
const meta = `  <link rel="canonical" href="https://sanguicord.cc/">
  <meta property="og:type" content="website">
  <meta property="og:url" content="https://sanguicord.cc/">
  <meta property="og:title" content="Sanguicord Documentation">
  <meta property="og:description" content="Build Discord bots in native Blood. Try the examples, explore typed events, and look up Discord API v10 endpoints.">
  <meta property="og:image" content="https://sanguicord.cc/banner.png">
  <meta property="og:image:alt" content="Sanguicord — Build Discord bots in native Blood">
  <meta name="twitter:card" content="summary_large_image">`
const result = html.replace(catalog,(_,start,json,end)=>start+JSON.stringify(data).replaceAll('<','\\u003c')+end)
  .replace('</head>',meta+'\n</head>')
if (/(?:-----BEGIN [\w ]*PRIVATE KEY-----|(?:mfa\.[\w-]{60,}|[\w-]{23,28}\.[\w-]{6}\.[\w-]{25,})\b|gh[pousr]_[a-zA-Z0-9]{36,})/.test(result))
  throw new Error('Potential secret in public site')
mkdirSync('build/public',{recursive:true})
writeFileSync('build/public/index.html',result)
copyFileSync('docs/banner.png','build/public/banner.png')
console.log('Public manual: '+data.api.length+' declarations, '+examples.length+' examples, '+Math.round(Buffer.byteLength(result)/1024)+' KiB.')
