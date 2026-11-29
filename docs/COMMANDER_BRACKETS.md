# Commander bracket assignment and discussion (#29)

## Supported scope

Commander Checks supports manual assignment and discussion guidance based on Game Changers and known infinite combo recipes (#29, #276, #277). Actual deck power, consistency, intent, extra-turn chaining and mass land denial still need a pregame discussion. Legality and construction checks run separately.

A player assigns any of the five brackets, or leaves it unassigned, in the dedicated Commander workspace. The compact library displays only the assigned bracket or No bracket assigned (#38). The editor selector is labeled Commander bracket; its Bracket discussion guidance link opens Checks and focuses the discussion (#39). Checks explicitly labels the choice as player-assigned and retains all source/data-quality caveats. Recomputing guidance never replaces the choice. Changing to a non-Commander format hides the control but retains the metadata if the deck later returns to Commander.

Checks suggests **Bracket 4+** when there are more than three Game Changer copies or fresh evidence of a reviewed early two-card infinite combo. Checks suggests **Bracket 3** when it has a current list, at most three Game Changers, and a complete scan of the covered recipes with no early or unresolved two-card matches. A reviewed late-game recipe can fit that evidence. Both checks use Main deck and Command zone. Game Changer counts use actual quantities and show the named cards and zones.

A missing or stale Game Changer list or incomplete names prevent a suggestion. Without a conclusive combo result, the Game Changer count alone can still support Bracket 4+. A manual assignment below the suggestion gets a discussion notice. Wizards allows thematic Exhibition exceptions by group agreement and treats Bracket 5 as a separate competitive intent.

## Combo evidence and timing

- [Commander Spellbook's consumer guide](https://spacecowmedia.github.io/commander-spellbook-backend/api.html#bulk-data) publishes a public, periodically refreshed bulk export for local use and requests attribution. Arcana credits Spellbook and links to each recipe. The app downloads the public export on demand and keeps a parsed index in the local server's memory. Arcana uses the bulk export's public recipes rather than paginating the live API. The deck, collection, names, printings and functions are never sent to Spellbook. Spellbook receives one fixed export request with Arcana's application name and no deck contents.
- [Spellbook describes concrete variants, prerequisites, results and commander requirements](https://commanderspellbook.com/syntax-guide/). Scryfall's [Oracle tags describe individual cards](https://scryfall.com/docs/syntax) and provide no verified contract for recipe pairs, prerequisites or timing. Arcana uses Scryfall Oracle IDs across printings, quantities and Command zone designations to check the named ingredients of each recipe. It considers published, non-preview recipes whose source lists an infinite result. If matching named cards still require a template, the recipe lists the unresolved additional requirement. Template-only recipes, missing source Oracle IDs and near-infinite-only results are outside the scan. A zero-match result refers to the covered recipes. A legacy playing card without a usable identity makes the result incomplete.
- [Wizards’ timing guidance](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-october-21-2025) distinguishes combos that happen frequently or during the first six turns from later combinations. The source's bracket tags also consider effects besides speed, and the mana field can omit resources already in play. Arcana labels only reviewed timing examples. Early examples are [Basalt Monolith + Mesmeric Orb](https://commanderspellbook.com/combo/4131-4684/), [Kinnan + Basalt Monolith](https://commanderspellbook.com/combo/129-4131/) and [Devoted Druid + Vizier of Remedies](https://commanderspellbook.com/combo/978-4762/). The published [Jace + Enter the Infinite](https://commanderspellbook.com/combo/953-3096/) line is treated as late with its twelve-mana setup. Other matched two-card lines and unresolved two-card templates leave timing inconclusive. Acceleration, tutors, additional conditions and player intent still matter at the table.
- The local server shares concurrent download work, checks again after six hours on demand, and waits one minute before retrying a failed refresh. It keeps the last parsed export for the running session. A snapshot over seven days old can still show matches with an outdated label. Such a snapshot cannot inform a suggestion. The first check on a fresh server downloads the compressed export, about 33 MB when verified on 2026-11-29. Arcana streams decompressed variants and rejects incomplete exports. The panel shows up to 50 recipes, with two-card evidence counted across all matches.

## Official evidence and snapshot

Reviewed on **2026-10-29**:

- [Current official Commander page](https://magic.wizards.com/en/formats/commander): bracket names, standard Game Changer limits and the embedded current card list.
- [February 9, 2026 update](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-february-9-2026): additions reflected in the current list; no bracket-level change in that update.
- [October 21, 2025 update](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-october-21-2025): intent/turn expectations, thematic Exhibition flexibility, and removal of separate tutor restrictions.

`public/commander-brackets.js` contains the 53 card names extracted from the official current page’s serialized `auto-card` data, with verification date, last reviewed list-update date and primary-source links. Matching uses English rules names, normalizes apostrophes/case, and recognizes the front name of a double-faced card such as Tergrid. It does not translate foreign imported names or infer unlisted future changes.

The Game Changer snapshot is bundled and reviewed on a 90-day application schedule. Stale snapshots still show matching evidence with an outdated label. Missing or invalid lists and incomplete names suppress suggestions. Manual assignment remains available. Combo export freshness and the app’s five-minute card-legality cache are independent.

To update: inspect the current official page and subsequent announcements; review all added/removed names and bracket policy changes; update the data module and provenance dates only after that review. Update the count/addition/removal regression fixtures and this document. Run the full suite and review the UI before publishing a changed policy. Never move the verification date merely to silence the stale warning.

## Refresh feasibility and date meaning (#60)

Investigated on **2026-11-02**, before changing the presentation:

- The [official Commander page](https://magic.wizards.com/en/formats/commander) remains the current entry point for bracket names, Game Changer limits and the embedded list. Its linked [February announcement](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-february-9-2026) and [October policy explanation](https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-october-21-2025) supply historical provenance and important intent/thematic exceptions. No documented, versioned feed covering both list membership and bracket policy was found on these reviewed pages. This is an observation about the reviewed sources, not a claim that no API can exist.
- The existing page extraction depends on serialized `auto-card` website content, not a published data contract. An HTML change could silently omit cards, and names alone cannot establish policy changes. It is unsuitable for a button that claims to refresh all official guidance reliably.
- A Scryfall membership mirror is a possible future input, but would still be separate from Wizards' bracket policy. Its [search syntax](https://scryfall.com/docs/syntax) and [card documentation](https://scryfall.com/docs/api/cards) returned HTTP 403 during this investigation; the reviewed [first-party card types](https://github.com/scryfall/api-types/blob/main/src/objects/Card/CardFields.ts) did not document `game_changer`. A live query or secondary report alone is not treated as a verified combined update contract.

**Selected behavior:** keep the bundled list and policy developer-maintained. Updates arrive through app versions. **Data reviewed** shows the last complete review of the bundled list and guidance (`verifiedAt`), dated **2026-10-29**. Card-legality refresh uses its own timestamp.

Commander Checks puts the Game Changer review date beside the official source link. When stored card data is incomplete, the count is labeled as known matches. The separate Spellbook export date appears with the combo results. [#113](https://github.com/RuneBrix/magic-the-deckbuilder/issues/113) · [#278](https://github.com/RuneBrix/magic-the-deckbuilder/issues/278)

Any future refresh must stage a complete, validated list and a compatible reviewed policy before applying it. Success may advance retrieval metadata only for the data actually verified; a membership-only lookup must not renew the policy-review date. Missing/partial/invalid data or network errors must retain last-good data, report failure, and preserve player assignments and decks. Cancellation must do nothing. Until that path has a verified contract and tests, the current official link is a source reference, not a refresh action.

## Data preservation

The optional deck-level `bracket` is an integer 1–5; absence means unassigned. Old backups remain valid. Complete per-deck/workspace JSON backup, restore and independent duplication preserve the field. Invalid assigned values reject a backup atomically. Quantities, zones, cards and roles are unchanged by assignment. Text decklists do not preserve bracket metadata; no external-format preservation is promised.

Automated checks cover source provenance, quantity/zone counts, front-face matching, exact Oracle matches, timing, missing or outdated data, bracketing without assigning, legacy/invalid JSON, duplication and separate UI labels. Browser verification and platform limits are recorded in the implementation PR.
