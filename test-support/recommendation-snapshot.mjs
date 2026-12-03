export function recommendationFixture(commander = 'Leader') {
  const land = { types: ['Land'], priceUsdCents: 0, availableOn: '2020-01-01' };
  const deck = { commanders: [commander], bracket: 2, priceUsdCents: 5000, tags: ['Ramp'], updatedOn: '2026-02-01' };
  return {
    version: 1, source: 'Synthetic testing cohort', asOf: '2026-10-25', expiresOn: '2099-01-01',
    cards: {
      Grove: land,
      'Grove Annex': land,
      'New draw spell': { types: ['Sorcery'], priceUsdCents: null, availableOn: '2026-02-01' },
      'A long-named artifact creature // Its equally long reverse face': {
        types: ['Artifact', 'Creature'], priceUsdCents: 125, availableOn: '2020-01-01',
      },
    },
    decks: [
      { ...deck, id: 'one', cards: ['Grove', 'Grove', 'Grove Annex', commander] },
      { ...deck, id: 'two', bracket: 3, priceUsdCents: 7500, tags: ['Ramp', 'Draw'], cards: ['New draw spell', 'Grove', 'Grove Annex',
        'A long-named artifact creature // Its equally long reverse face'] },
      { ...deck, id: 'three', priceUsdCents: null, tags: ['Draw'], updatedOn: '2025-01-01', cards: ['Grove', 'Grove Annex'] },
      { ...deck, id: 'four', commanders: ['Partner', commander], cards: ['New draw spell'] },
    ],
  };
}
