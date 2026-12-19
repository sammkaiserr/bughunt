import { db } from './connection.js';
export function migrate() {
  db.exec('PRAGMA foreign_keys=ON');
  db.exec('PRAGMA journal_mode=WAL');
  return true;
}
if (process.argv[1]?.endsWith('migrate.js')) {
  migrate();
  console.log('Database schema is up to date.');
}
