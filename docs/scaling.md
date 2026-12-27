# Sharding, Distributed Cache Sync and Command Framework

Scale Sanguicord bots across multiple shards, persist or replicate cached Discord state to files or Redis, collect interactive multi-step user inputs, and enforce declarative command guards and cooldowns.

## Automatic multi-shard supervision and `zstd-stream`

Large bots can enable continuous `zstd-stream` Gateway compression (`client.gateway.compression = .ZstdStream`) and launch concurrent shards with [`run_sharded` or `login_sharded`](../live/shards.blood). `ShardPlan` accepts `.Auto` (uses Discord's recommended shard count from `/gateway/bot`), `.Fixed(count)`, or `.Range { start, end, total }` for multi-host sharding, pacing Identify waves according to Discord's `session_start_limit.max_concurrency`.

See the complete opt-in multi-shard entry point in [sharded.blood](../examples/sharded.blood).

## Cache queries, snapshots and Redis replication

Beyond single-ID lookups, [`Cache`](../core/cache.blood) exposes `stats()`, `guilds()`, `guild_channels(guild_id)`, `guild_roles(guild_id)`, `guild_members(guild_id)`, `channel_messages(channel_id)`, `guild_voice_states(guild_id)` and `voice_channel_members(channel_id)`.

- **Snapshots:** serialize and restore a cache across restarts with `Cache.export_snapshot()` / `Cache.import_snapshot(json)` or atomically to disk with [`save_cache_snapshot` and `load_cache_snapshot`](../live/cache_adapters.blood).
- **Distributed `CacheSync`:** [`core/cache_store.blood`](../core/cache_store.blood) defines typed `CacheDelta` mutations and the capability-free `CacheSync` service. Provide [`RedisCacheSync`](../live/cache_adapters.blood) and call `Client.dispatch_synced` to stream `HSET` / `HDEL` / `DEL` updates directly to Redis over native TCP RESP2, or use `RedisCacheClient` for cross-shard snapshot handoff.

## Interactive collectors and command framework

Register filtered message or interaction waiters directly on `Context` ([`core/collectors.blood`](../core/collectors.blood)):

- `Context.collect_message_until(filter, config, on_collect, on_end)` and `Context.collect_interaction_until(...)` capture follow-up replies, pagination button clicks or modal submissions. Set `consume_event: true` so a wizard consumes matching events without invoking default handlers, and call `Context.sweep_collectors(now_ms)` to trigger `.Expired` cleanup.
- [`core/framework.blood`](../core/framework.blood) adds scoped cooldowns (`CooldownScope`: `Global`, `Guild`, `Channel`, `User`, `Member`), `CommandGuard` middleware (guild-only, user & bot permissions, role/user allowlists and cooldowns), and declarative subcommand routing with `CommandGroup`:

```blood
namespace mybot

priv fn on_ping_sub(move i: sanguicord.Interaction) -> sanguicord.Action {
    i.ephemeral("Subcommand ok!")
}

pub fn build_admin_group() -> sanguicord.CommandGroup {
    sanguicord.CommandGroup.new("admin", "Server administration")
        .permissions(sanguicord.permissions.MANAGE_GUILD)
        .subcommand(sanguicord.SubcommandSpec {
            name: "status",
            description: "Check bot status",
        }, on_ping_sub)
}

pub fn attach_admin(mut bot: sanguicord.Client) {
    bot.command_group(build_admin_group())
}
```

Run `blood run sanguicord.examples.collectors_demo.main` or inspect [collectors_demo.blood](../examples/collectors_demo.blood) to see collectors, cooldowns and cache snapshots working offline.
