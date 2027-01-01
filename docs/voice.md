# Voice Gateway v8, Audio Playback and DAVE E2EE

Sanguicord implements Discord Voice Gateway v8 (`?v=8`), 74-byte UDP IP Discovery, AEAD RTP transport (`aead_aes256_gcm_rtpsize` and `aead_xchacha20_poly1305_rtpsize`), Ogg-Opus and WebM-Opus demuxing, a 20 ms paced `AudioPlayer`, and DAVE end-to-end encryption framing natively in Blood.

## Coordinate voice handshakes with `VoiceManager`

Joining a Discord voice channel requires sending Gateway Opcode 4 (`Voice State Update`) and pairing the resulting `VOICE_STATE_UPDATE` (`session_id`) with `VOICE_SERVER_UPDATE` (`endpoint` and private voice `token`). [`VoiceManager`](../core/voice/manager.blood) tracks both events per guild and detects server migrations automatically.

```blood
namespace mybot

pub fn connect_flow(guild: sanguicord.GuildId, channel: sanguicord.ChannelId)
    -> sanguicord.GatewayCommand {
    let mgr = sanguicord.voice.VoiceManager.new()
    mgr.set_self_id(sanguicord.UserId { value: 100 })
    mgr.join(guild, channel, sanguicord.voice.VoiceJoinOptions { self_deaf: true })
}
```

Feed incoming `Ready`, `VoiceStateUpdate` and `VoiceServerUpdate` events into `mgr.on_event(event)`. When both handshake pieces arrive, `VoiceManager` emits `.Connect(creds)` (or `.Migrate(creds)` if Discord moves the guild to another voice server). Always call `creds.clear()` once the connection has identified.

## Connect over WSS v8 and UDP AEAD

Live voice calls require `tls.Tls`. Add `Dep { name: "tls", source: .Blood, caps: [.Fs] }` to your application and keep the same provider in scope from `VoiceConnection.connect` through playback, resume and `conn.close()`. The loopback tests use `tls.Unaudited`, Blood’s experimental pure-Blood implementation.

[`VoiceConnection.connect`](../live/voice.blood) performs the full Voice Gateway v8 handshake over TLS WebSocket (`?v=8`), runs 74-byte UDP IP Discovery on a native `SockKind.Datagram` socket, selects `aead_aes256_gcm_rtpsize` (or `aead_xchacha20_poly1305_rtpsize`), receives the 32-byte transport secret key, and initializes [`RtpSender` and `RtpReceiver`](../core/voice/rtp.blood).

- Call `conn.poll_gateway(timeout_ms)` periodically to process Voice v8 text/binary frames and send due `seq_ack` heartbeats (Opcode 3).
- If the signaling WebSocket drops, call `conn.resume(creds, cfg)?` to issue Opcode 7 (`Resume`) with the latest `seq_ack` while keeping the UDP socket and RTP keys intact.
- Always call `conn.close()` on exit (`VoiceConnection` is `linear`) so RTP keys, DAVE ratchets, the UDP socket and the WebSocket are zeroized and closed.

## Demux Ogg-Opus / WebM-Opus and drive `AudioPlayer`

[`OggOpusReader`](../core/voice/audio.blood) parses RFC 7845 Ogg-Opus containers (`OpusHead`, `OpusTags`, laced audio pages), and `WebmOpusReader` extracts Opus packets from WebM/Matroska EBML Clusters and SimpleBlocks (unlaced, Xiph, fixed-size and EBML lacing). Load decoded tracks into a [`TrackQueue`](../core/voice/audio.blood) and play them over a `VoiceConnection` with [`AudioPlayer`](../live/audio_player.blood):

```blood
namespace mybot

pub fn load_demo_queue() -> sanguicord.voice.TrackQueue fails { sanguicord.voice.VoiceError } {
    let ogg = sanguicord.voice.encode_ogg_opus(
        sanguicord.voice.OpusHead { channels: 2 },
        [sanguicord.voice.opus_silence()],
    )
    let track = sanguicord.voice.AudioTrack.from_ogg_opus("intro.opus", ogg.view_of())?
    let queue = sanguicord.voice.TrackQueue.new()
    queue.push(move track)
    queue
}
```

`AudioPlayer.play_all(mut conn)` sends Opcode 5 (`Speaking` on), paces each 48 kHz Opus frame on a drift-compensated 20 ms monotonic clock, polls the Voice Gateway for heartbeats, and finishes with Discord's recommended five-frame Opus silence burst (`send_silence_burst`) and `Speaking` off. See the offline round-trip demo in [voice_demo.blood](../examples/voice_demo.blood).

## DAVE E2EE and optional C FFI packages

[`core/voice/dave.blood`](../core/voice/dave.blood) implements DAVE media frame encryption and decryption natively (AES-128-GCM with 8-byte truncated tag verified in constant time, `0xFAFA` magic footer, ULEB128 nonce and unencrypted ranges, HKDF-SHA256 generation key ratchets, replay rejection, and Opus silence passthrough), along with the capability-free `DaveMlsProvider` service for MLS RFC 9420 group handshakes.

Call `conn.drive_mls(step)` inside your Voice Gateway loop to dispatch binary DAVE opcodes (25 External Sender, 27 Proposals, 29 Commit, 30 Welcome) and control opcodes (24 Prepare Epoch) through any provided `DaveMlsProvider` layer.

Two optional C FFI workspace packages keep `core/` (`caps: []`) and `live/` pure Blood while enabling native codecs and live MLS when needed:

- **[`ffi/opus`](https://github.com/orkuhh/sanguicord/tree/main/ffi/opus)** (`sanguicord.opus`): dynamically loads `libopus` (`opus.dll` / `libopus.so.0` / `libopus.dylib`) for 48 kHz PCM ↔ Opus encoding and decoding via linear `OpusEncoder` and `OpusDecoder`.
- **[`ffi/dave`](https://github.com/orkuhh/sanguicord/tree/main/ffi/dave)** (`sanguicord.dave`): dynamically loads `discord/libdave` (`dave.dll` / `libdave.so` / `libdave.dylib`) and exports `LibDaveMlsLayer` implementing `DaveMlsProvider` for live Discord voice calls.
