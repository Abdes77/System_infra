// A small promise wrapper over IndexedDB (docs/design/part-13.md 4.1: no library). Requests
// become promises; a transaction runs a function and settles when the transaction completes, so a
// write is durable when its promise resolves. Inside a transaction, await only these request
// promises: anything else lets the transaction commit early.

/** The result of `request`. */
export function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Opens `name` at `version`, running `upgrade` when the stored version is older. */
export function openDb(
  name: string,
  version: number,
  upgrade: (db: IDBDatabase, oldVersion: number) => void,
): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('openDb: this browser has no IndexedDB.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, version);
    let gaveUp = false;
    request.onupgradeneeded = (event) => upgrade(request.result, event.oldVersion);
    request.onsuccess = () => {
      // The request goes on after `blocked`: nobody holds this connection, so it must not stay
      // open, where it would hold up every later upgrade and delete.
      if (gaveUp) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => {
      gaveUp = true;
      reject(new Error(`openDb: ${name} is held open at an older version.`));
    };
  });
}

/**
 * Runs `work` in one transaction over `stores` and resolves with its result once the transaction
 * completed. A throw in `work` aborts the transaction and rejects.
 */
export function transact<T>(
  db: IDBDatabase,
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, mode);
    let result: T | undefined;
    let worked = false;
    let completed = false;
    let failed = false;
    // Settles only when both the work and the transaction are done.
    const finish = () => {
      if (worked && completed) resolve(result as T);
    };
    tx.oncomplete = () => {
      completed = true;
      finish();
    };
    tx.onerror = (event) => {
      failed = true;
      // `tx.error` is set only once the transaction has aborted: until then the failed request
      // (the event's target) holds the error.
      const source = event.target as { error?: DOMException | null } | null;
      reject(tx.error ?? source?.error ?? new Error('transact: a request failed.'));
    };
    tx.onabort = () => {
      if (!failed) reject(tx.error ?? new Error('transact: the transaction was aborted.'));
    };
    Promise.resolve()
      .then(() => work(tx))
      .then(
        (value) => {
          result = value;
          worked = true;
          finish();
        },
        (error: unknown) => {
          failed = true;
          try {
            tx.abort();
          } catch {
            // Already finished: the error below is what counts.
          }
          reject(error);
        },
      );
  });
}

/**
 * Walks a cursor: `visit` is called for every row until it answers `false` or the rows end.
 * `visit` runs synchronously in the success callback, so it may update or delete the row.
 */
export function walk(
  request: IDBRequest<IDBCursorWithValue | null>,
  visit: (cursor: IDBCursorWithValue) => boolean | undefined,
): Promise<void> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      if (visit(cursor) === false) return resolve();
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}

/** Walks the keys of an index (no values read): its key and the primary key, in order. */
export function walkKeys(
  request: IDBRequest<IDBCursor | null>,
  visit: (key: IDBValidKey, primaryKey: IDBValidKey) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return resolve();
      visit(cursor.key, cursor.primaryKey);
      cursor.continue();
    };
    request.onerror = () => reject(request.error);
  });
}
