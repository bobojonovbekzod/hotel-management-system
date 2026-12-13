const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { authenticate } = require('../middleware/auth');

router.use(authenticate);

// --- KATEGORIYALAR ---

router.get('/categories', async (req, res) => {
  try {
    const { companyId } = req.user;
    const categories = await prisma.inventoryCategory.findMany({
      where: { companyId },
      include: { _count: { select: { products: true } } }
    });
    res.json({ success: true, data: categories });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});

router.post('/categories', async (req, res) => {
  try {
    const { companyId } = req.user;
    const { name } = req.body;
    
    if (!name) return res.status(400).json({ success: false, message: 'Nom kiritish majburiy' });
    
    const category = await prisma.inventoryCategory.create({
      data: { companyId, name }
    });
    res.json({ success: true, data: category });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});


// --- MAHSULOTLAR (PRODUCTS) ---

router.get('/products', async (req, res) => {
  try {
    const { companyId } = req.user;
    const products = await prisma.inventoryProduct.findMany({
      where: { companyId },
      include: { category: true }
    });
    res.json({ success: true, data: products });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});

router.post('/products', async (req, res) => {
  try {
    const { companyId } = req.user;
    const { categoryId, name, measurementUnit, minStock, hasLifespan, lifespanDays } = req.body;
    
    if (!name || !categoryId) return res.status(400).json({ success: false, message: "Ma'lumotlar to'liq emas" });

    const parsedMinStock = minStock !== '' && minStock !== undefined && minStock !== null
      ? parseFloat(minStock)
      : null;

    const product = await prisma.inventoryProduct.create({
      data: {
        companyId,
        categoryId: parseInt(categoryId),
        name,
        measurementUnit: measurementUnit || 'dona',
        minStock: parsedMinStock !== null && !Number.isNaN(parsedMinStock) && parsedMinStock >= 0 ? parsedMinStock : null,
        hasLifespan: hasLifespan || false,
        lifespanDays: lifespanDays ? parseInt(lifespanDays) : null
      }
    });
    res.json({ success: true, data: product });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});

router.patch('/products/:id', async (req, res) => {
  try {
    const { companyId, role } = req.user;
    if (role !== 'owner' && role !== 'superadmin') {
      return res.status(403).json({ success: false, message: "Ruxsat yo'q" });
    }

    const productId = parseInt(req.params.id);
    const existing = await prisma.inventoryProduct.findFirst({
      where: { id: productId, companyId }
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Mahsulot topilmadi' });
    }

    const updateData = {};
    if (req.body.minStock !== undefined) {
      if (req.body.minStock === '' || req.body.minStock === null) {
        updateData.minStock = null;
      } else {
        const val = parseFloat(req.body.minStock);
        updateData.minStock = !Number.isNaN(val) && val >= 0 ? val : null;
      }
    }
    if (req.body.name !== undefined && String(req.body.name).trim()) {
      updateData.name = String(req.body.name).trim();
    }
    if (req.body.measurementUnit !== undefined) {
      updateData.measurementUnit = req.body.measurementUnit;
    }

    const updated = await prisma.inventoryProduct.update({
      where: { id: productId },
      data: updateData,
      include: { category: true }
    });
    res.json({ success: true, data: updated, message: 'Mahsulot yangilandi' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});


// --- BOSH OMBOR VA FILIAL QOLDIQLARI (BATCHES) ---

router.get('/stock', async (req, res) => {
  try {
    const { companyId, role, branchId: userBranchId } = req.user;
    const { branchId } = req.query; // Agar kelsa filialniki, kelmasa Bosh omborniki
    
    let targetBranchId = branchId ? parseInt(branchId) : null;

    // Director faqat o'z filialini ko'ra oladi (Bosh omborni ko'rmaydi, yoki faqat filial qoldig'ini ko'radi)
    if (role === 'director' || role === 'admin') {
      targetBranchId = userBranchId;
    }

    // Agar owner targetBranchId=null yuborsa Bosh Ombor chiqadi.
    const batches = await prisma.inventoryBatch.findMany({
      where: { 
        companyId, 
        branchId: targetBranchId,
        status: { in: ['active', 'expired'] },
        quantity: { gt: 0 }
      },
      include: {
        product: {
          include: { category: true }
        }
      },
      orderBy: { purchaseDate: 'desc' }
    });

    const today = new Date();
    
    const processedBatches = batches.map(b => {
      let isExpired = false;
      if (b.expirationDate && new Date(b.expirationDate) < today) {
        isExpired = true;
      }
      return { ...b, isExpired };
    });

    res.json({ success: true, data: processedBatches });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});


// --- BOSH OMBORGA KIRIM QILISH (KIRIM) ---

function parseOperationDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr).trim())) {
    return new Date();
  }
  const clean = String(dateStr).trim();
  const now = new Date();
  const tashkentNow = new Date(now.getTime() + 5 * 60 * 60 * 1000);
  const todayStr = tashkentNow.toISOString().slice(0, 10);
  if (clean === todayStr) {
    return now;
  }
  const parsed = new Date(`${clean}T07:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) ? now : parsed;
}

router.post('/stock/kirim', async (req, res) => {
  try {
    const { companyId, id: adminId, role } = req.user;
    if (role !== 'owner' && role !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Faqat owner kirim qila oladi' });
    }

    let itemsToProcess = [];
    if (Array.isArray(req.body.items) && req.body.items.length > 0) {
      itemsToProcess = req.body.items.map(i => ({
        productId: parseInt(i.productId),
        quantity: parseFloat(i.quantity),
        purchasePrice: i.purchasePrice ? parseFloat(i.purchasePrice) : null
      })).filter(i => i.productId && i.quantity > 0);
    } else if (req.body.productId && req.body.quantity) {
      itemsToProcess.push({
        productId: parseInt(req.body.productId),
        quantity: parseFloat(req.body.quantity),
        purchasePrice: req.body.purchasePrice ? parseFloat(req.body.purchasePrice) : null
      });
    }

    if (itemsToProcess.length === 0) {
      return res.status(400).json({ success: false, message: "Ma'lumotlar noto'g'ri yoki mahsulot tanlanmagan" });
    }

    const opDate = parseOperationDate(req.body.date);

    const result = await prisma.$transaction(async (tx) => {
      const createdBatches = [];

      for (const item of itemsToProcess) {
        const product = await tx.inventoryProduct.findUnique({ where: { id: item.productId } });
        if (!product) continue;

        let expirationDate = null;
        if (product.hasLifespan && product.lifespanDays) {
          expirationDate = new Date(opDate.getTime());
          expirationDate.setDate(expirationDate.getDate() + product.lifespanDays);
        }

        const newBatch = await tx.inventoryBatch.create({
          data: {
            companyId,
            branchId: null, // Bosh ombor
            productId: product.id,
            quantity: item.quantity,
            purchasePrice: item.purchasePrice,
            purchaseDate: opDate,
            expirationDate
          }
        });

        await tx.inventoryTransaction.create({
          data: {
            companyId,
            branchId: null,
            productId: product.id,
            type: 'IN',
            quantity: item.quantity,
            adminId,
            notes: req.body.notes || 'Bosh omborga kirim qilingan',
            createdAt: opDate
          }
        });

        createdBatches.push(newBatch);
      }

      return createdBatches;
    });

    res.json({ success: true, data: result, message: `${itemsToProcess.length} ta mahsulot Bosh omborga kirim qilindi` });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});


// --- BOSH OMBORDAN FILIALGA TO'G'RIDAN-TO'G'RI O'TKAZISH (TRANSFER) ---

router.post('/stock/transfer', async (req, res) => {
  try {
    const { companyId, id: adminId, role } = req.user;
    if (role !== 'owner' && role !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Faqat owner filialga o\'tkaza oladi' });
    }

    const { branchId, notes } = req.body;
    let itemsToProcess = [];

    if (Array.isArray(req.body.items) && req.body.items.length > 0) {
      itemsToProcess = req.body.items.map(item => ({
        productId: parseInt(item.productId),
        quantity: parseFloat(item.quantity)
      })).filter(i => i.productId && i.quantity > 0);
    } else if (req.body.productId && req.body.quantity) {
      itemsToProcess.push({
        productId: parseInt(req.body.productId),
        quantity: parseFloat(req.body.quantity)
      });
    }

    if (!branchId || itemsToProcess.length === 0) {
      return res.status(400).json({ success: false, message: "Filial tanlanmagan yoki mahsulotlar kiritilmagan" });
    }

    // Har bir mahsulot uchun bosh omborda yetarli qoldiq borligini oldindan tekshirish
    for (const item of itemsToProcess) {
      const mainBatches = await prisma.inventoryBatch.findMany({
        where: {
          companyId,
          branchId: null,
          productId: item.productId,
          quantity: { gt: 0 },
          status: { in: ['active'] }
        }
      });
      const totalAvailable = mainBatches.reduce((sum, b) => sum + b.quantity, 0);
      if (totalAvailable < item.quantity) {
        const prod = await prisma.inventoryProduct.findUnique({ where: { id: item.productId } });
        return res.status(400).json({ 
          success: false, 
          message: `"${prod?.name || 'Mahsulot'}" uchun Bosh omborda yetarli qoldiq yo'q. Mavjud: ${totalAvailable}, So'ralgan: ${item.quantity}` 
        });
      }
    }

    const opDate = parseOperationDate(req.body.date);

    const result = await prisma.$transaction(async (tx) => {
      const createdBatches = [];

      for (const item of itemsToProcess) {
        const mainBatches = await tx.inventoryBatch.findMany({
          where: {
            companyId,
            branchId: null,
            productId: item.productId,
            quantity: { gt: 0 },
            status: { in: ['active'] }
          },
          orderBy: { purchaseDate: 'asc' }
        });

        let quantityToDeduct = item.quantity;
        let lastExpDate = null;

        for (const batch of mainBatches) {
          if (quantityToDeduct <= 0) break;
          const deductAmount = Math.min(batch.quantity, quantityToDeduct);
          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { quantity: batch.quantity - deductAmount }
          });
          quantityToDeduct -= deductAmount;
          lastExpDate = batch.expirationDate;
        }

        const newBatch = await tx.inventoryBatch.create({
          data: {
            companyId,
            branchId: parseInt(branchId),
            productId: item.productId,
            quantity: item.quantity,
            purchaseDate: opDate,
            expirationDate: lastExpDate
          }
        });

        await tx.inventoryTransaction.create({
          data: {
            companyId,
            branchId: parseInt(branchId),
            productId: item.productId,
            type: 'TRANSFER',
            quantity: item.quantity,
            adminId,
            notes: notes || "Filialga berildi",
            createdAt: opDate
          }
        });

        createdBatches.push(newBatch);
      }

      return createdBatches;
    });

    res.json({ success: true, data: result, message: `${itemsToProcess.length} ta mahsulot filialga muvaffaqiyatli o'tkazildi` });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});


// --- TARIX (TRANSACTIONS) ---

router.get('/transactions', async (req, res) => {
  try {
    const { companyId, role, branchId: userBranchId } = req.user;
    const { branchId, type, startDate, endDate, search, limit } = req.query;

    let whereClause = { companyId };
    
    if (role === 'owner' || role === 'superadmin') {
      if (branchId === 'MAIN') {
        whereClause.branchId = null;
      } else if (branchId) {
        whereClause.branchId = parseInt(branchId);
      }
    } else {
      // Director va boshqalar faqat o'z filialining tarixini ko'radi
      whereClause.branchId = userBranchId;
    }

    if (type && type !== 'ALL') {
      whereClause.type = type;
    }

    if (startDate || endDate) {
      whereClause.createdAt = {};
      if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(String(startDate))) {
        whereClause.createdAt.gte = new Date(`${startDate}T00:00:00+05:00`);
      }
      if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(String(endDate))) {
        whereClause.createdAt.lte = new Date(`${endDate}T23:59:59.999+05:00`);
      }
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      whereClause.OR = [
        { notes: { contains: q, mode: 'insensitive' } },
        { product: { name: { contains: q, mode: 'insensitive' } } }
      ];
    }

    const parsedLimit = Math.min(Math.max(parseInt(limit) || 500, 1), 2000);

    const txs = await prisma.inventoryTransaction.findMany({
      where: whereClause,
      include: {
        product: true,
        branch: { select: { name: true } },
        admin: { select: { name: true, role: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: parsedLimit
    });

    res.json({ success: true, data: txs });
  } catch (error) {
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});

// --- XATO KIRITILGAN AMALIYOTNI BEKOR QILISH (UNDO) ---

router.delete('/transactions/:id', async (req, res) => {
  try {
    const { companyId, role } = req.user;
    if (role !== 'owner' && role !== 'superadmin') {
      return res.status(403).json({ success: false, message: 'Faqat owner amaliyotni bekor qila oladi' });
    }

    const txId = parseInt(req.params.id);
    const invTx = await prisma.inventoryTransaction.findFirst({
      where: { id: txId, companyId },
      include: { product: true }
    });

    if (!invTx) {
      return res.status(404).json({ success: false, message: 'Amaliyot topilmadi' });
    }

    await prisma.$transaction(async (tx) => {
      if (invTx.type === 'IN') {
        const batches = await tx.inventoryBatch.findMany({
          where: {
            companyId,
            branchId: null,
            productId: invTx.productId,
            quantity: { gt: 0 },
            status: { in: ['active', 'expired'] }
          }
        });

        const totalAvailable = batches.reduce((sum, b) => sum + b.quantity, 0);
        if (totalAvailable + 1e-6 < invTx.quantity) {
          const err = new Error("Bu kirimni bekor qilib bo'lmaydi: Bosh omborda yetarli qoldiq qolmagan (bir qismi filialga berilgan bo'lishi mumkin). Avval tegishli chiqimni bekor qiling.");
          err.statusCode = 400;
          throw err;
        }

        const txTime = new Date(invTx.createdAt).getTime();
        batches.sort((a, b) => Math.abs(new Date(a.purchaseDate).getTime() - txTime) - Math.abs(new Date(b.purchaseDate).getTime() - txTime));

        let remaining = invTx.quantity;
        for (const batch of batches) {
          if (remaining <= 0) break;
          const deduct = Math.min(batch.quantity, remaining);
          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { quantity: Math.max(0, batch.quantity - deduct) }
          });
          remaining -= deduct;
        }
      } else if (invTx.type === 'TRANSFER') {
        const branchBatches = await tx.inventoryBatch.findMany({
          where: {
            companyId,
            branchId: invTx.branchId,
            productId: invTx.productId,
            quantity: { gt: 0 },
            status: { in: ['active', 'expired'] }
          }
        });

        const branchAvailable = branchBatches.reduce((sum, b) => sum + b.quantity, 0);
        if (branchAvailable + 1e-6 < invTx.quantity) {
          const err = new Error("Filial omborida yetarli qoldiq qolmagan, bu chiqimni bekor qilib bo'lmaydi");
          err.statusCode = 400;
          throw err;
        }

        const txTime = new Date(invTx.createdAt).getTime();
        branchBatches.sort((a, b) => Math.abs(new Date(a.purchaseDate).getTime() - txTime) - Math.abs(new Date(b.purchaseDate).getTime() - txTime));

        let remaining = invTx.quantity;
        let lastExpDate = null;
        let lastPrice = null;
        for (const batch of branchBatches) {
          if (remaining <= 0) break;
          const deduct = Math.min(batch.quantity, remaining);
          await tx.inventoryBatch.update({
            where: { id: batch.id },
            data: { quantity: Math.max(0, batch.quantity - deduct) }
          });
          remaining -= deduct;
          if (!lastExpDate && batch.expirationDate) lastExpDate = batch.expirationDate;
          if (!lastPrice && batch.purchasePrice) lastPrice = batch.purchasePrice;
        }

        await tx.inventoryBatch.create({
          data: {
            companyId,
            branchId: null,
            productId: invTx.productId,
            quantity: invTx.quantity,
            purchasePrice: lastPrice,
            purchaseDate: invTx.createdAt,
            expirationDate: lastExpDate,
            status: 'active'
          }
        });
      } else if (invTx.type === 'OUT') {
        await tx.inventoryBatch.create({
          data: {
            companyId,
            branchId: invTx.branchId,
            productId: invTx.productId,
            quantity: invTx.quantity,
            purchaseDate: invTx.createdAt,
            status: 'active'
          }
        });
      }

      await tx.inventoryTransaction.delete({ where: { id: invTx.id } });
    });

    res.json({ success: true, message: "Amaliyot bekor qilindi va ombor qoldig'i qaytarildi" });
  } catch (error) {
    if (error.statusCode === 400) {
      return res.status(400).json({ success: false, message: error.message });
    }
    console.error(error);
    res.status(500).json({ success: false, message: 'Server xatosi' });
  }
});

module.exports = router;
