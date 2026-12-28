# OAuth2, PKCE and HTTP Interactions

Sanguicord supports both Discord OAuth2 end-user authorization flows and stateless HTTP Interactions endpoints alongside Gateway bots.

## Build OAuth2 authorization URLs with PKCE (`S256`)

Use [`sanguicord.oauth2`](../core/oauth2.blood) to compute RFC 7636 PKCE `S256` code challenges, build validated `https://discord.com/oauth2/authorize` links (for both Guild Install and User Install scopes), and construct `application/x-www-form-urlencoded` requests for token exchange, refresh, client credentials and revocation.

```blood
namespace mybot

pub fn auth_link(app: sanguicord.ApplicationId, verifier: str)
    -> str fails { sanguicord.rest.BuildError } {
    let challenge = sanguicord.oauth2.pkce_challenge(verifier)?
    sanguicord.oauth2.AuthorizeUrl.new(app)
        .scope(.Identify)
        .scope(.Guilds)
        .code_grant()
        .redirect_uri("https://example.com/callback")
        .state("csrf-token")
        .pkce(challenge)
        .build()?
}
```

Form-encoded OAuth2 token requests never attach a `Bot` or `Bearer` `Authorization` header. See [oauth2_demo.blood](../examples/oauth2_demo.blood) for a runnable offline walkthrough.

## Call user-scoped endpoints with `BearerClient`

Exchange an authorization code with [`exchange_oauth2_code`](../live/oauth2.blood), wrap the access token in a linear `BearerToken`, and call Discord user endpoints through `BearerClient`:

```blood
namespace mybot

pub fn fetch_user_profile(move raw_token: str)
    -> sanguicord.User
    needs { std.sys.Net, std.sys.Poll, std.sys.Clock, std.sys.Random, std.sys.TlsRoots,
        std.sys.Dns, std.tasks.Tasks }
    fails { sanguicord.live.TokenError, sanguicord.live.Error } {
    let token = sanguicord.live.BearerToken.take(move raw_token)?
    let client = sanguicord.live.BearerClient.new(move token)
    defer client.close()
    client.me()?
}
```

`BearerClient` exposes `me()`, `authorization()`, `guilds()`, `connections()`, `update_role_connection(app, conn)` and `execute(request)`, and zeroizes its owned bearer token when closed. Use `refresh_oauth2_token` and `revoke_oauth2_token` to rotate or invalidate tokens.

## Serve stateless HTTP Interactions (Ed25519)

For serverless or Gateway-free bots configured with an Interactions Endpoint URL in the Discord Developer Portal, [`core/interactions/webhook.blood`](../core/interactions/webhook.blood) verifies `X-Signature-Ed25519` and `X-Signature-Timestamp` headers, responds to Discord `PING` (type `1`) with `{"type":1}`, and routes slash commands, buttons, select menus, autocomplete and modals through your existing `Client` handlers.

[`serve_interactions`](../live/interactions_server.blood) (and [`serve_interactions_until`](../live/interactions_server.blood) for cooperative `Atomic<bool>` shutdown) runs a native HTTP server that handles incoming interaction POSTs and forwards any deferred follow-ups asynchronously. See the complete opt-in entry point in [webhook_server.blood](../examples/webhook_server.blood).
