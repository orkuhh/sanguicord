# REST requests and responses

The core constructs requests. The live package sends them with native Blood HTTP. The same request can be inspected offline, returned as an action, or submitted to a standalone REST client.

## Make a REST-only call

This example fetches the current bot and opens no Gateway connection. Run live programs only with a dedicated test bot and a securely supplied `DISCORD_TOKEN`.

```blood
namespace mybot

pub fn main() fails { sanguicord.live.TokenError, sanguicord.live.Error } {
    provide { std.sys.Host, std.tasks.PoolTasks } {
        let rest = sanguicord.live.RestClient.from_env()?
        defer rest.close()
        let me = rest.me()?
        std.sys.Stdio.eprintln(me.username)
    }
}
```

`RestClient` is linear and tracks per-bucket and global rate limits internally across calls. Call `close` once to release its state and clear the owned token. If you already have a `Token`, transfer it with `RestClient.new(move token)`. The authenticated client exposes typed helpers for `me`, `application`, `user`, `channel`, `create_channel`, `edit_channel`, `delete_channel`, `guild`, `edit_guild`, `channels`, `member`, `members`, `members_all`, `edit_member`, `kick`, `ban`, `unban`, `bans`, `roles`, `create_role`, `edit_role`, `delete_role`, `message`, `history`, `history_all`, `open_dm`, `send`, `reply`, `edit`, `delete_message`, `bulk_delete`, `add_reaction`, `reactions`, `active_threads`, `create_thread`, `forum_post`, `webhooks`, `create_webhook`, `invite`, `audit_logs`, `auto_mod_rules`, `create_auto_mod_rule`, `scheduled_events`, `create_scheduled_event`, `stage`, `emojis`, `stickers`, `soundboard_sounds`, `commands`, `replace_commands`, `delete_command`, `entitlements`, `skus`, `onboarding`, `welcome_screen`, `widget_settings`, `templates`, `voice_regions`, `guild_voice_regions`, `application_emojis`, `role_connection_metadata` and `register`. For OAuth2 user-scoped `Bearer` requests, use [`BearerClient`](../live/oauth2.blood). See the [complete method signatures](../live/rest_client.blood).

## Construct requests without sending

```blood
namespace mybot

pub fn recent(channel: sanguicord.ChannelId, before: sanguicord.MessageId)
    -> sanguicord.rest.Request fails { sanguicord.rest.BuildError } {
    channel.history(25, .Before(before))?
}

pub fn audit(guild: sanguicord.GuildId)
    -> sanguicord.rest.Request fails { sanguicord.rest.BuildError } {
    let request = sanguicord.rest.routes.list_guild_audit_log_entries(guild)?
    request.query("limit", "10")?
}
```

Submit either request with `rest.execute(request)?`. Decode the first response with `response.messages()?`. [Typed readers](../core/rest/response.blood) handle messages, users, channels, guilds, members, roles, bans, webhooks, invites, emojis, application emojis, stickers, soundboard sounds, AutoMod rules, scheduled events, stage instances, audit logs, active/archived threads, thread members, entitlements, subscriptions, SKUs, applications, registered commands, prune results, poll voters, voice regions, guild onboarding, welcome screens, widget settings, guild templates, Linked Roles metadata and vanity URLs. List readers for roles, members, channels, threads and audit logs take the parent guild ID because the wire response can omit it. For another schema, use `response.json<YourType>()?` with `@derive(std.Json)`, or a `std.json.Cursor` over `response.body`. A no-content success has an empty body. Non-UTF-8 responses are available in `response.binary`. The native adapter limits each response to 8 MiB.

| Task | API |
| --- | --- |
| Edit/delete channels, threads, pins, reactions, poll voters, webhooks, DMs | [Channel and message helpers](../core/rest/channels.blood) |
| Edit guilds, roles and members, bulk ban, prune, audit logs, active threads | [Guild and member helpers](../core/rest/guilds.blood) |
| Onboarding, welcome screen, widget, templates, channel/role reordering, app emojis, Linked Roles metadata & voice regions | [Guild and application extras](../core/rest/guild_extras.blood) |
| Manage AutoModeration rules, scheduled events and stage instances | [Moderation and events helpers](../core/rest/moderation.blood) |
| Manage invites, emojis, stickers, soundboard, SKUs, entitlements and subscriptions | [Resource and monetization helpers](../core/rest/resources.blood) |
| OAuth2 authorization URLs, PKCE (`S256`), token exchange/refresh/revoke & user `BearerClient` | [OAuth2 core](../core/oauth2.blood) and [Bearer client](../live/oauth2.blood) |
| Compute role and overwrite bits, create or delete an overwrite | [Permissions](../core/permissions.blood) |
| Register, list, replace or remove commands (including user-install contexts & locales) | [Command methods](../core/interactions/command.blood) |
| Add mentions, embeds, uploads, forwarding, stickers and layouts | [Message guide](messages.md) |
| Send, edit or delete webhook messages with display or thread overrides | `WebhookId.execute` and `WebhookId.execute_with` |
| Make a lower-level call | [Generated route functions](../core/rest/routes.blood) and [request options](../core/rest/request.blood) |

The generated functions fill the HTTP method and path parameters. They do not execute a call or fill required query fields and bodies. Use `query(key, value)?` for each parameter. Use `with_json(value)` for a typed JSON value or `with_body(json)?` for encoded JSON. Pass unescaped path arguments. The route encodes each segment, so an emoji such as `🥯` or `bagel:22` is encoded exactly once. `with_reason(text)?` percent-encodes an audit reason. Only Discord endpoints that document an audit reason accept it.

