// Discord's preview schema describes the wire format. These shapes are separate
// from the public Blood types. Expand references on demand, including recursive
// ones, so opening a single route never constructs the whole API schema.
const opFor = item => item.method && docs.schema.operations[item.name.split('.').at(-1)]
let parts = []
const resolveShape = s => s.ref ? docs.schema.shapes[s.ref] : s
const variants = s => s.oneOf || s.anyOf || s.allOf
const showConst = value=>JSON.stringify(value) ?? 'null'
function shapeName(s) {
  if (s.ref) return s.ref
  if (Object.hasOwn(s,'const')) return (s.title?s.title+' · ':'')+showConst(s.const)
  if (s.contentEncoding==='binary') return 'binary'
  const types = [s.type].flat()
  if (types.includes('array')) return 'Array<'+shapeName(s.items||{})+'>'+(types.includes('null')?' | null':'')
  if (s.type) return types.join(' | ')
  if (variants(s)) {
    const choices = variants(s)
    if (choices.length <= 2 && !s.allOf) return choices.map(shapeName).join(' | ')
    return (s.allOf?'All':s.anyOf?'Any':'One')+' of '+choices.length
  }
  return 'value'
}
function shapeDetails(s) {
  const hints=[]
  if (s.description) hints.push(s.description)
  if (s.format) hints.push(s.format)
  if (s.pattern) hints.push(s.pattern)
  if (s.enum) hints.push(s.enum.map(showConst).join(', '))
  if (s.uniqueItems) hints.push('Unique items')
  for (const [low,high,unit] of [['minimum','maximum',''],['minLength','maxLength',' characters'],['minItems','maxItems',' items'],['minProperties','maxProperties',' fields']]) {
    if (s[low]!=null && s[high]!=null) hints.push(s[low]+' to '+s[high]+unit)
    else if (s[low]!=null) hints.push('At least '+s[low]+unit)
    else if (s[high]!=null) hints.push('At most '+s[high]+unit)
  }
  return hints.length ? `<p class="shape-hint">${escapeHTML(hints.join(' · '))}</p>` : ''
}
function shapeRow(label,raw,note='',required=false) {
  const s = resolveShape(raw)
  const more = s.properties || s.items || variants(s) || s.additionalProperties || s.ref || shapeDetails(s)
  const head = `<span class="shape-name">${escapeHTML(label)}</span>
    <span class="shape-type">${escapeHTML(shapeName(raw))}</span>
    ${note?`<span class="shape-badge${required?' required':''}">${note}</span>`:''}`
  if (!more) return `<div class="shape-leaf">${head}</div>`
  return `<details class="shape-node" data-part="${parts.push(s)-1}"><summary>${icon('chevron-right',14)}${head}</summary></details>`
}
function shapeFields(obj) {
  const s = resolveShape(obj)
  let html = shapeDetails(s)
  if (s.ref) html+=shapeRow('Schema',s)
  if (s.items) html+=shapeRow('Item',s.items)
  if (s.properties) {
    for (const [name,val] of Object.entries(s.properties)) {
      const needed=s.required?.includes(name)
      html+=shapeRow(name,val,needed?'Required':'Optional',needed)
    }
  }
  if (variants(s)) {
    const label = s.oneOf?'One of':s.anyOf?'Any of':'All of'
    html+=`<span class="shape-caption">${label}</span>`
    for (const [i,v] of variants(s).entries()) html+=shapeRow('Option '+(i+1),v)
  }
  if (s.additionalProperties) html+=shapeRow('Other values',s.additionalProperties===true?{}:s.additionalProperties)
  return html
}
function shapeBox(html) { return `<div class="shape-list">${html}</div>` }
page.addEventListener('toggle',e=>{
  const node=e.target
  if (!node.open || !node.matches('details[data-part]') || node.children.length>1) return
  const obj=parts[Number(node.dataset.part)]
  if (obj && node.isConnected) node.insertAdjacentHTML('beforeend',shapeBox(shapeFields(obj)))
},true)

function renderOperation(op) {
  parts=[]
  let html=''
  if (op.params.length) {
    html+=heading('parameters','Parameters')
    for (const [from,label] of [['path','Path'],['query','Query']]) {
      const rows=op.params.filter(q=>q.from===from)
      if (!rows.length) continue
      html+=`<div class="op-label">${label}</div>`+shapeBox(rows.map(q=>shapeRow(q.name,q.shape,q.required?'Required':'Optional',q.required)).join(''))
    }
  }
  if (op.body) {
    const [[first,shape],...rest]=Object.entries(op.body)
    html+=heading('request-body','Request body')
    html+=`<div class="op-label">${first} <span>${op.required?'Required':'Optional'}</span></div>`
    html+=shapeBox(shapeFields(shape) || shapeRow('Body',shape))
    if (rest.length) html+=shapeBox(rest.map(([type,s])=>shapeRow(type,s)).join(''))
  }
  html+=heading('responses','Successful responses')
  html+=shapeBox(Object.entries(op.responses).map(([status,types])=>{
    const entries=Object.entries(types)
    return entries.length?entries.map(([key,s])=>shapeRow(status+' · '+key,s)).join(''):shapeRow(status,{type:'No body'})
  }).join(''))
  return html+`<p class="schema-note">Wire types come from ${external(docs.schema.source,'Discord’s pinned v10 preview schema')}. Expand a field to see its structure and constraints. The library may enforce stricter limits. A successful response also depends on the bot’s access and permissions.</p>`
}
function operationText(op) {
  const lines=[]
  for(const param of op.params) lines.push('- '+param.from+' `'+param.name+'` · '+shapeName(param.shape)+(param.required?' (required)':''))
  if (op.body) {
    const [format,raw]=Object.entries(op.body)[0]
    const s=resolveShape(raw)
    lines.push('','## Request body','',format+' · '+shapeName(raw)+(op.required?' (required)':''),'')
    for(const [field,type] of Object.entries(s.properties||{})) lines.push('- `'+field+'` · '+shapeName(type)+(s.required?.includes(field)?' (required)':''))
  }
  lines.push('','## Successful responses','')
  for (const [status,res] of Object.entries(op.responses)) lines.push('- '+status+' · '+(Object.values(res).map(shapeName).join(', ') || 'No body'))
  lines.push('','[Discord v10 preview schema]('+docs.schema.source+')')
  return lines.join('\n')
}
