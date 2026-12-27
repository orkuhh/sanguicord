# Gateway, intents and application state

`sanguicord.Client` owns the configuration and handlers. `sanguicord.live.login` consumes a bot token and runs the native transport. `sanguicord.gateway.Session` is the same protocol state machine without networking.

## Configure a client

```blood
namespace mybot

pub fn counting_client() -> sanguicord.Client {
    let bot = sanguicord.Client.new(guilds: true, guild_messages: true)
    bot.gateway.presence = .Some(sanguicord.Status.playing("Chess"))
    bot.gateway.max_reconnects = 3
    bot.cache = sanguicord.CacheConfig { guilds: 50, channels: 200, users: 500, messages: 200 }
    bot.on_event { mut ctx, event =>
        if event is .MessageCreate(m) {
            if m.is_bot() { return .Ignore }
            let count = ctx.state.increment("messages")
            return .Log("Human messages seen $count")
        }
        .Ignore
    }
    bot.on_ready { move ready => .Log("Ready as ${ready.user.username}") }
    bot
}
```

Counting messages needs no access to the text. All flags default to false. Enable `message_content` if your bot reads ordinary guild message text, and turn it on in the Developer Portal. `guild_members` and `guild_presences` are also privileged. [The intent definitions](../core/intents.blood) expose `bits()`, `from_bits(mask)` and `privileged()`. Use the [official event-to-intent table](https://docs.discord.com/developers/events/gateway#gateway-intents) when choosing subscriptions.

## How a dispatch runs

1. The cache processes the event, including applying partial message edits and deletions. When using `Client.dispatch_synced`, typed `CacheDelta` mutations are also streamed to any attached `CacheSync` layer.
2. Active message and interaction collectors on `Context` evaluate matching filters (`Context.collect_message`, `Context.collect_interaction`). A collector with `consume_event: true` can handle a multi-step wizard or confirmation prompt without triggering the primary route; call `Context.sweep_collectors(now_ms)` to expire timed collectors cleanly.
3. Every `on_event` callback runs in registration order. Each borrows the event and gets mutable access to `Context`.
4. Every `listen` callback runs in registration order with read-only cache and event access.
5. One typed handler takes ownership of the event. An [interaction route](interactions.md) can take precedence over `on_interaction_create`. Registering a second handler for the same typed hook replaces the first.
6. `Action.prepare_in(mut ctx)` binds callbacks, validates the batch and collects logs, Gateway commands and REST requests. A bad builder fails the entire preparation. A batch preserves order inside each collection. It gives no atomicity or delivery ordering across network queues.

Callbacks are non-capturing functions and run serially on the Gateway owner. Avoid blocking work here. Return `.Ignore`, `.Log(line)`, `.Request(request)`, `.Gateway(command)` or `.Batch(actions)`. A reply is also an action. `Action.from_request(try expression)` converts a fallible request builder into an action. Use [tracked HTTP results](rest.md#chain-a-request-to-an-event) to continue an operation later.

The live driver exposes the current bot's user ID in `ctx.self_id`, shard selection in `ctx.shard`, and the latest Gateway sequence and heartbeat round trip in `ctx.sequence` and `ctx.latency_ms`. Metrics are optional until received. A custom transport can call `ctx.sync_session(session)` before dispatch.

Return `.Stop` to close the WebSocket normally and return from login without reconnecting. This cancels outstanding HTTP work. If a final send must complete first, return `.Stop` from its `then` handler. A single batch can combine shutdown with logs. Mixing shutdown and new network work in one batch returns `InvalidPayload`.

For a single event use `bot.dispatch(move event)`. For a stream, reuse a context as in this offline helper.

```blood
namespace mybot

pub fn process(bot: sanguicord.Client, mut ctx: sanguicord.Context, move event: sanguicord.Event)
    -> sanguicord.Prepared fails { sanguicord.rest.BuildError } {
    bot.dispatch_in(mut ctx, move event).prepare_in(mut ctx)?
}
```

Create the context with `bot.context()` once per client runtime. [The board replay](../examples/board/offline.blood) exercises dispatch with complete raw JSON frames.

## Cache and state

[CacheConfig](../core/cache.blood) sets an independent maximum for each store. All are zero by default. Each store evicts its oldest insertion across all guilds. Editing or reading an object does not refresh its position. Cache access returns a borrowed optional view. Handle missing data even when a store is enabled.

| Capacity | Lookup |
| --- | --- |
| `messages` | `cache.message(message_id)` |
| `channels` | `cache.channel(channel_id)`, including threads |
| `guilds` | `cache.guild(guild_id)`, a summary with no nested collections |
| `members` | `cache.member(guild_id, user_id)` |
| `roles` | `cache.role(role_id)` |
| `users` | `cache.user(user_id)` |
| `voices` | `cache.voice_state(guild_id, user_id)` |
| `presences` | `cache.presence(guild_id, user_id)` |

GuildCreate seeds the voice and presence stores when the payload includes those fields. Member chunks retain the request nonce and can add presence records. The guild member count is a best-effort estimate based on observed joins and leaves. A fresh Ready clears Discord data. Resume preserves it. Query helpers (`Cache.stats`, `guild_channels`, `guild_roles`, `guild_members`, `channel_messages`, `guild_voice_states`, `voice_channel_members`) inspect cached collections directly. For cross-shard or external stores (Redis, SQLite, PostgreSQL or IPC), serialize and restore state with `Cache.export_snapshot` and `Cache.import_snapshot`, apply replicated `CacheDelta` events via `Cache.apply_delta`, or provide a custom [`CacheSync`](../core/cache_store.blood) layer with `Client.dispatch_synced`. Interactive message and component waiters live on `Context` in [collectors](../core/collectors.blood). `ctx.state` is a separate application-owned store. `set(key, value)` and `get<T>(key)?` accept JSON types. `increment(key)` advances an independent counter. `remove(key)` clears both kinds at that key. `clear()` clears everything in that store. This state survives a fresh Ready and ends with the runtime. Bound keys yourself, particularly when deriving them from user input.

`Channel.permissions_for` evaluates the guild owner, administrator, roles and explicit channel overwrites. Use a guild object with its role collection, such as a GuildCreate event or a full REST fetch. A cached summary lacks these roles. The result is a bitset, and Discord still enforces role hierarchy, timeouts, implicit permission dependencies and changes after the snapshot. See [permission helpers](../core/permissions.blood) and [Discord permissions](https://docs.discord.com/developers/topics/permissions).

## Connection lifecycle

- The [driver](../live/login.blood) discovers the Gateway and checks the session start budget. It opens a JSON WebSocket (optionally with `bot.gateway.compression = .ZstdStream` for continuous `zstd-stream` transport compression), handles Hello, sends Identify and waits for Ready. Initial heartbeat timing is jittered. Both server-requested and scheduled heartbeats include the latest sequence or null. Missing an ACK triggers recovery.
- Resume uses the private session ID, sequence and a validated Discord Gateway hostname. The driver accepts replayed events before Resumed and resets the decompression stream on each new socket. Invalid session state can force a new Identify. A terminal code such as 4004, 4013 or 4014 stops the client. See [close policy](../core/gateway/resume.blood) and [session tests](../core/gateway/session_tests.blood).
- `bot.gateway.max_reconnects` defaults to five. Zero disables retries. The retry counter resets after a ready connection lasts at least a minute. The driver backs off with jitter, respects the discovery budget and reserves fresh Identify attempts at least five seconds apart. A session ticket is memory-only.
- `bot.gateway.shard = .Some(sanguicord.Shard { index: 0, count: 2 })` selects a single shard, and `shard.contains(guild_id)` checks guild assignment. For automatic multi-shard bots, use [`login_sharded`](../live/shards.blood) or `run_sharded` with `ShardPlan.Auto`, `.Fixed(count)` or `.Range { start, end, total }` to run shards concurrently with `/gateway/bot` Identify wave pacing (`max_concurrency`).
- `bot.gateway.queue_capacity` defaults to 64 per HTTP worker. The driver fails on overflow. Set `stop_on_http_error` to true to treat untracked HTTP failures strictly. [Rate limits and result handling](rest.md#authentication-and-rate-limits) are separate from Gateway limits.
- `GatewayCommand` supports `.Presence` (Playing, Streaming, Listening, Watching, Custom and Competing via `Status` helpers), `.Voice`, `.Members`, `.MembersByIds` (with optional presences) and `.SoundboardSounds` (Opcode 31). The driver enforces a rolling 120 Gateway sends per minute and five presence updates per 20 seconds. After joining a voice channel with `GatewayCommand.Voice`, combine the resulting `VoiceState.session_id` and `VoiceServer` via `VoiceCredentials.from_server` and connect using [`VoiceConnection`](../live/voice.blood) for Voice Gateway v8 (`?v=8`), 74-byte UDP IP Discovery, AEAD RTP encryption (`aead_aes256_gcm_rtpsize` and `aead_xchacha20_poly1305_rtpsize`), DAVE E2EE media framing and ratchets ([voice protocol](../core/voice/session.blood), [RTP AEAD](../core/voice/rtp.blood), [DAVE E2EE](../core/voice/dave.blood)), and pluggable MLS handshakes via `DaveMlsProvider`.

## Event index

These hooks have named Blood payloads. Types project specific fields, so consult [the models](../core/models.blood), [extended events](../core/resources/events.blood), and [Discord’s event definitions](https://docs.discord.com/developers/events/gateway-events) for details. `on_unknown` opts in to otherwise ignored event names as `UnknownEvent`. Its data may contain sensitive raw JSON. `on_rest` is local and receives `sanguicord.rest.Completion`, outside the table below.

| Gateway dispatch | Client hook | Payload in `sanguicord` |
| --- | --- | --- |
| `APPLICATION_COMMAND_PERMISSIONS_UPDATE` | `on_application_command_permissions_update` | `CommandPermissions` |
| `AUTO_MODERATION_ACTION_EXECUTION` | `on_auto_moderation_action_execution` | `AutoAction` |
| `AUTO_MODERATION_RULE_CREATE` | `on_auto_moderation_rule_create` | `AutoRule` |
| `AUTO_MODERATION_RULE_DELETE` | `on_auto_moderation_rule_delete` | `AutoRule` |
| `AUTO_MODERATION_RULE_UPDATE` | `on_auto_moderation_rule_update` | `AutoRule` |
| `CHANNEL_CREATE` | `on_channel_create` | `Channel` |
| `CHANNEL_DELETE` | `on_channel_delete` | `Channel` |
| `CHANNEL_INFO` | `on_channel_info` | `ChannelInfo` |
| `CHANNEL_PINS_UPDATE` | `on_channel_pins_update` | `Pins` |
| `CHANNEL_UPDATE` | `on_channel_update` | `Channel` |
| `ENTITLEMENT_CREATE` | `on_entitlement_create` | `Entitlement` |
| `ENTITLEMENT_DELETE` | `on_entitlement_delete` | `Entitlement` |
| `ENTITLEMENT_UPDATE` | `on_entitlement_update` | `Entitlement` |
| `GUILD_AUDIT_LOG_ENTRY_CREATE` | `on_guild_audit_log_entry_create` | `AuditEntry` |
| `GUILD_BAN_ADD` | `on_guild_ban_add` | `GuildUser` |
| `GUILD_BAN_REMOVE` | `on_guild_ban_remove` | `GuildUser` |
| `GUILD_CREATE` | `on_guild_create` | `Guild` |
| `GUILD_DELETE` | `on_guild_delete` | `GuildDelete` |
| `GUILD_EMOJIS_UPDATE` | `on_guild_emojis_update` | `GuildEmojis` |
| `GUILD_INTEGRATIONS_UPDATE` | `on_guild_integrations_update` | `GuildIntegrations` |
| `GUILD_MEMBER_ADD` | `on_guild_member_add` | `Member` |
| `GUILD_MEMBER_REMOVE` | `on_guild_member_remove` | `GuildUser` |
| `GUILD_MEMBER_UPDATE` | `on_guild_member_update` | `Member` |
| `GUILD_MEMBERS_CHUNK` | `on_guild_members_chunk` | `MembersChunk` |
| `GUILD_ROLE_CREATE` | `on_guild_role_create` | `Role` |
| `GUILD_ROLE_DELETE` | `on_guild_role_delete` | `RoleDelete` |
| `GUILD_ROLE_UPDATE` | `on_guild_role_update` | `Role` |
| `GUILD_SCHEDULED_EVENT_CREATE` | `on_guild_scheduled_event_create` | `ScheduledEvent` |
| `GUILD_SCHEDULED_EVENT_DELETE` | `on_guild_scheduled_event_delete` | `ScheduledEvent` |
| `GUILD_SCHEDULED_EVENT_UPDATE` | `on_guild_scheduled_event_update` | `ScheduledEvent` |
| `GUILD_SCHEDULED_EVENT_USER_ADD` | `on_guild_scheduled_event_user_add` | `ScheduledEventUser` |
| `GUILD_SCHEDULED_EVENT_USER_REMOVE` | `on_guild_scheduled_event_user_remove` | `ScheduledEventUser` |
| `GUILD_SOUNDBOARD_SOUND_CREATE` | `on_guild_soundboard_sound_create` | `Sound` |
| `GUILD_SOUNDBOARD_SOUND_DELETE` | `on_guild_soundboard_sound_delete` | `SoundDelete` |
| `GUILD_SOUNDBOARD_SOUND_UPDATE` | `on_guild_soundboard_sound_update` | `Sound` |
| `GUILD_SOUNDBOARD_SOUNDS_UPDATE` | `on_guild_soundboard_sounds_update` | `Sounds` |
| `GUILD_STICKERS_UPDATE` | `on_guild_stickers_update` | `GuildStickers` |
| `GUILD_UPDATE` | `on_guild_update` | `Guild` |
| `INTEGRATION_CREATE` | `on_integration_create` | `Integration` |
| `INTEGRATION_DELETE` | `on_integration_delete` | `Integration` |
| `INTEGRATION_UPDATE` | `on_integration_update` | `Integration` |
| `INTERACTION_CREATE` | `on_interaction_create` | `Interaction` |
| `INVITE_CREATE` | `on_invite_create` | `Invite` |
| `INVITE_DELETE` | `on_invite_delete` | `Invite` |
| `MESSAGE_CREATE` | `on_message_create` | `MessageCreate` |
| `MESSAGE_DELETE` | `on_message_delete` | `MessageDelete` |
| `MESSAGE_DELETE_BULK` | `on_message_delete_bulk` | `MessageDeleteBulk` |
| `MESSAGE_POLL_VOTE_ADD` | `on_message_poll_vote_add` | `PollVote` |
| `MESSAGE_POLL_VOTE_REMOVE` | `on_message_poll_vote_remove` | `PollVote` |
| `MESSAGE_REACTION_ADD` | `on_message_reaction_add` | `Reaction` |
| `MESSAGE_REACTION_REMOVE` | `on_message_reaction_remove` | `Reaction` |
| `MESSAGE_REACTION_REMOVE_ALL` | `on_message_reaction_remove_all` | `ReactionsCleared` |
| `MESSAGE_REACTION_REMOVE_EMOJI` | `on_message_reaction_remove_emoji` | `ReactionsCleared` |
| `MESSAGE_UPDATE` | `on_message_update` | `MessageUpdate` |
| `PRESENCE_UPDATE` | `on_presence_update` | `Presence` |
| `RATE_LIMITED` | `on_rate_limited` | `RateLimited` |
| `READY` | `on_ready` | `Ready` |
| `RESUMED` | `on_resumed` | `Resumed` |
| `SOUNDBOARD_SOUNDS` | `on_soundboard_sounds` | `Sounds` |
| `STAGE_INSTANCE_CREATE` | `on_stage_instance_create` | `Stage` |
| `STAGE_INSTANCE_DELETE` | `on_stage_instance_delete` | `Stage` |
| `STAGE_INSTANCE_UPDATE` | `on_stage_instance_update` | `Stage` |
| `SUBSCRIPTION_CREATE` | `on_subscription_create` | `Subscription` |
| `SUBSCRIPTION_DELETE` | `on_subscription_delete` | `Subscription` |
| `SUBSCRIPTION_UPDATE` | `on_subscription_update` | `Subscription` |
| `THREAD_CREATE` | `on_thread_create` | `Channel` |
| `THREAD_DELETE` | `on_thread_delete` | `Channel` |
| `THREAD_LIST_SYNC` | `on_thread_list_sync` | `ThreadSync` |
| `THREAD_MEMBER_UPDATE` | `on_thread_member_update` | `ThreadMember` |
| `THREAD_MEMBERS_UPDATE` | `on_thread_members_update` | `ThreadMembers` |
| `THREAD_UPDATE` | `on_thread_update` | `Channel` |
| `TYPING_START` | `on_typing_start` | `Typing` |
| `USER_UPDATE` | `on_user_update` | `User` |
| `VOICE_CHANNEL_EFFECT_SEND` | `on_voice_channel_effect_send` | `VoiceEffect` |
| `VOICE_CHANNEL_START_TIME_UPDATE` | `on_voice_channel_start_time_update` | `VoiceChannelStatus` |
| `VOICE_CHANNEL_STATUS_UPDATE` | `on_voice_channel_status_update` | `VoiceChannelStatus` |
| `VOICE_SERVER_UPDATE` | `on_voice_server_update` | `VoiceServer` |
| `VOICE_STATE_UPDATE` | `on_voice_state_update` | `VoiceState` |
| `WEBHOOKS_UPDATE` | `on_webhooks_update` | `WebhooksUpdate` |
