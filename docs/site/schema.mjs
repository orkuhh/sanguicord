// Optional maintenance command. Normal builds use the extracted, checked-in
// data. Read the same pinned OpenAPI input as tools/routes.blood.
import { readFileSync,writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'

const root = fileURLToPath(new URL('../..',import.meta.url))
const input = process.argv[2] || resolve(root,'build/discord-openapi.json')
const bytes = readFileSync(input)
const sha256 = createHash('sha256').update(bytes).digest('hex').toUpperCase()
const guide = readFileSync(resolve(root,'docs/rest.md'),'utf8')
assert.ok(guide.includes(sha256),'The OpenAPI revision differs from the one pinned in docs/rest.md')
const spec = JSON.parse(bytes)
const url = guide.match(/https:\/\/github.com\/discord\/discord-api-spec\/blob\/[0-9a-f]{40}\/specs\/openapi.json/)[0]
const operations = {}
const shapes = {}
const queue = new Set()

function shape(schema) {
  if (!schema || typeof schema!=='object') return schema
  if (Array.isArray(schema)) return schema.map(shape)
  const result = {}
  for (const [k,v] of Object.entries(schema)) {
    if (k==='$ref') {
      assert.ok(v.startsWith('#/components/schemas/'),v)
      const name = v.split('/').at(-1)
      queue.add(name)
      result.ref = name
    } else if (k==='properties') {
      result.properties = Object.fromEntries(Object.entries(v).map(([field,type])=>[field,shape(type)]))
    } else if (!k.startsWith('x-')) result[k] = shape(v)
  }
  return result
}
function media(content) {
  return Object.fromEntries(Object.entries(content||{}).map(([key,part])=>[key,shape(part.schema)]))
}
for (const [path,route] of Object.entries(spec.paths)) {
  for (const [verb,op] of Object.entries(route)) {
    if (!op.operationId || !op.security?.some(option=>'BotToken' in option)) continue
    const id = op.operationId
    assert.ok(!Object.hasOwn(operations,id),id)
    const parameters = new Map()
    for (const p of [...route.parameters || [],...op.parameters || []]) {
      assert.ok(p.schema && ['path','query'].includes(p.in),id)
      parameters.set(p.in+' '+p.name,{name:p.name,from:p.in,required:!!p.required,shape:shape(p.schema)})
    }
    const responses = Object.entries(op.responses).filter(([key])=>key.startsWith('2'))
    assert.ok(responses.length,id)
    operations[id] = {
      method:verb.toUpperCase(),path:path.replace(/\{\w+_token\}/g,'{token}'),
      params:[...parameters.values()],
      ...(op.requestBody?{body:media(op.requestBody.content),required:!!op.requestBody.required}:{}),
      responses:Object.fromEntries(responses.map(([status,res])=>[status,media(res.content)]))
    }
  }
}
// Set iteration visits new entries, including schemas referenced by other schemas.
for (const name of queue) {
  assert.ok(Object.hasOwn(spec.components.schemas,name),name)
  shapes[name] = shape(spec.components.schemas[name])
}
const block = rows => '{\n'+Object.keys(rows).sort().map(key=>'    '+JSON.stringify(key)+': '+JSON.stringify(rows[key])).join(',\n')+'\n  }'
const index = JSON.stringify({source:url,sha256,license:'../discord-api-spec-license.txt'},null,2).slice(0,-2) +
  ',\n  "operations": '+block(operations)+',\n  "shapes": '+block(shapes)+'\n}\n'
JSON.parse(index)
writeFileSync(resolve(root,'docs/site/schema.json'),index)
console.log(Object.keys(operations).length+' operations and '+queue.size+' reachable schemas.')
