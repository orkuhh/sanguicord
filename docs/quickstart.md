# Run your first Sanguicord bot

Start with a local replay, then connect a test bot when you’re ready. See the [interactive documentation](https://sanguicord.cc/) for the full API reference.

> **Experimental.** The live transport uses Blood’s native HTTP, WebSocket, TLS 1.3 and cryptography packages. [Blood describes the TLS and cryptography as pre-alpha and unaudited](https://blood-lang.org/). Use a dedicated test bot and limit its permissions. Avoid production credentials.

## Run locally

The [workspace](../workspace.blood) pins [Blood **0.0.26**](https://github.com/anomalyco/blood/releases/tag/v0.0.26). Follow [Blood’s installation instructions](https://github.com/anomalyco/blood/tree/v0.0.26/tools/install) for your platform. If you already have another version installed, see [how to install a second toolchain](https://github.com/anomalyco/blood/blob/v0.0.26/docs/releasing.md#use-a-release-in-another-repository). On Windows, use the per-version installer path so other workspaces can keep their compiler.

Windows x64 needs Clang 16+, `lld-link`, the MSVC C++ Build Tools, and Windows SDK. This checkout was tested with Clang 23.1.7 on Windows and Clang 18 on Ubuntu 24.04. Open a new PowerShell window after installation.

Clone [Sanguicord on GitHub](https://github.com/orkuhh/sanguicord) if you haven’t already.

```sh
git clone https://github.com/orkuhh/sanguicord.git
cd sanguicord
```

Run `blood --version` from the repository root to confirm that the workspace selects 0.0.26. Fetch the five locked first-party packages, then run the checks and offline example. The `lld-link` check is specific to Windows.

```powershell
blood --version
clang --version
lld-link --version
blood pkg fetch
blood check
blood test
blood lint
blood build
blood run
```

If an existing PowerShell session cannot find the tools after installing Blood and Scoop LLVM, refresh that session's search path with the following command.

```powershell
$env:Path = "$env:LOCALAPPDATA\Programs\Blood\bin;$HOME\scoop\apps\llvm\current\bin;$env:Path"
```

`blood run` always selects [the offline example](../examples/offline.blood). It never reads a token or contacts Discord. A simulated bot writes `!ping`, a human says `hello`, and the same human writes `!ping`. Only the last message produces a POST.

```text
Offline IDENTIFY intents=33281
Ready as Sanguicord
POST /api/v10/channels/42/messages
{"content":"Pong!","message_reference":{"message_id":"13","channel_id":"42","fail_if_not_exists":true},"allowed_mentions":{"parse":[],"replied_user":false}}
HEARTBEAT {"op":1,"d":4}
```

The test suite uses invented events and credentials. The [integration tests](../live/loopback_tests.blood) open ephemeral listeners on `127.0.0.1` with an in-memory test CA. They exercise HTTPS discovery, WSS, masked Identify and heartbeats, message dispatch, a blocked POST, route-specific 429s, 403 and 4014 failures, and a second connection with Resume. Tests also cover replaying an interaction while an HTTP send is blocked, fetching a user after a deferred acknowledgement, editing the original reply and closing the socket normally. No external test service is needed.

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

The replay prints two proposed guild command registrations and five redacted interaction callbacks. It goes through a slash command, a selection, a button, a submitted form and a private help message. The sample previews notes without persisting them. It needs no token or network. Follow the [interaction guide](interactions.md) to register it deliberately in a test guild.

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

[The shared ping bot](../examples/ping.blood) uses one handler per event. Registering another replaces the previous handler. Blood checks the argument types and requires stored callbacks to be non-capturing. A typed handler takes ownership of its event. It can return one action or a batch. Additional observers use `listen` or `on_event`. The bot token stays in the transport.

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

Sanguicord covers Discord API v10 Gateway events (79 typed dispatches), `zstd-stream` Gateway compression, automatic multi-shard Identify supervision with `max_concurrency` pacing, 245 REST endpoints with rich builders and typed response decoders, inbound HTTP interactions with Ed25519 signature verification, OAuth2 authorization URLs with PKCE (`S256`) and user `BearerClient` requests, pluggable cache synchronization (`CacheSync`, `CacheDelta`, atomic file snapshots, native TCP RESP2 `RedisCacheSync`), interactive message/component collectors, declarative command guards/cooldowns/groups, and Discord Voice Gateway v8 (`VoiceManager`, `VoiceConnection` with Op 7 Resume, 74-byte UDP IP Discovery, `aead_aes256_gcm_rtpsize` & `aead_xchacha20_poly1305_rtpsize`, Ogg-Opus/WebM-Opus demuxing, paced `AudioPlayer`, and DAVE E2EE media framing).

Optional C FFI packages in `ffi/opus` (`sanguicord.opus`) and `ffi/dave` (`sanguicord.dave`) dynamically load `libopus` (PCM ↔ Opus) and `discord/libdave` (live MLS RFC 9420 handshakes via `LibDaveMlsLayer`) at runtime so `core/` (`caps: []`) and `live/` remain pure Blood with zero native library link dependencies. Specialized or preview REST endpoints outside the high-level builders can still be invoked through the generated route table with explicit request bodies or `Response.json<T>()`. The generated route index describes method and path coverage, not live verification of every endpoint.

The [lint configuration](../blood-lint.json) exempts `unwired_export` because this repository exports APIs for external consumers. All other Blood lint rules remain enabled. The [Discord API schema license](discord-api-spec-license.txt) accompanies the generated route table. No package is published by these commands.
