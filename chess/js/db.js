// Minimal IndexedDB wrapper. Stores: archives, games, analyses.
const DB_NAME = 'chess-analytics';
const DB_VERSION = 1;
let dbp = null;

function open() {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('archives', { keyPath: 'key' });
      db.createObjectStore('games', { keyPath: 'url' }).createIndex('username', 'username');
      db.createObjectStore('analyses', { keyPath: 'url' }).createIndex('username', 'username');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

const wrap = (req) => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

async function store(name, mode = 'readonly') {
  return (await open()).transaction(name, mode).objectStore(name);
}

export async function get(name, key) { return wrap((await store(name)).get(key)); }

export async function put(name, value) { return wrap((await store(name, 'readwrite')).put(value)); }

export async function putMany(name, values) {
  const db = await open();
  const tx = db.transaction(name, 'readwrite');
  const s = tx.objectStore(name);
  for (const v of values) s.put(v);
  return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
}

export async function allByUser(name, username) {
  return wrap((await store(name)).index('username').getAll(username));
}

export async function clearUser(username) {
  const db = await open();
  const tx = db.transaction(['games', 'analyses', 'archives'], 'readwrite');
  for (const name of ['games', 'analyses']) {
    const idx = tx.objectStore(name).index('username');
    idx.openKeyCursor(IDBKeyRange.only(username)).onsuccess = (e) => {
      const c = e.target.result;
      if (c) { tx.objectStore(name).delete(c.primaryKey); c.continue(); }
    };
  }
  const arch = tx.objectStore('archives');
  arch.openCursor(IDBKeyRange.bound(`${username}/`, `${username}/￿`)).onsuccess = (e) => {
    const c = e.target.result;
    if (c) { c.delete(); c.continue(); }
  };
  return new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
}
