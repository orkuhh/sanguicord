# Messages, embeds and components

`Message` builds a reusable payload. `MessageCreate` represents an incoming message. Neither contacts Discord directly. You can return an `Action` from a handler, pass a `Request` to the [REST client](rest.md), or inspect the JSON in a test.

## Reply with an embed and controls

```blood
namespace mybot

pub fn review_client() -> sanguicord.Client {
    let bot = sanguicord.Client.new(guild_messages: true, message_content: true)
    bot.on_message_create { move m =>
        if m.is_bot() || m.content != "!review" { return .Ignore }
        let card = sanguicord.Embed.new()
            .title("Review request").color(0x3377aa)
            .description("Pick an action below.")
            .field("Requested by", m.author.display_name(), true)
        let message = sanguicord.Message.new().embed(move card).buttons([
            sanguicord.Button.success("review", "I’ll review"),
            sanguicord.Button.link("https://blood-lang.org/", "Language guide"),
        ])
        m.reply_message(move message)
    }
    bot.on_button("review") { move i => i.ephemeral("Thanks for volunteering!") }
    bot
}
```

Embed builders support a title, description, URL, timestamp, color, author, footer, icons, image, thumbnail and fields. Each `buttons` call adds a row of up to five buttons, including `.custom_emoji(emoji)` and monetization `Button.premium(sku_id)`. A select menu occupies its own row. Legacy messages allow five rows. Use `SelectMenu.new` for string options (with optional emojis via `.choice_with_emoji`) or `SelectMenu.entities` for `.User`, `.Role`, `.Mentionable` or `.Channel` (with `.channel_types` and `.default_user` / `.default_role` / `.default_channel`).

| Task | Inside a handler |
| --- | --- |
| Reply to the source | `m.reply(text)`, `m.reply_message(move message)` |
| Post without a reference | `m.channel_id.send(text)`, `m.channel_id.send_message(move message)` |
| Add or remove a reaction | `m.react("🍓")`, `m.unreact("🍓")` |
| Pin or unpin | `m.pin()`, `m.unpin()` |
| Open a thread from a message | `m.thread("Discussion")` |
| Publish an announcement | `m.crosspost()` |
| Remove a message | `m.delete()` |

The bot can edit its own content with `m.edit(move updated)`. For independent calls use `message.send_to(channel)?`, `message.reply_to(channel, id)?` or `message.edit(channel, id)?`. Omitted fields on edits stay unchanged. To clear a value use `.content("")`, `.clear_embeds()`, `.clear_components()` or `.clear_attachments()`. Retain existing attachments on edits with `.keep_attachment(id)`, even alongside new uploads. Use `Message.forward(channel, message, guild)` to forward a message, `.sticker(id)` to attach up to three stickers, `.tts()` for text-to-speech, and `.ignore_missing_reference()` so a reply falls back cleanly if the source message was deleted. Discord can still reject an edit that would leave a message empty.

## Components V2 with an attachment

```blood
namespace mybot

pub fn agenda(channel: sanguicord.ChannelId)
    -> sanguicord.rest.Request fails { sanguicord.rest.BuildError } {
    let inner = sanguicord.Layout.new()
        .text("## Meeting agenda")
        .separator(true, .Small)
        .section(["Review this week’s notes"], .Button(sanguicord.Button.primary("read", "Read")))
        .file("agenda.txt", false)
    let layout = sanguicord.Layout.new().container(move inner, .Some(0x3377aa), false)
    let file = sanguicord.Upload.new("agenda.txt", std.bytes.of_str("1. Schedule\n2. Next steps"))
    sanguicord.Message.layout(move layout).upload(move file).send_to(channel)?
}
```

`Message.layout` sets the Components V2 flag. Layouts support text displays, sections with buttons or thumbnails, separators, galleries, files, action rows and one level of containers. The builder checks the 40-component budget, including nested controls, and requires unique custom IDs. A layout cannot share its message with ordinary content, embeds, a poll or legacy rows. Use the layout's own `buttons` and `select` methods. [Discord’s component reference](https://docs.discord.com/developers/components/reference) describes these restrictions. Enabling the flag on an existing message is irreversible.

Supply upload bytes explicitly. The core cannot read a file. Filenames must be unique and use ASCII letters, digits, dot, underscore or hyphen. The message builder accepts up to ten uploads. Reference them as `attachment://filename` in an embed or use `Layout.file` with the matching filename. The live client generates the multipart form automatically. `request.multipart()?` lets a custom driver access it. [Discord’s file rules](https://docs.discord.com/developers/reference#uploading-files) and the target server’s limits still apply. The adapter buffers the form in memory.

## Collapsible panels and overflow menus

A `Panel` can hold rows, text, sections, media, files and separators. `Layout.collapsible` takes one to ten panels at the top level. `Layout.actions` combines buttons and overflow menus. All groups in a menu share an eight-item limit. Link actions open their URL. Bind other actions by custom ID with `bot.on_menu_action("detail")`.

```blood
namespace mybot

pub fn ticket() -> sanguicord.Message {
    let group = sanguicord.MenuGroup { label: "Options", items: [
        sanguicord.MenuAction.new("detail", "Details"),
        sanguicord.MenuAction.link("https://blood-lang.org/", "Language guide"),
    ] }
    let controls = sanguicord.Layout.new().text("Ticket details").actions([
        .Button(sanguicord.Button.primary("take", "Take ticket")),
        .Overflow([move group]),
    ])
    let panel = sanguicord.Panel { label: "Open ticket", children: move controls }
    sanguicord.Message.layout(sanguicord.Layout.new().collapsible([move panel]))
}
```

## Polls and safe defaults

```blood
namespace mybot

pub fn poll(channel: sanguicord.ChannelId) -> sanguicord.Action {
    let vote = sanguicord.Poll.new("When should we meet?")
        .answer("Friday").answer("Saturday").multiple().duration(24)
    channel.send_message(sanguicord.Message.new().poll(move vote))
}
```

`Poll` accepts two to ten answers (with optional emoji via `.answer_with_emoji`). Its duration is in hours. Edits and ephemeral messages reject polls. `m.end_poll()` builds the request to finish voting, and `channel.poll_voters(message, answer_id, limit, after)` fetches voters.

Message helpers always disable automatic mention parsing and reply pings. `mention_user(id)` and `mention_role(id)` allow specific mentions already present in the text; `allow_everyone()`, `allow_all_users()` and `allow_all_roles()` explicitly opt into Discord's parsed mention categories. `mention_author()` opts in to a reply notification. `silent()` suppresses notifications on a new message. `suppress_embeds()` sets the suppress-embeds flag. Use [`sanguicord.format`](../core/format.blood) for dynamic timestamps, slash mentions, spoilers, code blocks and Markdown escaping, and [`sanguicord.cdn`](../core/cdn.blood) for Discord CDN image URLs. Explicit raw REST JSON is your responsibility.

Content and embed limits are checked conservatively in UTF-16 code units. Validation covers common mistakes, including empty sends, duplicate controls, invalid ID values and oversized fields. Handle HTTP errors too. Verify the bot’s permissions for history, embeds, attachments, polls, external emoji and thread access as applicable.

For offline examples see [builder tests](../core/builders/message_tests.blood), [layout tests](../core/builders/layout_tests.blood) and [multipart tests](../core/builders/upload_tests.blood).
