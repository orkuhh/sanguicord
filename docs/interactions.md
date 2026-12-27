# Application commands and interactions

The [idea board](../examples/board/client.blood) is a complete second application. It needs the Guilds intent only. Its slash command sends a card with a menu and button. A selection prompts a private confirmation. Pressing the button opens a form. Submitting the form shows a private preview and discards the note.

```powershell
blood run sanguicord.examples.board.main
```

This is [a deterministic replay](../examples/board/offline.blood). Inspect command definitions and the outgoing redacted callbacks without a network connection.

## Declare and route a command

```blood
namespace mybot

pub fn search_client() -> sanguicord.Client {
    let bot = sanguicord.Client.new(guilds: true)
    let query = sanguicord.CommandOption.text("topic", "Topic to search")
        .required().length(1, 50).autocomplete()
    let command = sanguicord.Command.slash("find", "Find a guide").option(move query)
    bot.command(move command) { move i =>
        let .Some(topic) = i.text("topic") else { return i.ephemeral("Enter a topic.") }
        if topic == "gateway" { return i.ephemeral("See the Gateway guide.") }
        if topic == "rest" { return i.ephemeral("See the REST guide.") }
        i.ephemeral("Unknown topic.")
    }
    bot.on_autocomplete("find") { move i =>
        i.suggest([
            sanguicord.Choice.text("Gateway", "gateway"),
            sanguicord.Choice.text("REST", "rest"),
        ])
    }
    bot
}
```

- `Command.slash` creates a chat input command. `Command.user` and `Command.message` create context menu commands. Their targets appear as `i.target_id`. Use `.permissions(mask)` to declare default member permissions. Check authorization again for sensitive actions.
- `CommandOption` supports subcommands, groups, text, integer, Boolean, number, user, role, channel, mentionable and attachment options. Build a tree with `.option`. Put required options before optional options. Use either fixed choices or autocomplete for a given option.
- Read `i.subcommands` for the selected path. Leaf arguments are available through `i.text`, `i.integer`, `i.boolean` or `i.option`. Match `OptionValue` for typed IDs. `i.focused()` identifies the argument being completed. Suggestions are hints, so revalidate submitted input.
- `bot.command` binds a handler to the command kind and name. A later binding for the same pair replaces it. Unmatched commands can use `on_command(name)` when registration happens elsewhere. Use `on_button`, `on_select` and `on_modal` with a custom ID. `on_autocomplete` takes the command name. `on_interaction_create` is the fallback.
- `i.values` contains the selected menu values. Read modal text by field ID using `i.text("field")`. Treat the values and custom IDs as user-controlled. Validate the actor, guild and originating message where needed.

## Resolve Discord objects locally

