// Check the exact standalone Blood samples used by the site together in an
// isolated copy of the workspace. No examples are executed by this check.
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, realpathSync } from 'node:fs'
import { dirname, join, basename } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { strict as assert } from 'node:assert'

export function checkSamples(data, calculatorSamples) {
  const snippets = new Set()
  for (const p of data.pages) {
    for (const [,sample] of p.source.matchAll(/^```blood\n([\s\S]+?)\n```/gm)) {
      if (sample.startsWith('Package {')) continue
      assert.match(sample,/^namespace [\w.]+\n/,'Expected standalone Blood program on '+p.id)
      snippets.add(sample)
    }
  }
  const base = realpathSync(tmpdir())
  const dir = mkdtempSync(join(base,'sanguicord-docs-'))
  try {
    for (const [file,source] of Object.entries(data.files)) {
      if (!/^(workspace\.blood|package\.lock|package\.blood|(?:core|live|examples)\/[\w/]+\.blood)$/.test(file)) continue
      const dest = join(dir,file)
      mkdirSync(dirname(dest),{recursive:true})
      const content = file === 'workspace.blood'
        ? source.replace(', "ffi/opus", "ffi/dave"', '')
        : source
      writeFileSync(dest,content+'\n')
    }
    const add = (name,source) => writeFileSync(join(dir,'examples',name+'.blood'),
      source.replace(/^namespace [\w.]+/,'namespace sanguicord.examples.'+name)+'\n')
    let i=0
    for (const sample of snippets) add('guide_'+i++,sample)
    for (const [j,{type,code}] of calculatorSamples.entries()) {
      const variable = type==='intents'?'bot':'permissions'
      const result = type==='intents'?'sanguicord.Client':'u64'
      add('calculator_'+j,`namespace docs

pub fn example() -> ${result} {
    ${code.replaceAll('\n','\n    ')}
    ${variable}
}`)
    }
    execFileSync('blood',['check','--frozen'],{cwd:dir,stdio:'inherit',windowsHide:true})
    console.log(`Checked ${snippets.size} distinct Blood samples and ${calculatorSamples.length} calculator examples.`)
  } finally {
    if (dirname(realpathSync(dir))===base && basename(dir).startsWith('sanguicord-docs-'))
      rmSync(dir,{recursive:true,force:true})
  }
}
