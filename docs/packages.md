# Using Sanguicord in another bot

The repository is a Blood workspace. [The root package](../package.blood) builds the examples. [The core package](../core/package.blood) is named `sanguicord`, and [the network adapter](../live/package.blood) is `sanguicord.live`. Both libraries have their own manifests and contain no `main` function.

## Add a bot to this workspace

Create a directory such as `mybot` and add it to `members` in [workspace.blood](../workspace.blood). Use the following `mybot/package.blood`.

```blood
Package {
    name: "mybot"
    entry: "mybot.main"
    deps: [
        Dep { name: "sanguicord", caps: [] }
        Dep { name: "sanguicord.live", caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio] }
    ]
}
```

A complete `mybot/main.blood` can be as short as this.

```blood
namespace mybot

pub fn main() fails { sanguicord.live.TokenError, sanguicord.live.Error } {
    provide { std.sys.Host, std.tasks.PoolTasks } {
        let client = sanguicord.Client.new(guilds: true, guild_messages: true, message_content: true)
        client.on_ready { move ready => .Log("Ready as ${ready.user.username}") }
        client.on_message_create { move message =>
            if message.is_bot() || message.content != "!ping" { return .Ignore }
            message.reply("Pong!")
        }
        sanguicord.live.run(client)?
    }
}
```

The convenience entry point `sanguicord.live.run(client)?` reads `DISCORD_TOKEN`. To supply a credential from an application secret provider, use `let token = sanguicord.live.Token.take(move raw)?`, then `sanguicord.live.login(client, move token)?`. Never log the input. Take ownership of one secret string and avoid retaining extra copies.

From the workspace root, run `blood pkg lock`, `blood check` and `blood build mybot.main -o mybot.exe`. Launch it with `DISCORD_TOKEN` set only when you want to send replies. See [the live example](../examples/live.blood) for friendlier error handling and [the login check](../examples/verify.blood) for a read-only test.

## Consume a Git revision

In a separate project, pin both packages to the **same commit** of [Sanguicord](https://github.com/orkuhh/sanguicord). The example below targets Blood 0.0.26; replace both revisions with the full 40-character ID of the commit you want to consume (shown here with [`3e042ad`](https://github.com/orkuhh/sanguicord/commit/3e042ad3eb425516d4d558aa36ee701311767a08)). The `path` fields select the two members of the source workspace.

```blood
Package {
    name: "mybot"
    entry: "mybot.main"
    toolchain: "0.0.26"
    deps: [
        Dep {
            name: "sanguicord"
            source: .Git { url: "https://github.com/orkuhh/sanguicord.git", rev: "3e042ad3eb425516d4d558aa36ee701311767a08", path: "core" }
            caps: []
        }
        Dep {
            name: "sanguicord.live"
            source: .Git { url: "https://github.com/orkuhh/sanguicord.git", rev: "3e042ad3eb425516d4d558aa36ee701311767a08", path: "live" }
            caps: [.Clock, .Env, .Fs, .Net, .Process, .Random, .Scheduler, .Stdio]
        }
    ]
    grants: [
        Grant { via: ["sanguicord.live", "http"], caps: [.Clock, .Fs, .Net, .Process, .Random, .Scheduler] }
        Grant { via: ["sanguicord.live", "schedule"], caps: [.Clock] }
        Grant { via: ["sanguicord.live", "tls"], caps: [.Fs] }
        Grant { via: ["sanguicord.live", "tls.io"], caps: [.Fs, .Net] }
    ]
}
```

Run `blood pkg lock` and keep the generated lockfile. When upgrading the compiler in your own project, run `blood pkg update` to refresh Blood’s first-party packages, then `blood check --frozen` to verify the result. In a larger workspace move the `toolchain` and `grants` fields to its `workspace.blood`. For a trusted local `file://` test repository only, Blood requires `BLOOD_PKG_ALLOW_LOCAL=1` in the test shell to resolve sibling dependencies. See `blood guide packages` for details.

## Use only the protocol library

For an offline processor or a custom transport, keep just the `sanguicord` dependency and remove the live grants. The core package has `caps: []`. It never opens a file, reads an environment variable or dials a host.

1. Construct `Client` and configure its handlers. Create `let ctx = client.context()` once. The context owns the cache and application state.
2. Start a `sanguicord.gateway.Session.new(now_ms, jitter)` with a monotonic millisecond clock and a uniform integer jitter from 0 to 999. Copy `client.gateway.include_unknown` into `session.include_unknown` if you want the raw event fallback.
3. Feed complete JSON frames to `session.receive(frame, now_ms)?`. For `.Identify` and `.Resume`, add authentication only in your transport. Send `.Heartbeat(text)` immediately. Ignore `.None`. For `.Dispatch(event)` call `client.dispatch_in(mut ctx, move event).prepare_in(mut ctx)?`.
4. Schedule `session.tick(now_ms)?` by `session.deadline()`, even when the socket is quiet. Write any returned heartbeat. Before sending a user Gateway command, reserve its rolling send slot with `session.reserve_command(command, now_ms)?`.
5. If `batch.stop` is true, close normally and end the loop. The prepared action holds logs, Gateway commands and unsigned REST requests. HTTP requests include the method, a redacted path and JSON body. A multipart request exposes `multipart()?`. See the [REST guide](rest.md) for authentication and rate-limit handling.
6. For every request where `request.wants_result()` is true, call `request.complete(move result)` and dispatch the resulting `.Rest(completion)` on the original context. This keeps callbacks on the event owner. `ctx.pending()` counts inline callbacks. `ctx.cancel_pending()` drops them at shutdown.
7. For resumable disconnects, preserve the context, last sequence and session ticket. See [Gateway recovery](gateway.md#connection-lifecycle). A custom driver can also start a fresh session.

[The simple replay](../examples/offline.blood) uses one-shot `dispatch` because it has no state. [The board replay](../examples/board/offline.blood) keeps its context through multiple interactions. The [native driver](../live/login.blood) shows how the same client connects to real sockets.
