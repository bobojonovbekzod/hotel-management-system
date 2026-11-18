const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://postgres:Opensimsim@1@localhost:5432/yunusobod_kitchen',
  max: 10,
  idleTimeoutMillis: 30000
});

async function query(text, params) {
  const start = Date.now();
  const res = await pool.query(text, params);
  return res;
}

async function initDb() {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Categories
    await client.query(`
      CREATE TABLE IF NOT EXISTS categories (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL UNIQUE,
        icon VARCHAR(50) DEFAULT '🍽',
        sort_order INT DEFAULT 0
      );
    `);

    // 2. Products
    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        category_id INT REFERENCES categories(id) ON DELETE SET NULL,
        name VARCHAR(200) NOT NULL,
        description TEXT,
        image_url TEXT,
        cost_price NUMERIC(12, 2) DEFAULT 0,
        selling_price NUMERIC(12, 2) DEFAULT 0,
        stock_quantity NUMERIC(10, 2) DEFAULT 0,
        unit VARCHAR(20) DEFAULT 'dona',
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 3. Supplies (Kirimlar / Tovarlar topshirilishi)
    await client.query(`
      CREATE TABLE IF NOT EXISTS supplies (
        id SERIAL PRIMARY KEY,
        product_id INT REFERENCES products(id) ON DELETE SET NULL,
        product_name VARCHAR(200) NOT NULL,
        quantity NUMERIC(10, 2) NOT NULL,
        cost_price NUMERIC(12, 2) NOT NULL,
        total_cost NUMERIC(14, 2) NOT NULL,
        note TEXT,
        supplied_by VARCHAR(50) DEFAULT 'owner',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 4. Orders (Sotuvlar / POS cheklari)
    await client.query(`
      CREATE TABLE IF NOT EXISTS orders (
        id SERIAL PRIMARY KEY,
        order_number VARCHAR(50) UNIQUE NOT NULL,
        total_amount NUMERIC(14, 2) NOT NULL,
        payment_method VARCHAR(30) NOT NULL DEFAULT 'cash',
        seller_name VARCHAR(100) DEFAULT 'Sotuvchi',
        note TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 5. Order items
    await client.query(`
      CREATE TABLE IF NOT EXISTS order_items (
        id SERIAL PRIMARY KEY,
        order_id INT REFERENCES orders(id) ON DELETE CASCADE,
        product_id INT REFERENCES products(id) ON DELETE SET NULL,
        product_name VARCHAR(200) NOT NULL,
        quantity NUMERIC(10, 2) NOT NULL,
        unit_price NUMERIC(12, 2) NOT NULL,
        total_price NUMERIC(14, 2) NOT NULL
      );
    `);

    // 6. Payouts (Sotuvchining egasiga pul topshirishi)
    await client.query(`
      CREATE TABLE IF NOT EXISTS payouts (
        id SERIAL PRIMARY KEY,
        amount NUMERIC(14, 2) NOT NULL,
        payment_type VARCHAR(30) DEFAULT 'cash',
        note TEXT,
        recorded_by VARCHAR(50) DEFAULT 'seller',
        status VARCHAR(30) DEFAULT 'confirmed',
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 7. Audit log
    await client.query(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id SERIAL PRIMARY KEY,
        action VARCHAR(100) NOT NULL,
        details JSONB,
        actor VARCHAR(50),
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 8. Xarid narxi: owner mahsulotni qanchaga oldi (uning xarajati). cost_price/selling_price — sotuvchi sotadigan narx
    await client.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS purchase_price NUMERIC(12, 2)`);
    await client.query(`ALTER TABLE supplies ADD COLUMN IF NOT EXISTS purchase_price NUMERIC(12, 2)`);
    await client.query(`ALTER TABLE supplies ADD COLUMN IF NOT EXISTS total_purchase NUMERIC(14, 2)`);
    await client.query(`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS purchase_price NUMERIC(12, 2)`);

    // 9. Narxni tushirib sotish: faqat ruxsat berilgan kategoriyada (masalan, vaqti o'tayotgan shirinliklar).
    // list_price — sotuv paytidagi asl narx (chekda chizib ko'rsatiladi)
    await client.query(`ALTER TABLE categories ADD COLUMN IF NOT EXISTS allow_price_change BOOLEAN NOT NULL DEFAULT false`);
    // track_stock = false: qoldiq hisoblanmaydi (masalan, nonushta setlari: sotuvchi nechta sotganini sotuvlardan ko'radi)
    await client.query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS track_stock BOOLEAN NOT NULL DEFAULT TRUE`);
    await client.query(`ALTER TABLE order_items ADD COLUMN IF NOT EXISTS list_price NUMERIC(12, 2)`);

    // 10. Kassa: sotuvchi kassadagi naqddan qilgan xarajat. Mahsulot olib kelgan bo'lsa, kirim (supplies) bilan bog'lanadi
    await client.query(`
      CREATE TABLE IF NOT EXISTS cash_expenses (
        id SERIAL PRIMARY KEY,
        amount NUMERIC(14, 2) NOT NULL,
        note TEXT,
        product_id INT REFERENCES products(id) ON DELETE SET NULL,
        quantity NUMERIC(12, 2),
        supply_id INT REFERENCES supplies(id) ON DELETE CASCADE,
        recorded_by VARCHAR(20) NOT NULL,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // 11. Owner kassani sanashi: hisobdagi va haqiqiy summa farqi kassa hisobiga qo'shiladi
    await client.query(`
      CREATE TABLE IF NOT EXISTS cash_counts (
        id SERIAL PRIMARY KEY,
        counted NUMERIC(14, 2) NOT NULL,
        expected NUMERIC(14, 2) NOT NULL,
        difference NUMERIC(14, 2) NOT NULL,
        note TEXT,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
    `);

    // Initial Categories Seed
    const catCheck = await client.query('SELECT COUNT(*) FROM categories');
    if (parseInt(catCheck.rows[0].count) === 0) {
      await client.query(`
        INSERT INTO categories (name, icon, sort_order) VALUES
        ('Nonushta setlari', '🍳', 1),
        ('Donabay & Alohida', '➕', 2),
        ('Choy & Kofe', '☕', 3),
        ('Ichimliklar', '🥤', 4),
        ('Shirinliklar', '🍰', 5),
        ('Boshqa', '📦', 6);
      `);
      await client.query(`UPDATE categories SET allow_price_change = true WHERE name = 'Shirinliklar'`);
      console.log('Categories seeded.');
    }

    // Categories remain seeded for selection
    await client.query('COMMIT');
    console.log('Database schema and tables verified successfully.');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error initializing database:', err);
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  pool,
  query,
  initDb
};
