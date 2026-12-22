# Design Harness for Windows

[Italiano](LEGGIMI-WINDOWS.md)

For **64-bit Windows 10 or 11** (Intel or AMD). Tried on Windows 11. It is neither a signed program nor a Store app: it is a beta in a folder, it installs nothing and asks for no administrator rights. The program and Node are already inside.

## First time

1. Right-click the ZIP → **Extract all**, to a folder of your own (for example Documents). Do not start the program from inside the ZIP.
2. Open **Verifica - Check.cmd**: it tells you in plain words what is ready and what is missing.
3. If the checking browser is missing, open **Browser di verifica - Checking browser.cmd**. It asks for confirmation, then downloads it once into your user folder (about 100 MB). It does not touch your own browser.
4. You need an AI of yours, already installed and signed in: **Codex**, **Claude Code** or **Ollama**. Design Harness uses that one: it asks for no keys and buys no credits.

Windows may show a warning because the program is not signed. Go on only if the ZIP comes from the person you expect and the fingerprint matches: `Get-FileHash -Algorithm SHA256 <file>`. Do not turn protections off.

## Using it

- **From the window:** open **Design Harness.exe**. Enter the address of the site and what you want. Edge or Chrome is needed. If something does not start, **Avvia - Start.cmd** does the same and shows the messages. The window follows the language of Windows; the button at the top changes it.
- **From your AI:** open a terminal in the folder where you work and connect the skill once. Replace the path with the one of the extracted folder:

  ```powershell
  & "C:\path\DesignHarness\design-harness.cmd" init --agent both
  ```

  Then ask Codex or Claude Code: “Redesign my site, www.example.com”.

The complete guide is in `node_modules\@design-harness-local\win32-x64\resources\docs\en\using-beta.md`.

## Where your data is

Projects are in `%LOCALAPPDATA%\DesignHarness`, finished sites in `Design Harness` in your user folder. They stay on the computer. Only the public page you name and your request are sent to your AI, after your consent.

## Updating or removing

Close the window. Extract the new version **to another folder**, not over the old one. To remove the program delete the extracted folder: projects, finished sites and the checking browser stay where they are. If you connected the skill, first run `design-harness.cmd uninstall --agent both` in the same folder where you had connected it.

## Limits

- Windows on ARM, screens with scaling other than 100% and screen readers have not been tried.
- Claude Code is connected, but the whole path was tried with real requests only with Codex.
- `LICENZE` holds the licence texts; `SBOM.cdx.json` lists everything included; `SHA256SUMS.txt` holds the fingerprints of the files.
