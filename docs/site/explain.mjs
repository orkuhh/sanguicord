// Explanations common to a family stay here. Write descriptions specific to
// one public declaration in notes.md or directly above the Blood declaration.
function family(item,hooks) {
  const name = item.name
  const [owner,member] = name.split('.')
  const event = hooks.get(name)
  if (event) return `Receive ${event.name} as a typed ${event.type} payload. Registering another handler for this hook replaces the current handler.`
  if (item.method) {
    const path = item.path.replaceAll(/\/\{\w+\}/g,'').split('/').filter(w=>w && w!=='@me').join(' / ')
    return `Build a ${item.method} request for ${path || 'Discord'}. ${item.method==='GET'?'Attach query arguments with Request.query.':'Supply required fields before execution.'} The builder runs without network access.`
  }
  if (name.startsWith('permissions.') && item.kind==='const') {
    const bit=Number(item.value.split('<<')[1])
    return 'Permission bit '+bit+' with decimal value '+(1n<<BigInt(bit))+'. Combine permission flags with bitwise OR and check the result with permissions.has.'
  }
  if (item.kind==='struct' && name.endsWith('Id')) {
    const entity=name.slice(0,-2).replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase()
    return `A typed ${entity} snowflake. Preserve the full decimal identifier in the u64 value field. Use created_at_ms to read its creation time.`
  }
  if (owner==='Cache') {
    const entity=member.replace('_count','').replace('_',' ')
    if (member.endsWith('_count')) return `Count the ${entity==='voice'?'voice state':entity} records currently retained by the local cache.`
    return `Borrow the stored ${entity} if available. A disabled store, a missing event or eviction can all leave this lookup empty.`
  }
  if (owner==='Resolved') return `Look up the ${member} by ID in data supplied with the interaction. The lookup is local and can return None.`
  if (owner==='Interaction' && member.endsWith('_option')) {
    return `Resolve the named option using the ${member.replace('_option','')} data supplied with the interaction. Missing options and unresolved IDs return None.`
  }
  if (owner==='gateway' && member.startsWith('optional_')) {
    return `Read an optional ${member.slice(9)} ID from the named JSON field and validate its snowflake representation.`
  }
  if (owner==='gateway' && ['user','role','attachment','message','guild','channel'].includes(member)) {
    return `Decode ${member} data from a JSON cursor into the library’s typed representation. Invalid fields can fail decoding.`
  }
  if (/^rest\.Request\.(get|put|post|patch|delete)$/.test(name)) {
    const method = name.split('.').at(-1).toUpperCase()
    return `Build a raw ${method} request. The route should start with a slash and omit the /api/v10 prefix. Use a typed route builder when available.`
  }
  if (name.startsWith('rest.Response.')) {
    const type = name.split('.').at(-1)
    return 'Decode '+(type.endsWith('s')?'a list of '+type:type+' data')+' from this HTTP response. '+
      (item.sig.includes('guild:')?'Supply the guild ID for fields that depend on the enclosing guild.':'The decoder reads the buffered response without issuing a second request.')
  }
}

export function explain(data,markdown) {
  const names = new Set(data.api.map(item=>item.name))
  const notes = new Map()
  for (const line of markdown.split('\n').filter(line=>line.startsWith('- '))) {
    const match = line.match(/^- `([\w.]+)` — (.+)$/)
    if (!match || !names.has(match[1]) || notes.has(match[1])) throw new Error('Invalid or duplicate API note: '+line)
    notes.set(match[1],match[2])
  }
  const hooks = new Map(data.events.map(e=>['Client.'+e.hook,e]))
  for (const item of data.api) {
    item.summary = notes.get(item.name) || item.doc || family(item,hooks)
    if (!item.summary) throw new Error('Add an API note for '+item.name)
  }
}
