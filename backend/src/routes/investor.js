const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
const { authenticate, authorize } = require('../middleware/auth');

// Biznes kun bo'yicha yil va oy indeksini aniqlash (08:00 dan oldingi operatsiya kechagi kunga kiradi)
function getBusinessYearMonth(dateInput) {
  const d = new Date(dateInput);
  if (d.getHours() < 8) {
    d.setDate(d.getDate() - 1);
  }
  return {
    year: d.getFullYear(),
    monthIndex: d.getMonth()
  };
}

function getEffectiveExpenseDate(expense) {
  let d = new Date(expense.expenseDate || expense.createdAt);
  if (expense.shift?.startTime && expense.shift?.shiftType === 'night') {
    const shiftStart = new Date(expense.shift.startTime);
    const diffHours = (d.getTime() - shiftStart.getTime()) / (1000 * 60 * 60);
    if (diffHours >= 0 && diffHours <= 24) {
      d = shiftStart;
    }
  }
  return d;
}

// Investor CashFlow jadvalidagi standart xarajat qatorlari
// (Qolgan barcha admin/filial xarajatlari o'z kategoriya nomi bilan alohida qator bo'lib chiqadi)
const INVESTOR_CASHFLOW_EXPENSE_ROWS = [
  { key: 'electricity', name: 'Электроэнергия' },
  { key: 'gas', name: 'Теплоснабжение (ГАЗ)' },
  { key: 'water', name: 'Водоснабжение' },
  { key: 'rent_bank', name: 'Аренда (ПЕРЕЧИСЛЕНИЕ)' },
  { key: 'rent_cash', name: 'Аренда (НАКД)' },
  { key: 'bank_commission', name: 'Комиссия банка' },
  { key: 'fire_safety_to', name: 'ТО противопожарных систем (ООО "YONG\'INNI XAVF-HATARDAN OLDINI OLISH")' },
  { key: 'inps', name: 'ИНПС' },
  { key: 'inps_penya', name: 'ИНПС пеня' },
  { key: 'sorj', name: 'СОРЖ' },
  { key: 'vat_turnover_tax', name: 'НДС / АЙЛАНМА СОЛИК' },
  { key: 'social_tax', name: 'Социальный налог' },
  { key: 'ndfl', name: 'НДФЛ' },
  { key: 'accounting', name: 'Бухгалтерия' },
  { key: 'salary', name: 'Зарплата' },
  { key: 'emehmon', name: 'Абонентская плата (ООО "E-MEHMON")' },
  { key: 'internet', name: 'Абонентская плата Интернет (UZBEKTELECOM)' },
  { key: 'security', name: 'Услуги охраны' },
  { key: 'waste', name: 'Вывоз отходов' },
  { key: 'kassa_apparat', name: 'Касса Апаратга ойлик абонент тулов' },
  { key: 'fiscal_data', name: 'Оплата за обработку и хранение фискальных данных' },
  { key: 'fire_training', name: 'Обучение мерам пожарной безопасности' },
  { key: 'tur_sbor', name: 'Тур. Сбор' },
  { key: 'self_employed', name: 'Услуги самозанятого' }
];

function classifyInvestorExpense(rawCategoryName, paymentSource, categoryId) {
  const cleanName = (rawCategoryName || 'Boshqa xarajatlar').trim();
  const lower = cleanName.toLowerCase();

  if (lower.includes('inkassatsiya')) return { skip: true, reason: 'inkassatsiya' };
  if (lower.includes('dividend') || lower.includes('дивиденд')) return { skip: true, reason: 'dividend' };

  if (lower.includes('komissiya') || lower.includes('комиссия')) return { key: 'bank_commission' };

  if (lower.includes('ijara') || lower.includes('arenda') || lower.includes('аренда')) {
    if (lower.includes('soliq') || lower.includes('solig') || lower.includes('налог')) {
      return { key: 'ndfl' };
    }
    const isBank =
      paymentSource === 'bank' ||
      lower.includes('perechislen') ||
      lower.includes('перечислен') ||
      lower.includes('bank');
    return { key: isBank ? 'rent_bank' : 'rent_cash' };
  }

  if (lower.includes('inps') || lower.includes('инпс')) {
    if (lower.includes('penya') || lower.includes('пеня')) return { key: 'inps_penya' };
    return { key: 'inps' };
  }
  if (lower.includes('sorj') || lower.includes('сорж')) return { key: 'sorj' };

  if (lower.includes('ijtimoiy') || lower.includes('социальн')) return { key: 'social_tax' };
  if (lower.includes('ndfl') || lower.includes('ндфл') || lower.includes('daromad solig')) return { key: 'ndfl' };
  if (
    lower.includes('nds') ||
    lower.includes('ндс') ||
    lower.includes('qqs') ||
    lower.includes('aylanma') ||
    lower.includes('айланма') ||
    lower.includes('foyda solig') ||
    lower.includes('soliq') ||
    lower.includes('налог')
  ) {
    return { key: 'vat_turnover_tax' };
  }

  if (lower.includes('buxgalter') || lower.includes('бухгалтер')) return { key: 'accounting' };
  if (lower.includes('maosh') || lower.includes('oylik') || lower.includes('зарплата') || lower.includes('avans')) {
    return { key: 'salary' };
  }

  if (lower.includes('elektr') || lower.includes('электро')) return { key: 'electricity' };
  if (lower.includes('gaz') || lower.includes('газ') || lower.includes('issiqlik') || lower.includes('тепло')) {
    return { key: 'gas' };
  }
  if (lower.includes('suv') || lower.includes('водо')) return { key: 'water' };

  if (lower.includes('e-mehmon') || lower.includes('emehmon')) return { key: 'emehmon' };
  if (lower.includes('internet') || lower.includes('интернет') || lower.includes('telekom') || lower.includes('telecom')) {
    return { key: 'internet' };
  }
  if (lower.includes('oxrana') || lower.includes('охрана') || lower.includes("qo'riqlash") || lower.includes('qoriqlash')) {
    return { key: 'security' };
  }
  if (lower.includes('musor') || lower.includes('мусор') || lower.includes('chiqindi') || lower.includes('отход')) {
    return { key: 'waste' };
  }
  if (lower.includes('fiskal') || lower.includes('фискал')) return { key: 'fiscal_data' };
  if (lower.includes('kassa') || lower.includes('касса')) return { key: 'kassa_apparat' };

  if (lower.includes("yong'in") || lower.includes('yongin') || lower.includes('пожар')) {
    if (lower.includes('обучен') || lower.includes("o'qit") || lower.includes('oqit')) {
      return { key: 'fire_training' };
    }
    return { key: 'fire_safety_to' };
  }

  if (lower.includes('tur. sbor') || lower.includes('тур. сбор') || lower.includes('turizm') || lower.includes('turistik')) {
    return { key: 'tur_sbor' };
  }
  if (lower.includes('самозанят') || lower.includes("o'zini o'zi") || lower.includes('kunlik ishchi')) {
    return { key: 'self_employed' };
  }

  // Qolgan barcha admin va filial xarajatlari o'z kategoriya nomi bilan alohida qator sifatida chiqadi
  return {
    key: `cat_${categoryId || lower.replace(/\s+/g, '_')}`,
    name: cleanName,
    isDynamicCategory: true
  };
}

