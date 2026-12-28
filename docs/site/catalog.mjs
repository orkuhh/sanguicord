import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { delimiter, join, relative, sep } from 'node:path'

if (process.platform === 'win32') {
  const hints = [join(process.env.LOCALAPPDATA || '', 'Programs/Blood/bin'),
    join(process.env.USERPROFILE || '', 'scoop/apps/llvm/current/bin')]
  process.env.PATH = [process.env.PATH, ...hints.filter(existsSync)].join(delimiter)
}

export const read = path => readFileSync(path, 'utf8').replace(/\r\n/g, '\n').trimEnd()
export const blood = args => execFileSync('blood', args, {
  encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true
})
export const short = name => name.replace(/^sanguicord\./, '')

function localSig(text, symbol) {
  const namespaces = [...text.matchAll(/^namespace\s+([\w.]+)/gm)]
    .map(m => m[1])
    .sort((a, b) => b.length - a.length)
  for (const ns of namespaces) {
    if (symbol.name.startsWith(ns + '.')) {
      return symbol.sig.replace(
        new RegExp('^(pub (?:(?:linear|shareable) )?' + symbol.kind + ' )' + ns.replaceAll('.', '\\.') + '\\.'),
        '$1'
      )
    }
  }
  return symbol.sig
}

// The compiler owns names, visibility, argument types, effects and return types.
// Keep public field declarations, enum variants and source anchors alongside them.
function definition(text, symbol) {
  const name = symbol.name.split('.').at(-1)
  const target = symbol.kind === 'fn'
    ? symbol.sig.match(/^pub fn ([\w.]+)/)[1] : name
  const head = 'pub ' + (symbol.sig.includes('linear struct') ? 'linear ' : '') +
    symbol.kind + ' ' + target
  const start = text.search(new RegExp('^' + head.replaceAll('.', '\\.') + '\\b', 'm'))
  if (start < 0) throw new Error('Missing source for ' + symbol.name)
  const line = text.slice(0, start).split('\n').length
  const source = text.slice(start).split(/\n(?=\S)/)[0].trimEnd()
  const comment = text.slice(0,start).trimEnd().split('\n')
  while (comment.at(-1)?.startsWith('@')) comment.pop()
  const doc = []
  while (comment.at(-1)?.startsWith('///')) doc.unshift(comment.pop().replace(/^\/\/\/\s?/, ''))
  const extra = {line, doc: doc.join(' ') || symbol.doc || ''}
  if (symbol.kind === 'const') extra.value = source.split(' = ')[1]
  if (['struct','enum'].includes(symbol.kind)) {
    const body = text.slice(start + head.length).trimStart()
    if (body[0] !== '{') throw new Error('Unexpected type ' + head)
    let level = 1, i = 1
    while (level && i < body.length) {
      if (body[i] === '{') level++
      if (body[i] === '}') level--
      i++
    }
    const items = splitList(body.slice(1, i - 1).replace(/\/\/[^\n]*/g, ''))
    extra.fields = symbol.kind === 'struct'
      ? items.filter(field => field.startsWith('pub ')).map(field => field.slice(4))
      : items
  }
  if (symbol.name.startsWith('sanguicord.rest.routes.')) {
    const endpoint = source.match(/Request\.endpoint\(\.(\w+), "([^"]+)"\)/)
    if (!endpoint) throw new Error('Missing method for ' + symbol.name)
    extra.method = endpoint[1].toUpperCase()
    extra.path = endpoint[2].replace(/\$encoded_([a-z0-9_]+)/g, '{$1}')
    extra.credential = source.includes('.authenticated_by(')
  }
  return extra
}

function splitList(str) {
  const fields = []
  let level = 0, from = 0
  for (let i = 0; i <= str.length; i++) {
    const c = str[i]
    if (c === ',' && !level || i === str.length) {
      const field = str.slice(from, i).trim().replace(/\s+/g, ' ')
      if (field) fields.push(field)
      from = i + 1
    } else if ('(<[{'.includes(c)) level++
    else if (')>]}'.includes(c) && str[i-1] !== '-') level--
  }
  return fields
}

