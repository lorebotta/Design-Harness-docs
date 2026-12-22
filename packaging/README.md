# Design Harness · local beta archives

[Italian guide for Linux](LEGGIMI.md)

These packages are built locally. No install or build step publishes them or enables a paid service. A compatible native CLI is supplied in the platform archive; a Rust compiler is not needed to install it. The launcher and platform archive must have the same version.

## Install on a tested target

1. Install Node.js **26 LTS** and npm. Node 24 does not qualify: the photo module requires Node 26 network permissions. For a desktop window, install a Chromium-family browser (Chrome, Chromium or Edge) with its operating-system sandbox. The Linux kit is not verified on all distributions. The release ELF's `native-highest-glibc-symbol-version` in `SBOM.cdx.json` is a necessary ABI condition, not certification for another host. `getconf GNU_LIBC_VERSION` reports your glibc version; Node and Chromium have their own system dependencies.
2. Keep the two `.tgz` files, `local-install.mjs`, `SHA256SUMS` and this README together. Use a release from the expected source; these hashes detect corruption, they are not publisher signatures. Run `sha256sum -c SHA256SUMS` (or your platform equivalent).
3. From that directory: `node local-install.mjs install --prefix "$HOME/Applications/Design Harness"`. This installs the two local archives offline without npm lifecycle scripts, root access, global packages or provider logins. Use an empty, dedicated directory.
4. Open **Design Harness.desktop** inside the installation directory, or run `"$HOME/Applications/Design Harness/node_modules/.bin/design-harness-desktop"`. For optional, reversible Linux application menu registration, see the installed platform package's `resources/apps/desktop/README.md`. Run `"$HOME/Applications/Design Harness/node_modules/.bin/design-harness" doctor` to see in plain words what is ready.
5. The worker uses a pinned Playwright Headless Shell, separate from the desktop window and your personal browser. Run the installed `design-harness setup browser` (or `setup browser --check`) to verify Chromium and its sandbox **without downloading anything**. If the worker browser is absent and you choose to fetch it, run `design-harness setup browser --download`. The existing pinned installer writes only into the standard user cache, without npm resolution, sudo, system-dependency installation or removal of other cached browsers. A working browser is not reinstalled. You can instead supply a trusted, exactly compatible executable via `DESIGN_HARNESS_CHROMIUM`. An explicit override or a cached browser that will not launch needs diagnosis, not a second download. Playwright 1.65.2 / Chromium 159.0.8154.6 and axe-core 4.14.1 are pinned. A missing or unverified browser leaves the check OPEN.
6. Choose only an authorized provider. Existing subscriptions depend on the provider's authorized native CLI; the install does not authenticate, read tokens, enable API billing or send prompts. Chat and generation compatibility should not be inferred from a working browser test. The browser worker never activates an external coding CLI.

Use the installed npm launcher for setup. To run a **release** Rust binary directly from a checkout, explicitly set `DESIGN_HARNESS_RESOURCES` to the absolute checkout root (for example, `export DESIGN_HARNESS_RESOURCES="$PWD"` from that root, or set it in PowerShell with `$env:DESIGN_HARNESS_RESOURCES = (Get-Location).Path`). A release does not read resources from its original build path. If it reports `RESOURCES_MISSING`, use the installed launcher or point the variable to the matching checkout. Use `doctor --check-browser` for diagnosis; setup download is provided by the kit launcher. From the source checkout, the offline setup test can be run with `node tests/acceptance/setup-browser.mjs /path/to/archives`: it uses the real installation, optionally probes an existing compatible Chromium, and tests the explicit downloader with a disposable stub. It does not test a live browser download.

### Upgrade, rollback and removal

`node local-install.mjs check --prefix "$HOME/Applications/Design Harness"` compares the installed tree with the local install receipt. A new approved release can explicitly install into the same unchanged managed prefix; staging precedes activation and the previous directory is retained for a manual rollback. Changes made to installed files stop upgrade or removal. Use a separate location to preserve modifications. Project files and Design Harness history live outside this installation directory.

