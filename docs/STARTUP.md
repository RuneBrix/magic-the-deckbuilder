# Arcana desktop preview

Download [ArcanaSetup.exe from GitHub](https://github.com/RuneBrix/magic-the-deckbuilder/releases/tag/v0.1.0-desktop.1) under Assets. Run it on Windows x64, then open Arcana from Start. The unsigned preview bundles Electron. No Node installation, browser tab or local server is needed. Online lookups and remote images still require a connection. Upgrades are manual. Signing, macOS notarization and clean-machine and upgrade checks remain open.

## Transfer from the browser

1. If needed, run `npm run web` in the source checkout with Node 22+. In the original browser profile at http://localhost:3000/ use Settings → Save workspace copy. Keep a dated private copy of that JSON and leave the browser data intact. Stop if the 15 MB transfer limit prevents a full export.
2. In desktop Settings choose Open workspace file, select the JSON and review the counts. Decks are added as independent copies. Select replacement to bring across the exported collection after backing up any desktop inventory. Apply once. Appearance and view preferences start fresh.
3. Restart, check zones, printings, functions and inventory, then save another complete copy. Keep one authoritative workspace. To roll back after edits, verify a fresh export against the browser version before switching back.

## Development

From this checkout use npm ci and npm start. npm run make produces out/make/squirrel.windows/x64/ArcanaSetup.exe on Windows or a DMG on an Apple Silicon Mac. Test with node scripts/check-desktop.mjs followed by the absolute executable path. Omit the path to test source. Use isolated data for smoke checks.

Browser baseline ddcb9d7 includes live recommendations. Retain the browser transfer path until developer acceptance on both platforms, recovery and upgrade verification.

## Recovery and updates

Use Settings → Save workspace copy before updating. Keep dated exports outside the installation. Windows stores the active file in `%APPDATA%\Arcana\workspace.json`. The previous save becomes `workspace.json.backup` on the next successful write. [Recovery details](PORTABLE_STORAGE.md).

If launching opens an empty library, check which app or browser profile you opened before making changes. Running the installer does not copy Chrome data. For an existing desktop workspace, importing adds decks and can replace inventory. It does not merge inventories.

## Browser transfer fallback

`Start Arcana.cmd` and `Start Arcana.command` launch the legacy server and request `http://127.0.0.1:3000/`. Open the original address manually if you used localhost. Each hostname, port and browser profile has separate storage. Keep the terminal open through export. Stop your own server with Ctrl+C. An occupied port stops the launcher without disturbing the existing listener. Use `node scripts/start.mjs --no-open` to skip automatic browser launch.

The [original launcher decision](https://github.com/RuneBrix/magic-the-deckbuilder/pull/74) predates the desktop preview.