function roundSalary(amount) {
  if (!amount || Number.isNaN(amount)) return 0;
  return Math.round(amount / 100) * 100;
}

async function computeMonthlyPayrollForInvestor({ companyId, branchIds, year, monthNum }) {
  const nowUz = new Date(Date.now() + 5 * 60 * 60 * 1000);
  const curYear = nowUz.getUTCFullYear();
  const curMonth = nowUz.getUTCMonth() + 1;
  if (year > curYear || (year === curYear && monthNum > curMonth)) {
    return { totalEarned: 0, items: [] };
  }

  const startDate = new Date(year, monthNum - 1, 1);
  const endDate = new Date(year, monthNum, 0, 23, 59, 59, 999);
  const targetMonthStr = `${year}-${String(monthNum).padStart(2, '0')}`;
  const branchFilter = Array.isArray(branchIds) && branchIds.length > 0
    ? { branchId: branchIds.length === 1 ? branchIds[0] : { in: branchIds } }
    : {};

  const allUsers = await prisma.user.findMany({
    where: {
      companyId,
      role: { notIn: ['owner', 'investor'] }
    },
    include: { branch: { select: { id: true, name: true, adminKpiTiers: true } } }
  });

  if (allUsers.length === 0) return { totalEarned: 0, items: [] };
  const userIds = allUsers.map(u => u.id);

  const [salaryHistories, shiftsStats, branchIncomeStats, attendanceRecords, cleaningStats, transactionStats] = await Promise.all([
    prisma.userSalaryHistory.findMany({
      where: { userId: { in: userIds }, month: targetMonthStr }
    }),
    prisma.shift.groupBy({
      by: ['adminId', 'shiftType'],
      where: {
        adminId: { in: userIds },
        ...branchFilter,
        status: 'closed',
        createdAt: { gte: startDate, lte: endDate }
      },
      _count: { id: true },
      _sum: { totalIncome: true }
    }),
    prisma.shift.groupBy({
      by: ['branchId'],
      where: {
        ...branchFilter,
        status: 'closed',
        createdAt: { gte: startDate, lte: endDate }
      },
      _sum: { totalIncome: true }
    }),
    prisma.attendance.findMany({
      where: {
        userId: { in: userIds },
        ...branchFilter,
        workDate: { gte: startDate, lte: endDate }
      },
      select: { userId: true, workDate: true }
    }),
    prisma.cleaningTask.groupBy({
      by: ['cleanerId'],
      where: {
        cleanerId: { in: userIds },
        ...branchFilter,
        createdAt: { gte: startDate, lte: endDate },
        status: 'completed'
      },
      _count: { id: true }
    }),
    prisma.payrollTransaction.groupBy({
      by: ['userId', 'type'],
      where: {
        userId: { in: userIds },
        ...branchFilter,
        date: { gte: startDate, lte: endDate }
      },
      _sum: { amount: true }
    })
  ]);

  const monthSalaryMap = {};
  for (const sh of salaryHistories) {
    monthSalaryMap[sh.userId] = { salary: sh.salary, salaryType: sh.salaryType };
  }

  const branchIncomeMap = {};
  for (const b of branchIncomeStats) {
    branchIncomeMap[b.branchId] = b._sum.totalIncome || 0;
  }

  const shiftMap = {};
  for (const s of shiftsStats) {
    if (!shiftMap[s.adminId]) shiftMap[s.adminId] = { morning: 0, night: 0, daily: 0, totalIncome: 0 };
    if (s.shiftType === 'morning') shiftMap[s.adminId].morning += s._count.id;
    if (s.shiftType === 'night') shiftMap[s.adminId].night += s._count.id;
    if (s.shiftType === 'daily') shiftMap[s.adminId].daily += s._count.id;
    shiftMap[s.adminId].totalIncome += (s._sum.totalIncome || 0);
  }

  const userAttendanceDays = {};
  for (const a of attendanceRecords) {
    if (!userAttendanceDays[a.userId]) userAttendanceDays[a.userId] = new Set();
    userAttendanceDays[a.userId].add(new Date(a.workDate).toISOString().slice(0, 10));
  }
  const attMap = {};
  for (const uid of Object.keys(userAttendanceDays)) {
    attMap[uid] = userAttendanceDays[uid].size;
  }

  const cleaningMap = {};
  for (const c of cleaningStats) {
    cleaningMap[c.cleanerId] = c._count.id;
  }

  const txMap = {};
  for (const t of transactionStats) {
    if (!txMap[t.userId]) txMap[t.userId] = { advance: 0, penalty: 0, bonus: 0, salary_payment: 0 };
    if (t.type === 'advance') txMap[t.userId].advance += (t._sum.amount || 0);
    if (t.type === 'penalty') txMap[t.userId].penalty += (t._sum.amount || 0);
    if (t.type === 'bonus') txMap[t.userId].bonus += (t._sum.amount || 0);
    if (t.type === 'salary_payment') txMap[t.userId].salary_payment += (t._sum.amount || 0);
  }

  let totalEarnedSum = 0;
  const items = [];

  for (const user of allUsers) {
    const dayShifts = shiftMap[user.id]?.morning || 0;
    const nightShifts = shiftMap[user.id]?.night || 0;
    const dailyShifts = shiftMap[user.id]?.daily || 0;
    const totalShiftIncome = shiftMap[user.id]?.totalIncome || 0;
    const attendances = attMap[user.id] || 0;

    const effectiveSalary = monthSalaryMap[user.id]?.salary !== undefined ? monthSalaryMap[user.id].salary : (user.salary || 0);
    const effectiveSalaryType = monthSalaryMap[user.id]?.salaryType || user.salaryType;

    let shiftEarnings = 0;
    if (effectiveSalaryType === 'per_shift') {
      if (['admin', 'owner', 'supervisor', 'director'].includes(user.role)) {
        shiftEarnings = (dayShifts + nightShifts + dailyShifts) * effectiveSalary;
      } else {
        shiftEarnings = attendances * effectiveSalary;
      }
    } else if (effectiveSalaryType === 'per_room') {
      shiftEarnings = (cleaningMap[user.id] || 0) * effectiveSalary;
    }
    shiftEarnings = roundSalary(shiftEarnings);

    let effectiveKpiPercentage = user.kpiPercentage || 0;
    let appliedFixedSalary = null;

    if (user.role === 'admin' && user.branch && user.branch.adminKpiTiers) {
      let tiers = [];
      try {
        tiers = typeof user.branch.adminKpiTiers === 'string' ? JSON.parse(user.branch.adminKpiTiers) : user.branch.adminKpiTiers;
      } catch (e) {}

      if (Array.isArray(tiers) && tiers.length > 0) {
        const branchTotal = branchIncomeMap[user.branchId] || 0;
        tiers.sort((a, b) => b.threshold - a.threshold);
        let tierMet = false;
        for (const tier of tiers) {
          if (branchTotal >= tier.threshold) {
            effectiveKpiPercentage = tier.percentage !== undefined && tier.percentage !== '' ? Number(tier.percentage) : 0;
            appliedFixedSalary = tier.fixedSalary !== undefined && tier.fixedSalary !== '' ? Number(tier.fixedSalary) : null;
            tierMet = true;
            break;
          }
        }
        if (!tierMet) effectiveKpiPercentage = 0;
      }
    }

    const kpiEarnings = effectiveKpiPercentage > 0 ? roundSalary(totalShiftIncome * (effectiveKpiPercentage / 100)) : 0;
    const baseSalary = roundSalary(appliedFixedSalary !== null ? appliedFixedSalary : (effectiveSalaryType === 'static' ? effectiveSalary : shiftEarnings));

    const userTx = txMap[user.id] || { advance: 0, penalty: 0, bonus: 0, salary_payment: 0 };
    let totalPayable = roundSalary(baseSalary + kpiEarnings + userTx.bonus - userTx.advance - userTx.penalty - userTx.salary_payment);
    let totalEarned = roundSalary(baseSalary + kpiEarnings + userTx.bonus - userTx.penalty);

    if (user.role === 'director' && totalPayable < 0) {
      totalEarned = roundSalary(totalEarned - totalPayable);
      totalPayable = 0;
    }

    const hasWorkInBranch = dayShifts > 0 || nightShifts > 0 || attendances > 0 || (cleaningMap[user.id] || 0) > 0 || (userTx.advance + userTx.penalty + userTx.bonus + userTx.salary_payment) > 0;

    if (user.createdAt && new Date(user.createdAt) > endDate && !hasWorkInBranch) continue;
    if (!user.isActive && !hasWorkInBranch) continue;
    if (Array.isArray(branchIds) && branchIds.length > 0 && !branchIds.includes(user.branchId) && !hasWorkInBranch) continue;

    if (totalEarned > 0) {
      totalEarnedSum += totalEarned;
      items.push({
        id: `payroll-${targetMonthStr}-${user.id}`,
        date: endDate,
        amount: totalEarned,
        method: 'accrued',
        branchName: user.branch?.name || '-',
        categoryName: 'Hisoblangan oylik',
        title: `${user.name} (${user.role})`
      });
    }
  }

  return { totalEarned: totalEarnedSum, items };
}

