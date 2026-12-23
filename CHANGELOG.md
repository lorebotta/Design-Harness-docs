# 0.1.0-beta.1 — source candidate, not released

- **One path:** from an address to three proposals drawn as real pages, a choice and a finished site in a folder. Works from the window, from the terminal and from Codex or Claude Code.
- **Brand first:** the client's mood, exact logo colours and voice are described before any idea; a page its customers would not recognise is never advised.
- **220 live references** in 11 themes and 54 sub-themes, photographed on your computer at the opening and while scrolling.
- **Second drawing:** each author looks at a photograph of its own page and draws it again.
- **Italian and English:** window, messages, delivered documents and guides. The program follows the language of the computer; a button changes it.
- **Windows:** the beta runs from an unzipped folder without Node or Rust.
- **Your AI, from the window:** it says whether Codex or Claude Code is signed in, opens the official sign-in or update, and lists the models and effort levels the program offers today. `--effort` does the same from a terminal.
- **Delete a work:** a button removes the open work and everything kept about it, after a confirmation. Exported folders stay.
- **Fixed:** the picture of today's site stopped at 6400 pixels, in the middle of longer pages. It now reaches the footer, up to 16,000 pixels, and says so when it does not. Pages that scroll inside a box are opened out.
- **The whole site, for your AI too:** whoever plans and whoever builds the site sees today's page down to the footer, in up to three pictures, not only its first part. The final review sees the whole new site in the same way.
- **Fixed:** a page taller than 8192 pixels, common on phones, was refused by the archive.
- **Fixed:** a Claude model name that does not exist, and sometimes any other Claude error, was reported as "not signed in" or "usage limit reached".
- **Fixed:** the packaged program lacked the worker that looks at the site, so every first request stopped with `BROWSER_WORKER_NOT_BUILT`.
- **Fixed:** the window stopped a long work after 30 minutes, before the engine's own limit.
- **Fixed:** the first window ever opened showed every AI as "not found" and could not start.
- **Fixed:** on Windows accounts whose temporary folder has an abbreviated name (`MARIOR~1`), photos were refused.

This version introduces the Rust coordinator, SQLite projects and journal, opt-in provider adapters, browser verification and a local desktop workspace. Generated directions carry the original brief, can be compared on matched evidence, and require explicit application. See [implementation status](docs/en/status.md) and [rights](LICENSE-CODE).