Discord can send [resolved data](https://docs.discord.com/developers/interactions/receiving-and-responding#resolved-data-structure) with commands, selects and forms. `i.user_option(name)`, `i.member_option(name)`, `i.role_option(name)`, `i.channel_option(name)` and `i.attachment_option(name)` return optional typed objects without a REST lookup. A mentionable option may resolve to a user or a role. Numeric options use `i.number(name)`. For context menus use `i.target_user()`, `i.target_member()` or `i.target_message()`.

`i.resolved` also accepts typed IDs directly. The library joins partial guild members to their user records and checks IDs. Missing or incomplete objects can return `.None`. These projections do not replace cache entries. `i.member` describes the invoker in a guild. `i.permissions` and `i.app_permissions` refer to the invoker and application respectively. `i.locale` and `i.guild_locale` are optional.

```blood
namespace mybot

pub fn inspect_client() -> sanguicord.Client {
    let bot = sanguicord.Client.new(guilds: true)
    bot.command(sanguicord.Command.user("View account")) { move i =>
        let .Some(user) = i.target_user() else { return i.ephemeral("Account unavailable.") }
        let created = sanguicord.created_at_ms(user.id.value) / 1000
        i.ephemeral("${user.display_name()} joined Discord <t:$created:R>.")
    }
    bot
}
```

## Build a form

```blood
namespace mybot

pub fn settings_form() -> sanguicord.Modal {
    sanguicord.Modal.new("prefs", "Preferences")
        .radio("format", "Format", [
            sanguicord.SelectOption.new("Compact", "small"),
            sanguicord.SelectOption.new("Detailed", "large"),
        ], true)
        .select("Who can help?", sanguicord.SelectMenu.entities("helpers", .User).range(0, 3))
        .checkbox("updates", "Receive updates", false)
        .color_picker("accent", "Accent color", .Some(0x3377aa), false)
        .file_upload("photos", "Optional pictures", 0, 2)
}
```

Return `i.show_modal(settings_form())` from a command, menu action, select or button. Register `on_modal("prefs")` and inspect `i.text("format")`, `i.boolean("updates")`, `i.integer("accent")` and `i.input_values("helpers")`. Optional values can be absent. For files, parse each element of `i.input_values("photos")` with `sanguicord.gateway.snowflake`, then call `i.resolved.attachment(AttachmentId { value: id })`. Check the file type and size before accepting user uploads. The library does not download the files.

You can also use `.input` with a short or paragraph `TextInput`, `.checkboxes` with a list of choices, and `.text` for explanatory text. [Form tests](../core/interactions/modal_tests.blood) cover valid and invalid limits, null selections and file metadata.

## Acknowledge and continue

[Discord requires an initial response within three seconds](https://docs.discord.com/developers/interactions/receiving-and-responding#interaction-response). The interaction token remains usable for follow-ups for up to 15 minutes after a valid acknowledgement. Send one initial response. Observers that inspect interactions must avoid adding a second acknowledgement.

| Purpose | Interaction method |
| --- | --- |
| Public or private text | `i.reply(text)`, `i.ephemeral(text)` |
| [Rich message](messages.md) | `i.respond(move message, .Public)` or `.Ephemeral` |
| Acknowledge longer work | `i.defer_reply(.Ephemeral)` |
| Change a component’s message | `i.update(move message)` or `i.defer_update()` |
| Show a form | `i.show_modal(modal)` |
| Complete an option | `i.suggest(choices)` |
| Fetch the initial reply | `i.original()?` returns a REST request |
| Change the initial reply | `i.edit_original(move message)`, `i.delete_original()` |
| Create or change a follow-up | `i.follow_up(move message, .Public)`, `i.edit_follow_up(id, move message)`, `i.delete_follow_up(id)` |

Deferring only acknowledges the interaction. Complete the work and edit the original reply. Separate queues keep callback traffic independent from bot-authenticated REST requests. There is no automatic deadline guarantee or persistent job queue. Never place an interaction token into a log or tracking tag.

## Defer while waiting for REST

`defer_for` waits for Discord to accept the acknowledgement before sending the lookup. It passes a restricted `DeferredReply` to the result handler. Use `text`, `edit`, `delete` or `follow_up` there. The type has no initial acknowledgement method.

```blood
namespace mybot

pub fn profile_client() -> sanguicord.Client {
    let bot = sanguicord.Client.new(guilds: true)
    bot.command(sanguicord.Command.slash("profile", "Look up your account")) { move i =>
        let get = sanguicord.rest.routes.get_user(i.user.id) catch { e => return .Invalid(e) }
        i.defer_for(.Ephemeral, move get) { move reply, move result =>
            let .Ok(response) = move result else { return reply.text("Lookup denied.") }
            let user = response.user() ?? return reply.text("Unexpected response.")
            reply.text("Hello, ${user.display_name()}.")
        }
    }
    bot
}
```

A rejected acknowledgement logs an error and skips the lookup. A rejected lookup goes to the handler. Authentication and transport failures can stop the runtime. The callback and private interaction data stay in the local context. An offline transport should use `prepare_in(mut ctx)?` and deliver completions as described in the [package guide](packages.md#use-only-the-protocol-library).

## Register the idea board in a test guild

Registration modifies Discord. Skip these steps for offline development. Install a dedicated test application with `bot` and `applications.commands` scopes, and grant View Channel, Send Messages and Embed Links where you will test. Leave the Interactions Endpoint URL unset for Gateway delivery. Review [Discord’s command registration guide](https://docs.discord.com/developers/interactions/application-commands).

Build without credentials in the environment. The two programs have separate jobs.

```powershell
$null = New-Item -ItemType Directory -Force -Path .\build
blood build sanguicord.examples.board.register.main -o .\build\register-board.exe
blood build sanguicord.examples.board.live.main -o .\build\board-live.exe
```

Run the following in a fresh PowerShell 7 process. Use decimal IDs from the Developer Portal and the test server. Close other bot sessions for this application first to avoid duplicate replies.

```powershell
$env:DISCORD_APPLICATION_ID = Read-Host 'Application ID'
$env:DISCORD_GUILD_ID = Read-Host 'Test server ID'
$env:DISCORD_TOKEN = Read-Host -MaskInput 'Test bot token'
try {
    .\build\register-board.exe
    if ($LASTEXITCODE -ne 0) { throw 'Guild registration failed' }
    .\build\board-live.exe
} finally {
    Remove-Item -LiteralPath Env:DISCORD_TOKEN -ErrorAction SilentlyContinue
}
```

The [registration entry](../examples/board/live.blood) upserts `/idea` and `/help` only in the selected guild. It can replace existing commands with those names. Other commands are left alone. Skip registration on subsequent starts if the definitions have not changed. The live client handles any matching interaction it receives from the application. The guild ID controls the registration target only.

For your own application, `bot.registrations(app, .Guild(guild))?` returns requests without executing them. Use `.Global` for all installations. `app.commands(scope)?` builds a list request. `app.delete_command(scope, id)?` targets one command. **`app.replace_commands(scope, commands)?` deletes omitted commands in that scope** when executed. Sanguicord never performs a bulk replacement on startup.