function getInvestorAllowedBranchIds(user) {
  let allowedBranchIds = [];
  if (user.role === 'investor') {
    if (user.investorBranchIds) {
      try {
        allowedBranchIds = JSON.parse(user.investorBranchIds);
      } catch (e) {
        allowedBranchIds = [];
      }
    }
    if (allowedBranchIds.length === 0 && user.branchId) {
      allowedBranchIds = [user.branchId];
    }
  } else if (user.role === 'director' && user.branchId) {
    allowedBranchIds = [user.branchId];
  }
  return allowedBranchIds.map(Number).filter(Boolean);
}

async function resolveInvestorContext(req) {
  const companyId = req.user.companyId || 1;
  const { branchId, investorId } = req.query;

  // Investor roli: faqat o'ziga biriktirilgan filial(lar) va o'z ulushi
  if (req.user.role === 'investor') {
    const allowedBranchIds = getInvestorAllowedBranchIds(req.user);
    const allBranches = allowedBranchIds.length === 0 ? [] : await prisma.branch.findMany({
      where: { companyId, isActive: true, id: { in: allowedBranchIds } },
      orderBy: { id: 'asc' },
      select: { id: true, name: true }
    });
    let selectedBranchId = null;
    if (branchId && branchId !== 'all') {
      const parsed = parseInt(branchId, 10);
      if (allowedBranchIds.includes(parsed)) selectedBranchId = parsed;
    }
    if (!selectedBranchId && allBranches.length === 1) {
      selectedBranchId = allBranches[0].id;
    }
    return {
      companyId,
      investors: [],
      selectedInvestorId: req.user.id,
      investorName: req.user.name,
      sharePercentage: req.user.investorSharePercentage || 0,
      allowedBranchIds,
      branches: allBranches,
      selectedBranchId,
      branchWhere: selectedBranchId
        ? { branchId: selectedBranchId }
        : (allowedBranchIds.length > 0 ? { branchId: { in: allowedBranchIds } } : { branchId: -1 })
    };
  }

  // Owner / Director / Superadmin: kompaniyadagi barcha investorlarni tanlab ko'ra oladi
  const rawInvestors = await prisma.user.findMany({
    where: { companyId, role: 'investor', isActive: true },
    orderBy: { id: 'desc' },
    select: { id: true, name: true, username: true, branchId: true, investorBranchIds: true, investorSharePercentage: true }
  });

  const investors = rawInvestors
    .map(inv => {
      const ids = getInvestorAllowedBranchIds({ ...inv, role: 'investor' });
      const isDemo = (inv.username || '').toLowerCase().includes('demo') || (inv.name || '').toLowerCase().includes('demo');
      return {
        id: inv.id,
        name: inv.name,
        sharePercentage: inv.investorSharePercentage || 0,
        branchIds: ids,
        _priority: (isDemo ? 2 : 0) + (ids.length === 1 ? 0 : 1)
      };
    })
    .filter(inv => {
      if (req.user.role === 'director' && req.user.branchId) {
        return inv.branchIds.includes(req.user.branchId);
      }
      return true;
    })
    .sort((a, b) => a._priority - b._priority)
    .map(({ _priority, ...rest }) => rest);

  let selectedInvestor = null;
  if (investorId && investorId !== 'all') {
    const parsedInvId = parseInt(investorId, 10);
    selectedInvestor = investors.find(i => i.id === parsedInvId) || null;
  } else if (!investorId && (!branchId || branchId === 'all') && investors.length > 0) {
    selectedInvestor = investors[0];
  }

  const allowedBranchIds = selectedInvestor
    ? selectedInvestor.branchIds
    : (req.user.role === 'director' && req.user.branchId ? [req.user.branchId] : []);

  const allBranches = await prisma.branch.findMany({
    where: {
      companyId,
      isActive: true,
      ...(allowedBranchIds.length > 0 ? { id: { in: allowedBranchIds } } : {})
    },
    orderBy: { id: 'asc' },
    select: { id: true, name: true }
  });

  let selectedBranchId = null;
  if (branchId && branchId !== 'all') {
    const parsed = parseInt(branchId, 10);
    if (allowedBranchIds.length === 0 || allowedBranchIds.includes(parsed)) {
      selectedBranchId = parsed;
    }
  }
  if (!selectedBranchId && allBranches.length === 1) {
    selectedBranchId = allBranches[0].id;
  }

  if (!selectedInvestor && selectedBranchId) {
    selectedInvestor =
      investors.find(i => i.branchIds.length === 1 && i.branchIds[0] === selectedBranchId) ||
      investors.find(i => i.branchIds.includes(selectedBranchId)) ||
      null;
  }

  return {
    companyId,
    investors,
    selectedInvestorId: selectedInvestor ? selectedInvestor.id : null,
    investorName: selectedInvestor ? selectedInvestor.name : null,
    sharePercentage: selectedInvestor ? selectedInvestor.sharePercentage : 0,
    allowedBranchIds,
    branches: allBranches,
    selectedBranchId,
    branchWhere: selectedBranchId
      ? { branchId: selectedBranchId }
      : (allowedBranchIds.length > 0 ? { branchId: { in: allowedBranchIds } } : {})
  };
}

