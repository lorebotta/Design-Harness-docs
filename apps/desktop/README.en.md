# The window

[Italiano](README.md)

To use it see the [guide](../../docs/en/using-beta.md). This page is for whoever develops it.

`launcher.mjs` starts a small service on `127.0.0.1`, on a random port, and opens Chrome or Edge in app mode with a temporary profile. The service forwards the requests to the engine with `design-harness ui`, JSON on stdin and stdout. The engine remains the only owner of projects, limits and permissions. Closing the window does not stop work that has started.

| File | Content |
|---|---|
| `server.mjs` | Local service, closed list of operations, isolated preview |
| `research.mjs` | Reading of public pages, with `robots.txt` and blocked private addresses |
| `public/` | Interface: `app.js`, `parts.js`, `style.css` |

- Access uses a one-time code and an `HttpOnly` cookie tied to this window. Host and origin are checked at every request.
- The preview runs the site's scripts in a separate origin, without network and without access to the app.
- Texts and titles enter the page as text, never as HTML.
- Every sentence is written in both languages in the same place: `t('Ferma','Stop')`. A test fails when one half is missing. The engine remembers the choice.
- `DESIGN_HARNESS_BROWSER` points to a different Chrome or Edge. It is not the checking browser. The sandbox stays on.

```sh
npm ci --ignore-scripts
npm test
```

On Linux `node register-linux.mjs install "/path/design-harness"` adds the menu entry and `remove` takes it away. Licences in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
