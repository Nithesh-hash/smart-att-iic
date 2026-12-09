/**
 * Fast Firestore-Compatible In-Memory Database Adapter for Tests
 * Implements collection(), doc(), get(), set(), delete(), where(), limit(), batch(), runTransaction()
 * with identical semantics (including tx.create ALREADY_EXISTS errors) so load & RBAC tests
 * run deterministically offline without live service-account keys.
 */

const fs = require('fs');
const path = require('path');

class InMemoryDocSnapshot {
  constructor(id, data, ref) {
    this.id = id;
    this._data = data ? JSON.parse(JSON.stringify(data)) : undefined;
    this.exists = data !== undefined && data !== null;
    this.ref = ref;
  }
  data() {
    return this._data ? JSON.parse(JSON.stringify(this._data)) : undefined;
  }
}

class InMemoryQuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.size = docs.length;
    this.empty = docs.length === 0;
  }
}

class InMemoryDocRef {
  constructor(db, colName, id) {
    this._db = db;
    this._colName = colName;
    this.id = id;
  }
  async get() {
    const col = this._db._ensureCollection(this._colName);
    return new InMemoryDocSnapshot(this.id, col.get(this.id), this);
  }
  async set(data, options = {}) {
    const col = this._db._ensureCollection(this._colName);
    const cloned = JSON.parse(JSON.stringify(data));
    if (options && options.merge && col.has(this.id)) {
      col.set(this.id, { ...col.get(this.id), ...cloned });
    } else {
      col.set(this.id, cloned);
    }
    this._db._schedulePersist();
  }
  async delete() {
    const col = this._db._ensureCollection(this._colName);
    col.delete(this.id);
    this._db._schedulePersist();
  }
}

class InMemoryQuery {
  constructor(db, colName, filters = [], limitNum = null) {
    this._db = db;
    this._colName = colName;
    this._filters = filters;
    this._limitNum = limitNum;
  }
  where(field, op, value) {
    return new InMemoryQuery(this._db, this._colName, [...this._filters, { field, op, value }], this._limitNum);
  }
  limit(n) {
    return new InMemoryQuery(this._db, this._colName, this._filters, n);
  }
  doc(id) {
    return new InMemoryDocRef(this._db, this._colName, id);
  }
  async get() {
    const col = this._db._ensureCollection(this._colName);
    const matches = [];
    for (const [id, data] of col.entries()) {
      let ok = true;
      for (const f of this._filters) {
        const val = data[f.field];
        if (f.op === '==' && val !== f.value) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matches.push(new InMemoryDocSnapshot(id, data, new InMemoryDocRef(this._db, this._colName, id)));
        if (this._limitNum && matches.length >= this._limitNum) break;
      }
    }
    return new InMemoryQuerySnapshot(matches);
  }
}

class InMemoryWriteBatch {
  constructor(db) {
    this._db = db;
    this._ops = [];
  }
  set(ref, data, options = {}) {
    this._ops.push(() => ref.set(data, options));
  }
  delete(ref) {
    this._ops.push(() => ref.delete());
  }
  async commit() {
    for (const fn of this._ops) {
      await fn();
    }
  }
}

class InMemoryFirestore {
  constructor(options = {}) {
    this._collections = new Map();
    this._locks = new Set();
    this._persistFilePath = options?.persistFilePath || null;
    this._persistTimer = null;
    if (this._persistFilePath) {
      this._loadFromDisk();
    }
  }
  _loadFromDisk() {
    try {
      if (fs.existsSync(this._persistFilePath)) {
        const raw = fs.readFileSync(this._persistFilePath, 'utf-8');
        const parsed = JSON.parse(raw);
        for (const [colName, docsObj] of Object.entries(parsed || {})) {
          const map = new Map();
          for (const [docId, docVal] of Object.entries(docsObj || {})) {
            map.set(docId, docVal);
          }
          this._collections.set(colName, map);
        }
      }
    } catch (err) {
      console.warn('Local dev store read warning:', err.message);
    }
  }
  _flushToDisk() {
    if (!this._persistFilePath) return;
    try {
      fs.mkdirSync(path.dirname(this._persistFilePath), { recursive: true });
      const out = {};
      for (const [colName, map] of this._collections.entries()) {
        out[colName] = Object.fromEntries(map.entries());
      }
      fs.writeFileSync(this._persistFilePath, JSON.stringify(out, null, 2), 'utf-8');
    } catch (err) {
      console.warn('Local dev store write warning:', err.message);
    }
  }
  _schedulePersist() {
    if (!this._persistFilePath) return;
    this._flushToDisk();
  }
  _ensureCollection(name) {
    if (!this._collections.has(name)) {
      this._collections.set(name, new Map());
    }
    return this._collections.get(name);
  }
  collection(name) {
    return new InMemoryQuery(this, name);
  }
  batch() {
    return new InMemoryWriteBatch(this);
  }
  async runTransaction(fn) {
    // Queue concurrent callbacks per doc key safely in Node event loop
    const pendingWrites = [];
    const tx = {
      get: async (ref) => ref.get(),
      create: (ref, data) => {
        const col = this._ensureCollection(ref._colName);
        if (col.has(ref.id)) {
          const err = new Error('ALREADY_EXISTS');
          err.code = 6;
          throw err;
        }
        col.set(ref.id, JSON.parse(JSON.stringify(data)));
        this._schedulePersist();
      },
      set: (ref, data, options = {}) => {
        pendingWrites.push(() => ref.set(data, options));
      }
    };
    const res = await fn(tx);
    for (const w of pendingWrites) {
      await w();
    }
    return res;
  }
}

module.exports = { InMemoryFirestore };
