// Keep both Scryfall query formats under 1,000 characters, including the price filters.
export const PRINTING_BATCH_SIZE = 19;
export const MAX_PRINTING_PAGES = 1000;
export const ORACLE_ID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export async function* printingBatches(ids, fetchPage, { identity, signal, onProgress = () => {} }) {
  for (let offset = 0; offset < ids.length; offset += PRINTING_BATCH_SIZE) {
    const batch = ids.slice(offset, offset + PRINTING_BATCH_SIZE);
    const printings = new Map(batch.map(id => [id, []]));
    try {
      for (let page = 1; page <= MAX_PRINTING_PAGES; page++) {
        signal?.throwIfAborted();
        onProgress(page);
        const result = await fetchPage(batch, page);
        signal?.throwIfAborted();
        if (!Array.isArray(result?.data) || typeof result.has_more !== 'boolean') {
          throw Error('Printing search returned an incomplete response.');
        }
        for (const card of result.data) printings.get(identity(card))?.push(card);
        if (!result.has_more) break;
        if (page === MAX_PRINTING_PAGES) throw Error('Printing scan reached the pagination limit.');
      }
    } catch (error) {
      if (signal?.aborted || error.name === 'AbortError') throw error;
      yield { batch, error };
      if (error.status === 429) return;
      continue;
    }
    yield { printings };
  }
}
