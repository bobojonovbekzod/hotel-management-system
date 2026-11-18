const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { pool, query } = require('../db');

// Ensure uploads directory exists
const uploadDir = path.join(__dirname, '../../uploads');
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadDir);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, 'supply_' + Date.now() + '_' + Math.round(Math.random() * 1e4) + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 }
});

// GET /api/supplies (List recent supply records)
router.get('/', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 50;
    const result = await query(`
      SELECT s.*, p.image_url, p.unit, c.name as category_name
      FROM supplies s
      LEFT JOIN products p ON s.product_id = p.id
      LEFT JOIN categories c ON p.category_id = c.id
      ORDER BY s.created_at DESC
      LIMIT $1
    `, [limit]);

    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('Error fetching supplies:', err);
    res.status(500).json({ success: false, message: 'Kirimlar ro‘yxatini olishda xatolik' });
  }
});

// POST /api/supplies (Deliver new batch of goods)
router.post('/', upload.single('image'), async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const {
      product_id, // If selecting existing product
      new_product_name, // If creating new product on delivery
      category_id,
      quantity,
      cost_price,
      selling_price,
      purchase_price,
      note,
      supplied_by
    } = req.body;

    const qty = parseFloat(quantity);
    const cost = parseFloat(cost_price);

    if (isNaN(qty) || qty <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Miqdor noto‘g‘ri kiritilgan' });
    }

    if (isNaN(cost) || cost < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Sotuv narxi noto‘g‘ri kiritilgan' });
    }

    // Xarid narxi: owner mahsulotni qanchaga oldi (uning xarajati)
    const purchase = parseFloat(purchase_price);
    if (isNaN(purchase) || purchase < 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Xarid narxini kiriting' });
    }

    let targetProductId = product_id ? parseInt(product_id) : null;
    let targetProductName = '';

    // If new product being introduced by owner
    if (!targetProductId && new_product_name && new_product_name.trim()) {
      let imageUrl = null;
      if (req.file) {
        imageUrl = '/kitchen/uploads/' + req.file.filename;
      }

      const sellPrice = parseFloat(selling_price) || cost;

      const prodInsert = await client.query(`
        INSERT INTO products (
          name, category_id, image_url, cost_price, selling_price, stock_quantity, unit, purchase_price
        ) VALUES ($1, $2, $3, $4, $5, $6, 'dona', $7)
        RETURNING *
      `, [
        new_product_name.trim(),
        category_id ? parseInt(category_id) : null,
        imageUrl,
        cost,
        sellPrice,
        qty,
        purchase
      ]);

      targetProductId = prodInsert.rows[0].id;
      targetProductName = prodInsert.rows[0].name;
    } else if (targetProductId) {
      // Existing product: increase stock and optionally update cost_price / image
      let imageClause = '';
      // Sotuv narxi faqat aniq yuborilganda o'zgaradi (avval har kirimda tannarxga tushib qolardi)
      const newSellPrice = parseFloat(selling_price);
      const updateParams = [qty, cost, targetProductId, isNaN(newSellPrice) ? null : newSellPrice, purchase];

      if (req.file) {
        const imageUrl = '/kitchen/uploads/' + req.file.filename;
        updateParams.push(imageUrl);
        imageClause = `, image_url = $${updateParams.length}`;
      }

      const prodUpdate = await client.query(`
        UPDATE products
        SET 
          stock_quantity = stock_quantity + $1,
          cost_price = $2,
          selling_price = COALESCE($4, selling_price),
          purchase_price = $5,
          updated_at = NOW()
          ${imageClause}
        WHERE id = $3
        RETURNING *
      `, updateParams);

      if (prodUpdate.rowCount === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ success: false, message: 'Tanlangan mahsulot topilmadi' });
      }

      targetProductName = prodUpdate.rows[0].name;
    } else {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Mahsulot tanlanmagan yoki nomi kiritilmagan' });
    }

    const totalCost = qty * cost;

    // Record supply log
    const supplyResult = await client.query(`
      INSERT INTO supplies (
        product_id, product_name, quantity, cost_price, total_cost, note, supplied_by, purchase_price, total_purchase
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
      RETURNING *
    `, [
      targetProductId,
      targetProductName,
      qty,
      cost,
      totalCost,
      note || null,
      supplied_by || 'owner',
      purchase,
      qty * purchase
    ]);

    // Record audit log
    await client.query(`
      INSERT INTO audit_logs (action, details, actor)
      VALUES ($1, $2, $3)
    `, [
      'SUPPLY_DELIVERY',
      JSON.stringify({
        product_id: targetProductId,
        product_name: targetProductName,
        quantity: qty,
        cost_price: cost,
        total_cost: totalCost
      }),
      'owner'
    ]);

    await client.query('COMMIT');

    res.status(201).json({
      success: true,
      message: 'Tovar muvaffaqiyatli topshirildi va hisobga olindi',
      data: supplyResult.rows[0]
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error recording supply:', err);
    res.status(500).json({ success: false, message: 'Tovarni qabul qilishda xatolik yuz berdi' });
  } finally {
    client.release();
  }
});

// DELETE /api/supplies/:id — owner xato kiritilgan kirimni bekor qiladi.
// Kirim o'chgani uchun sotuvchi qarzi avtomatik kamayadi. ?adjust_stock=false bo'lmasa qoldiq ham shu miqdorga kamayadi
// (0 dan pastga tushmaydi); owner qoldiqni avval qo'lda tuzatgan bo'lsa adjust_stock=false yuboriladi.
router.delete('/:id', async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const supplyRes = await client.query('SELECT * FROM supplies WHERE id = $1 FOR UPDATE', [parseInt(req.params.id)]);
    const supply = supplyRes.rows[0];
    if (!supply) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, message: 'Kirim topilmadi' });
    }
    const linkedExpense = await client.query('SELECT id FROM cash_expenses WHERE supply_id = $1', [supply.id]);
    if (linkedExpense.rows.length) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, message: 'Bu kirim kassadan qilingan xarajat. Uni Balans → Kassadan xarajatlar bo‘limidan bekor qiling.' });
    }

    let stock = null;
    const adjustStock = req.query.adjust_stock !== 'false';
    if (supply.product_id && adjustStock) {
      const prodRes = await client.query(`
        UPDATE products
        SET stock_quantity = GREATEST(stock_quantity - $1, 0), updated_at = NOW()
        WHERE id = $2
        RETURNING stock_quantity
      `, [supply.quantity, supply.product_id]);
      stock = prodRes.rows[0]?.stock_quantity ?? null;
    }

    await client.query('DELETE FROM supplies WHERE id = $1', [supply.id]);
    await client.query(`
      INSERT INTO audit_logs (action, details, actor)
      VALUES ('SUPPLY_CANCELLED', $1, 'owner')
    `, [JSON.stringify({ supply, adjust_stock: adjustStock, new_stock: stock })]);

    await client.query('COMMIT');
    res.json({ success: true, message: 'Kirim bekor qilindi', data: { new_stock: stock } });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error cancelling supply:', err);
    res.status(500).json({ success: false, message: 'Kirimni bekor qilishda xatolik' });
  } finally {
    client.release();
  }
});

module.exports = router;
