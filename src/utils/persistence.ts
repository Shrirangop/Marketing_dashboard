import type {
  ActiveCampaignDataset,
  NormalizedWorkbookDataset,
} from '../types/dataFoundation';
import {
  PROTECTED_ORIGINAL_DATASET,
  createSimulatedActiveCampaign,
} from '../data/originalWorkbookFixture';
import { DEFAULT_BENCHMARK_DATASET } from '../data/seedData';

export interface DataFoundationSnapshot {
  datasetsById: Record<string, NormalizedWorkbookDataset>;
  activeCampaignsByDatasetId: Record<string, ActiveCampaignDataset>;
  activeDatasetId: string;
  asOfDateByDatasetId: Record<string, string>;
}

export interface StorageBackend {
  read(): Promise<DataFoundationSnapshot | null>;
  write(snapshot: DataFoundationSnapshot): Promise<void>;
  clear(): Promise<void>;
}

const IDB_NAME = 'risa_growth_data_foundation_v1';
const IDB_VERSION = 1;
const IDB_STORE = 'foundation_kv';
const IDB_KEY = 'snapshot';
const LS_FALLBACK_KEY = 'risa_growth_data_foundation_fallback_v1';

export function createInitialDataFoundationSnapshot(): DataFoundationSnapshot {
  const original = PROTECTED_ORIGINAL_DATASET;
  const active = createSimulatedActiveCampaign(original.datasetId, original.eventId);
  return {
    datasetsById: {
      [original.datasetId]: original,
    },
    activeCampaignsByDatasetId: {
      [original.datasetId]: active,
    },
    activeDatasetId: original.datasetId,
    asOfDateByDatasetId: {
      [original.datasetId]: '2025-04-20',
    },
  };
}

function cloneSnapshot(snapshot: DataFoundationSnapshot): DataFoundationSnapshot {
  return JSON.parse(JSON.stringify(snapshot)) as DataFoundationSnapshot;
}

function ensureOriginalProtected(snapshot: DataFoundationSnapshot): DataFoundationSnapshot {
  const original = PROTECTED_ORIGINAL_DATASET;
  const nextDatasets = {
    ...snapshot.datasetsById,
    [original.datasetId]: original,
  };
  const nextActiveCampaigns = {
    ...snapshot.activeCampaignsByDatasetId,
  };
  if (!nextActiveCampaigns[original.datasetId]) {
    nextActiveCampaigns[original.datasetId] = createSimulatedActiveCampaign(
      original.datasetId,
      original.eventId
    );
  }
  const nextAsOf = {
    ...snapshot.asOfDateByDatasetId,
  };
  if (!nextAsOf[original.datasetId]) {
    nextAsOf[original.datasetId] = '2025-04-20';
  }
  const activeDatasetId = nextDatasets[snapshot.activeDatasetId]
    ? snapshot.activeDatasetId
    : DEFAULT_BENCHMARK_DATASET.id;

  return {
    datasetsById: nextDatasets,
    activeCampaignsByDatasetId: nextActiveCampaigns,
    activeDatasetId,
    asOfDateByDatasetId: nextAsOf,
  };
}

function openIndexedDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB.'));
  });
}

