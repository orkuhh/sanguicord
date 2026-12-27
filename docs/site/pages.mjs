import MarkdownIt from 'markdown-it'
import { read } from './catalog.mjs'

const quickstart = read('docs/quickstart.md')
const sections = Object.fromEntries(['packages','gateway','interactions','messages','rest','voice','oauth2','scaling']
  .map(name => [name,read('docs/' + name + '.md')]))
const {packages, gateway, interactions, messages, rest, voice, oauth2, scaling} = sections
const md = new MarkdownIt({ html: false, breaks:false, linkify:false })
const slug = s => s.toLowerCase().replace(/[^a-z0-9\s-]/g, '').trim().replace(/\s+/g,'-')
const body = s => s.slice(s.indexOf('\n')).trim()
function slice(text, start, end) {
  const x = start ? text.indexOf('\n' + start) : 0
  const y = end ? text.indexOf('\n' + end, x + 1) : text.length
  if (x < 0 || y < 0) throw new Error('Missing guide section ' + (x < 0 ? start : end))
  return text.slice(x, y).trim()
}
const prefix = slice(quickstart,'### Write a prefix command','## Connect the ping example')
const install = slice(quickstart,'## Run locally','### Run the idea board offline')
const notice = quickstart.split('\n').find(line => line.startsWith('> **Experimental'))
const offline = slice(quickstart,'### Run the idea board offline','### Write a prefix command')

// Keep the guides in plain Markdown. A topic can reuse a section from another
// guide without maintaining a second copy of the code sample or shell command.
const topics = [
  ['intro','Introduction','compass','Getting started',
    `Build Discord bots in Blood with typed events, slash commands, and a native REST client.

## Quick example

{{playground}}

## Explore the library

{{features}}

## Choose a package

Use [\`sanguicord\`](#/api/Client) for typed events, payloads, and offline testing. It requires no system capabilities. Add [\`sanguicord.live\`](#/api/live.RestClient) to connect to the Gateway or send REST requests. Both packages come from the same workspace.

{{packages}}

${notice}`],
  ['installation','Installation','download','Getting started',
    `Try a handler in the [browser playground](#/examples) or run a local example before adding Sanguicord to your own Blood package.

## Install the toolchain

${install.split('The test suite uses')[0].replace(/^## Run locally\s*/, '').trim()}

## Add Sanguicord

${body(packages).split('## Use only the protocol library')[0].trim()}`],
  ['first-bot','Your first bot','bot','Getting started',
    `Reply to \`!ping\` with \`Pong!\`. Start with a local replay so you can test the handler before connecting to Discord.

## Run it offline

From the [installed workspace](#/installation), run the default example. The replay sends three synthetic messages through the client. One comes from a bot, one is ordinary chat, and one is a human ping. Only the last one triggers a reply.

\`\`\`powershell
blood run
\`\`\`

${prefix.replace('### Write a prefix command','## Write a prefix command')}

${notice}

${slice(quickstart,'## Connect the ping example','## Troubleshooting').replaceAll('\n### ','\n## ')}`],
  ['client','Client & intents','cpu','Guides',
    `${body(slice(gateway,null,'## How a dispatch runs'))}

## Intent calculator

Select the events your application needs. The generated options can be passed directly to [\`Client.new\`](#/api/Client.new). Enable privileged intents in the Developer Portal as well.

{{intents}}

${slice(gateway,'## How a dispatch runs','## Cache and state')}`],
  ['gateway','Gateway & sessions','radio','Guides',
    `The Gateway delivers events over a WebSocket. A [\`Session\`](#/api/gateway.Session) tracks the handshake, sequence numbers and heartbeats independently of the transport.

## Receive events

Declare handlers before login, then [run the client](#/api/live.run). Use the [event index](#/events) to find the handler and associated payload for each dispatch. You can also [drive the protocol yourself](#/testing#use-only-the-protocol-library).

${slice(gateway,'## Connection lifecycle','## Event index')}`],
  ['messages','Messages & embeds','message-square','Guides',
    body(slice(messages,null,'## Components V2 with an attachment')) + '\n\n' + slice(messages,'## Polls and safe defaults')],
  ['commands','Slash commands','square-terminal','Guides',
    body(slice(interactions,null,'## Build a form')) + '\n\n' + slice(interactions,'## Register the idea board in a test guild')],
  ['interactions','Interactions','mouse-pointer-click','Guides',
    `Handle submissions and component clicks, acknowledge commands, and return a follow-up when longer work finishes.

${slice(interactions,'## Build a form','## Register the idea board in a test guild')}`],
  ['components','Components','blocks','Guides',
    `Use Components V2 for structured messages with text, attachments, menus, and collapsible panels. For standard buttons and embeds, start with [Messages & embeds](#/messages).

${slice(messages,'## Components V2 with an attachment','## Polls and safe defaults')}`],
  ['rest','REST client','globe','Guides', body(rest)],
  ['voice','Voice & DAVE','mic','Guides', body(voice)],
  ['oauth2','OAuth2 & webhooks','shield','Guides', body(oauth2)],
  ['scaling','Sharding & framework','layers','Guides', body(scaling)],
  ['cache','Caching & state','database','Guides',
    `Configure resource limits on the [\`Client\`](#/api/Client) before creating a context or connecting. Use the same context across dispatches to share local state.

${slice(gateway,'## Cache and state','## Connection lifecycle')}

## Track application state

${slice(gateway,'## Configure a client','## How a dispatch runs').match(/```blood\n[\s\S]+?\n```/)[0]}

The example counts messages with a single persistent key. Replaying a second event with [\`dispatch_in\`](#/api/Client.dispatch_in) and the same context continues the count.`],
  ['testing','Offline testing','flask-conical','Guides',
    `The examples and core tests run with invented data. Change a handler and inspect the resulting requests without giving the test process a token.

## Run the test suite

${install.slice(install.indexOf('The test suite uses'))}

${offline.replace('### ', '## ')}

${slice(packages,'## Use only the protocol library')}`],
  ['api','API reference','braces','Reference',
    `Browse public types, functions, and constants from the Blood compiler. Select a symbol to see its signature, related members, and public declaration.

{{api}}`],
  ['events','Gateway events','activity','Reference',
    `${slice(gateway,'## Event index').split('\n\n')[1]}

{{events}}`],
  ['endpoints','REST endpoints','route','Reference',
    `Look up a request builder by name, method, or path. Paths are relative to \`/api/v10\`. Supply required bodies and query parameters before calling the [REST client](#/rest).

{{endpoints}}`],
  ['permissions','Permissions','shield-check','Reference',
    `Select the permissions your bot needs in a server. The calculator uses the library’s exact integer flags. Gateway subscriptions are configured separately in [Client & intents](#/client#intent-calculator).

## Permission calculator

{{permissions}}

## Check access

${slice(gateway,'## Cache and state','## Connection lifecycle').split('\n\n').at(-1)}

[\`permissions.has\`](#/api/permissions.has) tests a set of required bits. Administrator grants every bit. Channel overwrites and the bot’s highest role can still affect which actions succeed.`],
  ['examples','Examples','code-xml','Resources',
    `Try these handlers locally. Each example uses the same compiled library as a native bot, with a synthetic Gateway event and no connection to Discord.

## Interactive examples

{{playground}}

## Complete applications

{{samples}}

${offline.replace('### ', '## ')}`],
  ['troubleshooting','Troubleshooting','life-buoy','Resources',
    `Check intent settings, credentials, permissions and the HTTP status code when a bot fails to connect or reply.

## Common errors

${body(slice(quickstart,'## Troubleshooting','## Current boundaries'))}

## Verify the setup

Follow the [login check](#/first-bot#verify-login-without-sending-messages) to test your configuration without sending messages. Use [the offline test suite](#/testing) to isolate handler failures. Remove secrets and private message data before sharing diagnostics.

${slice(quickstart,'## Current boundaries')}`],
  ['about','About this release','info','Resources',
    `{{versions}}

Sanguicord is distributed under the [MIT License](../LICENSE).

${slice(quickstart,'## Current boundaries')}

## Third-party notices

{{licenses}}`]
]

