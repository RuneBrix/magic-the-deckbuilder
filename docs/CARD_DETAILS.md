# Card details and printing choices

## Card details

Related-function examples open the printing shown on the example. Back to Related functions, the close button and Escape return to the example. Opening or closing a card’s details leaves the current query and selected function filters in place.

Inspect from a deck or Search cards to open the same read-only card details. Deck rows open their stored printing. Collection artwork, captions and text rows instead open Update card in collection for the exact owned lot (#184). Printing/finish/condition changes keep that lot's draft quantity; Update card replaces the original, combining matching lots if necessary. Cancel or a failed save retains the original inventory. The read-only dialog shows full artwork, Oracle text, release facts and stored format legality. A date appears only when Arcana has a recorded successful legality refresh for the displayed data. Choose a printing to update the preview, the Scryfall link and the exact-printing ownership total across finishes and conditions.

**Set / printing** shows one choice per set and collector number, with the set symbol when available. **Language** shows the loaded variants for that choice and selects the corresponding printing ID. The **Owned** marker checks that exact language's printing ID across finishes and conditions. When changing sets, the picker keeps the selected language if available, then prefers English or the first loaded language. Card details can show English artwork for the same set and collector number while the Scryfall link and Collection actions use the selected language. [#266](https://github.com/RuneBrix/magic-the-deckbuilder/issues/266)

The first page of multilingual paper printings loads on open. The picker opens over the dialog, keeping its trigger and the surrounding fields in place. **Load more printings** at the bottom of the list fetches one page at a time and may add languages to existing choices. The current printing stays available during loading and after a failed lookup. Retry uses the same page. Escape closes the picker and returns focus to its trigger. Cards without a stored Oracle identity retain their original printing and explain the lookup limit. Responses for closed or replaced dialogs are ignored. Set symbols use the shared set catalog and do not block printing selection. **Add this card to collection** opens the collection editor. **Back to card details** restores the viewed printing and returns focus to the collection action.

Functions remain private ordered `tags`: the first controls grouping, filtering and statistics. Secondary memberships remain stored and round-trip in JSON. New entries can receive a broad initial function from the offline Scryfall snapshot, independent of the discovery query. Explicit and inherited assignments stay in place. Use the card menu to override or clear the primary function. [Source, ranking and coverage](TAG_TAXONOMY.md#automatic-primary-functions-46).

The **Scryfall tags** disclosure lists all direct Oracle memberships recorded for the card in the dated [bundled snapshot](TAG_TAXONOMY.md#source-and-access). The same Oracle identity covers both faces and other printings. Broader tags reached only through ancestry and private deck functions are separate from this list. Details distinguish a card with no recorded direct tags from a saved card without an Oracle ID.

Choose a tag to open **Search cards** with its canonical `otag:` query. Replacing an existing query, filters or results requires confirmation. Cancel returns to the selected tag in the original details. Continuing resets the search and keeps the deck tracker and remembered deck.

## Adding copies

**Add card to deck** from details, a search result, or the deck card menu uses the same confirmation form. Quick add instead adds a default nonfoil copy immediately; a printing without nonfoil opens this form with an explanation ([Quick add](DECK_WORKSPACE.md#quick-add-114)). The open or tracked deck is preselected for ordinary Add. Without a deck in context, choose a destination. **Add to…** and **Add to another deck…** start with an explicit destination choice. Choose the zone, printing, finish, optional primary function and quantity. The existing copy count covers the chosen deck across all zones, printings and finishes. Destination changes leave the tracked deck and viewed card in place.

Confirmation adds the entered quantity. Matching printing and finish copies in the chosen zone share an entry. Other printings, finishes and zones keep separate entries. If a primary function is provided for a matching entry, it becomes the first of its stored functions and the remaining assignments are retained. A blank function leaves any existing primary in place. Copying through the deck card menu also carries over the source entry’s stored functions. The deck is limited to 500 copies of a rules card per zone across printings and finishes, and 1,000 entries. Back, Cancel and Escape discard the pending addition.

Detailed additions, cross-deck copies and printing edits persist a staged workspace before applying the change. A failed save retains the original deck and leaves the form available for retry (#226).

## Changing a deck entry

Choose **Change in-deck card details** in an entry’s options menu. The form identifies the deck, zone, card and quantity. **Save printing and finish** applies the selected printing, language and finish to those copies and preserves quantity, zone, personal functions and the latest stored legality. If the same printing and finish already has a separate entry in that zone, choose a different version or use the deck’s quantity controls to combine copies deliberately.

Both forms show the destination deck's saved currency for the selected printing and finish, consistent with [Ownership & costs](COLLECTION_WORKFLOW.md#ownership-and-budget). Nonfoil and foil use their corresponding quote fields; etched is available only for dollars. Changing destination updates the quote. Missing quotes remain unavailable without currency or finish substitution.

## Preservation and lookup

When changing how a rules card becomes a selected printing, use the [card lookup and import verification cases](DEVELOPMENT.md#card-lookup-and-import-verification).

Complete per-deck and workspace JSON files preserve the stored printing and optional finish on each entry. Ordinary additions with known finish metadata store the same default as the detailed form: nonfoil first, then foil, then etched. This includes text import, commander creation and example cards (#195). Files with multiple versions of the same card in a zone require this revision or later. Older entries without an explicit finish still load, with the regular or sole supported finish used for estimates in the deck currency. Legacy moves retain their destination merge behavior when both entries lack a chosen finish. Text export combines quantities by name within each zone. [Text interchange](DECKLIST_INTEROP.md) carries names, quantities and zones. Use JSON for printing, finish, and function data.

Text deck rows show the actual stored set/edition and collector number regardless of add path or whether an explicit finish exists. Column counts adapt to the list's available width, including enlarged text beside the preview. Nonfoil is omitted from the compact caption but remains accessible in the full printing title; Foil and Etched remain visible. Missing set/finish metadata is labeled unknown rather than fabricated. Reload and JSON restore do not rewrite older records merely to display this information.

The fixed local `/api/printings` endpoint validates the Oracle UUID and page number, and uses the existing Scryfall timeout, rate queue and five-minute cache. Results are checked against the original rules identity and validated as backup-compatible cards. Reversible same-identity faces retain both artworks. [Candidate and pair comparison removal](EFFECT_COMPARISON.md#removed-candidate-workflow-47) records the earlier discovery scope change.

Visual deck cards/previews and Collection artwork use a static color sheen for foil and a neutral sheen for etched (#194). Normal artwork is untreated. These are presentation only; finish remains accessible and editable through the existing printing/finish form, with no automatic changes to stored variants.
