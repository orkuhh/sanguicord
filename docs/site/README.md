# Sanguicord documentation

Open [the generated site](../index.html) directly in a modern browser. This offline edition includes the full SDK source. Use the [public build](#publish-the-documentation) for a public host. When viewing a checkout through a source browser, download the HTML before opening it. The stylesheet, fonts, icons, source listings, schema, and compiled examples are embedded. External reference links only open when selected.

From the workspace root on Windows, run the following command.

```powershell
Start-Process .\docs\index.html
```

Press `Ctrl+K`, `⌘K` or `/` to search. Use the arrow keys to select a result, Enter to open it and Escape to dismiss the search. Use **Copy page** to copy Markdown or the adjacent menu to copy a deep link. Links into the site use fragments such as `#/first-bot`, `#/api/MessageCreate.reply` and `#/api/rest.routes.create_message#request-body`. A link starting with `file:` points into your own checkout.

## Run a handler

Open **Examples**, choose a handler, and press **Run example**. Change the message, username or button ID and run it again. The **Bot author** switch exercises the ignore path. The **Wave** button on the embed dispatches a button interaction. Expand **Request payload** to inspect the proposed outgoing request.

[playground.blood](../../examples/playground.blood) contains the displayed handlers and the replay entry. Each invocation gets a new WebAssembly instance with a synthetic Gateway frame on standard input. The program performs the handshake locally, dispatches the event and prepares a request. The browser reads the result and renders a preview. The compiled module can only read standard input, write output and exit. It cannot reach Discord, access credentials or read files. The example controls edit event data. They do not compile arbitrary source code.

## Rebuild and verify

To work on the documentation, install Node.js 22 or newer and the [pinned Blood toolchain](../../README.md#run-locally). Node and npm are development tools for this site. Applications using Sanguicord only need the Blood workspace and its normal dependencies.

Run the following commands from the workspace root. The first two commands install locked dependencies. After setup the build and tests run offline.

```powershell
blood pkg fetch
npm --prefix docs/site ci --ignore-scripts
npm --prefix docs/site run build
npm --prefix docs/site test
```

The generator calls `blood map` for both library packages and compiles the playground with `blood build sanguicord.examples.playground.main --target wasm32-wasip1 --release`. Its cache lives in the ignored `build` directory. To force a fresh WebAssembly build use `npm --prefix docs/site run build -- --rebuild`.

The browser tests use Playwright Core with a locally installed Chrome, Chromium, or Edge. If automatic discovery fails, set `DOCS_BROWSER` to the browser executable path. Tests block network access, intercept clipboard writes, and exercise the real page under `file:`. They check navigation, filters, mobile layouts, search, source anchors, schema expansion, color themes, calculators and WebAssembly output. Axe checks selected WCAG rules. Automated checks cannot assess every aspect of accessibility. The tests also type-check the calculator snippets and tutorial programs with `blood check --frozen` in a temporary workspace.

After edits also run the standard SDK checks.

```powershell
blood check
blood test
blood lint
blood build
blood run
```

## Update the content

- Edit the existing [Markdown guides](../), including the [quickstart](../quickstart.md), for tutorials. [pages.mjs](pages.mjs) assembles topics, resolves cross-links and inserts interactive elements.
- Add an API description as a `///` comment in Blood or in [notes.md](notes.md). [catalog.mjs](catalog.mjs) extracts signatures, fields, variants, documentation and source lines. [explain.mjs](explain.mjs) handles repeated families of methods. The build rejects missing descriptions, unknown symbols, mismatched Gateway events, missing anchors, and incompatible REST schemas.
- Update the four examples in [playground.blood](../../examples/playground.blood). Keep the tests with the actual handlers. Any change to their names also needs an update in [catalog.mjs](catalog.mjs) and [playground.js](playground.js).
- Change [template.html](template.html), [docs.css](docs.css), [app.js](app.js), [shared.js](shared.js), [reference.js](reference.js), or [schema.js](schema.js) for presentation and browser behavior. The two Sanguicord SVGs are original. The site includes notices for the bundled fonts, Lucide icons, and Discord schema under **About this release**.
- Rebuild [index.html](../index.html) and keep it alongside the source files. Avoid manual edits to the generated HTML.

## Publish the documentation

The [public website](https://sanguicord.cc/) uses a separate build. Never serve the repository root or the offline `docs/index.html` on a public host. The public catalog contains the examples, package manifests, lint configuration, license and declarations generated from the public API. The example player uses the same offline WebAssembly module.

To update the [README banner](../banner.png), run `npm --prefix docs/site run banner`. This uses the bundled fonts and mascot with a local browser. Commit the regenerated image when the artwork or Blood version changes.

After rebuilding the offline manual, verify both editions and build the deployment image from the repository root.

```sh
npm --prefix docs/site test
npm --prefix docs/site run test:public
docker build -f docs/Dockerfile -t sanguicord-docs .
```

`npm --prefix docs/site run build:public` regenerates just the web files in `build/public/`. The [Dockerfile](../Dockerfile) runs this conversion in a Node build stage. Its final stage serves only `index.html` and `banner.png` with Caddy as an unprivileged user. The deployment requires neither a Discord token nor a running Discord bot.

In Coolify, select the Oracle Cloud host, the [Sanguicord repository](https://github.com/orkuhh/sanguicord)’s `main` branch, Dockerfile mode, base directory `/`, and Dockerfile location `/docs/Dockerfile`. Set the domain to `https://sanguicord.cc` and expose internal port `8080`. Use an HTTP GET on `/healthz` for readiness. The proxy handles HTTPS. Verify that `/` shows the docs and `/core/client.blood` returns 404 after deployment.

### Refresh the REST schema

The checked-in [schema.json](schema.json) is derived from the same Discord API v10 preview revision used by the Blood route generator. It describes the wire format, including parameters, request bodies and successful responses. Discord permissions and the SDK’s own validation can impose additional restrictions.

When updating routes, follow the [schema download and verification steps](../rest.md#schema-coverage-and-regeneration) first. Then regenerate the local extract using the same input.

```powershell
node docs/site/schema.mjs build/discord-openapi.json
npm --prefix docs/site run build
npm --prefix docs/site test
```

The extractor checks the pinned SHA-256 digest and retains only operations offering bot authentication and their reachable schemas. The build checks every operation name, method and path against the generated Blood builders. No schema download occurs during a normal build. The [Discord API specification license](../discord-api-spec-license.txt) applies to that data.
