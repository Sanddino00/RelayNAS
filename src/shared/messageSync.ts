export interface SyncableMessage {
  id: string;
  createdAt: number;
}

/**
 * Inserts or updates a single message in a chronological list without duplicates.
 * Updates existing entries in place; appends newer entries or inserts by createdAt.
 */
export function upsertMessageInList<T extends SyncableMessage>(list: T[], incoming: T): T[] {
  const existingIdx = list.findIndex((item) => item.id === incoming.id);
  if (existingIdx !== -1) {
    const next = list.slice();
    next[existingIdx] = incoming;
    return next;
  }
  if (list.length === 0 || list[list.length - 1].createdAt <= incoming.createdAt) {
    return [...list, incoming];
  }
  const next = [...list, incoming];
  next.sort((a, b) => a.createdAt - b.createdAt);
  return next;
}

/**
 * Reconciles a server-fetched message list with any messages that were created
 * (via POST response or WebSocket push) while the GET request was in flight.
 * Prevents an initial empty GET for a brand-new chat from wiping out the first message.
 */
export function reconcileFetchedMessages<T extends SyncableMessage>(
  fetched: T[],
  createdDuringFetch: T[]
): T[] {
  if (createdDuringFetch.length === 0) {
    return fetched;
  }
  let merged = fetched.slice();
  for (const created of createdDuringFetch) {
    if (!merged.some((item) => item.id === created.id)) {
      merged = upsertMessageInList(merged, created);
    }
  }
  return merged;
}
