# Arcana
<!-- impeccable:product-schema 1 -->

## Platform

Desktop preview and browser migration source

## Stack

Electron and Forge package the existing HTML, CSS and JavaScript with Node clients. Desktop runs without a listening port. The browser migration source still uses the standard-library Node server.

## Users and purpose

Bring card discovery, deck editing, statistics and bounded construction feedback into one workspace. Preserve the player's decks, collection, chosen printings and private functions. Maybeboard ideas stay outside playing statistics, construction checks and bracket calculations. Complete JSON is the recovery/interchange format; text exports have narrower scope.

## Confirmed direction

Keep a focused collector's-index interface with light/dark appearance and accessible keyboard/touch paths. Portable local files are the selected transfer/recovery direction. Cloud sync is deferred. Commander recommendations support card discovery (#280). The candidate comparison workflow was removed by user decision (#47).

Inspect source/tests through [CODE_MAP.md](docs/CODE_MAP.md) for current behavior. [DESIGN.md](DESIGN.md) owns interface intent, [DEVELOPMENT.md](docs/DEVELOPMENT.md) owns delivery, and selected GitHub issues own requested changes. Use [FEATURES.md](docs/FEATURES.md) or [ROADMAP.md](docs/ROADMAP.md) only for capability or direction questions. Keep unspecified product decisions open.