// GET /api/investor/dashboard - Read-only financial dashboard metrics for investor
router.get('/dashboard', authenticate, authorize('investor', 'owner', 'director', 'superadmin'), async (req, res) => {
  try {
    const { month } = req.query;
    const ctx = await resolveInvestorContext(req);
    const { companyId, branches: allBranches, selectedBranchId, branchWhere, sharePercentage, investors, selectedInvestorId, investorName } = ctx;

    // Target month filter (Biznes kuni ertalab 08:00 dan boshlanadi — Dashboard va Finance bilan bir xil)
    const now = new Date();
    const targetMonthStr = month ? month : `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const [year, mStr] = targetMonthStr.split('-').map(Number);

    const startDate = new Date(year, mStr - 1, 1, 8, 0, 0, 0);
    const endDate = new Date(year, mStr, 1, 7, 59, 59, 999);

    // 1. Total Revenue (Tushum - Payments in target month)
    const payments = await prisma.payment.findMany({
      where: {
        booking: {
          companyId: req.user.companyId || 1,
          ...branchWhere
        },
        createdAt: { gte: startDate, lte: endDate }
      },
      select: { amount: true, method: true }
    });

    const totalRevenue = payments.reduce((sum, p) => sum + (p.amount || 0), 0);

    const revenueByMethod = {
      cash: payments.filter(p => p.method === 'cash').reduce((sum, p) => sum + (p.amount || 0), 0),
      card: payments.filter(p => p.method === 'card' || p.method === 'terminal').reduce((sum, p) => sum + (p.amount || 0), 0),
      qrcode: payments.filter(p => p.method === 'qrcode' || p.method === 'qr').reduce((sum, p) => sum + (p.amount || 0), 0),
      transfer: payments.filter(p => p.method === 'transfer').reduce((sum, p) => sum + (p.amount || 0), 0),
      perechisleniya: payments.filter(p => p.method === 'perechisleniya').reduce((sum, p) => sum + (p.amount || 0), 0),
      valyuta_hisob: payments.filter(p => p.method === 'valyuta_hisob').reduce((sum, p) => sum + (p.amount || 0), 0)
    };

    // 2. Total Expenses (Owner va admin kiritgan barcha filial xarajatlari — expenseDate bo'yicha)
    const expStart = new Date(year, mStr - 1, 1, 8, 0, 0, 0);
    const expEnd = new Date(year, mStr, 1, 7, 59, 59, 999);
    const expQueryStart = new Date(expStart);
    expQueryStart.setDate(expQueryStart.getDate() - 2);
    const expQueryEnd = new Date(expEnd);
    expQueryEnd.setDate(expQueryEnd.getDate() + 2);

    const rawExpenses = await prisma.expense.findMany({
      where: {
        companyId: req.user.companyId || 1,
        ...branchWhere,
        OR: [
          { expenseDate: { gte: expQueryStart, lte: expQueryEnd } },
          { createdAt: { gte: expQueryStart, lte: expQueryEnd } }
        ]
      },
      select: {
        amount: true,
        description: true,
        paymentSource: true,
        expenseDate: true,
        createdAt: true,
        category: { select: { name: true } },
        shift: { select: { startTime: true, shiftType: true } }
      },
      orderBy: { expenseDate: 'desc' }
    });

    const expenses = rawExpenses.filter(e => {
      const effDate = getEffectiveExpenseDate(e);
      if (effDate < expStart || effDate > expEnd) return false;
      const cls = classifyInvestorExpense(e.category?.name, e.paymentSource);
      return !cls.skip;
    });

    const formattedExpenses = expenses.map(e => ({
      amount: e.amount,
      title: e.description || "Operatsion xarajat",
      category: e.category?.name || "General",
      createdAt: getEffectiveExpenseDate(e)
    }));

    const totalExpenses = expenses.reduce((sum, e) => sum + (e.amount || 0), 0);

    // 3. Boshqaruv kompaniyasi (15%) va Sof Foyda (Profit jadvali bilan 100% bir xil)
    const managementFeePercent = 15;
    const rawDiff = totalRevenue - totalExpenses;
    const managementFee = rawDiff > 0 ? Math.round(rawDiff * (managementFeePercent / 100)) : 0;
    const netProfit = rawDiff - managementFee;

    // 4. Investor Share calculation
    const investorShareAmount = netProfit > 0 ? Math.round(netProfit * (sharePercentage / 100)) : 0;

    // 5. Occupancy rate calculation (Total rooms vs Occupied bookings)
    const totalRooms = await prisma.room.count({
      where: {
        companyId: req.user.companyId || 1,
        ...branchWhere
      }
    });

    const activeBookings = await prisma.booking.count({
      where: {
        companyId: req.user.companyId || 1,
        ...branchWhere,
        status: 'active'
      }
    });

    const occupancyRate = totalRooms > 0 ? Math.round((activeBookings / totalRooms) * 100) : 0;

    // 6. Daily Occupancy dynamics (Occupancy line chart)
    const occupancyStats = [];
    const overlappingBookings = await prisma.booking.findMany({
      where: {
        companyId: req.user.companyId || 1,
        ...branchWhere,
        status: { in: ['active', 'checked_out'] },
        checkIn: { lte: endDate },
        OR: [
          { checkOutActual: { gte: startDate } },
          { checkOutExpected: { gte: startDate }, status: 'active' }
        ]
      },
      select: {
        roomId: true,
        checkIn: true,
        checkOutActual: true,
        checkOutExpected: true,
        status: true,
        totalPrice: true,
        room: { select: { pricePerNight: true } }
      }
    });

    const nowMoment = new Date();
    const daysInTargetMonth = new Date(year, mStr, 0).getDate();
    let loopDate = new Date(year, mStr - 1, 1, 12, 0, 0);
    const finalLoopDate = new Date(year, mStr - 1, daysInTargetMonth, 12, 0, 0);

    while (loopDate <= finalLoopDate) {
      const curDayStart = new Date(loopDate.getFullYear(), loopDate.getMonth(), loopDate.getDate(), 0, 0, 0);
      const curDayEnd = new Date(loopDate.getFullYear(), loopDate.getMonth(), loopDate.getDate(), 23, 59, 59, 999);

      let bandVal = null;
      let avgPriceVal = 0;
      if (curDayStart <= nowMoment) {
        const occupiedRooms = new Map();
        for (const b of overlappingBookings) {
          const checkIn = new Date(b.checkIn);
          const checkOut = b.status === 'checked_out' && b.checkOutActual ? new Date(b.checkOutActual) : new Date(b.checkOutExpected);

          if (checkIn <= curDayEnd && checkOut >= curDayStart) {
            const nights = Math.max(1, Math.round((checkOut - checkIn) / (1000 * 60 * 60 * 24)));
            const dailyRate = b.totalPrice > 0 ? (b.totalPrice / nights) : (b.room?.pricePerNight || 0);
            occupiedRooms.set(b.roomId, dailyRate);
          }
        }
        bandVal = occupiedRooms.size;
        if (bandVal > 0) {
          let sumRates = 0;
          for (const rate of occupiedRooms.values()) {
            sumRates += rate;
          }
          avgPriceVal = Math.round(sumRates / bandVal);
        }
      }

      occupancyStats.push({
        date: loopDate.getDate().toString().padStart(2, '0') + '.' + (loopDate.getMonth() + 1).toString().padStart(2, '0'),
        band: bandVal,
        avgPrice: avgPriceVal
      });

      loopDate.setDate(loopDate.getDate() + 1);
    }

    res.json({
      success: true,
      data: {
        month: targetMonthStr,
        branches: allBranches,
        selectedBranchId,
        investors,
        selectedInvestorId,
        investorName,
        metrics: {
          totalRevenue,
          revenueByMethod,
          totalExpenses,
          managementFee,
          managementFeePercent,
          rawDiff,
          netProfit,
          sharePercentage,
          investorShareAmount,
          totalRooms,
          activeBookings,
          occupancyRate
        },
        occupancyStats,
        expenses: formattedExpenses
      }
    });
  } catch (error) {
    console.error('Error in GET /api/investor/dashboard:', error);
    res.status(500).json({ success: false, message: 'Server xatosi', detail: error.message, stack: error.stack });
  }
});

// GET /api/investor/statement - 12 oylik CashFlow (Кирим ва Чиким) va Profit (Фойда ва Улуш) hisoboti
router.get('/statement', authenticate, authorize('investor', 'owner', 'director', 'superadmin'), async (req, res) => {
  try {
    const now = new Date();
    const businessNow = new Date(now);
    if (businessNow.getHours() < 8) {
      businessNow.setDate(businessNow.getDate() - 1);
    }

    const year = req.query.year ? parseInt(req.query.year, 10) : businessNow.getFullYear();
    const ctx = await resolveInvestorContext(req);
    const {
      companyId,
      allowedBranchIds,
      branches: allBranches,
      selectedBranchId,
      branchWhere,
      sharePercentage,
      investors,
      selectedInvestorId,
      investorName
    } = ctx;

    // Investor faqat o'ziga biriktirilgan filial(lar)ni ko'radi
    if (req.user.role === 'investor' && allowedBranchIds.length === 0) {
      return res.json({
        success: true,
        data: {
          year,
          branches: [],
          selectedBranchId: null,
          investors: [],
          selectedInvestorId,
          investorName,
          sharePercentage,
          managementFeePercent: 15,
          canEditStatus: false,
          cashFlow: {
            totalIncomeByMonth: Array(12).fill(0),
            grandTotalIncome: 0,
            incomeRows: [],
            managementFeeByMonth: Array(12).fill(0),
            managementFeeMetaByMonth: Array.from({ length: 12 }, () => ({ rawDiff: 0, isLossOrZero: true })),
            grandTotalManagementFee: 0,
            expenseRows: [],
            totalExpenseByMonth: Array(12).fill(0),
            grandTotalExpense: 0
          },
          profit: {
            rows: [],
            totals: { revenue: 0, operatingExpenses: 0, managementFee: 0, totalExpense: 0, profit: 0, investorShare: 0, paidCount: 0 }
          }
        }
      });
    }

    const yearStart = new Date(year, 0, 1, 8, 0, 0, 0);
    const yearEnd = new Date(year + 1, 0, 1, 7, 59, 59, 999);

    // 1. To'lovlar (доходы, в том числе)
    const payments = await prisma.payment.findMany({
      where: {
        booking: {
          companyId,
          ...branchWhere
        },
        createdAt: { gte: yearStart, lte: yearEnd }
      },
      select: { amount: true, method: true, createdAt: true }
    });

    const incomeBuckets = {
      cash: Array(12).fill(0),
      qrcode: Array(12).fill(0),
      transfer: Array(12).fill(0),
      terminal: Array(12).fill(0),
      other: Array(12).fill(0)
    };
    const totalIncomeByMonth = Array(12).fill(0);

    for (const p of payments) {
      const { year: pYear, monthIndex } = getBusinessYearMonth(p.createdAt);
      if (pYear !== year || monthIndex < 0 || monthIndex > 11) continue;
      const amt = p.amount || 0;
      totalIncomeByMonth[monthIndex] += amt;
      const m = p.method || 'cash';
      if (m === 'cash') incomeBuckets.cash[monthIndex] += amt;
      else if (m === 'qrcode' || m === 'qr') incomeBuckets.qrcode[monthIndex] += amt;
      else if (m === 'transfer') incomeBuckets.transfer[monthIndex] += amt;
      else if (m === 'terminal' || m === 'card') incomeBuckets.terminal[monthIndex] += amt;
      else incomeBuckets.other[monthIndex] += amt;
    }

    const incomeRows = [
      { key: 'cash', name: 'НАКД', months: incomeBuckets.cash },
      { key: 'qrcode', name: 'CLICK илова', months: incomeBuckets.qrcode },
      { key: 'transfer', name: 'Картага', months: incomeBuckets.transfer },
      { key: 'terminal', name: 'Терминалдан тушган савдо тушуми', months: incomeBuckets.terminal },
      { key: 'other', name: 'Бошка тушум', months: incomeBuckets.other }
    ].map(r => ({
      ...r,
      total: r.months.reduce((a, b) => a + b, 0)
    }));
    const grandTotalIncome = totalIncomeByMonth.reduce((a, b) => a + b, 0);

    // 2. Xarajatlar (расходы, в том числе — 11..35 qatorlar)
    // Shift tun chegarasi tufayli +/- 2 kun kengroq olib, aniq effectiveDate bo'yicha filtrlaymiz
    const queryStart = new Date(year, 0, 1, 0, 0, 0, 0);
    queryStart.setDate(queryStart.getDate() - 2);
    const queryEnd = new Date(year + 1, 0, 3, 23, 59, 59, 999);

    const expenses = await prisma.expense.findMany({
      where: {
        companyId,
        ...branchWhere,
        OR: [
          { expenseDate: { gte: queryStart, lte: queryEnd } },
          { createdAt: { gte: queryStart, lte: queryEnd } }
        ]
      },
      select: {
        categoryId: true,
        amount: true,
        paymentSource: true,
        expenseDate: true,
        createdAt: true,
        category: { select: { id: true, name: true } },
        shift: { select: { startTime: true, shiftType: true } }
      }
    });

    const expenseRowMap = {};
    for (const def of INVESTOR_CASHFLOW_EXPENSE_ROWS) {
      expenseRowMap[def.key] = {
        key: def.key,
        name: def.name,
        months: Array(12).fill(0),
        total: 0,
        isDynamicCategory: false
      };
    }
    const dynamicCategoryRowsMap = {};
    const totalExpenseByMonth = Array(12).fill(0);

    for (const e of expenses) {
      const effDate = getEffectiveExpenseDate(e);
      if (effDate < yearStart || effDate > yearEnd) continue;
      const { year: eYear, monthIndex } = getBusinessYearMonth(effDate);
      if (eYear !== year || monthIndex < 0 || monthIndex > 11) continue;

      const cls = classifyInvestorExpense(e.category?.name, e.paymentSource, e.categoryId);
      if (cls.skip || cls.key === 'salary') continue; // Зарплата Oylik maosh (Payroll) jadvalidan olinadi

      const amt = e.amount || 0;
      totalExpenseByMonth[monthIndex] += amt;
      if (expenseRowMap[cls.key]) {
        expenseRowMap[cls.key].months[monthIndex] += amt;
      } else {
        if (!dynamicCategoryRowsMap[cls.key]) {
          dynamicCategoryRowsMap[cls.key] = {
            key: cls.key,
            name: cls.name || e.category?.name || 'Boshqa xarajatlar',
            months: Array(12).fill(0),
            total: 0,
            isDynamicCategory: true
          };
        }
        dynamicCategoryRowsMap[cls.key].months[monthIndex] += amt;
      }
    }

    // Зарплата qatorini barcha oylar uchun "Jami hisoblangan oylik" (Payroll totalEarned) dan olamiz
    const payrollBranchIds = selectedBranchId ? [selectedBranchId] : allowedBranchIds;
    const payrollResults = await Promise.all(
      Array.from({ length: 12 }, (_, idx) =>
        computeMonthlyPayrollForInvestor({ companyId, branchIds: payrollBranchIds, year, monthNum: idx + 1 })
      )
    );
    for (let mIdx = 0; mIdx < 12; mIdx++) {
      const earned = payrollResults[mIdx]?.totalEarned || 0;
      expenseRowMap.salary.months[mIdx] = earned;
      totalExpenseByMonth[mIdx] += earned;
    }

    const standardRows = INVESTOR_CASHFLOW_EXPENSE_ROWS.map(def => {
      const row = expenseRowMap[def.key];
      return {
        ...row,
        total: row.months.reduce((a, b) => a + b, 0)
      };
    });
    const dynamicRows = Object.values(dynamicCategoryRowsMap)
      .map(row => ({
        ...row,
        total: row.months.reduce((a, b) => a + b, 0)
      }))
      .sort((a, b) => b.total - a.total);

    // Kategoriya bo'yicha admin/filial xarajatlarini "Зарплата" dan keyin joylashtiramiz
    const salaryIdx = standardRows.findIndex(r => r.key === 'salary');
    const expenseRows = salaryIdx >= 0
      ? [
          ...standardRows.slice(0, salaryIdx + 1),
          ...dynamicRows,
          ...standardRows.slice(salaryIdx + 1)
        ]
      : [...standardRows, ...dynamicRows];
    const grandTotalExpense = totalExpenseByMonth.reduce((a, b) => a + b, 0);

    // 3. Управляющая компания = (доходы - расходы) * 15% (agar <= 0 bo'lsa 0)
    const managementFeePercent = 15;
    const managementFeeByMonth = Array(12).fill(0);
    const managementFeeMetaByMonth = Array(12).fill(null);

    for (let m = 0; m < 12; m++) {
      const rawDiff = totalIncomeByMonth[m] - totalExpenseByMonth[m];
      if (rawDiff > 0) {
        managementFeeByMonth[m] = Math.round(rawDiff * (managementFeePercent / 100));
        managementFeeMetaByMonth[m] = { rawDiff, isLossOrZero: false };
      } else {
        managementFeeByMonth[m] = 0;
        managementFeeMetaByMonth[m] = { rawDiff, isLossOrZero: true };
      }
    }
    const grandTotalManagementFee = managementFeeByMonth.reduce((a, b) => a + b, 0);

    // 4. Profit jadvali (12 oy) — PostgreSQL (investor_profit_statuses) dan holatlarni olamiz
    const statusBranchKey = selectedBranchId ? String(selectedBranchId) : 'all';
    const dbStatuses = await prisma.investorProfitStatus.findMany({
      where: {
        companyId,
        branchKey: statusBranchKey,
        monthKey: { startsWith: `${year}-` }
      }
    });
    const statusMap = {};
    for (const st of dbStatuses) {
      statusMap[st.monthKey] = st;
    }

    const profitRows = [];
    const profitTotals = {
      revenue: 0,
      operatingExpenses: 0,
      managementFee: 0,
      totalExpense: 0,
      profit: 0,
      investorShare: 0,
      paidCount: 0
    };

    for (let m = 0; m < 12; m++) {
      const monthKey = `${year}-${String(m + 1).padStart(2, '0')}`;
      const savedStatus = statusMap[monthKey] || { isPaid: false, comment: '' };

      const revenue = totalIncomeByMonth[m];
      const operatingExpenses = totalExpenseByMonth[m];
      const managementFee = managementFeeByMonth[m];
      const totalExpense = operatingExpenses + managementFee;
      const profit = revenue - totalExpense;
      const investorShare = profit > 0 ? Math.round(profit * (sharePercentage / 100)) : 0;

      profitTotals.revenue += revenue;
      profitTotals.operatingExpenses += operatingExpenses;
      profitTotals.managementFee += managementFee;
      profitTotals.totalExpense += totalExpense;
      profitTotals.profit += profit;
      profitTotals.investorShare += investorShare;
      if (savedStatus.isPaid) profitTotals.paidCount += 1;

      profitRows.push({
        monthIndex: m,
        monthKey,
        revenue,
        operatingExpenses,
        managementFee,
        totalExpense,
        profit,
        investorShare,
        isPaid: Boolean(savedStatus.isPaid),
        comment: savedStatus.comment || ''
      });
    }

    res.json({
      success: true,
      data: {
        year,
        branches: allBranches,
        selectedBranchId,
        investors,
        selectedInvestorId,
        investorName,
        sharePercentage,
        managementFeePercent,
        canEditStatus: req.user.role === 'owner',
        cashFlow: {
          totalIncomeByMonth,
          grandTotalIncome,
          incomeRows,
          managementFeeByMonth,
          managementFeeMetaByMonth,
          grandTotalManagementFee,
          expenseRows,
          totalExpenseByMonth,
          grandTotalExpense
        },
        profit: {
          rows: profitRows,
          totals: profitTotals
        }
      }
    });
  } catch (error) {
    console.error('Error in GET /api/investor/statement:', error);
    res.status(500).json({ success: false, message: 'Hisobotni yuklashda server xatosi yuz berdi.' });
  }
});

// GET /api/investor/drilldown - CashFlow katakchasidagi operatsiyalar ro'yxati (faqat ruxsat etilgan filial)
router.get('/drilldown', authenticate, authorize('investor', 'owner', 'director', 'superadmin'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { year, monthIndex, branchId, rowKey, type } = req.query;
    const y = parseInt(year, 10) || new Date().getFullYear();
    const m = monthIndex !== undefined && monthIndex !== 'all' ? parseInt(monthIndex, 10) : null;

    const allowedBranchIds = getInvestorAllowedBranchIds(req.user);
    if (req.user.role === 'investor' && allowedBranchIds.length === 0) {
      return res.json({ success: true, data: [] });
    }

    let selectedBranchId = null;
    if (branchId && branchId !== 'all') {
      const parsed = parseInt(branchId, 10);
      if (allowedBranchIds.length === 0 || allowedBranchIds.includes(parsed)) {
        selectedBranchId = parsed;
      } else {
        return res.status(403).json({ success: false, message: 'Ushbu filialga ruxsat yo\'q.' });
      }
    }
    const branchWhere = selectedBranchId
      ? { branchId: selectedBranchId }
      : (allowedBranchIds.length > 0 ? { branchId: { in: allowedBranchIds } } : {});

    let startDate, endDate;
    if (m !== null && m >= 0 && m < 12) {
      startDate = new Date(y, m, 1, 8, 0, 0, 0);
      endDate = new Date(y, m + 1, 1, 7, 59, 59, 999);
    } else {
      startDate = new Date(y, 0, 1, 8, 0, 0, 0);
      endDate = new Date(y + 1, 0, 1, 7, 59, 59, 999);
    }

    if (type === 'income') {
      const payments = await prisma.payment.findMany({
        where: {
          booking: { companyId, ...branchWhere },
          createdAt: { gte: startDate, lte: endDate }
        },
        include: {
          booking: {
            include: {
              branch: { select: { name: true } },
              room: { select: { roomNumber: true } },
              primaryGuest: { select: { firstName: true, lastName: true } }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      const filtered = payments.filter(p => {
        if (!rowKey || rowKey === 'all') return true;
        const pm = p.method || 'cash';
        if (rowKey === 'cash') return pm === 'cash';
        if (rowKey === 'qrcode') return pm === 'qrcode' || pm === 'qr';
        if (rowKey === 'transfer') return pm === 'transfer';
        if (rowKey === 'terminal') return pm === 'terminal' || pm === 'card';
        if (rowKey === 'other') return !['cash', 'qrcode', 'qr', 'transfer', 'terminal', 'card'].includes(pm);
        return true;
      });

      return res.json({
        success: true,
        data: filtered.map(p => ({
          id: p.id,
          date: p.createdAt,
          amount: p.amount,
          method: p.method,
          branchName: p.booking?.branch?.name || '-',
          title: `${p.booking?.room?.roomNumber || '?'}-xona — ${p.booking?.primaryGuest?.firstName || ''} ${p.booking?.primaryGuest?.lastName || ''}`.trim()
        }))
      });
    }

    const payrollBranchIds = selectedBranchId ? [selectedBranchId] : allowedBranchIds;
    if (rowKey === 'salary') {
      const monthIndices = m !== null && m >= 0 && m < 12 ? [m] : Array.from({ length: 12 }, (_, i) => i);
      const payrollLists = await Promise.all(
        monthIndices.map(idx =>
          computeMonthlyPayrollForInvestor({ companyId, branchIds: payrollBranchIds, year: y, monthNum: idx + 1 })
        )
      );
      const items = payrollLists.flatMap(r => r.items).sort((a, b) => b.amount - a.amount);
      return res.json({ success: true, data: items });
    }

    const queryStart = new Date(startDate);
    queryStart.setDate(queryStart.getDate() - 2);
    const queryEnd = new Date(endDate);
    queryEnd.setDate(queryEnd.getDate() + 2);

    const expenses = await prisma.expense.findMany({
      where: {
        companyId,
        ...branchWhere,
        OR: [
          { expenseDate: { gte: queryStart, lte: queryEnd } },
          { createdAt: { gte: queryStart, lte: queryEnd } }
        ]
      },
      include: {
        branch: { select: { name: true } },
        category: { select: { name: true } },
        shift: { select: { startTime: true, shiftType: true } }
      },
      orderBy: { expenseDate: 'desc' }
    });

    const filtered = expenses.filter(e => {
      const effDate = getEffectiveExpenseDate(e);
      if (effDate < startDate || effDate > endDate) return false;
      const cls = classifyInvestorExpense(e.category?.name, e.paymentSource, e.categoryId);
      if (cls.skip || cls.key === 'salary') return false;
      if (!rowKey || rowKey === 'all_expenses') return true;
      return cls.key === rowKey;
    });

    let resultItems = filtered.map(e => ({
      id: e.id,
      date: getEffectiveExpenseDate(e),
      amount: e.amount,
      method: e.paymentSource || 'cash',
      branchName: e.branch?.name || '-',
      categoryName: e.category?.name || 'Xarajat',
      title: e.description || e.category?.name || 'Xarajat'
    }));

    if (!rowKey || rowKey === 'all_expenses') {
      const monthIndices = m !== null && m >= 0 && m < 12 ? [m] : Array.from({ length: 12 }, (_, i) => i);
      const payrollLists = await Promise.all(
        monthIndices.map(idx =>
          computeMonthlyPayrollForInvestor({ companyId, branchIds: payrollBranchIds, year: y, monthNum: idx + 1 })
        )
      );
      resultItems = [...resultItems, ...payrollLists.flatMap(r => r.items)];
    }

    res.json({ success: true, data: resultItems });
  } catch (error) {
    console.error('Error in GET /api/investor/drilldown:', error);
    res.status(500).json({ success: false, message: 'Detalizatsiyani yuklashda xatolik.' });
  }
});

// PUT /api/investor/profit-status - Faqat Owner "Олинди/олинмади" va "Коментарии" ni PostgreSQL ga saqlaydi
router.put('/profit-status', authenticate, authorize('owner'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { branchId, year, monthIndex, isPaid, comment } = req.body;
    const y = parseInt(year, 10);
    const m = parseInt(monthIndex, 10);
    if (isNaN(y) || isNaN(m) || m < 0 || m > 11) {
      return res.status(400).json({ success: false, message: "Yil yoki oy noto'g'ri." });
    }

    const targetBranchId = branchId && branchId !== 'all' ? parseInt(branchId, 10) : null;
    const statusBranchKey = targetBranchId ? String(targetBranchId) : 'all';
    const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;

    const existing = await prisma.investorProfitStatus.findUnique({
      where: {
        companyId_branchKey_monthKey: {
          companyId,
          branchKey: statusBranchKey,
          monthKey
        }
      }
    });

    const nextIsPaid = isPaid !== undefined ? Boolean(isPaid) : (existing?.isPaid ?? false);
    const nextComment = comment !== undefined ? String(comment).slice(0, 300) : (existing?.comment ?? '');

    const updated = await prisma.investorProfitStatus.upsert({
      where: {
        companyId_branchKey_monthKey: {
          companyId,
          branchKey: statusBranchKey,
          monthKey
        }
      },
      create: {
        companyId,
        branchKey: statusBranchKey,
        monthKey,
        isPaid: nextIsPaid,
        comment: nextComment,
        updatedById: req.user.id
      },
      update: {
        isPaid: nextIsPaid,
        comment: nextComment,
        updatedById: req.user.id
      }
    });

    res.json({ success: true, data: updated });
  } catch (error) {
    console.error('Error in PUT /api/investor/profit-status:', error);
    res.status(500).json({ success: false, message: 'Saqlashda server xatosi yuz berdi.' });
  }
});

module.exports = router;
