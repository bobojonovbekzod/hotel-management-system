const express = require('express');
const { PrismaClient } = require('@prisma/client');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

// GET /api/expenses
router.get('/', authenticate, async (req, res) => {
  try {
    const { branchId, categoryId, startDate, endDate, search, isCompanyExpense } = req.query;
    const where = {};
    if (req.user.companyId) {
      where.companyId = req.user.companyId;
    }

    if (req.user.role === 'admin') {
      where.branchId = req.user.branchId;
      where.isCompanyExpense = false;
      where.shiftId = { not: null }; // Adminlar faqat smena operatsion xarajatlarini ko'radi, bosh ofis/yirik xarajatlar ko'rinmaydi
    } else if (req.user.role === 'director') {
      where.branchId = req.user.branchId;
      if (isCompanyExpense !== undefined) {
        where.isCompanyExpense = isCompanyExpense === 'true';
      }
    } else {
      // Owner / superadmin
      if (isCompanyExpense !== undefined) {
        where.isCompanyExpense = isCompanyExpense === 'true';
      }
      if (branchId === 'company') {
        where.branchId = null;
        where.isCompanyExpense = true;
      } else if (branchId && branchId !== 'all') {
        where.branchId = parseInt(branchId);
      }
    }


    if (categoryId && categoryId !== 'all') {
      where.categoryId = parseInt(categoryId);
    }

    if (search && search.trim()) {
      const q = search.trim();
      where.OR = [
        { description: { contains: q, mode: 'insensitive' } },
        { admin: { name: { contains: q, mode: 'insensitive' } } }
      ];
    }

    const allExpenses = await prisma.expense.findMany({
      where,
      include: {
        admin: { select: { id: true, name: true, username: true } },
        branch: { select: { id: true, name: true } },
        category: true,
        shift: { select: { id: true, shiftType: true, startTime: true, endTime: true, status: true } }
      },
      orderBy: { createdAt: 'desc' },
    });

    // Process effective shift date for each expense
    const processedExpenses = allExpenses.map(e => {
      let effectiveDateObj = new Date(e.expenseDate || e.createdAt);

      if (e.shift?.startTime && e.shift?.shiftType === 'night') {
        const shiftStart = new Date(e.shift.startTime);
        const diffHours = (effectiveDateObj.getTime() - shiftStart.getTime()) / (1000 * 60 * 60);
        if (diffHours >= 0 && diffHours <= 24) {
          effectiveDateObj = shiftStart;
        }
      }

      const shiftDateStr = effectiveDateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Tashkent' }); // YYYY-MM-DD
      const formattedShiftDate = effectiveDateObj.toLocaleDateString('ru-RU', { timeZone: 'Asia/Tashkent' }); // DD.MM.YYYY

      return {
        ...e,
        effectiveDate: effectiveDateObj,
        shiftDateStr,
        formattedShiftDate,
        shiftType: e.shift?.shiftType || null
      };
    });

    // Filter by date interval based on Shift Date
    let expenses = processedExpenses;
    if (startDate && endDate) {
      expenses = processedExpenses.filter(e => e.shiftDateStr >= startDate && e.shiftDateStr <= endDate);
    } else if (startDate) {
      expenses = processedExpenses.filter(e => e.shiftDateStr >= startDate);
    } else if (endDate) {
      expenses = processedExpenses.filter(e => e.shiftDateStr <= endDate);
    }

    expenses.sort((a, b) => new Date(b.effectiveDate).getTime() - new Date(a.effectiveDate).getTime());

    const total = expenses.reduce((sum, e) => sum + e.amount, 0);

    const categoryBreakdown = {};
    expenses.forEach(e => {
      const catName = e.category?.name || 'Boshqa';
      categoryBreakdown[catName] = (categoryBreakdown[catName] || 0) + e.amount;
    });

    res.json({
      success: true,
      data: expenses,
      total,
      count: expenses.length,
      categoryBreakdown
    });
  } catch (error) {
    console.error('Error in GET /api/expenses:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/expenses - Xarajat qo'shish
router.post('/', authenticate, authorize('admin', 'director', 'owner'), async (req, res) => {
  try {
    const { categoryId, amount, description, expenseDate, shiftId, branchId, isCompanyExpense, paymentSource } = req.body;

    if (req.user.role === 'admin' && !shiftId) {
      return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
    }

    const isOwnerOrSuper = ['owner', 'superadmin'].includes(req.user.role);
    const isComp = isOwnerOrSuper && Boolean(isCompanyExpense || branchId === 'company');

    let targetBranchId = null;
    if (branchId && branchId !== 'company' && branchId !== 'null') {
      targetBranchId = parseInt(branchId);
    } else if (!isComp) {
      targetBranchId = req.user.branchId || null;
    }

    let finalExpenseDate = new Date();
    if (expenseDate) {
      if (typeof expenseDate === 'string' && expenseDate.length === 10 && expenseDate.includes('-')) {
        const [y, m, d] = expenseDate.split('-').map(Number);
        finalExpenseDate = new Date(Date.UTC(y, m - 1, d, 7, 0, 0));
      } else {
        finalExpenseDate = new Date(expenseDate);
      }
    }

    let resolvedShift = null;
    if (!isComp) {
      if (shiftId) {
        resolvedShift = await prisma.shift.findFirst({
          where: {
            id: parseInt(shiftId),
            status: 'active',
            ...(targetBranchId ? { branchId: targetBranchId } : {}),
            ...(req.user.role === 'admin' ? { adminId: req.user.id } : {})
          }
        });
      }
      if (!resolvedShift && req.user?.id) {
        resolvedShift = await prisma.shift.findFirst({
          where: {
            adminId: req.user.id,
            status: 'active',
            ...(targetBranchId ? { branchId: targetBranchId } : {})
          },
          orderBy: { startTime: 'desc' }
        });
      }
      if (req.user.role === 'admin' && !resolvedShift) {
        return res.status(403).json({ success: false, message: 'Avval smena boshlang!' });
      }
      if (resolvedShift && resolvedShift.startTime) {
        const shiftStart = new Date(resolvedShift.startTime);
        // Calculate business date of shift (if startTime < 08:00 AM, it belongs to previous calendar day)
        const businessDate = new Date(shiftStart);
        if (shiftStart.getHours() < 8) {
          businessDate.setDate(businessDate.getDate() - 1);
        }
        finalExpenseDate = new Date(Date.UTC(businessDate.getFullYear(), businessDate.getMonth(), businessDate.getDate(), 7, 0, 0));
      }
    }

    const expense = await prisma.expense.create({
      data: {
        companyId: req.user.companyId || 1,
        branchId: targetBranchId,
        adminId: req.user.id,
        shiftId: resolvedShift ? resolvedShift.id : null,
        categoryId: parseInt(categoryId),
        amount: parseFloat(amount),
        description,
        isCompanyExpense: Boolean(isComp),
        paymentSource: paymentSource || 'cash', // 'cash', 'bank', 'transfer'
        expenseDate: finalExpenseDate,
      },
      include: {
        admin: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        branch: { select: { id: true, name: true } },
      },
    });

    // Filial admini xarajat qilganda faqat shu filial direktorlariga notification yuborish
    if (req.user.role === 'admin' && targetBranchId && !isComp) {
      try {
        const directors = await prisma.user.findMany({
          where: {
            companyId: req.user.companyId || 1,
            branchId: targetBranchId,
            role: 'director',
            isActive: true,
          },
          select: { id: true },
        });

        if (directors.length > 0) {
          const adminName = expense.admin?.name || req.user.name || 'Admin';
          const categoryName = expense.category?.name || 'Xarajat';
          const numAmount = Number(expense.amount) || 0;
          const formattedAmount = Number.isInteger(numAmount)
            ? numAmount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
            : numAmount.toLocaleString('ru-RU').replace(/,/g, ' ');
          const descText = expense.description && expense.description.trim()
            ? expense.description.trim()
            : "Izoh ko'rsatilmagan";

          const title = `💸 Admin xarajati: ${categoryName}`;
          const message = `Admin: ${adminName}\nKategoriya: ${categoryName}\nSumma: ${formattedAmount} so'm\nIzoh: ${descText}`;

          const createdNotifs = await Promise.all(
            directors.map((dir) =>
              prisma.notification.create({
                data: {
                  userId: dir.id,
                  title,
                  message,
                },
              })
            )
          );

          if (req.io) {
            for (const notif of createdNotifs) {
              req.io.emit('new_notification', {
                ...notif,
                type: 'admin_expense',
                branchId: targetBranchId,
                expenseId: expense.id,
              });
            }
          }
        }
      } catch (notifErr) {
        console.error('Expense director notification error:', notifErr);
      }
    }

    res.status(201).json({ success: true, data: expense, message: 'Xarajat muvaffaqiyatli qo\'shildi.' });
  } catch (error) {
    console.error('Error in POST /api/expenses:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// GET /api/expenses/marketing-roi - Marketing ROI (Return on Marketing Investment)
router.get('/marketing-roi', authenticate, authorize('owner', 'superadmin', 'director'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { startDate, endDate } = req.query;

    const now = new Date();
    const defaultStart = new Date(Date.UTC(now.getFullYear(), now.getMonth(), 1, 0, 0, 0)).toISOString().split('T')[0];
    const defaultEnd = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59)).toISOString().split('T')[0];

    const sDate = startDate ? new Date(startDate + 'T00:00:00.000Z') : new Date(defaultStart + 'T00:00:00.000Z');
    const eDate = endDate ? new Date(endDate + 'T23:59:59.999Z') : new Date(defaultEnd + 'T23:59:59.999Z');

    // 1. Marketing Expenses
    const marketingExpenses = await prisma.expense.findMany({
      where: {
        companyId,
        isCompanyExpense: true,
        expenseDate: { gte: sDate, lte: eDate },
        OR: [
          { category: { name: { contains: 'marketing', mode: 'insensitive' } } },
          { category: { name: { contains: 'reklama', mode: 'insensitive' } } },
          { description: { contains: 'marketing', mode: 'insensitive' } },
          { description: { contains: 'reklama', mode: 'insensitive' } },
          { description: { contains: 'target', mode: 'insensitive' } },
          { description: { contains: 'instagram', mode: 'insensitive' } }
        ]
      },
      include: {
        category: { select: { id: true, name: true } },
        admin: { select: { id: true, name: true, username: true } }
      },
      orderBy: { expenseDate: 'desc' }
    });

    const totalMarketingCost = marketingExpenses.reduce((s, e) => s + (e.amount || 0), 0);

    // 2. Leads in date range
    const leads = await prisma.lead.findMany({
      where: {
        companyId,
        createdAt: { gte: sDate, lte: eDate }
      },
      include: {
        branch: { select: { id: true, name: true } }
      }
    });

    const totalLeadsCount = leads.length;
    const soldLeads = leads.filter(l => ['booked', 'sold', 'repeat_sale'].includes(l.stage));
    const soldLeadsCount = soldLeads.length;
    const totalLeadRevenue = soldLeads.reduce((s, l) => s + (l.revenue || 0), 0);

    // Group by source (Channel)
    const sourceMap = {};
    for (const l of leads) {
      const src = l.source || 'Boshqa';
      if (!sourceMap[src]) {
        sourceMap[src] = { source: src, totalLeads: 0, soldCount: 0, revenue: 0 };
      }
      sourceMap[src].totalLeads += 1;
      if (['booked', 'sold', 'repeat_sale'].includes(l.stage)) {
        sourceMap[src].soldCount += 1;
        sourceMap[src].revenue += (l.revenue || 0);
      }
    }

    const byChannel = Object.values(sourceMap).map(c => ({
      ...c,
      conversionRate: c.totalLeads > 0 ? Number(((c.soldCount / c.totalLeads) * 100).toFixed(1)) : 0,
      avgCheck: c.soldCount > 0 ? Math.round(c.revenue / c.soldCount) : 0
    })).sort((a, b) => b.revenue - a.revenue);

    // Group by Branch
    const branchMap = {};
    for (const l of soldLeads) {
      const bName = l.branch?.name || 'Filial belgilanmagan';
      if (!branchMap[bName]) {
        branchMap[bName] = { branchName: bName, soldCount: 0, revenue: 0 };
      }
      branchMap[bName].soldCount += 1;
      branchMap[bName].revenue += (l.revenue || 0);
    }
    const byBranch = Object.values(branchMap).sort((a, b) => b.revenue - a.revenue);

    // Group leads daily for chart
    const dailyMap = {};
    const curr = new Date(sDate);
    const end = new Date(eDate);
    const maxDays = 90;
    let dayCount = 0;
    while (curr <= end && dayCount < maxDays) {
      const dStr = curr.toISOString().split('T')[0];
      const day = String(curr.getUTCDate()).padStart(2, '0');
      const month = String(curr.getUTCMonth() + 1).padStart(2, '0');
      dailyMap[dStr] = {
        date: dStr,
        formattedDate: `${day}.${month}`,
        leadsCount: 0,
        soldCount: 0,
        revenue: 0
      };
      curr.setUTCDate(curr.getUTCDate() + 1);
      dayCount++;
    }

    for (const l of leads) {
      const dStr = new Date(l.createdAt).toISOString().split('T')[0];
      if (!dailyMap[dStr]) {
        const dObj = new Date(l.createdAt);
        const day = String(dObj.getUTCDate()).padStart(2, '0');
        const month = String(dObj.getUTCMonth() + 1).padStart(2, '0');
        dailyMap[dStr] = {
          date: dStr,
          formattedDate: `${day}.${month}`,
          leadsCount: 0,
          soldCount: 0,
          revenue: 0
        };
      }
      dailyMap[dStr].leadsCount += 1;
      if (['booked', 'sold', 'repeat_sale'].includes(l.stage)) {
        dailyMap[dStr].soldCount += 1;
        dailyMap[dStr].revenue += (l.revenue || 0);
      }
    }
    const dailyLeads = Object.values(dailyMap).sort((a, b) => a.date.localeCompare(b.date));

    // KPI Metrics
    const netProfit = totalLeadRevenue - totalMarketingCost;
    const roiMultiplier = totalMarketingCost > 0 ? Number((totalLeadRevenue / totalMarketingCost).toFixed(2)) : null;
    const romiPercent = totalMarketingCost > 0 ? Number((((totalLeadRevenue - totalMarketingCost) / totalMarketingCost) * 100).toFixed(1)) : null;
    const cac = soldLeadsCount > 0 ? Math.round(totalMarketingCost / soldLeadsCount) : 0;
    const costPerLead = totalLeadsCount > 0 ? Math.round(totalMarketingCost / totalLeadsCount) : 0;

    // Har bir oyda CRM ga tushgan lidlar soni (tanlangan yil bo'yicha, Toshkent +05:00)
    const targetYear = eDate.getUTCFullYear();
    const yearStartUtc = new Date(Date.UTC(targetYear, 0, 1, 0, 0, 0) - 5 * 60 * 60 * 1000);
    const yearEndUtc = new Date(Date.UTC(targetYear, 11, 31, 23, 59, 59, 999) - 5 * 60 * 60 * 1000);
    const yearLeads = await prisma.lead.findMany({
      where: {
        companyId,
        createdAt: { gte: yearStartUtc, lte: yearEndUtc }
      },
      select: { stage: true, revenue: true, createdAt: true }
    });

    const MONTHS_UZ = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'];
    const monthlyLeads = MONTHS_UZ.map((name, idx) => ({
      monthIndex: idx,
      monthName: name,
      totalLeads: 0,
      soldCount: 0,
      revenue: 0
    }));

    for (const l of yearLeads) {
      const uzDate = new Date(new Date(l.createdAt).getTime() + 5 * 60 * 60 * 1000);
      if (uzDate.getUTCFullYear() !== targetYear) continue;
      const mIdx = uzDate.getUTCMonth();
      if (mIdx >= 0 && mIdx < 12) {
        monthlyLeads[mIdx].totalLeads += 1;
        if (['booked', 'sold', 'repeat_sale'].includes(l.stage)) {
          monthlyLeads[mIdx].soldCount += 1;
          monthlyLeads[mIdx].revenue += (l.revenue || 0);
        }
      }
    }

    res.json({
      success: true,
      data: {
        period: {
          startDate: startDate || defaultStart,
          endDate: endDate || defaultEnd
        },
        year: targetYear,
        summary: {
          totalMarketingCost,
          totalLeadRevenue,
          netProfit,
          roiMultiplier,
          romiPercent,
          totalLeadsCount,
          soldLeadsCount,
          conversionRate: totalLeadsCount > 0 ? Number(((soldLeadsCount / totalLeadsCount) * 100).toFixed(1)) : 0,
          cac,
          costPerLead
        },
        byChannel,
        byBranch,
        dailyLeads,
        monthlyLeads,
        marketingExpenses: marketingExpenses.map(e => ({
          id: e.id,
          amount: e.amount,
          description: e.description,
          paymentSource: e.paymentSource || 'cash',
          expenseDate: e.expenseDate,
          categoryName: e.category?.name || 'Marketing va reklama',
          adminName: e.admin?.name || 'Rahbariyat'
        }))
      }
    });
  } catch (error) {
    console.error('Error in GET /api/expenses/marketing-roi:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});


// PUT /api/expenses/:id - Xarajatni tahrirlash
router.put('/:id', authenticate, authorize('owner', 'superadmin', 'admin', 'director'), async (req, res) => {
  try {
    const expenseId = parseInt(req.params.id);
    const { categoryId, amount, description, expenseDate, branchId, isCompanyExpense, paymentSource } = req.body;

    const existingExpense = await prisma.expense.findFirst({
      where: { id: expenseId, companyId: req.user.companyId || 1 }
    });

    if (!existingExpense) {
      return res.status(404).json({ success: false, message: 'Xarajat topilmadi.' });
    }

    const updateData = {};
    if (categoryId) updateData.categoryId = parseInt(categoryId);
    if (amount) updateData.amount = parseFloat(amount);
    if (description !== undefined) updateData.description = description;
    if (expenseDate) {
      if (typeof expenseDate === 'string' && expenseDate.length === 10 && expenseDate.includes('-')) {
        const [y, m, d] = expenseDate.split('-').map(Number);
        updateData.expenseDate = new Date(Date.UTC(y, m - 1, d, 7, 0, 0));
      } else {
        updateData.expenseDate = new Date(expenseDate);
      }
    }
    if (branchId !== undefined) {
      updateData.branchId = (branchId && branchId !== 'company' && branchId !== 'null') ? parseInt(branchId) : null;
    }
    if (isCompanyExpense !== undefined && ['owner', 'superadmin'].includes(req.user.role)) {
      updateData.isCompanyExpense = Boolean(isCompanyExpense);
    }
    if (paymentSource) updateData.paymentSource = paymentSource;

    const updatedExpense = await prisma.expense.update({
      where: { id: expenseId },
      data: updateData
    });

    res.json({ success: true, data: updatedExpense, message: 'Xarajat muvaffaqiyatli tahrirlandi.' });
  } catch (error) {
    console.error('Error in PUT /api/expenses/:id:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// DELETE /api/expenses/:id
router.delete('/:id', authenticate, authorize('owner', 'superadmin'), async (req, res) => {
  try {
    await prisma.expense.delete({ where: { id: parseInt(req.params.id), companyId: req.user.companyId || 1 } });
    res.json({ success: true, message: 'Xarajat o\'chirildi.' });
  } catch (error) {
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});


module.exports = router;
