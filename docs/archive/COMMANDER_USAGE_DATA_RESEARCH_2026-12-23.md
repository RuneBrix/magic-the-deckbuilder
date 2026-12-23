# Commander recommendations data research

Checked 23 December 2026 for [issue #280](https://github.com/RuneBrix/magic-the-deckbuilder/issues/280) and [PR #298](https://github.com/RuneBrix/magic-the-deckbuilder/pull/298).

## What reproducing EDHREC would require

EDHREC's current data-partner page names Archidekt and Moxfield as decklist sources, with Scryfall and Commander Spellbook as card-data sources. EDHREC describes its dataset as a rolling two-year collection of legal decks. Archidekt's in-editor EDHREC recommendations come from a published data-sharing partnership. [Data partners](https://edhrec.com/about-us) · [Deck coverage milestone](https://edhrec.com/articles/edhrec-hits-10-million-unique-decks-from-past-two-years) · [Archidekt integration](https://edhrec.com/articles/archidekt-and-edhrec-announce-partnership)

- **Inclusion** divides the number of decks playing a card by the number in the selected cohort that could have played it. For a recently previewed card, older deck updates can be outside the denominator. The selected commander, color identity, bracket, budget and theme can also change the eligible sample. [EDHREC FAQ](https://edhrec.com/faq)
- **Lift** compares that inclusion rate against the card's rate in the broader eligible population. This is a separate ranking from popularity. EDHREC applies individually defined theme rules, so an imported label alone can produce a different theme cohort. [Lift on commander pages](https://edhrec.com/articles/changelog-replacing-synergy-with-lift-on-edhrecs-card-pages) · [Theme rules](https://edhrec.com/faq)
- **Karona example.** EDHREC lists 5,670 total decks and reports 57% inclusion for Shiny Impetus. A public Recommander card page reports 94 of 3,732 eligible Karona decks for Donate. The Arcana integration's live check received 56 ranked suggestions for Karona from Recommander's public API. The public site denominator and the API's recommendation length measure different things. Recommander also says partner restrictions can affect the public model's training set and that its recommendations emphasize relevance. Neither provider publishes enough cohort detail to identify the deck-by-deck overlap. [EDHREC Karona](https://edhrec.com/commanders/karona-false-god) · [Recommander Donate statistics](https://www.recommander.cards/card/049d1fb2-cce7-40e7-a633-e84cf9782d89) · [Recommander API](https://recommander.cards/api/) · [Recommander ranking approach](https://recommander.cards/blog/when-to-use-recommander)

The ranking math can be reproduced for a known corpus. Matching EDHREC's counts, tag filters and order requires its exact cohorts and rankings or a supported feed of its calculated aggregates. Another corpus could support the same workflow with its own coverage and attribution.

## Integration options checked

| Source | Finding |
| --- | --- |
| EDHREC | Its public pages display the required aggregates. Its terms restrict automated requests, and the published Archidekt integration documents a partnership. No public developer contract for this feed was found. [Terms](https://edhrec.com/terms) · [Partnership](https://edhrec.com/articles/archidekt-and-edhrec-announce-partnership) |
| Recommander | The documented recommendation API returns Oracle IDs, names and response-specific scores. Its website can show inclusion and archetype data, but its API does not expose those fields or the underlying decks. [API response contract](https://recommander.cards/api/) · [Commander statistics](https://recommander.cards/blog/when-to-use-recommander) |
| MTGDB | Live checks returned HTTP 200 for health and for Atraxa, Praetors' Voice, and HTTP 404 for Karona. The Atraxa payload had 284 card rows with inclusion rates, deck counts and a theme field. It did not expose a documented endpoint for filtered cohort denominators or tag counts. The manifest carries EDHREC's own terms for the mirrored data. [Documented endpoints](https://mtgdb.org/docs) · [Live manifest](https://api.mtgdb.org/v1/manifest) |
| Cartheca | Its public API explicitly permits deck aggregation with attribution and links to the source decks. Both pages of the live Commander listing contained 230 published decks and zero Karona decks. Its documented list filters are format and update time. [Developer API](https://cartheca.com/api.html) |
| DeckCheck | Its API documents exact commander search and deck metadata. Search requires credentials, and recommendation or analytics use requires express written permission. [Authentication and permitted use](https://deckcheck.co/docs/api#permitted-use) |

Cartheca could support usage metrics for commanders in its own corpus. It provides no live Karona coverage in the observed result. MTGDB could return some aggregates in the cases it covers, but the live Karona check and the licensing record leave it unsuitable for this workflow.

## Implementation dependency

The best match is a read-only aggregate feed approved by EDHREC. The request to its [official contact](https://edhrec.com/contact-us) would cover non-commercial in-app display, permitted caching and request limits, attribution, and supported coverage for single commanders and exact pairs. Ask for the as-of date, cohort size, theme labels and counts, bracket and deck-budget filters, stable ordering, and per-card Oracle ID, decks using the card, eligible decks, inclusion and lift. Karona makes a useful acceptance sample alongside a known commander pair.

If Recommander makes its commander statistics available through its developer API, that would enable a separate, attributed usage cohort while preserving its existing relevance scores. It would still represent Recommander's sample. The current Arcana integration has a verified score response. Inclusion and theme filters remain open in [#280](https://github.com/RuneBrix/magic-the-deckbuilder/issues/280).