export function createBrowserDataFoundationBackend(): StorageBackend {
  const hasIdb = typeof indexedDB !== 'undefined';

  return {
    async read(): Promise<DataFoundationSnapshot | null> {
      if (hasIdb) {
        try {
          const db = await openIndexedDb();
          const data = await new Promise<DataFoundationSnapshot | null>((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const store = tx.objectStore(IDB_STORE);
            const req = store.get(IDB_KEY);
            req.onsuccess = () => resolve((req.result as DataFoundationSnapshot | undefined) ?? null);
            req.onerror = () => reject(req.error ?? new Error('IndexedDB read failed.'));
          });
          db.close();
          if (data) return ensureOriginalProtected(data);
        } catch {
          // Fall through to localStorage fallback
        }
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        try {
          const raw = window.localStorage.getItem(LS_FALLBACK_KEY);
          if (raw) {
            return ensureOriginalProtected(JSON.parse(raw) as DataFoundationSnapshot);
          }
        } catch {
          return null;
        }
      }
      return null;
    },

    async write(snapshot: DataFoundationSnapshot): Promise<void> {
      const safe = ensureOriginalProtected(snapshot);
      if (hasIdb) {
        const db = await openIndexedDb();
        try {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const store = tx.objectStore(IDB_STORE);
            const req = store.put(safe, IDB_KEY);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error ?? new Error('IndexedDB write failed.'));
          });
          return;
        } finally {
          db.close();
        }
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(safe));
        return;
      }
      throw new Error('No persistent browser storage available.');
    },

    async clear(): Promise<void> {
      if (hasIdb) {
        try {
          const db = await openIndexedDb();
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            const store = tx.objectStore(IDB_STORE);
            const req = store.delete(IDB_KEY);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error ?? new Error('IndexedDB delete failed.'));
          });
          db.close();
        } catch {
          // ignore
        }
      }
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(LS_FALLBACK_KEY);
      }
    },
  };
}

/**
 * Serialized in-memory StorageBackend for deterministic Node / CI persistence & failure tests (D14-D16).
 */
export function createMemorySerializedBackend(options?: {
  failOnWrite?: boolean;
}): StorageBackend & { setFailOnWrite: (fail: boolean) => void; rawSizeBytes: () => number } {
  let serialized: string | null = null;
  let shouldFail = Boolean(options?.failOnWrite);

  return {
    setFailOnWrite(fail: boolean) {
      shouldFail = fail;
    },
    rawSizeBytes() {
      return serialized ? serialized.length : 0;
    },
    async read() {
      if (!serialized) return null;
      return ensureOriginalProtected(JSON.parse(serialized) as DataFoundationSnapshot);
    },
    async write(snapshot: DataFoundationSnapshot) {
      if (shouldFail) {
        throw new Error('Simulated persistence failure: disk quota or database write error.');
      }
      const safe = ensureOriginalProtected(cloneSnapshot(snapshot));
      serialized = JSON.stringify(safe);
    },
    async clear() {
      serialized = null;
    },
  };
}

export async function loadDataFoundationSnapshot(
  backend: StorageBackend
): Promise<DataFoundationSnapshot> {
  try {
    const loaded = await backend.read();
    if (loaded) return ensureOriginalProtected(loaded);
  } catch {
    // Fall back to fresh protected original snapshot
  }
  return createInitialDataFoundationSnapshot();
}

export async function persistAndActivateImportedDataset(params: {
  backend: StorageBackend;
  current: DataFoundationSnapshot;
  imported: NormalizedWorkbookDataset;
}): Promise<{ ok: boolean; error?: string; snapshot: DataFoundationSnapshot }> {
  const { backend, current, imported } = params;
  if (imported.datasetId === PROTECTED_ORIGINAL_DATASET.datasetId) {
    return {
      ok: false,
      error: 'Cannot overwrite the protected original assignment dataset.',
      snapshot: current,
    };
  }

  const endDate = imported.event.history_end.slice(0, 10);
  const newActiveCampaign = createSimulatedActiveCampaign(
    imported.datasetId,
    imported.eventId,
    imported.campaigns
  );

  const candidate: DataFoundationSnapshot = {
    datasetsById: {
      ...current.datasetsById,
      [imported.datasetId]: imported,
    },
    activeCampaignsByDatasetId: {
      ...current.activeCampaignsByDatasetId,
      [imported.datasetId]: newActiveCampaign,
    },
    activeDatasetId: imported.datasetId,
    asOfDateByDatasetId: {
      ...current.asOfDateByDatasetId,
      [imported.datasetId]: endDate,
    },
  };

  try {
    await backend.write(candidate);
    return { ok: true, snapshot: candidate };
  } catch (err) {
    return {
      ok: false,
      error: `Persistence failed while saving "${imported.event.event_name}": ${
        err instanceof Error ? err.message : String(err)
      }. Previous valid dataset preserved.`,
      snapshot: current,
    };
  }
}