const targets = { 'packages.md':'installation', 'gateway.md':'gateway', 'messages.md':'messages', 'interactions.md':'interactions', 'rest.md':'rest', 'voice.md':'voice', 'oauth2.md':'oauth2', 'scaling.md':'scaling', 'README.md':'intro' }
const namedAnchors = {
  'use-only-the-protocol-library':'testing', 'event-index':'events',
  'cache-and-state':'cache', 'configure-a-client':'client', 'how-a-dispatch-runs':'client',
  'declare-and-route-a-command':'commands', 'resolve-discord-objects-locally':'commands',
  'register-the-idea-board-in-a-test-guild':'commands', 'components-v2-with-an-attachment':'components',
  'collapsible-panels-and-overflow-menus':'components', 'current-boundaries':'about'
}

export function makePages(files) {
  function resolve(href) {
    if (/^(https?:|#)/.test(href)) return href
    let [path, anchor] = href.replace(/^(\.\.\/|\.\/)/,'').split('#')
    if (path === 'examples') return '#/examples'
    if (files[path]) return '#/source/' + path
    if (files['docs/'+path]) return '#/source/docs/' + path
    if (path === 'blood-lint.json') return '#/source/blood-lint.json'
    const page = namedAnchors[anchor] || targets[path.replace(/^docs\//,'')]
    if (page) return '#/' + page + (anchor && anchor !== 'event-index' ? '#' + anchor : '')
    throw new Error('Unknown local link ' + href)
  }
  md.renderer.rules.link_open = (tokens,idx,options,env,self) => {
    const tag = tokens[idx], url = resolve(tag.attrGet('href'))
    tag.attrSet('href',url)
    if (url.startsWith('http')) {
      tag.attrSet('target','_blank')
      tag.attrSet('rel','noopener noreferrer')
    }
    return self.renderToken(tokens,idx,options)
  }
  md.renderer.rules.heading_open = (tokens,idx,options,env,self) => {
    const label = tokens[idx+1].content.replaceAll('`','')
    const id = slug(label)
    tokens[idx].attrSet('id',id)
    env.toc.push({id,label,level:tokens[idx].tag})
    return self.renderToken(tokens,idx,options)
  }
  return topics.map(([id,title,icon,group,source]) => {
    const env = {toc:[]}
    if ([...source.matchAll(/^```/gm)].length%2 !== 0) throw new Error('Unclosed code fence in '+id)
    const html = md.render(source,env)
      .replace(/<p>\{\{(\w+)\}\}<\/p>/g,'<div data-slot="$1"></div>')
      .replaceAll('<table>','<div class="table-wrap"><table>').replaceAll('</table>','</table></div>')
    return {id,title,icon,group,html,toc:env.toc,source}
  })
}
