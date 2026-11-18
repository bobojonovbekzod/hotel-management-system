const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { query } = require('../db');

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
    cb(null, 'prod_' + Date.now() + '_' + Math.round(Math.random() * 1e4) + ext);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// GET /api/products/categories
router.get('/categories', async (req, res) => {
  try {
    const result = await query(`
      SELECT c.*, 
        (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.is_active = TRUE) as product_count
      FROM categories c
      ORDER BY c.sort_order ASC, c.id ASC
    `);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('Error fetching categories:', err);
    res.status(500).json({ success: false, message: 'Kategoriyalarni olishda xatolik' });
  }
});

// GET /api/products
router.get('/', async (req, res) => {
  try {
    const { category_id, search } = req.query;
    let sql = `
      SELECT p.*, c.name as category_name, c.icon as category_icon, COALESCE(c.allow_price_change, false) AS allow_price_change
      FROM products p
      LEFT JOIN categories c ON p.category_id = c.id
      WHERE p.is_active = TRUE
    `;
    const params = [];

    if (category_id && category_id !== 'all') {
      params.push(category_id);
      sql += ` AND p.category_id = $${params.length}`;
    }

    if (search && search.trim()) {
      params.push(`%${search.trim().toLowerCase()}%`);
      sql += ` AND LOWER(p.name) LIKE $${params.length}`;
    }

    sql += ' ORDER BY c.sort_order ASC, p.name ASC';

    const result = await query(sql, params);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    console.error('Error fetching products:', err);
    res.status(500).json({ success: false, message: 'Mahsulotlarni olishda xatolik' });
  }
});

// POST /api/products (Create Product)
router.post('/', upload.single('image'), async (req, res) => {
  try {
    const { name, category_id, description, cost_price, selling_price, stock_quantity, unit } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Mahsulot nomi kiritilishi shart' });
    }

    let imageUrl = null;
    if (req.file) {
      imageUrl = '/kitchen/uploads/' + req.file.filename;
    }

    const result = await query(`
      INSERT INTO products (
        name, category_id, description, image_url, cost_price, selling_price, stock_quantity, unit
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      RETURNING *
    `, [
      name.trim(),
      category_id ? parseInt(category_id) : null,
      description || null,
      imageUrl,
      parseFloat(cost_price) || 0,
      parseFloat(selling_price) || 0,
      parseFloat(stock_quantity) || 0,
      unit || 'dona'
    ]);

    res.status(201).json({ success: true, data: result.rows[0], message: 'Mahsulot muvaffaqiyatli qo‘shildi' });
  } catch (err) {
    console.error('Error creating product:', err);
    res.status(500).json({ success: false, message: 'Mahsulot qo‘shishda xatolik' });
  }
});

// PUT /api/products/:id (Update Product)
router.put('/:id', upload.single('image'), async (req, res) => {
  try {
    const { id } = req.params;
    const { name, category_id, description, cost_price, selling_price, stock_quantity, unit, is_active, purchase_price } = req.body;

    let updateImageClause = '';
    const params = [
      name ? name.trim() : null,
      category_id ? parseInt(category_id) : null,
      description || null,
      cost_price !== undefined ? parseFloat(cost_price) : null,
      selling_price !== undefined ? parseFloat(selling_price) : null,
      stock_quantity !== undefined ? parseFloat(stock_quantity) : null,
      unit || 'dona',
      is_active !== undefined ? (is_active === 'true' || is_active === true) : true,
      id,
      purchase_price !== undefined && purchase_price !== '' ? parseFloat(purchase_price) : null
    ];

    if (req.file) {
      const imageUrl = '/kitchen/uploads/' + req.file.filename;
      params.push(imageUrl);
      updateImageClause = `, image_url = $${params.length}`;
    }

    const sql = `
      UPDATE products
      SET 
        name = COALESCE($1, name),
        category_id = COALESCE($2, category_id),
        description = COALESCE($3, description),
        cost_price = COALESCE($4, cost_price),
        selling_price = COALESCE($5, selling_price),
        stock_quantity = COALESCE($6, stock_quantity),
        unit = COALESCE($7, unit),
        is_active = COALESCE($8, is_active),
        purchase_price = COALESCE($10, purchase_price),
        updated_at = NOW()
        ${updateImageClause}
      WHERE id = $9
      RETURNING *
    `;

    const result = await query(sql, params);
    if (result.rowCount === 0) {
      return res.status(404).json({ success: false, message: 'Mahsulot topilmadi' });
    }

    res.json({ success: true, data: result.rows[0], message: 'Mahsulot yangilandi' });
  } catch (err) {
    console.error('Error updating product:', err);
    res.status(500).json({ success: false, message: 'Mahsulotni yangilashda xatolik' });
  }
});

// DELETE /api/products/:id (Soft delete)
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await query('UPDATE products SET is_active = FALSE, updated_at = NOW() WHERE id = $1', [id]);
    res.json({ success: true, message: 'Mahsulot o‘chirildi' });
  } catch (err) {
    console.error('Error deleting product:', err);
    res.status(500).json({ success: false, message: 'Mahsulotni o‘chirishda xatolik' });
  }
});

module.exports = router;