`node local-install.mjs remove --prefix "$HOME/Applications/Design Harness"` removes only a matching, unchanged managed installation. It never removes provider configuration, browser caches, projects or saved history. The installer does not update itself automatically.

## Build locally from reviewed source

Build the actual Rust release binary, run the workspace tests, install the pinned desktop parser locally (`npm ci --ignore-scripts` inside `apps/desktop`), install the pinned photo module and compiler in `workers/boards` (`npm ci --ignore-scripts --no-audit --no-fund`; keep the matching optional native binding), build the browser worker (`npm ci --ignore-scripts && npm run build` inside `workers/browser`), then run:

```sh
cargo build --release --locked -p design-harness-cli
node packaging/package-local.mjs --binary ./target/release/design-harness --out /absolute/new-directory
```

The platform package bundles the compiled binary, compiled photo module and browser worker plus pinned production dependencies (including their license/notice files), desktop UI, schemas, library, prompts and skill. Building also needs Python 3.11+, the matching Rust toolchain/locked crate cache, and ELF readelf on Linux to produce an **offline software bill of materials in CycloneDX JSON** (`SBOM.cdx.json`). It is produced from the target-specific Cargo dependency graph, downloaded Cargo archives verified against the lock, installed npm packages and the actual ELF binary, not a generic package list. The runtime package contains original legal texts, a Rust standard-library copyright inventory, source for MPL-licensed crates and crates without standalone notices. The board worker carries only the target-specific canvas binding, its upstream native SBOM, the matched wrapper notice, and locked runtime dependencies inside its permission-scoped directory. Browser, OS libraries and Node are listed as external, not bundled. The npm launcher is small and the platform dependency is precisely versioned. No source-control directories, local tests/logs, credentials, user data or browser executable are included. The knowledge catalog retains its existing provenance and third-party rights; software licensing does not extend to linked sites or their assets. See the project status for actually verified hosts and live integrations; generating a package filename or compiling for a target is not a native installation test.

## Windows x64 portable kit

Built on Windows with MinGW, Python with Pillow, and the pinned official Node (`node.exe` 26.13.1, checked by hash). `NOTICES` is a folder with five licence texts: `Node-LICENSE.txt` from the same Node release, `MinGW-runtime.txt` (mingw-w64 `COPYING.MinGW-w64-runtime.txt`), and from the Rust toolchain's `share/doc/rust` `GCC-GPL-3.0.txt`, `GCC-exception-3.1.txt` and `Rust-COPYRIGHT.html`.

```sh
cargo build --release --locked -p design-harness-cli
node packaging/package-local.mjs --binary target/release/design-harness.exe --out KIT
python packaging/windows/make-launcher.py --mark apps/desktop/public/mark.svg --out BOOT --windres windres --cc x86_64-w64-mingw32-gcc
python packaging/windows-portable.py --kit KIT --node "C:/Program Files/nodejs/node.exe" --notices NOTICES --bootstrap BOOT --out DesignHarness.zip
python tests/acceptance/check-windows-zip.py DesignHarness.zip --shell-source .
```

The assembler checks Node's hash, PE architecture, imported DLLs, legal notices, archive names and every member it wrote; the last command extracts the ZIP again and compares it with its own inventory and with the source. Nothing is signed and nothing is installed globally. The guides inside the ZIP are [README-WINDOWS.md](README-WINDOWS.md) and [LEGGIMI-WINDOWS.md](LEGGIMI-WINDOWS.md).

`package-local.mjs --cross-windows-x64` can still assemble the two archives on Linux; that proves nothing about running on Windows. For it, prepare the *same* board lock separately with `npm ci --os=win32 --cpu=x64 --ignore-scripts --no-audit --no-fund` using a copy of the manifest and lock. Set `DESIGN_HARNESS_BOARDS_TARGET_DEPS` to its absolute node_modules directory. The cross-build reads, but never executes, the locked Windows canvas binary; compile using the host compiler.

See [Photo module: binary release gate](BOARD-RUNTIME-NOTICE.md) for the publisher evidence and exact limits. The same file is in the installed platform's resources/packaging.
