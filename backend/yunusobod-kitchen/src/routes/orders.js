const express = require('express');
const router = express.Router();
const { pool, query } = require('../db');

// GET /api/orders (List recent orders)
router.get('/', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const date = req.query.date; // optional YYYY-MM-DD

    let sql = `
      SELECT o.*,
        json_agg(
          json_build_object(
            'id', oi.id,
            'product_id', oi.product_id,
            'product_name', oi.product_name,
            'quantity', oi.quantity,
            'unit_price', oi.unit_price,
            'total_price', oi.total_price
          )
        ) as items
      FROM orders o
      LEFT JOIN order_items oi ON o.id = oi.order_id
    `;
    const params = [];

    if (date) {
      params.push(date);
      sql += ` WHERE DATE(o.created_at AT TIME ZONE 'Asia/Tashkent') = $${params.length}`;
    }

    sql += `
      GROUP BY o.id
      ORDER BY o.created_at DESC
      LIMIT $${params.length + 1}
    `;
    params.push(limit);

    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('Error fetching orders:', err);
    res.status(500).json({ success: false, message: 'Buyurtmalarni olishda xatolik' });
  }
});

// POST /api/orders (Create POS Order)
router.post('/', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const { items, payment_method, seller_name, note } = req.body;

    if (!items || !Array.isArray(items) || items.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Savatda hech qanday mahsulot yo‘q' });
    }

    let totalAmount = 0;
    for (const item of items) {
      const q = parseFloat(item.quantity) || 1;
      const p = parseFloat(item.unit_price) || 0;
      totalAmount += q * p;
    }

    // Generate Order Number
    const now = new Date();
    const dateStr = now.toISOString().slice(0, 10).replace(/-/g, '');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderNumber = `OSH-${dateStr}-${randomSuffix}`;

    // Insert Order
    const orderRes = await client.query(`
      INSERT INTO orders (order_number, total_amount, payment_method, seller_name, note)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *
    `, [
      orderNumber,
      totalAmount,
      payment_method || 'cash',
      seller_name || 'Sotuvchi',
      note || null
    ]);

    const orderId = orderRes.rows[0].id;
    const savedItems = [];

    // Insert Order Items and Update Inventory Stock
    for (const item of items) {
      const q = parseFloat(item.quantity) || 1;
      const p = parseFloat(item.unit_price) || 0;
      const itemTotal = q * p;
      const prodId = item.product_id ? parseInt(item.product_id) : null;
      const prodName = item.name ? item.name.trim() : 'Noma’lum mahsulot';

      const itemRes = await client.query(`
        INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
      `, [orderId, prodId, prodName, q, p, itemTotal]);

      savedItems.push(itemRes.rows[0]);

      // Decrement stock if linked to product
      if (prodId) {
        await client.query(`
          UPDATE products
          SET stock_quantity = stock_quantity - $1,
              updated_at = NOW()
          WHERE id = $2
        `, [q, prodId]);
      }
    }

    // Record audit log
    await client.query(`
      INSERT INTO audit_logs (action, details, actor)
      VALUES ($1, $2, $3)
    `, [
      'POS_SALE',
      JSON.stringify({
        order_id: orderId,
        order_number: orderNumber,
        total_amount: totalAmount,
        payment_method: payment_method || 'cash',
        items_count: items.length
      }),
      seller_name || 'seller'
    ]);

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message: 'Savdo muvaffaqiyatli amalga oshirildi!',
      data: {
        order: orderRes.rows[0],
        items: savedItems
      }
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error creating order:', err);
    res.status(500).json({ success: false, message: 'Buyurtmani rasmiylashtirishda xatolik yuz berdi' });
  } finally {
    client.release();
  }
});

module.exports = router;