export function sources() {
  const paths = ['workspace.blood','package.blood','package.lock','docs/discord-api-spec-license.txt']
  for (const dir of ['core','live','examples','tools']) {
    const entries = readdirSync(dir, {recursive:true, withFileTypes:true})
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.blood')) {
        paths.push(relative('.', join(entry.parentPath,entry.name)).split(sep).join('/'))
      }
    }
  }
  return Object.fromEntries(paths.sort().map(p => [p, read(p)]))
}

export function catalog(files) {
  const map = JSON.parse(blood(['map','--json','--sig','--docs','core/','live/','--limit','10000']))
  if (map.skipped) throw new Error('Blood truncated the symbol index')
  const api = map.sigs.filter(s => s.visibility === 'pub' && s.kind !== 'impl')
    .map(s => {
      const sig = localSig(files[s.file], s)
      return { name: short(s.name), file: s.file, kind: s.kind, sig, ...definition(files[s.file], {...s, sig}) }
    }).sort((a,b) => a.name.localeCompare(b.name, 'en'))
  const lookup = new Map(api.map(row => [row.name, row]))
  if (lookup.size !== api.length) throw new Error('Duplicate symbol')
  const events = []
  for (const row of read('docs/gateway.md').matchAll(/^\| `([A-Z_0-9]+)` \| `(on_\w+)` \| `([\w.]+)` \|$/gm)) {
    const [, name, hook, type] = row
    if (!lookup.get('Client.' + hook)?.sig.includes('move ' + type + ')') ||
        !files['core/gateway/dispatch.blood'].includes('"' + name + '" =>')) {
      throw new Error('Event guide disagrees with compiler for ' + name)
    }
    events.push({name, hook, type})
  }
  const dispatchCount = [...files['core/gateway/dispatch.blood'].matchAll(/^\s*"[A-Z_0-9]+" =>/gm)].length
  if (events.length !== dispatchCount || new Set(events.map(e => e.name)).size !== dispatchCount)
    throw new Error('Gateway event index is incomplete')
  const intents = [...files['core/intents.blood'].matchAll(/if i\.(\w+) \{ mask \|= 1 << (\d+) \}/g)]
    .map(([,name,bit]) => ({name,bit:+bit}))
  if (lookup.get('Intents').fields.length !== intents.length) throw new Error('Intent index is incomplete')
  const permissions = api.filter(s => s.name.startsWith('permissions.') && s.kind === 'const')
    .map(s => ({name:s.name.slice(12), bit:Number(s.value.match(/<< (\d+)/)[1])})).sort((a,b)=>a.bit-b.bit)
  // The receiver in a chained call is often implicit. Keep an explicit list
  // so, for example, Client.new never counts as a use of Message.new.
  const examples = {
    ping:['Client','Client.new','Client.on_message_create','MessageCreate','MessageCreate.reply','MessageCreate.is_bot','Intents'],
    hello:['Command','Command.slash','Client.command','Interaction','Interaction.ephemeral','User.display_name'],
    card:['Embed','Embed.new','Embed.title','Embed.description','Embed.color','Button','Button.primary',
      'Message','Message.new','Message.embed','Message.buttons','Interaction.respond','Visibility'],
    button:['Client.on_button','Interaction.update','Message.text','Message.clear_components']
  }
  const snippets = Object.entries(examples).map(([name,symbols]) => {
    const code = files['examples/playground.blood'].match(new RegExp('pub fn ' + name + '\\(\\)[\\s\\S]+?\\n\\}'))[0]
    for (const id of symbols) {
      const ref=lookup.get(id)
      if (!ref || (ref.kind==='fn' && !code.includes('.'+id.split('.').at(-1))))
        throw new Error('Review the example for '+id)
    }
    return {name,code,symbols}
  })
  return {api, events, intents, permissions, snippets}
}
