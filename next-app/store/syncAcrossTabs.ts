interface PersistedStore<T> {
  getState: () => T;
  persist: {
    getOptions: () => { name?: string };
    rehydrate: () => Promise<void> | void;
  };
}

/** Loads a persisted store again whenever another tab saves it, so both show the same state. */
export const syncAcrossTabs = <T>(
  store: PersistedStore<T>,
  onSync?: (state: T, previous: T) => void,
) => {
  if (typeof window === 'undefined') return;
  window.addEventListener('storage', async (event) => {
    if (event.key !== store.persist.getOptions().name || !event.newValue) return;
    const previous = store.getState();
    await store.persist.rehydrate();
    onSync?.(store.getState(), previous);
  });
};
