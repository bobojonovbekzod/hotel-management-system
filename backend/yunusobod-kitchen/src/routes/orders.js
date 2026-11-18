const express = require('express');
const router = express.Router();
const { pool, query } = require('../db');
const { PAYMENT_METHODS } = require('../paymentMethods');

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
            'list_price', oi.list_price,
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

    if (!PAYMENT_METHODS[payment_method]) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'To‘lov turini tanlang' });
    }

    // Narx serverda tekshiriladi: asosiy narx bazadan olinadi, narxni faqat ruxsat berilgan kategoriyada
    // (shirinliklar) va faqat pastga o'zgartirish mumkin
    const productIds = items.map(item => parseInt(item.product_id)).filter(Boolean);
    const prodRes = await client.query(`
      SELECT p.id, p.name, p.selling_price, COALESCE(c.allow_price_change, false) AS allow_price_change
      FROM products p
      LEFT JOIN categories c ON c.id = p.category_id
      WHERE p.id = ANY($1)
    `, [productIds]);
    const productsById = new Map(prodRes.rows.map(p => [p.id, p]));

    const lines = [];
    let totalAmount = 0;
    for (const item of items) {
      const product = productsById.get(parseInt(item.product_id));
      if (!product) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: 'Mahsulot topilmadi, sahifani yangilang' });
      }
      const q = parseFloat(item.quantity);
      if (!(q > 0)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ success: false, message: `"${product.name}" soni noto‘g‘ri` });
      }
      const listPrice = parseFloat(product.selling_price) || 0;
      let p = listPrice;
      const requested = parseFloat(item.unit_price);
      if (!isNaN(requested) && requested !== listPrice) {
        if (!product.allow_price_change) {
          await client.query('ROLLBACK');
          return res.status(400).json({ success: false, message: `"${product.name}" narxini o‘zgartirib bo‘lmaydi` });
        }
        if (!(requested > 0) || requested > listPrice) {
          await client.query('ROLLBACK');
          return res.status(400).json({ success: false, message: `"${product.name}" narxi 0 dan katta va ${listPrice} dan oshmasligi kerak` });
        }
        p = requested;
      }
      lines.push({ product, q, p, listPrice });
      totalAmount += q * p;
    }

    // Generate Order Number: bazadagi ketma-ket id dan (avval tasodifiy 4 xonali son bir kunda to'qnashib qolardi)
    const seqRes = await client.query(`
      SELECT nextval(pg_get_serial_sequence('orders', 'id')) AS id,
             TO_CHAR(NOW() AT TIME ZONE 'Asia/Tashkent', 'YYYYMMDD') AS day
    `);
    const newOrderId = seqRes.rows[0].id;
    const orderNumber = `OSH-${seqRes.rows[0].day}-${String(newOrderId).padStart(5, '0')}`;

    // Insert Order
    const orderRes = await client.query(`
      INSERT INTO orders (id, order_number, total_amount, payment_method, seller_name, note)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING *
    `, [
      newOrderId,
      orderNumber,
      totalAmount,
      payment_method,
      seller_name || 'Sotuvchi',
      note || null
    ]);

    const orderId = orderRes.rows[0].id;
    const savedItems = [];

    // Insert Order Items and Update Inventory Stock
    for (const { product, q, p, listPrice } of lines) {
      const itemRes = await client.query(`
        INSERT INTO order_items (order_id, product_id, product_name, quantity, unit_price, total_price, purchase_price, list_price)
        VALUES ($1, $2, $3, $4, $5, $6, (SELECT purchase_price FROM products WHERE id = $2), $7)
        RETURNING *
      `, [orderId, product.id, product.name, q, p, q * p, listPrice]);

      savedItems.push(itemRes.rows[0]);

      await client.query(`
        UPDATE products
        SET stock_quantity = stock_quantity - $1,
            updated_at = NOW()
        WHERE id = $2 AND track_stock
      `, [q, product.id]);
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
        payment_method,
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
