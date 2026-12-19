import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbDir = path.resolve(__dirname, '../backend/data');

const files = ['shop.db', 'shop.db-wal', 'shop.db-shm', 'test-shop.db', 'test-shop.db-wal', 'test-shop.db-shm'];

for (const file of files) {
  const fullPath = path.join(dbDir, file);
  if (fs.existsSync(fullPath)) {
    try {
      fs.rmSync(fullPath, { force: true });
      console.log(`Removed ${file}`);
    } catch (err) {
      console.warn(`Could not remove ${file}: ${err.message}`);
    }
  }
}

console.log('Database files cleared successfully. Run `npm run seed` to initialize fresh seed data.');
