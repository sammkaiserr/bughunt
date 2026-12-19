import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { config } from '../config.js';

fs.mkdirSync(path.dirname(config.DATABASE_PATH), { recursive: true });

export const queryTracker = new AsyncLocalStorage();

const rawDb = new Database(config.DATABASE_PATH);
rawDb.pragma('busy_timeout = 5000');
rawDb.pragma('foreign_keys = ON');
rawDb.pragma('journal_mode = WAL');
rawDb.exec(fs.readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

const origPrepare = rawDb.prepare.bind(rawDb);

rawDb.prepare = function (sql) {
  const stmt = origPrepare(sql);
  if (!config.TEST_MODE) return stmt;

  return new Proxy(stmt, {
    get(target, prop, receiver) {
      const val = Reflect.get(target, prop, receiver);
      if (typeof val === 'function' && ['run', 'get', 'all', 'iterate'].includes(prop)) {
        return function (...args) {
          const store = queryTracker.getStore();
          if (store) store.count++;
          return val.apply(target, args);
        };
      }
      return val;
    },
  });
};

export const db = rawDb;
globalThis.__taskshopDb = db;