IDs are separate Blood types containing `u64`. Parse external decimal text with `sanguicord.gateway.snowflake(value)?`. Never pass an ID through a floating-point JSON number. The library rejects zero and invalid path IDs. Use `MessageId` for the message argument even when its decimal digits happen to match a channel ID.

## Chain a request to an event

For a one-off response handler, attach a callback with `then`. The client stores it locally and consumes it once. Requests may finish out of order.

```blood
namespace mybot

pub fn check_account() -> sanguicord.Action {
    let request = sanguicord.rest.routes.get_my_user() catch { e => return .Invalid(e) }
    request.then { move result =>
        let .Ok(response) = move result else { return .Log("Lookup failed") }
        let me = response.user() ?? return .Log("Unexpected user")
        .Log("Connected as ${me.username}")
    }
}
```

An interaction can [defer and edit the original reply](interactions.md#defer-while-waiting-for-rest) in a single handler. Use either an inline callback or a string tag per request. `Action.prepare_in(mut ctx)?` is required for inline callbacks. Plain `prepare()?` returns `ContextRequired` when it cannot keep the callback alive.

Use `track` to receive a result in the bot’s event loop. The tag and context are local strings. The HTTP worker does not send them to Discord. This example responds only to the exact command `!dm` and opens a DM with its human sender.

```blood
namespace mybot

pub fn dm_client() -> sanguicord.Client {
    let bot = sanguicord.Client.new(guild_messages: true, message_content: true)
    bot.on_message_create { move m =>
        if m.is_bot() || m.content != "!dm" { return .Ignore }
        let request = m.author.id.open_dm() catch { e => return .Invalid(e) }
        request.track("welcome", "").action()
    }
    bot.on_rest { move done =>
        if done.tag != "welcome" { return .Ignore }
        let .Ok(response) = move done.result else { return .Log("Could not open the DM") }
        let channel = response.channel() ?? return .Log("Invalid DM response")
        channel.id.send("Hello!")
    }
    bot
}
```

`on_event` can also inspect `.Rest(done)` with the cache and mutable application state. An ordinary HTTP rejection produces a typed status and optional numeric Discord error code. Authentication failure, transport errors, queue overflow or an exhausted retry budget can end a session. If the socket is quiet, the driver wakes within a 100 ms polling interval while tagged operations are outstanding. Timers, scheduling and network latency can add delay.

## Authentication and rate limits

- Keep credentials out of handlers, logs and source control. The transport fixes the REST origin to `https://discord.com`. It uses a single-hop client. Authenticated requests attach a bot header, while interaction and token-bearing webhook requests omit it. The public `path` contains a literal `{token}` placeholder. Only an HTTP transport should call `wire_path()?`. Its result **can contain a secret**. Request bodies and response bodies may contain private content.
- The Gateway driver has separate queues for bot-authorized requests and token-bearing callbacks or webhooks. Each worker tracks the route, Discord’s reported bucket ID, and the major channel, guild or webhook. It spaces requests by at least 21 ms. Another eligible bucket can proceed during a route-specific wait. A global limit pauses that worker.
- A `429` is retried at most three times. The policy uses the longer valid delay from the response header and body, rounded up to milliseconds. Other failures are never automatically replayed. A timed-out POST may have succeeded. Check Discord before retrying.
- The standalone `RestClient` tracks per-bucket and global rate limits internally across calls. Separate OS processes still do not share counters. Coordinate throughput yourself if running multiple processes against the same bot token.
- `Request` and `Response` are available independently of native I/O. See [rate-limit policy](../core/rest/limits.blood), [bucket tracking](../core/rest/buckets.blood), [queue scheduler](../live/worker.blood), and [Discord rate limits](https://docs.discord.com/developers/topics/rate-limits).

## Schema coverage and regeneration

The routing table comes from [Discord’s v10 preview OpenAPI document](https://github.com/discord/discord-api-spec/blob/860a27080be053cf05dc1a7f810eec5e0631ef43/specs/openapi.json), under the [Discord MIT license](discord-api-spec-license.txt). At this revision 245 operations on 154 distinct paths list `BotToken` among their authentication alternatives. OAuth2 authorization, PKCE, form-encoded token exchange/refresh/revoke and user-scoped `BearerClient` endpoints are implemented alongside the table in [`sanguicord.oauth2`](../core/oauth2.blood) and [`sanguicord.live`](../live/oauth2.blood). Some operations also require particular platform access, permissions, scopes or user grants. Path coverage is independent of whether an application can use the endpoint.

Use the [Blood generator](../tools/routes.blood) only when updating or verifying this table. It reads a local schema and writes an ignored candidate. Normal builds use the checked-in source and never download the spec.

```powershell
$null = New-Item -ItemType Directory -Force -Path .\build
$revision = '860a27080be053cf05dc1a7f810eec5e0631ef43'
$url = "https://raw.githubusercontent.com/discord/discord-api-spec/$revision/specs/openapi.json"
Invoke-WebRequest -Uri $url -OutFile .\build\discord-openapi.json
$hash = (Get-FileHash -LiteralPath .\build\discord-openapi.json -Algorithm SHA256).Hash
if ($hash -ne '151E5DCCFA5E3D111FE869C8F13859F17366C40513E7322106357CF38765EAD3') {
    throw 'Unexpected schema revision'
}
blood run sanguicord.examples.codegen.main
git diff --no-index --ignore-space-at-eol -- core/rest/routes.blood build/routes.blood.txt
```

Review changes before replacing the generated source. An unknown path parameter fails generation so that it can be assigned a deliberate Blood type. To inspect the available methods locally, run `blood map --sig sanguicord.rest.routes`.
