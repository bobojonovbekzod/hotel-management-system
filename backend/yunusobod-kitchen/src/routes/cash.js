const express = require('express');
const router = express.Router();
const { pool, query } = require('../db');
const { getCashBalance } = require('../balance');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ownerOnly = (req, res) => {
  if (req.kitchenRole === 'owner') return false;
  res.status(403).json({ success: false, message: 'Bu amal faqat Biznes Egasi uchun.' });
  return true;
};

// GET /api/cash/expenses?from=YYYY-MM-DD&to=YYYY-MM-DD (standart: bugun)
router.get('/expenses', async (req, res) => {
  try {
    const from = DATE_RE.test(req.query.from || '') ? req.query.from : null;
    const to = DATE_RE.test(req.query.to || '') ? req.query.to : from;
    const result = await query(`
      SELECT e.*, p.name AS product_name
      FROM cash_expenses e
      LEFT JOIN products p ON p.id = e.product_id
      WHERE DATE(e.created_at AT TIME ZONE 'Asia/Tashkent')
            BETWEEN COALESCE($1::date, DATE(NOW() AT TIME ZONE 'Asia/Tashkent'))
                AND COALESCE($2::date, DATE(NOW() AT TIME ZONE 'Asia/Tashkent'))
      ORDER BY e.created_at DESC
    `, [from, to]);
    const total = result.rows.reduce((s, r) => s + parseFloat(r.amount), 0);
    res.json({ success: true, data: { expenses: result.rows, total } });
  } catch (err) {
    console.error('Error fetching cash expenses:', err);
    res.status(500).json({ success: false, message: 'Xarajatlarni olishda xatolik' });
  }
});

// POST /api/cash/expenses — kassadagi naqddan xarajat. Mahsulot tanlansa, u kirim qilinadi (qoldiq oshadi)
router.post('/expenses', async (req, res) => {
  const amount = parseFloat(req.body.amount);
  const note = (req.body.note || '').trim() || null;
  const productId = req.body.product_id ? parseInt(req.body.product_id) : null;
  const qty = productId ? parseFloat(req.body.quantity) : null;
  const actor = req.kitchenRole === 'owner' ? 'owner' : 'seller';

  if (!(amount > 0)) {
    return res.status(400).json({ success: false, message: 'Xarajat summasini kiriting' });
  }
  if (productId && !(qty > 0)) {
    return res.status(400).json({ success: false, message: 'Mahsulot sonini kiriting' });
  }
  if (!productId && !note) {
    return res.status(400).json({ success: false, message: 'Nimaga sarflanganini yozing' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    let supplyId = null;
    if (productId) {
      const prodRes = await client.query('SELECT * FROM products WHERE id = $1 FOR UPDATE', [productId]);
      const product = prodRes.rows[0];
      if (!product) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Mahsulot topilmadi' });
      }
      const sellPrice = parseFloat(product.selling_price) || 0;
      const unitPurchase = Math.round((amount / qty) * 100) / 100;
      const supplyRes = await client.query(`
        INSERT INTO supplies (
          product_id, product_name, quantity, cost_price, total_cost, note, supplied_by, purchase_price, total_purchase
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        RETURNING id
      `, [product.id, product.name, qty, sellPrice, qty * sellPrice, note || 'Kassadan sotib olindi', actor === 'owner' ? 'owner' : 'seller (kassadan)', unitPurchase, amount]);
      supplyId = supplyRes.rows[0].id;
      await client.query(`
        UPDATE products SET stock_quantity = stock_quantity + $1, purchase_price = $2, updated_at = NOW() WHERE id = $3
      `, [qty, unitPurchase, product.id]);
    }

    const expRes = await client.query(`
      INSERT INTO cash_expenses (amount, note, product_id, quantity, supply_id, recorded_by)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `, [amount, note, productId, qty, supplyId, actor]);

    await client.query(`INSERT INTO audit_logs (action, details, actor) VALUES ('CASH_EXPENSE', $1, $2)`, [JSON.stringify(expRes.rows[0]), actor]);
    await client.query('COMMIT');
    res.status(201).json({ success: true, message: 'Xarajat yozildi', data: expRes.rows[0] });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error recording cash expense:', err);
    res.status(500).json({ success: false, message: 'Xarajatni saqlashda xatolik' });
  } finally {
    client.release();
  }
});

// DELETE /api/cash/expenses/:id (owner) — xato yozilgan xarajatni bekor qilish; bog'langan kirim ham qaytariladi
router.delete('/expenses/:id', async (req, res) => {
  if (ownerOnly(req, res)) return;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const expRes = await client.query('SELECT * FROM cash_expenses WHERE id = $1 FOR UPDATE', [parseInt(req.params.id)]);
    const expense = expRes.rows[0];
    if (!expense) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Xarajat topilmadi' });
    }
    if (expense.supply_id) {
      if (expense.product_id) {
        await client.query(`
          UPDATE products SET stock_quantity = GREATEST(stock_quantity - $1, 0), updated_at = NOW() WHERE id = $2
        `, [expense.quantity, expense.product_id]);
      }
      await client.query('DELETE FROM supplies WHERE id = $1', [expense.supply_id]); // cash_expenses qatori CASCADE bilan o'chadi
    }
    await client.query('DELETE FROM cash_expenses WHERE id = $1', [expense.id]);
    await client.query(`INSERT INTO audit_logs (action, details, actor) VALUES ('CASH_EXPENSE_CANCELLED', $1, 'owner')`, [JSON.stringify(expense)]);
    await client.query('COMMIT');
    res.json({ success: true, message: 'Xarajat bekor qilindi' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error cancelling cash expense:', err);
    res.status(500).json({ success: false, message: 'Xarajatni bekor qilishda xatolik' });
  } finally {
    client.release();
  }
});

// POST /api/cash/count (owner) — kassani sanab haqiqiy summani kiritish; farq hisobga yoziladi
router.post('/count', async (req, res) => {
  if (ownerOnly(req, res)) return;
  const counted = parseFloat(req.body.counted);
  if (isNaN(counted) || counted < 0) {
    return res.status(400).json({ success: false, message: 'Kassadagi summani kiriting' });
  }
  try {
    const balance = await getCashBalance();
    const expected = balance.cash_in_register;
    const result = await query(`
      INSERT INTO cash_counts (counted, expected, difference, note)
      VALUES ($1, $2, $3, $4)
      RETURNING *
    `, [counted, expected, counted - expected, (req.body.note || '').trim() || null]);
    await query(`INSERT INTO audit_logs (action, details, actor) VALUES ('CASH_COUNTED', $1, 'owner')`, [JSON.stringify(result.rows[0])]);
    res.status(201).json({ success: true, message: 'Kassa summasi saqlandi', data: result.rows[0] });
  } catch (err) {
    console.error('Error recording cash count:', err);
    res.status(500).json({ success: false, message: 'Kassa summasini saqlashda xatolik' });
  }
});

module.exports = router;
