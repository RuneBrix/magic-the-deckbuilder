const SET_LIST = 'https://mtgjson.com/api/v5/SetList.json';

export function createBoosterSetLoader({ fetchImpl = fetch, now = Date.now } = {}) {
  let cached, expires = 0, pending;
  return async function boosterSets() {
    if (now() < expires) return cached;
    pending ??= (async () => {
      try {
        const response = await fetchImpl(SET_LIST, { signal: AbortSignal.timeout(15_000) });
        if (!response.ok) throw Error();
        const { data } = await response.json();
        if (!Array.isArray(data)) throw Error();
        const sets = data.filter(set => set?.code && set.name && set.code.toUpperCase() !== 'PLST'
          && !set.isOnlineOnly && set.type !== 'promo' && set.sealedProduct?.some(product =>
            product.category === 'booster_pack' && product.subtype !== 'promotional'
            && Object.values(product.purchaseUrls ?? {}).some(url => typeof url === 'string' && url.startsWith('https://'))))
          .map(({ code, name }) => ({ code: code.toLowerCase(), name }));
        if (!sets.length) throw Error();
        cached = sets;
        expires = now() + 24 * 60 * 60 * 1000;
        return sets;
      } catch {
        throw Object.assign(Error('Booster set data is unavailable. Try again.'), { status: 502 });
      }
    })().finally(() => { pending = undefined; });
    return pending;
  };
}
