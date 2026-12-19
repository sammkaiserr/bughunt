import bcrypt from 'bcryptjs';
import { db } from './connection.js';

const now = () => new Date().toISOString();

export function seed(reset = false) {
  if (reset) {
    db.exec('PRAGMA foreign_keys=OFF');
    for (const t of [
      'wishlists',
      'password_resets',
      'refresh_tokens',
      'reviews',
      'refunds',
      'payments',
      'order_items',
      'orders',
      'cart_items',
      'carts',
      'coupons',
      'products',
      'users',
    ]) {
      db.exec(`DELETE FROM ${t}`);
    }
    db.exec('PRAGMA foreign_keys=ON');
  }

  const hash = bcrypt.hashSync('Password123!', 10);
  const ins = db.prepare(
    'INSERT OR IGNORE INTO users(email,password_hash,name,role,created_at) VALUES(?,?,?,?,?)'
  );
  ins.run('admin@shop.test', hash, 'TaskShop Admin', 'admin', now());
  ins.run('user1@shop.test', hash, 'User One', 'user', now());
  ins.run('user2@shop.test', hash, 'User Two', 'user', now());

  const cats = ['Electronics', 'Home', 'Books', 'Fashion', 'Sports', 'Beauty'];
  const p = db.prepare(
    'INSERT OR IGNORE INTO products(id,name,description,price_cents,stock,category,image_url,created_at) VALUES(?,?,?,?,?,?,?,?)'
  );

  for (let i = 1; i <= 60; i++) {
    let stock = i === 1 ? 0 : i === 2 ? 5 : 10 + (i % 40);
    let price = [1999, 100, 20, 49900][(i - 1) % 4];
    p.run(
      i,
      `${cats[(i - 1) % 6]} Product ${i}`,
      `A useful ${cats[(i - 1) % 6].toLowerCase()} product number ${i}. High quality, tested and approved for everyday performance.`,
      price,
      stock,
      cats[(i - 1) % 6],
      null,
      now()
    );
  }

  const c = db.prepare(
    'INSERT OR IGNORE INTO coupons(code,percent_off,min_subtotal_cents,max_uses,used_count,expires_at,active) VALUES(?,?,?,?,?,?,1)'
  );
  c.run('SAVE10', 10, 0, null, 0, null);
  c.run('BIG20', 20, 10000, null, 0, null);
  c.run('ONCE', 15, 0, 1, 0, null);
  c.run('EXPIRED', 10, 0, null, 0, new Date(Date.now() - 86400000).toISOString());
}

if (process.argv[1]?.endsWith('seed.js')) {
  seed(process.argv.includes('--reset'));
}
