# Sanguicord

A modular Discord API v10 library for [Blood](https://blood-lang.org/). Use [`sanguicord`](core/package.blood) for typed events, message builders, request construction, caching and deterministic replay. Add [`sanguicord.live`](live/package.blood) for native HTTPS and WebSocket connections. The [examples](examples) are a separate package.

**[Open the interactive documentation](docs/index.html)** in a local browser. From PowerShell, run `Start-Process .\docs\index.html`. The file includes searchable guides, API signatures and source, Gateway events, REST schemas, intent and permission calculators, and four runnable Blood examples. It works offline without a bot token. Use `Ctrl+K` or `/` to search. See [building the documentation](docs/site/README.md) to regenerate it.

```blood
namespace mybot

pub fn client() -> sanguicord.Client {
    let bot = sanguicord.Client.new(guilds: true)
    bot.command(sanguicord.Command.slash("hello", "Show a greeting")) { move i =>
        let card = sanguicord.Embed.new().title("Hello, ${i.user.display_name()}").color(0x287a61)
        let message = sanguicord.Message.new().embed(move card)
            .buttons([sanguicord.Button.primary("wave", "Wave back")])
        i.respond(move message, .Public)
    }
    bot.on_button("wave") { move i => i.ephemeral("👋") }
    bot
}
```

`Client.command` pairs the command definition with its handler. [Registration](examples/board/live.blood) is a separate, explicit operation. A bot can also use `RestClient` independently, without a Gateway connection.

> **Experimental.** The live transport uses Blood’s native HTTP, WebSocket, TLS 1.3 and cryptography packages. [Blood describes the TLS and cryptography as pre-alpha and unaudited](https://blood-lang.org/). Use a dedicated test bot and limit its permissions. Avoid production credentials.

## Choose a starting point

| Goal | Start here |
| --- | --- |
| Add Sanguicord to your own project | [Package manifests and a minimal bot](docs/packages.md) |
| Write a prefix command | [`!ping` example](examples/ping.blood) and [offline replay](examples/offline.blood) |
| Build a slash command with buttons, menu and modal | [Idea board](examples/board/client.blood) and [interaction guide](docs/interactions.md) |
| Send, edit, upload, react or use a webhook | [Messages and Components V2](docs/messages.md) |
| Fetch data, manage a guild or use a low-level endpoint | [REST API and route generation](docs/rest.md) |
| Subscribe to events, keep state or control reconnects | [Gateway guide and typed event index](docs/gateway.md) |

## What’s implemented

- All 21 Gateway intent flags, 79 named dispatch projections, application state, bounded resource caches and an opt-in fallback for unmodeled events.
- Slash, user and message commands, autocomplete, nested options, resolved users and attachments, deferred REST callbacks, ephemeral replies, message updates, modals and follow-ups.
- Rich replies, embeds, buttons, selects, Components V2 layouts, collapsible panels, overflow menus, polls, multipart uploads, scoped mentions, permissions and moderation.
- 245 method and path builders generated from the [pinned Discord v10 preview schema](https://github.com/discord/discord-api-spec/blob/860a27080be053cf05dc1a7f810eec5e0631ef43/specs/openapi.json). High-level helpers and typed response readers cover common bot tasks. Other routes accept caller-defined JSON.
- Heartbeats, resume and replay, bounded reconnects, explicit shard selection, independent interaction traffic, tagged HTTP results and bucket-aware scheduling.

## Run locally

The [workspace](workspace.blood) pins Blood **0.0.24**. Get the [official release](https://github.com/anomalyco/blood/releases/tag/v0.0.24) and follow [Blood's installation instructions](https://github.com/anomalyco/blood/tree/v0.0.24/tools/install). Windows x64 needs Clang 16+, `lld-link`, the MSVC C++ Build Tools, and Windows SDK. This checkout was tested with Clang 23.1.7. Open a new PowerShell window after installation.

From the repository root, fetch the five pinned first-party packages once, then run the checks and offline example.

```powershell
blood --version
clang --version
lld-link --version
blood pkg fetch
blood check
blood test
blood lint
blood build
blood build -o .\offline.exe
blood run
```

If an existing PowerShell session cannot find the tools after installing Blood and Scoop LLVM, refresh that session's search path with the following command.

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\Blood\bin;$HOME\scoop\apps\llvm\current\bin;$env:Path"
```

`blood run` always selects [the offline example](examples/offline.blood). It never reads a token or contacts Discord. A simulated bot writes `!ping`, a human says `hello`, and the same human writes `!ping`. Only the last message produces a POST.

```text
Offline IDENTIFY intents=33281
Ready as Sanguicord
POST /api/v10/channels/42/messages
{"content":"Pong!","message_reference":{"message_id":"13","channel_id":"42","fail_if_not_exists":true},"allowed_mentions":{"parse":[],"replied_user":false}}
HEARTBEAT {"op":1,"d":4}
```

The test suite uses invented events and credentials. The [integration tests](live/loopback_tests.blood) open ephemeral listeners on `127.0.0.1` with an in-memory test CA. They exercise HTTPS discovery, WSS, masked Identify and heartbeats, message dispatch, a blocked POST, route-specific 429s, 403 and 4014 failures, and a second connection with Resume. Tests also cover replaying an interaction while an HTTP send is blocked, fetching a user after a deferred acknowledgement, editing the original reply and closing the socket normally. No external test service is needed.

```powershell
blood test core/ examples/ --engine vm
blood test --engine native
blood test --release
blood test live/loopback_tests.blood --engine native
```

### Run the idea board offline

```powershell
blood run sanguicord.examples.board.main
```

The replay prints two proposed guild command registrations and five redacted interaction callbacks. It goes through a slash command, a selection, a button, a submitted form and a private help message. The sample previews notes without persisting them. It needs no token or network. Follow the [interaction guide](docs/interactions.md) to register it deliberately in a test guild.

### Write a prefix command

```blood
namespace sanguicord.examples

pub fn ping_client() -> sanguicord.Client {
    let client = sanguicord.Client.new(
        guilds: true,
        guild_messages: true,
        message_content: true,
    )
    client.on_ready { move ready => .Log("Ready as ${ready.user.username}") }
    client.on_message_create { move message =>
        if message.is_bot() || message.content != "!ping" {
            return .Ignore
        }
        message.reply("Pong!")
    }
    client
}
```

[The shared ping bot](examples/ping.blood) uses one handler per event. Registering another replaces the previous handler. Blood checks the argument types and requires stored callbacks to be non-capturing. A typed handler takes ownership of its event. It can return one action or a batch. Additional observers use `listen` or `on_event`. The bot token stays in the transport.

## Connect the ping example

1. Create an application and bot in the [Discord Developer Portal](https://discord.com/developers/applications). Keep the token private. Reset it if it was ever pasted into chat, a file in source control, or a terminal command.
2. On **Bot → Privileged Gateway Intents**, enable **Message Content Intent** and save. Verified apps may need approval. The sample requests `GUILDS`, `GUILD_MESSAGES` and `MESSAGE_CONTENT` in Identify. [Discord documents these intent bits and approval rules](https://docs.discord.com/developers/events/gateway#gateway-intents).
3. Under **Installation**, enable Guild Install and select `bot` and `applications.commands`. Grant **View Channel**, **Send Messages** and **Read Message History** in a test text channel. These total `68608`. Replies require history access. Threads also need **Send Messages in Threads**. Check [Create Message](https://docs.discord.com/developers/resources/message#create-message) and [channel permissions](https://docs.discord.com/developers/topics/permissions).
4. Open the app's installation link, choose your test server and authorize. Check the channel's permission overrides. Administrator access is unnecessary and does not enable privileged intents.

Build the two opt-in executables before supplying credentials.

```powershell
blood build sanguicord.examples.verify.main -o .\verify.exe
blood build sanguicord.examples.live.main -o .\live.exe
```

### Verify login without sending messages

In a fresh PowerShell 7 session, paste the **raw** bot token into the masked prompt, without a `Bot ` prefix. Skip the assignment if your environment already supplies the token. The check connects, waits for `Ready` and disconnects without running message handlers or starting a reply worker.

```powershell
$env:DISCORD_TOKEN = Read-Host -MaskInput 'Discord bot token'
try {
    .\verify.exe
} finally {
    Remove-Item -LiteralPath Env:DISCORD_TOKEN -ErrorAction SilentlyContinue
}
```

Run `.\verify.exe --basic` inside the same block to request only `GUILDS`. This isolates authentication from the privileged intent setting. A successful basic login alone does not establish access to message content.

### Run the ping bot

This command **can send messages**. The bot responds to exact, case-sensitive `!ping` messages from human authors in any accessible guild text channel, skipping bot and webhook messages. Use a test-only installation. Stop with Ctrl+C.

```powershell
$env:DISCORD_TOKEN = Read-Host -MaskInput 'Discord bot token'
try {
    .\live.exe
} finally {
    Remove-Item -LiteralPath Env:DISCORD_TOKEN -ErrorAction SilentlyContinue
}
```

With a token already set, the corresponding source commands are `blood run sanguicord.examples.verify.main` and `blood run sanguicord.examples.live.main`. Prefer the prebuilt programs to limit which processes inherit the token. The library reads no dotenv files, refuses empty tokens, spaces and control characters, and clears its owned token and authorization buffers on structured exits. Environment variables and temporary runtime copies can still exist in memory.

## Troubleshooting

| Result | What to check |
| --- | --- |
| Exit 2 | Set `DISCORD_TOKEN` to a raw bot token. The board registration example also checks both application and guild IDs before connecting. |
| HTTP 401 or Gateway 4004 | Reset the token if necessary and check which application it belongs to. |
| Gateway 4014 | Enable Message Content Intent for this application. Use the basic login check to verify the credential separately. |
| No reply | Check for `Ready`, exact lowercase `!ping`, a human author, an accessible server channel and the privileged intent. |
| HTTP 403, code 50013 | Check permissions on that channel and its category, including history access. |
| HTTP 429 | The worker honors Discord’s retry delay. If the retry budget runs out, wait for the reported interval. |
| Missed ACK, reconnect request or invalid session | The live client retries within its configured budget. A fresh Identify needs an available session start. Inspect the final error before restarting. |

## Current boundaries

Sanguicord is a developing SDK. The typed models project useful Discord fields. Endpoints outside the high-level helpers need explicit request bodies or response decoding. The generated route index describes method and path coverage, not live verification of every endpoint.

Each live client owns one uncompressed JSON shard. Applications launching multiple shards must coordinate their own Identify concurrency and global quota. There is no distributed cache, voice audio engine, automatic shard supervisor, OAuth2 user flow or inbound HTTP interaction server. Voice-state commands and Gateway interactions are supported. State and pending requests live in process memory.

The [lint configuration](blood-lint.json) exempts `unwired_export` because this repository exports APIs for external consumers. All other Blood lint rules remain enabled. The [Discord API schema license](docs/discord-api-spec-license.txt) accompanies the generated route table. No package is published by these commands.
