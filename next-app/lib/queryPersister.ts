import type { Query } from '@tanstack/react-query';
import { defaultShouldDehydrateQuery } from '@tanstack/react-query';
import { removeOldestQuery } from '@tanstack/react-query-persist-client';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';

const DAY_MS = 24 * 60 * 60 * 1000;

// Browsers give a site about 5 million characters of localStorage. The timer and settings are
// kept there too and can't be saved once it is full, so the cache may only use part of it.
const MAX_CHARS = 2_000_000;

export const createCachePersister = (storage: Storage) =>
  createSyncStoragePersister({
    storage: {
      getItem: (key) => storage.getItem(key),
      removeItem: (key) => storage.removeItem(key),
      setItem: (key, value) => {
        if (value.length > MAX_CHARS) throw new Error('Query cache too large');
        storage.setItem(key, value);
      },
    },
    // Too large or no space left: save without the oldest entries
    retry: removeOldestQuery,
  });

/** Days and pages that haven't been opened lately don't need to be there on the next start. */
export const shouldPersistQuery = (query: Query) =>
  defaultShouldDehydrateQuery(query) && Date.now() - query.state.dataUpdatedAt < DAY_MS;
