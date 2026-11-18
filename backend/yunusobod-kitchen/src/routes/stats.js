const express = require('express');
const router = express.Router();
const { query } = require('../db');
const { getCashBalance } = require('../balance');
const { PAYMENT_METHODS, paymentLabel } = require('../paymentMethods');

// Tushumlarni to'lov turlari bo'yicha guruhlash (yangi turlar doim ko'rinadi, eski 'card' faqat bo'lsa)
async function salesByMethod(whereSql, params = []) {
  const result = await query(`
    SELECT payment_method, COALESCE(SUM(total_amount), 0) AS amount, COUNT(*) AS orders
    FROM orders
    WHERE ${whereSql}
    GROUP BY payment_method
  `, params);
  const rows = Object.keys(PAYMENT_METHODS).map(method => ({ method, label: paymentLabel(method), amount: 0, orders: 0 }));
  for (const r of result.rows) {
    let row = rows.find(x => x.method === r.payment_method);
    if (!row) { row = { method: r.payment_method, label: paymentLabel(r.payment_method), amount: 0, orders: 0 }; rows.push(row); }
    row.amount = parseFloat(r.amount);
    row.orders = parseInt(r.orders);
  }
  return {
    methods: rows,
    total: rows.reduce((s, r) => s + r.amount, 0),
    orders: rows.reduce((s, r) => s + r.orders, 0),
  };
}

const TODAY_SQL = "DATE(created_at AT TIME ZONE 'Asia/Tashkent') = DATE(NOW() AT TIME ZONE 'Asia/Tashkent')";

// GET /api/stats/balance
router.get('/balance', async (req, res) => {
  try {
    const balance = await getCashBalance();

    // 3. Total sales made via POS
    const salesRes = await query(`
      SELECT COALESCE(SUM(total_amount), 0) as total_sales,
             COUNT(*) as total_orders
      FROM orders
    `);

    // 4. Today's sales breakdown (Tashkent timezone UTC+5)
    const today = await salesByMethod(TODAY_SQL);

    // 5. Stock alerts
    const stockRes = await query(`
      SELECT 
        COUNT(*) as total_products,
        COALESCE(SUM(stock_quantity), 0) as total_stock_qty,
        COALESCE(SUM(GREATEST(stock_quantity, 0) * selling_price), 0) as stock_value,
        COUNT(CASE WHEN stock_quantity <= 5 AND stock_quantity > 0 THEN 1 END) as low_stock_count,
        COUNT(CASE WHEN stock_quantity <= 0 THEN 1 END) as out_of_stock_count
      FROM products
      WHERE is_active = TRUE AND track_stock
    `);


    res.json({
      success: true,
      data: {
        financials: {
          ...balance,
          total_sales: parseFloat(salesRes.rows[0].total_sales),
          total_orders: parseInt(salesRes.rows[0].total_orders)
        },
        today: {
          sales: today.total,
          orders_count: today.orders,
          by_method: today.methods
        },
        inventory: {
          total_products: parseInt(stockRes.rows[0].total_products),
          total_stock_qty: parseFloat(stockRes.rows[0].total_stock_qty),
          stock_value: parseFloat(stockRes.rows[0].stock_value),
          low_stock_count: parseInt(stockRes.rows[0].low_stock_count),
          out_of_stock_count: parseInt(stockRes.rows[0].out_of_stock_count)
        }
      }
    });
  } catch (err) {
    console.error('Error fetching balance stats:', err);
    res.status(500).json({ success: false, message: 'Statistikani olishda xatolik' });
  }
});

// GET /api/stats/recent-activity
// Owner uchun: tanlangan sanalar oralig'idagi tushumlar to'lov turlari bo'yicha (default: bugun, Toshkent vaqti)
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

router.get('/payments', async (req, res) => {
  try {
    const { from, to } = req.query;
    if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) {
      return res.status(400).json({ success: false, message: 'Sana formati noto‘g‘ri (YYYY-MM-DD)' });
    }
    const report = from || to
      ? await salesByMethod(
          "DATE(created_at AT TIME ZONE 'Asia/Tashkent') BETWEEN $1::date AND $2::date",
          [from || to, to || from]
        )
      : await salesByMethod(TODAY_SQL);
    res.json({ success: true, data: { from: from || to || null, to: to || from || null, ...report } });
  } catch (err) {
    console.error('[STATS] payments error:', err);
    res.status(500).json({ success: false, message: 'Tushumlar hisobotini olishda xatolik' });
  }
});

// Owner uchun foyda: savdo − sotilgan mahsulotlarning xarid narxi (default: bugun, Toshkent vaqti)
router.get('/profit', async (req, res) => {
  try {
    const { from, to } = req.query;
    if ((from && !DATE_RE.test(from)) || (to && !DATE_RE.test(to))) {
      return res.status(400).json({ success: false, message: 'Sana formati noto‘g‘ri (YYYY-MM-DD)' });
    }
    const range = from || to
      ? { sql: '$1::date AND $2::date', params: [from || to, to || from] }
      : { sql: "(NOW() AT TIME ZONE 'Asia/Tashkent')::date AND (NOW() AT TIME ZONE 'Asia/Tashkent')::date", params: [] };

    const salesRes = await query(`
      SELECT
        COALESCE(SUM(oi.total_price), 0) AS sales,
        COALESCE(SUM(oi.quantity * oi.purchase_price) FILTER (WHERE oi.purchase_price IS NOT NULL), 0) AS purchase_cost,
        COALESCE(SUM(oi.total_price) FILTER (WHERE oi.purchase_price IS NOT NULL), 0) AS sales_with_cost,
        COUNT(*) FILTER (WHERE oi.purchase_price IS NULL) AS items_without_cost
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE DATE(o.created_at AT TIME ZONE 'Asia/Tashkent') BETWEEN ${range.sql}
    `, range.params);

    const buyRes = await query(`
      SELECT COALESCE(SUM(total_purchase), 0) AS total
      FROM supplies
      WHERE DATE(created_at AT TIME ZONE 'Asia/Tashkent') BETWEEN ${range.sql}
    `, range.params);

    const r = salesRes.rows[0];
    const purchaseCost = parseFloat(r.purchase_cost);
    res.json({
      success: true,
      data: {
        sales: parseFloat(r.sales),
        purchase_cost: purchaseCost,
        // Foyda faqat xarid narxi ma'lum bo'lgan savdolar bo'yicha (eski cheklarda xarid narxi yozilmagan)
        profit: parseFloat(r.sales_with_cost) - purchaseCost,
        items_without_cost: parseInt(r.items_without_cost),
        supplies_purchase: parseFloat(buyRes.rows[0].total),
      }
    });
  } catch (err) {
    console.error('[STATS] profit error:', err);
    res.status(500).json({ success: false, message: 'Foyda hisobotini olishda xatolik' });
  }
});

router.get('/recent-activity', async (req, res) => {
  try {
    const logs = await query(`
      SELECT * FROM audit_logs
      ORDER BY created_at DESC
      LIMIT 25
    `);
    res.json({ success: true, data: logs.rows });
  } catch (err) {
    console.error('Error fetching activity log:', err);
    res.status(500).json({ success: false, message: 'Faoliyat tarixini olishda xatolik' });
  }
});

module.exports = router;
