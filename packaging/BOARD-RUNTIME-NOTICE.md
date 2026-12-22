# Photo module: binary release gate

The offline packages produced by this checkout are **internal verification candidates**, not permission to redistribute native binaries. The project already distinguishes code licensing from publication of a repository and from rights on reference images.

## What this build verifies

The board lock records the registry URLs and SHA-512 digests of the exact JavaScript packages, Wasm, and platform-specific prebuilt add-on. The packager compares **every shipped file** with its original tarball, copies original notices, rejects a mismatched native target, and checks the add-on SHA-256 against its publisher's CycloneDX inventory. That inventory is shipped unchanged alongside the matching canvas-wrapper notice in `resources/legal/npm/@napi-rs/`. This is a technical integrity check, **not** an independent determination of every license or of which build dependencies were linked.

Primary inputs for the verified Linux candidate: the exact [canvas 1.2.1 wrapper tarball](https://registry.npmjs.org/@napi-rs/canvas/-/canvas-1.2.1.tgz), [Linux x64 glibc add-on tarball](https://registry.npmjs.org/@napi-rs/canvas-linux-x64-gnu/-/canvas-linux-x64-gnu-1.2.1.tgz), and their [repository lock](../workers/boards/package-lock.json). The wrapper supplies its MIT license plus a Chromium asset notice. The Linux native SBOM identifies the add-on by SHA-256 `65caadd0e26522d3672ad3c1d8fbdc1f30bd117f1ac97086740b01f6bc695188`.

The root SBOM also identifies the shipped UI font faces, licensed visual studies, and individual WebAssembly binaries by their installed SHA-256. Font entries point to their corresponding OFL text; each study points to its catalogued source and attribution. Playwright’s WebP codec points to its own bundled notice. A file inventory makes missing evidence visible; it does not supply that evidence.

## Still to verify before binary redistribution

* The Linux add-on's upstream SBOM names 144 components. Nine lack a component-level license field: one file record (the native .node file), two local crate records (`canvas` 0.1.0, `skia-fontations` 0.0.0) and six registry crates (`anstyle` 1.0.14, `clap` 4.6.7, `clap_builder` 4.6.7, `clap_lex` 1.1.1, `cxxbridge-cmd` 1.0.205, `strsim` 0.11.1). Absence at that field is **not** evidence that the file has no license. Nor is the wrapper's MIT declaration proof that all embedded components share it.
* Four native-inventory records declare MPL-2.0: `cssparser` 0.38.0, `cssparser-macros` 0.7.1, `dtoa-short` 0.3.5 and `selectors` 0.43.0. Review the publisher's exact source revisions and linked vs build-tool roles, then include the appropriate notices and corresponding source/access information for the exact distributed build. The Cargo workspace's own source archive inventory is separate and does not discharge this review for a different version embedded in the add-on.
* Review vendored sources and attribution records for the built target (including Skia/HarfBuzz/ICU), not just package-level SPDX labels.
* Repeat the inventory check on each other target's own archive; the Linux inventory is not a Windows or macOS release review. Keep graphical and installer qualification separate.
