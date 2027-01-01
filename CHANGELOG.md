# Changelog

All notable changes to Sanguicord are documented in this file.

## [Unreleased]

### Changed
- Updated the workspace, CI and five locked Blood packages to 0.0.30 (`c28f09053cb2`). Live HTTP and Gateway entry points provide `tls.Unaudited`. Voice and audio playback callers must supply `tls.Tls` for the lifetime of the connection.
- Upgraded the workspace toolchain pin, CI workflow, docs, and locked first-party Blood dependencies (`html`, `http`, `schedule`, `tls`, `tls.io`) from Blood `0.0.25` to Blood `0.0.26` (`5e39bf1df33b`).
- Added `sanguicord.live.serve_interactions_until` for graceful `Atomic<bool>` / scope-cancellation shutdown over `http.Reactor`, replacing `http.serve_sharded_until` in loopback HTTP interaction tests after Blood `0.0.26` added a `std.Storable` bound on `serve_sharded_until` handlers.

## [0.2.0] - 2026-12-27

### Added
- **Voice Gateway v8, UDP AEAD RTP & DAVE E2EE:**
  - `VoiceManager` coordinating Gateway Op 4 joins/leaves, `VOICE_STATE_UPDATE`/`VOICE_SERVER_UPDATE` handshakes, and server migrations (`core/voice/manager.blood`).
  - `VoiceSession` v8 text + binary framing (`seq_ack`, ops 0–14, 21–31), 74-byte UDP IP Discovery, HChaCha20, `aead_aes256_gcm_rtpsize` and `aead_xchacha20_poly1305_rtpsize` RTP transport (`core/voice/session.blood`, `core/voice/rtp.blood`).
  - Native DAVE E2EE frame cipher (AES-128-GCM truncated 8-byte tag, `0xFAFA` footer, ULEB128 nonce and unencrypted ranges, HKDF-SHA256 generation key ratchet, replay protection, Opus silence passthrough) and pluggable `DaveMlsProvider` service (`core/voice/dave.blood`).
  - Pure-Blood RFC 7845 `OggOpusReader` + `encode_ogg_opus`, WebM/Matroska EBML `WebmOpusReader`, `AudioTrack`, `TrackQueue`, linear `VoiceConnection` with Op 7 Resume and `drive_mls`, and 20 ms paced `AudioPlayer` (`core/voice/audio.blood`, `live/voice.blood`, `live/audio_player.blood`).
  - Optional runtime-loaded C FFI packages: `ffi/opus` (`sanguicord.opus` for `libopus` PCM ↔ Opus) and `ffi/dave` (`sanguicord.dave` for `discord/libdave` MLS RFC 9420 `LibDaveMlsLayer`).
- **OAuth2, PKCE & HTTP Interactions:**
  - `sanguicord.oauth2` (`Scope`, `Prompt`, RFC 7636 `pkce_challenge`, `AuthorizeUrl`, form-encoded token exchange/refresh/client-credentials/revoke, Linked Roles, `guilds.join`) and linear `BearerToken` / `BearerClient` (`core/oauth2.blood`, `live/oauth2.blood`).
  - Ed25519 HTTP Interactions verification (`verify_interaction_signature`, `Client.handle_http_interaction`) and native server (`serve_interactions`) (`core/interactions/webhook.blood`, `live/interactions_server.blood`).
- **Sharding, Compression, Cache Sync, Collectors & Command Framework:**
  - Continuous `zstd-stream` Gateway compression and automatic multi-shard supervisor (`ShardPlan`, `login_sharded`, `run_sharded`) with `max_concurrency` Identify pacing (`live/shards.blood`, `live/gateway.blood`).
  - Rich `Cache` queries & `CacheStats`, versioned JSON snapshots, `CacheDelta`, capability-free `CacheSync`, atomic file snapshot helpers, and native TCP RESP2 `RedisCacheClient` / `RedisCacheSync` (`core/cache_store.blood`, `live/cache_adapters.blood`).
  - Interactive message/component collectors (`Context.collect_message`, `Context.collect_interaction`, `sweep_collectors`) and command middleware (`CooldownScope`, `CommandGuard`, `CommandGroup`) (`core/collectors.blood`, `core/framework.blood`).
- **Full Discord API v10 REST Builders, Decoders, Formatting & CDN:**
  - Enriched models, `sanguicord.format`, `sanguicord.cdn`, user-install commands & localizations, dynamic prefix routing, message forwarding/stickers/polls/components, paced `RestClient` with ~60 typed helpers, plus builders & decoders for AutoMod, scheduled events + exceptions, stages, webhooks, audit logs, onboarding, welcome screen, widget, templates, channel/role reordering, app emojis, Linked Roles metadata, sticker packs, join requests, invite target users, lobbies, and voice regions.
- **Examples, Documentation & CI:**
  - Added runnable examples (`webhook_server`, `sharded`, `oauth2_demo`, `voice_demo`, `collectors_demo`), three new docs guides (`docs/voice.md`, `docs/oauth2.md`, `docs/scaling.md`), and GitHub Actions CI (`.github/workflows/ci.yml`).

## [0.1.0] - 2026-12-26

### Added
- Initial Blood 0.0.24 / 0.0.25 Discord API v10 library (`sanguicord` capability-free core + `sanguicord.live` native Gateway/REST transport), 79 Gateway events, 245 generated REST endpoints, interactive offline + public WebAssembly documentation site (`sanguicord.cc`), and MIT license.
