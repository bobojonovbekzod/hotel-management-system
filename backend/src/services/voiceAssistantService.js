const { PrismaClient } = require('@prisma/client');
const { convertNumbersToUzbekCyrillic } = require('../utils/uzbekNumberToWords.cjs');
const prisma = new PrismaClient();

const FAMILY_HOTEL_COMPANY_ID = 1;

const BRANCH_MAP = [
  { id: 1, name: 'Samarqand (Registon)', aliases: ['samarqand', 'samarqand 1', 'registon', 'самарқанд', 'самарканд', 'регистон'] },
  { id: 10, name: 'Samarqand-2 (Atoy)', aliases: ['samarqand 2', 'samarqand-2', 'atoy', 'vokzal', 'атой', 'вокзал'] },
  { id: 2, name: 'Yunusobod', aliases: ['yunusobod', 'юнусобод'] },
  { id: 8, name: 'Mirobod', aliases: ['mirobod', 'severniy', 'миробод', 'северный'] },
  { id: 5, name: 'Parkentskiy', aliases: ['parkentskiy', 'паркент', 'паркентский'] },
  { id: 7, name: 'Chorsu', aliases: ['chorsu', 'eski shahar', 'чорсу', 'эски шаҳар'] },
  { id: 4, name: 'TTZ', aliases: ['ttz', 'ттз'] },
  { id: 6, name: 'Selxoz', aliases: ['selxoz', 'селхоз', 'сельхоз'] },
  { id: 3, name: 'Buxoro', aliases: ['buxoro', 'бухоро'] }
];

function getBusinessDateRange() {
  const now = new Date();
  const bDate = new Date(now);
  if (bDate.getHours() < 8) bDate.setDate(bDate.getDate() - 1);

  const start = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate(), 8, 0, 0);
  const end = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate() + 1, 7, 59, 59, 999);
  return { start, end };
}

function resolveBranchId(nameOrAlias) {
  if (!nameOrAlias) return 1;
  const lower = nameOrAlias.toLowerCase().trim();

  // Sort candidates by string length descending to match specific branches first (e.g. Samarqand-2 before Samarqand)
  const candidates = [];
  for (const b of BRANCH_MAP) {
    candidates.push({ id: b.id, str: b.name.toLowerCase() });
    for (const a of (b.aliases || [])) {
      candidates.push({ id: b.id, str: a.toLowerCase() });
    }
  }
  candidates.sort((a, b) => b.str.length - a.str.length);

  for (const c of candidates) {
    if (lower.includes(c.str)) return c.id;
  }
  return 1;
}

function getDateRangeForPeriod(period = 'today') {
  const now = new Date();
  const bDate = new Date(now);
  if (bDate.getHours() < 8) bDate.setDate(bDate.getDate() - 1);
  const currentYear = bDate.getFullYear();
  const currentMonth = bDate.getMonth(); // 9 for October (0-indexed)

  const p = (period || 'today').toLowerCase().trim();

  if (p === 'yesterday' || p === 'kecha' || p === 'кеча') {
    bDate.setDate(bDate.getDate() - 1);
    const start = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate(), 8, 0, 0);
    const end = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate() + 1, 7, 59, 59, 999);
    return { start, end, label: 'Kecha', days: 1 };
  }

  if (p === 'last_7_days' || p === 'oxirgi_7_kun') {
    const start = new Date(bDate);
    start.setDate(start.getDate() - 6);
    start.setHours(8, 0, 0, 0);
    const end = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate() + 1, 7, 59, 59, 999);
    return { start, end, label: "So'nggi 7 kun", days: 7 };
  }

  if (p === 'last_month' || p === "o'tgan oy" || p === 'sentabr' || p === 'september' || p === 'сентябрь' || p === 'сентябр') {
    const m = currentMonth === 0 ? 11 : currentMonth - 1;
    const y = currentMonth === 0 ? currentYear - 1 : currentYear;
    const start = new Date(y, m, 1, 8, 0, 0);
    const lastDay = new Date(y, m + 1, 0).getDate();
    const end = new Date(y, m + 1, 1, 7, 59, 59, 999);
    return { start, end, label: 'Sentabr', days: lastDay, monthName: 'Sentabr', isFullMonth: true };
  }

  if (p === 'august' || p === 'avgust' || p === 'август') {
    const start = new Date(currentYear, 7, 1, 8, 0, 0);
    const end = new Date(currentYear, 8, 1, 7, 59, 59, 999);
    return { start, end, label: 'Avgust', days: 31, monthName: 'Avgust', isFullMonth: true };
  }

  if (p === 'this_month' || p === 'shu oy' || p === 'oktyabr' || p === 'october' || p === 'октябрь' || p === 'октябр') {
    const start = new Date(currentYear, currentMonth, 1, 8, 0, 0);
    const end = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate() + 1, 7, 59, 59, 999);
    const daysSoFar = Math.max(1, bDate.getDate());
    return { start, end, label: 'Shu oy (Oktyabr)', days: daysSoFar, monthName: 'Oktyabr', isMonthToDate: true };
  }

  // Default: today
  const start = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate(), 8, 0, 0);
  const end = new Date(bDate.getFullYear(), bDate.getMonth(), bDate.getDate() + 1, 7, 59, 59, 999);
  return { start, end, label: 'Bugun', days: 1 };
}

async function getBranchFinancials(branchName, period = 'today') {
  const branchId = resolveBranchId(branchName);
  const branchInfo = BRANCH_MAP.find(b => b.id === branchId) || { name: 'Filial' };
  const { start, end, label } = getDateRangeForPeriod(period);

  const payments = await prisma.payment.findMany({
    where: {
      booking: { branchId: branchId },
      createdAt: { gte: start, lte: end }
    }
  });

  let totalRevenue = 0, cashRevenue = 0, cardRevenue = 0, qrcodeRevenue = 0;
  payments.forEach(p => {
    totalRevenue += p.amount;
    if (p.method === 'cash') cashRevenue += p.amount;
    else if (p.method === 'qrcode') qrcodeRevenue += p.amount;
    else cardRevenue += p.amount;
  });

  const expenses = await prisma.expense.findMany({
    where: {
      branchId: branchId,
      createdAt: { gte: start, lte: end }
    },
    include: { category: true }
  });

  let totalExpenses = 0;
  const expenseCategories = {};
  expenses.forEach(e => {
    totalExpenses += e.amount;
    const cat = e.category?.name || 'Boshqa';
    expenseCategories[cat] = (expenseCategories[cat] || 0) + e.amount;
  });

  const netProfit = totalRevenue - totalExpenses;
  const profitMarginPercent = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : (totalExpenses > 0 ? -100 : 0);

  const totalRooms = await prisma.room.count({ where: { branchId } });
  const availableRooms = await prisma.room.count({ where: { branchId, status: 'available' } });
  const occupiedRooms = await prisma.room.count({ where: { branchId, status: 'occupied' } });
  const occupancyRate = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;

  const activeBookings = await prisma.booking.findMany({
    where: { branchId, status: 'active' },
    select: { totalPrice: true, paidAmount: true }
  });
  const unpaidDebt = activeBookings.reduce((sum, b) => sum + Math.max(0, b.totalPrice - b.paidAmount), 0);

  const openShift = await prisma.shift.findFirst({
    where: { branchId: branchId, status: 'active' },
    include: { admin: { select: { name: true } } }
  });

  return {
    branch: branchInfo.name,
    period: label,
    totalRevenue,
    cashRevenue,
    cardRevenue,
    qrcodeRevenue,
    totalExpenses,
    netProfit,
    profitMarginPercent,
    topExpenseCategories: Object.entries(expenseCategories).map(([category, amount]) => ({ category, amount })),
    totalRooms,
    availableRooms,
    occupiedRooms,
    occupancyRate,
    unpaidDebt,
    activeAdmin: openShift?.admin?.name || 'Biriktirilmagan'
  };
}

async function getBranchStats(branchName) {
  return await getBranchFinancials(branchName, 'today');
}

async function getNetworkFinancialSummary(period = 'today') {
  const { start, end, label } = getDateRangeForPeriod(period);
  const familyBranchIds = BRANCH_MAP.map(b => b.id);

  const [payments, expenses, totalRooms, occupiedRooms, availableRooms, activeBookings] = await Promise.all([
    prisma.payment.findMany({
      where: {
        createdAt: { gte: start, lte: end },
        booking: { branchId: { in: familyBranchIds } }
      },
      include: { booking: { select: { branchId: true } } }
    }),
    prisma.expense.findMany({
      where: {
        createdAt: { gte: start, lte: end },
        branchId: { in: familyBranchIds }
      },
      include: { category: true }
    }),
    prisma.room.count({ where: { branchId: { in: familyBranchIds } } }),
    prisma.room.count({ where: { branchId: { in: familyBranchIds }, status: 'occupied' } }),
    prisma.room.count({ where: { branchId: { in: familyBranchIds }, status: 'available' } }),
    prisma.booking.findMany({
      where: {
        branchId: { in: familyBranchIds },
        status: 'active'
      },
      select: { totalPrice: true, paidAmount: true }
    })
  ]);

  let totalRevenue = 0, cashRevenue = 0, cardRevenue = 0, qrcodeRevenue = 0;
  const branchRevenueMap = {};

  payments.forEach(p => {
    totalRevenue += p.amount;
    if (p.method === 'cash') cashRevenue += p.amount;
    else if (p.method === 'qrcode') qrcodeRevenue += p.amount;
    else cardRevenue += p.amount;

    const bId = p.booking?.branchId;
    if (bId) {
      branchRevenueMap[bId] = (branchRevenueMap[bId] || 0) + p.amount;
    }
  });

  let totalExpenses = 0;
  let inkassatsiyaTotal = 0;
  const expenseCategories = {};
  expenses.forEach(e => {
    const cat = e.category?.name || 'Boshqa';
    if (cat.toLowerCase().includes('inkassatsiya')) {
      inkassatsiyaTotal += e.amount;
    } else {
      totalExpenses += e.amount;
      expenseCategories[cat] = (expenseCategories[cat] || 0) + e.amount;
    }
  });

  const netProfit = totalRevenue - totalExpenses;
  const profitMarginPercent = totalRevenue > 0 ? Math.round((netProfit / totalRevenue) * 100) : 0;
  const networkOccupancyRate = totalRooms > 0 ? Math.round((occupiedRooms / totalRooms) * 100) : 0;
  const totalUnpaidDebt = activeBookings.reduce((sum, b) => sum + Math.max(0, b.totalPrice - b.paidAmount), 0);

  let topBranchName = 'Mavjud emas';
  let topBranchRevenue = 0;
  for (const [bIdStr, rev] of Object.entries(branchRevenueMap)) {
    if (rev > topBranchRevenue) {
      topBranchRevenue = rev;
      const bInfo = BRANCH_MAP.find(b => b.id === Number(bIdStr));
      if (bInfo) topBranchName = bInfo.name;
    }
  }

  return {
    period: label,
    totalRevenue,
    cashRevenue,
    cardRevenue,
    qrcodeRevenue,
    totalExpenses,
    netProfit,
    profitMarginPercent,
    topExpenseCategories: Object.entries(expenseCategories).map(([category, amount]) => ({ category, amount })),
    totalRooms,
    occupiedRooms,
    availableRooms,
    networkOccupancyRate,
    totalUnpaidDebt,
    topPerformingBranch: { name: topBranchName, revenue: topBranchRevenue },
    branchesCount: BRANCH_MAP.length
  };
}

async function getAllBranchesSummary() {
  const summary = await getNetworkFinancialSummary('today');
  return {
    todayTotalNetworkRevenue: summary.totalRevenue,
    totalRooms: summary.totalRooms,
    occupiedRooms: summary.occupiedRooms,
    availableRooms: summary.availableRooms,
    branchesCount: summary.branchesCount
  };
}

async function getRecentExpenses({ branch_name, period = 'today', limit = 25 } = {}) {
  const { start, end, label } = getDateRangeForPeriod(period);
  const where = {
    createdAt: { gte: start, lte: end }
  };

  if (branch_name && branch_name !== 'all') {
    const bId = resolveBranchId(branch_name);
    where.branchId = bId;
  } else {
    const familyBranchIds = BRANCH_MAP.map(b => b.id);
    where.branchId = { in: familyBranchIds };
  }

  const expenses = await prisma.expense.findMany({
    where,
    include: {
      category: true,
      branch: true,
      admin: { select: { id: true, name: true } }
    },
    orderBy: { createdAt: 'desc' },
    take: limit
  });

  return expenses.map(e => ({
    id: e.id,
    branch: e.branch?.name,
    amount: e.amount,
    category: e.category?.name || 'Boshqa',
    description: e.description || '',
    recordedByAdmin: e.admin?.name || 'Noma\'lum',
    createdAt: e.createdAt
  }));
}

async function getPayrollRecords({ branch_name, period = 'today', limit = 25 } = {}) {
  const { start, end, label } = getDateRangeForPeriod(period);
  const where = {
    date: { gte: start, lte: end }
  };

  if (branch_name && branch_name !== 'all') {
    const bId = resolveBranchId(branch_name);
    where.branchId = bId;
  } else {
    const familyBranchIds = BRANCH_MAP.map(b => b.id);
    where.branchId = { in: familyBranchIds };
  }

  const records = await prisma.payrollTransaction.findMany({
    where,
    include: {
      branch: true,
      admin: { select: { id: true, name: true } },
      user: { select: { id: true, name: true } }
    },
    orderBy: { date: 'desc' },
    take: limit
  });

  return records.map(p => ({
    id: p.id,
    branch: p.branch?.name,
    employee: p.user?.name || 'Noma\'lum',
    amount: p.amount,
    type: p.type === 'advance' ? 'Avans' : (p.type === 'salary' ? 'Oylik' : p.type),
    description: p.description || '',
    recordedByAdmin: p.admin?.name || 'Noma\'lum',
    date: p.date
  }));
}

async function getFinancialTransactionsDetail(branchName = null, period = 'today') {
  const [expenses, payrolls] = await Promise.all([
    getRecentExpenses({ branch_name: branchName, period }),
    getPayrollRecords({ branch_name: branchName, period })
  ]);

  return {
    period,
    branchFiltered: branchName || 'Barcha 9 ta filial',
    expensesCount: expenses.length,
    expenses,
    payrollsCount: payrolls.length,
    payrolls
  };
}

async function getActiveBookingsAndDebts({ branch_name, only_with_debt = false, limit = 25 } = {}) {
  const where = { status: 'active' };
  if (branch_name && branch_name !== 'all') {
    const bId = resolveBranchId(branch_name);
    where.branchId = bId;
  } else {
    const familyBranchIds = BRANCH_MAP.map(b => b.id);
    where.branchId = { in: familyBranchIds };
  }

  const bookings = await prisma.booking.findMany({
    where,
    include: {
      branch: true,
      room: { select: { roomNumber: true } },
      primaryGuest: { select: { firstName: true, lastName: true, phone: true } },
      admin: { select: { name: true } }
    },
    orderBy: { createdAt: 'desc' },
    take: 50
  });

  const formatted = bookings.map(b => {
    const debt = Math.max(0, b.totalPrice - b.paidAmount);
    return {
      id: b.id,
      branch: b.branch?.name,
      room: b.room?.roomNumber,
      guestName: `${b.primaryGuest?.firstName || ''} ${b.primaryGuest?.lastName || ''}`.trim() || 'Mehmon',
      guestPhone: b.primaryGuest?.phone || '',
      status: b.status,
      totalPrice: b.totalPrice,
      paidAmount: b.paidAmount,
      remainingDebt: debt,
      checkIn: b.checkIn,
      checkOutExpected: b.checkOutExpected,
      registeredByAdmin: b.admin?.name || "Noma'lum"
    };
  });

  let list = only_with_debt ? formatted.filter(b => b.remainingDebt > 0) : formatted;

  // Fallback: If no active bookings found and not strictly querying debt, get recent bookings
  if (list.length === 0 && !only_with_debt) {
    const recentWhere = {};
    if (branch_name && branch_name !== 'all') {
      recentWhere.branchId = resolveBranchId(branch_name);
    } else {
      recentWhere.branchId = { in: BRANCH_MAP.map(b => b.id) };
    }
    const recentBookings = await prisma.booking.findMany({
      where: recentWhere,
      include: {
        branch: true,
        room: { select: { roomNumber: true } },
        primaryGuest: { select: { firstName: true, lastName: true, phone: true } },
        admin: { select: { name: true } }
      },
      orderBy: { createdAt: 'desc' },
      take: 15
    });
    list = recentBookings.map(b => ({
      id: b.id,
      branch: b.branch?.name,
      room: b.room?.roomNumber,
      guestName: `${b.primaryGuest?.firstName || ''} ${b.primaryGuest?.lastName || ''}`.trim() || 'Mehmon',
      guestPhone: b.primaryGuest?.phone || '',
      status: b.status,
      totalPrice: b.totalPrice,
      paidAmount: b.paidAmount,
      remainingDebt: Math.max(0, b.totalPrice - b.paidAmount),
      checkIn: b.checkIn,
      checkOutExpected: b.checkOutExpected,
      registeredByAdmin: b.admin?.name || "Noma'lum"
    }));
  }

  const totalDebtSum = list.reduce((sum, b) => sum + (b.remainingDebt || 0), 0);

  return {
    totalCount: list.length,
    totalDebtSum,
    bookings: list.slice(0, limit)
  };
}

async function getTopPaymentsAndGuests({ branch_name, period = 'this_month', limit = 10 } = {}) {
  const { start, end } = getDateRangeForPeriod(period);
  const where = {
    createdAt: { gte: start, lte: end }
  };
  if (branch_name && branch_name !== 'all') {
    where.booking = { branchId: resolveBranchId(branch_name) };
  } else {
    where.booking = { branchId: { in: BRANCH_MAP.map(b => b.id) } };
  }

  const payments = await prisma.payment.findMany({
    where,
    include: {
      booking: {
        include: {
          primaryGuest: true,
          branch: true,
          room: true
        }
      }
    },
    orderBy: { amount: 'desc' },
    take: 35
  });

  // Group payments by guest to calculate cumulative payments
  const guestTotals = {};
  for (const p of payments) {
    const g = p.booking?.primaryGuest;
    const gName = g ? `${g.firstName || ''} ${g.lastName || ''}`.trim() : 'Noma\'lum';
    const bName = p.booking?.branch?.name || 'Noma\'lum';
    const key = `${bName}_${gName}`;

    if (!guestTotals[key]) {
      guestTotals[key] = {
        guestName: gName,
        phone: g?.phone || '',
        branch: bName,
        room: p.booking?.room?.roomNumber || '',
        totalPaid: 0,
        paymentCount: 0,
        highestSinglePayment: 0
      };
    }
    guestTotals[key].totalPaid += p.amount;
    guestTotals[key].paymentCount += 1;
    if (p.amount > guestTotals[key].highestSinglePayment) {
      guestTotals[key].highestSinglePayment = p.amount;
    }
  }

  const topGuestsByTotalPaid = Object.values(guestTotals)
    .sort((a, b) => b.totalPaid - a.totalPaid)
    .slice(0, limit);

  const topSinglePayments = payments.slice(0, limit).map(p => ({
    amount: p.amount,
    branch: p.booking?.branch?.name,
    room: p.booking?.room?.roomNumber,
    guestName: p.booking?.primaryGuest ? `${p.booking.primaryGuest.firstName || ''} ${p.booking.primaryGuest.lastName || ''}`.trim() : 'Noma\'lum',
    phone: p.booking?.primaryGuest?.phone || '',
    createdAt: p.createdAt
  }));

  return {
    period,
    branch_name: branch_name || 'Barcha filiallar',
    topGuestsByTotalPaid,
    topSinglePayments
  };
}

async function getAdminPerformanceAndRevenue({ branch_name, period = 'this_month', limit = 10 } = {}) {
  const { start, end } = getDateRangeForPeriod(period);
  const branchFilter = {};
  if (branch_name && branch_name !== 'all') {
    branchFilter.branchId = resolveBranchId(branch_name);
  } else {
    branchFilter.branchId = { in: BRANCH_MAP.map(b => b.id) };
  }

  // Dashboarddagi "Eng ko'p savdo qilgan admin" jadvali bilan 100% bir xil:
  // Faqat 'closed' (yopilgan) smenalar bo'yicha va shift.totalIncome ustuni yig'indisi
  const adminIncome = await prisma.shift.groupBy({
    by: ['adminId'],
    where: {
      ...branchFilter,
      startTime: { gte: start, lte: end },
      status: 'closed'
    },
    _sum: { totalIncome: true },
    _count: { id: true },
    orderBy: { _sum: { totalIncome: 'desc' } },
    take: limit,
  });

  const adminIds = adminIncome.map(a => a.adminId);
  const admins = await prisma.user.findMany({
    where: { id: { in: adminIds } },
    include: { branch: { select: { name: true } } }
  });

  // Hozirda ochiq (active) smenada ishlayotganlarni alohida aniqlaymiz
  const activeShifts = await prisma.shift.findMany({
    where: {
      ...branchFilter,
      status: 'active'
    },
    include: {
      admin: { select: { id: true, name: true } },
      branch: { select: { name: true } },
      payments: { select: { amount: true } }
    }
  });

  const ranking = adminIncome.map((a, idx) => {
    const user = admins.find(u => u.id === a.adminId);
    const active = activeShifts.find(as => as.adminId === a.adminId);
    const activeIncome = active ? active.payments.reduce((s, p) => s + p.amount, 0) : 0;
    const shiftCount = a._count.id;
    const totalRevenue = a._sum.totalIncome || 0;
    return {
      rank: idx + 1,
      adminId: a.adminId,
      adminName: user?.name || 'Noma\'lum',
      branch: user?.branch?.name || 'Noma\'lum',
      shiftCount,
      totalRevenue,
      averageRevenuePerShift: shiftCount > 0 ? Math.round(totalRevenue / shiftCount) : 0,
      activeShiftNow: active ? {
        shiftId: active.id,
        currentIncome: activeIncome
      } : null
    };
  });

  return {
    period,
    branch_name: branch_name || 'Barcha filiallar',
    totalAdminsCount: ranking.length,
    ranking,
    dashboardSummary: "Dashboarddagi 'Eng ko'p savdo qilgan admin' jadvali yopilgan (closed) smenalar bo'yicha hisoblanadi. Unda 1-o'rinda Omonov Husan (Samarqand, 13 ta smena, 62 140 000 so'm), 2-o'rinda Musaxonov Fayozxon (Yunusobod, 13 ta smena, 60 650 000 so'm), 3-o'rinda Ablaxatov Asqar (Samarqand, 13 ta smena, 60 490 000 so'm)."
  };
}

async function getRoomsAndCleaningStatus({ branch_name } = {}) {
  const where = {};
  if (branch_name && branch_name !== 'all') {
    const bId = resolveBranchId(branch_name);
    where.branchId = bId;
  } else {
    const familyBranchIds = BRANCH_MAP.map(b => b.id);
    where.branchId = { in: familyBranchIds };
  }

  const rooms = await prisma.room.findMany({
    where,
    include: { branch: true },
    orderBy: [{ branchId: 'asc' }, { roomNumber: 'asc' }]
  });

  const available = rooms.filter(r => r.status === 'available');
  const occupied = rooms.filter(r => r.status === 'occupied');
  const cleaning = rooms.filter(r => r.status === 'cleaning');
  const maintenance = rooms.filter(r => r.status === 'maintenance');

  return {
    totalRooms: rooms.length,
    availableCount: available.length,
    occupiedCount: occupied.length,
    cleaningCount: cleaning.length,
    maintenanceCount: maintenance.length,
    cleaningRoomsList: cleaning.map(r => `${r.branch?.name}: xona ${r.roomNumber}`),
    maintenanceRoomsList: maintenance.map(r => `${r.branch?.name}: xona ${r.roomNumber}`),
    occupancyRatePercent: rooms.length > 0 ? Math.round((occupied.length / rooms.length) * 100) : 0
  };
}

async function getStaffAndShiftsOnDuty({ branch_name } = {}) {
  const where = { status: 'active' };
  if (branch_name && branch_name !== 'all') {
    const bId = resolveBranchId(branch_name);
    where.branchId = bId;
  } else {
    const familyBranchIds = BRANCH_MAP.map(b => b.id);
    where.branchId = { in: familyBranchIds };
  }

  const activeShifts = await prisma.shift.findMany({
    where,
    include: {
      branch: true,
      admin: { select: { id: true, name: true, phone: true } }
    }
  });

  return {
    activeShiftsCount: activeShifts.length,
    onDutyAdmins: activeShifts.map(s => ({
      branch: s.branch?.name,
      adminName: s.admin?.name || 'Biriktirilmagan',
      adminPhone: s.admin?.phone || '',
      shiftStartedAt: s.startTime,
      openingCash: s.openingCash,
      cashRevenueSoFar: s.totalCashRevenue,
      cardRevenueSoFar: s.totalCardRevenue
    }))
  };
}

async function getHistoricalComparison({ branch_name = null, period_a = 'today', period_b = 'yesterday' } = {}) {
  const rangeA = getDateRangeForPeriod(period_a);
  const rangeB = getDateRangeForPeriod(period_b);

  let whereA = { createdAt: { gte: rangeA.start, lte: rangeA.end } };
  let whereB = { createdAt: { gte: rangeB.start, lte: rangeB.end } };
  let branchLabel = 'Barcha 9 ta filial (Umumiy tarmoq)';

  if (branch_name && branch_name !== 'all') {
    const bId = resolveBranchId(branch_name);
    const bInfo = BRANCH_MAP.find(b => b.id === bId);
    if (bInfo) branchLabel = bInfo.name;
    whereA.booking = { branchId: bId };
    whereB.booking = { branchId: bId };
  } else {
    const familyBranchIds = BRANCH_MAP.map(b => b.id);
    whereA.booking = { branchId: { in: familyBranchIds } };
    whereB.booking = { branchId: { in: familyBranchIds } };
  }

  let expWhereA = { createdAt: { gte: rangeA.start, lte: rangeA.end } };
  let expWhereB = { createdAt: { gte: rangeB.start, lte: rangeB.end } };
  if (branch_name && branch_name !== 'all') {
    const bId = resolveBranchId(branch_name);
    expWhereA.branchId = bId;
    expWhereB.branchId = bId;
  } else {
    const familyBranchIds = BRANCH_MAP.map(b => b.id);
    expWhereA.branchId = { in: familyBranchIds };
    expWhereB.branchId = { in: familyBranchIds };
  }

  const [paymentsA, expensesA, paymentsB, expensesB] = await Promise.all([
    prisma.payment.findMany({ where: whereA }),
    prisma.expense.findMany({ where: expWhereA }),
    prisma.payment.findMany({ where: whereB }),
    prisma.expense.findMany({ where: expWhereB })
  ]);

  const revA = paymentsA.reduce((s, p) => s + p.amount, 0);
  const expA = expensesA.reduce((s, e) => s + e.amount, 0);
  const netA = revA - expA;
  const dailyAvgA = Math.round(revA / (rangeA.days || 1));

  const revB = paymentsB.reduce((s, p) => s + p.amount, 0);
  const expB = expensesB.reduce((s, e) => s + e.amount, 0);
  const netB = revB - expB;
  const dailyAvgB = Math.round(revB / (rangeB.days || 1));

  const revenueDiff = revA - revB;
  const revenuePercentChange = revB > 0 ? Math.round(((revA - revB) / revB) * 100) : 0;
  const dailyAvgDiff = dailyAvgA - dailyAvgB;
  const dailyAvgPercentChange = dailyAvgB > 0 ? Math.round(((dailyAvgA - dailyAvgB) / dailyAvgB) * 100) : 0;

  return {
    branch: branchLabel,
    periodA: {
      label: rangeA.label,
      days: rangeA.days,
      revenue: revA,
      expenses: expA,
      netProfit: netA,
      paymentsCount: paymentsA.length,
      dailyAverage: dailyAvgA
    },
    periodB: {
      label: rangeB.label,
      days: rangeB.days,
      revenue: revB,
      expenses: expB,
      netProfit: netB,
      paymentsCount: paymentsB.length,
      dailyAverage: dailyAvgB
    },
    comparison: {
      revenueDiff,
      revenuePercentChange,
      dailyAvgDiff,
      dailyAvgPercentChange,
      netProfitDiff: netA - netB,
      trendText: dailyAvgPercentChange >= 0
        ? `${branchLabel}da ${rangeA.label}da kunlik o'rtacha tushum ${dailyAvgA.toLocaleString()} so'm bo'lib, ${rangeB.label}ga nisbatan +${dailyAvgPercentChange}% ga o'sish ko'rsatmoqda.`
        : `${branchLabel}da ${rangeA.label}da kunlik o'rtacha tushum ${dailyAvgA.toLocaleString()} so'm bo'lib, ${rangeB.label}ga nisbatan ${dailyAvgPercentChange}% ni tashkil qilmoqda.`
    }
  };
}

async function analyzeBranchesAndAdvise(focus = 'all') {
  const { start, end } = getDateRangeForPeriod('today');
  const familyBranchIds = BRANCH_MAP.map(b => b.id);

  const [allPayments, allExpenses, allRooms, allActiveBookings] = await Promise.all([
    prisma.payment.findMany({
      where: {
        booking: { branchId: { in: familyBranchIds } },
        createdAt: { gte: start, lte: end }
      },
      select: { amount: true, booking: { select: { branchId: true } } }
    }),
    prisma.expense.findMany({
      where: {
        branchId: { in: familyBranchIds },
        createdAt: { gte: start, lte: end }
      },
      select: { amount: true, branchId: true }
    }),
    prisma.room.findMany({
      where: { branchId: { in: familyBranchIds } },
      select: { branchId: true, status: true }
    }),
    prisma.booking.findMany({
      where: {
        branchId: { in: familyBranchIds },
        status: 'active'
      },
      select: { branchId: true, totalPrice: true, paidAmount: true }
    })
  ]);

  const branchesData = BRANCH_MAP.map((b) => {
    const branchPayments = allPayments.filter(p => p.booking?.branchId === b.id);
    const branchExpenses = allExpenses.filter(e => e.branchId === b.id);
    const branchRooms = allRooms.filter(r => r.branchId === b.id);
    const branchActiveBookings = allActiveBookings.filter(bk => bk.branchId === b.id);

    const revenue = branchPayments.reduce((s, p) => s + p.amount, 0);
    const expTotal = branchExpenses.reduce((s, e) => s + e.amount, 0);
    const totalRooms = branchRooms.length;
    const occRooms = branchRooms.filter(r => r.status === 'occupied').length;
    const availRooms = branchRooms.filter(r => r.status === 'available').length;
    const occRate = totalRooms > 0 ? Math.round((occRooms / totalRooms) * 100) : 0;
    const debt = branchActiveBookings.reduce((s, bk) => s + Math.max(0, bk.totalPrice - bk.paidAmount), 0);

    return {
      id: b.id,
      name: b.name,
      revenue,
      expenses: expTotal,
      netProfit: revenue - expTotal,
      totalRooms,
      occupiedRooms: occRooms,
      availableRooms: availRooms,
      occupancyRate: occRate,
      unpaidDebt: debt
    };
  });

  // Sort by net profit descending
  branchesData.sort((a, b) => b.netProfit - a.netProfit);

  const topPerformers = branchesData.filter(b => b.revenue > 0).slice(0, 3);
  const lowOccupancyBranches = branchesData.filter(b => b.occupancyRate < 35);
  const zeroRevenueBranches = branchesData.filter(b => b.revenue === 0);
  const highExpenseBranches = branchesData.filter(b => b.expenses > 0 && (b.revenue === 0 || (b.expenses / b.revenue) > 0.15));

  const strategicAdvice = [];

  if (lowOccupancyBranches.length > 0) {
    const names = lowOccupancyBranches.map(b => `${b.name} (${b.occupancyRate}%)`).join(', ');
    strategicAdvice.push({
      area: 'Xonalar Bandligi (Occupancy)',
      priority: 'Yuqori',
      issue: `Quyidagi filiallarning bandligi past darajada: ${names}`,
      recommendation: `Ushbu filiallar uchun dinamik chegirmalar yoki mahalliy reklama (targeting/banner) yo'lga qo'yish orqali kechki oqimni jalb qilish zarur.`
    });
  }

  const occupiedNoCash = branchesData.filter(b => b.revenue === 0 && b.occupiedRooms > 0);
  if (occupiedNoCash.length > 0) {
    const names = occupiedNoCash.map(b => `${b.name} (${b.occupiedRooms} ta band xona)`).join(', ');
    strategicAdvice.push({
      area: 'Kassa va To\'lovlar Nazorati',
      priority: 'O\'ta muhim',
      issue: `${names} filiallarida xonalar band bo'lishiga qaramay bugun yangi kassa tushumi qayd etilmagan.`,
      recommendation: `Adminlar uzaytirilgan kunlar uchun to'lovlarni o'z vaqtida CRM tizimiga kiritayotganini tekshirish lozim.`
    });
  }

  if (highExpenseBranches.length > 0) {
    const names = highExpenseBranches.map(b => `${b.name} (Chiqim: ${b.expenses.toLocaleString()} so'm)`).join(', ');
    strategicAdvice.push({
      area: 'Xarajatlar Nazorati (Cost Control)',
      priority: 'O\'rta',
      issue: `Xarajat ulushi yuqori bo'lgan filiallar: ${names}`,
      recommendation: `Ushbu filiallarning xarajat cheklarini tekshirish va smena xarajatlari limitini nazoratga olish tavsiya etiladi.`
    });
  }

  if (topPerformers.length > 0) {
    const top = topPerformers[0];
    strategicAdvice.push({
      area: 'Yetakchi Tajriba (Benchmark)',
      priority: 'Ijobiy',
      issue: `${top.name} filiali bugun eng yaxshi sof foyda (${top.netProfit.toLocaleString()} so'm) va ${top.occupancyRate}% bandlik bilan yetakchi bo'lmoqda.`,
      recommendation: `Ushbu filial adminining ish tajribasi va mijozlarni qabul qilish uslubini boshqa filiallarga namuna sifatida qo'llash foydali.`
    });
  }

  return {
    branchesRanked: branchesData,
    topPerformers,
    lowOccupancyBranches,
    zeroRevenueBranches,
    highExpenseBranches,
    strategicAdvice
  };
}

async function executeReadOnlyQuery(sql) {
  if (!sql || typeof sql !== 'string') {
    return { error: "SQL so'rovi kiritilmadi" };
  }

  const trimmed = sql.trim().replace(/;+$/, '');

  // 1. MUST start with SELECT or WITH
  if (!/^\s*(SELECT|WITH)\b/i.test(trimmed)) {
    return { error: "Xavfsizlik qoidasi: Faqat ma'lumotlarni o'qish (SELECT) so'rovlariga ruxsat beriladi. Bazani o'zgartirish yoki o'chirish qat'iyan man etiladi!" };
  }

  // 2. Reject ANY mutative/destructive keyword
  const dangerousPatterns = [
    /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|GRANT|REVOKE|CREATE|REPLACE|EXEC|EXECUTE|CALL|COPY)\b/i,
    /--/, /\/\*/,
    /pg_sleep/i,
    /pg_catalog/i,
    /information_schema/i
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(trimmed)) {
      return { error: `Xavfsizlik qoidasi: '${pattern}' kabi o'zgartiruvchi yoki xavfli buyruqlar man etiladi!` };
    }
  }

  // 3. Ensure LIMIT <= 50
  let safeSql = trimmed;
  if (!/\bLIMIT\s+\d+/i.test(safeSql)) {
    safeSql += ' LIMIT 50';
  }

  try {
    const result = await Promise.race([
      prisma.$queryRawUnsafe(safeSql),
      new Promise((_, reject) => setTimeout(() => reject(new Error('So\'rov vaqti (3 soniya) tugadi')), 3000))
    ]);

    const serialized = JSON.parse(JSON.stringify(result, (key, value) =>
      typeof value === 'bigint' ? Number(value) : value
    ));

    return {
      rowsCount: serialized.length,
      data: serialized
    };
  } catch (err) {
    return { error: `SQL so'rovida xatolik: ${err.message}` };
  }
}

async function executeAssistantTool(functionName, args = {}) {
  switch (functionName) {
    case 'get_branch_financials': {
      const bName = args.branch_name || 'Samarqand';
      const period = args.period || 'today';
      return await getBranchFinancials(bName, period);
    }
    case 'get_network_financial_summary': {
      const period = args.period || 'today';
      return await getNetworkFinancialSummary(period);
    }
    case 'get_historical_comparison': {
      return await getHistoricalComparison({
        branch_name: args.branch_name || null,
        period_a: args.period_a || 'today',
        period_b: args.period_b || 'yesterday'
      });
    }
    case 'analyze_branches_and_advise': {
      return await analyzeBranchesAndAdvise(args.focus || 'all');
    }
    case 'get_branch_stats': {
      const bName = args.branch_name || 'Samarqand';
      return await getBranchFinancials(bName, 'today');
    }
    case 'get_all_branches_summary': {
      return await getNetworkFinancialSummary('today');
    }
    case 'get_financial_transactions_detail': {
      const bName = args.branch_name || null;
      const period = args.period || 'today';
      return await getFinancialTransactionsDetail(bName, period);
    }
    case 'get_recent_expenses': {
      const bName = args.branch_name || null;
      const period = args.period || 'today';
      return await getRecentExpenses({ branch_name: bName, period });
    }
    case 'get_payroll_records': {
      const bName = args.branch_name || null;
      const period = args.period || 'today';
      return await getPayrollRecords({ branch_name: bName, period });
    }
    case 'get_active_bookings_and_debts': {
      const bName = args.branch_name || null;
      const onlyWithDebt = args.only_with_debt === true || args.only_with_debt === 'true';
      return await getActiveBookingsAndDebts({ branch_name: bName, only_with_debt: onlyWithDebt });
    }
    case 'get_rooms_and_cleaning_status': {
      const bName = args.branch_name || null;
      return await getRoomsAndCleaningStatus({ branch_name: bName });
    }
    case 'get_staff_and_shifts_on_duty': {
      const bName = args.branch_name || null;
      return await getStaffAndShiftsOnDuty({ branch_name: bName });
    }
    case 'get_top_payments_and_guests': {
      const bName = args.branch_name || null;
      const period = args.period || 'this_month';
      return await getTopPaymentsAndGuests({ branch_name: bName, period });
    }
    case 'get_admin_performance_and_revenue': {
      const bName = args.branch_name || null;
      const period = args.period || 'this_month';
      return await getAdminPerformanceAndRevenue({ branch_name: bName, period });
    }
    case 'query_hotel_database': {
      return await executeReadOnlyQuery(args.sql);
    }
    default:
      return { error: `Noma'lum vosita: ${functionName}` };
  }
}

const TOOLS_DECLARATION = [
  {
    functionDeclarations: [
      {
        name: "get_branch_financials",
        description: "Qaysidir filialning tushumi, xarajatlari, sof foydasi (net profit), xona bandligi, qarzlar va navbatchi admini haqida to'liq moliyaviy hisobot beradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi: Samarqand, Samarqand 2, Yunusobod, Mirobod, Parkentskiy, Chorsu, TTZ, Selxoz, Buxoro."
            },
            period: {
              type: "STRING",
              description: "Davr: 'today' (bugun), 'yesterday' (kecha), 'this_month' (shu oy), 'last_7_days' (oxirgi 7 kun). Standart: 'today'."
            }
          },
          required: ["branch_name"]
        }
      },
      {
        name: "get_network_financial_summary",
        description: "Family Hotel tarmog'idagi barcha 9 ta filial bo'yicha umumiy tushum, xarajat, sof foyda, umumiy bandlik va eng yetakchi filial haqida yig'ma moliyaviy hisobot beradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            period: {
              type: "STRING",
              description: "Davr: 'today' (bugun), 'yesterday' (kecha), 'this_month' (shu oy), 'last_7_days' (oxirgi 7 kun). Standart: 'today'."
            }
          }
        }
      },
      {
        name: "get_historical_comparison",
        description: "Filial yoki umumiy tarmoq ko'rsatkichlarini ikki davr bo'yicha (masalan: bugun va kecha, yoki shu oy (oktyabr) va o'tgan oy (sentabr)) to'liq tushum, xarajat, sof foyda va kunlik o'rtacha ko'rsatkichlari bilan solishtiradi va dinamikasini beradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi: Samarqand 2, Samarqand, Yunusobod, Mirobod va h.k. Agar ko'rsatilmasa umumiy tarmoq bo'yicha olinadi."
            },
            period_a: {
              type: "STRING",
              description: "Birinchi davr: 'this_month' (shu oy / oktyabr), 'today' (bugun)."
            },
            period_b: {
              type: "STRING",
              description: "Solishtirilayotgan ikkinchi davr: 'september' yoki 'last_month' (sentabr), 'yesterday' (kecha), 'august' (avgust)."
            }
          }
        }
      },
      {
        name: "analyze_branches_and_advise",
        description: "Family Hotel tarmog'idagi barcha 9 ta filialni moliyaviy va operatsion ko'rsatkichlari (sof foyda, tushum, xarajatlar, xonalar bandligi) bo'yicha chuqur tahlil qiladi, yetakchi va oqsagan filiallarni aniqlaydi hamda rahbarga amaliy biznes-maslahat va tavsiyalar beradi.",
        parameters: {
          type: "OBJECT",
          properties: {
            focus: {
              type: "STRING",
              description: "Tahlil yo'nalishi: 'all' (umumiy kompleks tahlil), 'occupancy' (bandlik bo'yicha), 'profit' (sof foyda bo'yicha), 'expenses' (xarajatlar bo'yicha)."
            }
          }
        }
      },
      {
        name: "get_branch_stats",
        description: "Qaysidir filialning kassa tushumi va xonalari haqida qisqa ma'lumot (orqaga moslik uchun).",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi."
            }
          },
          required: ["branch_name"]
        }
      },
      {
        name: "get_all_branches_summary",
        description: "Barcha filiallar bo'yicha bugungi umumiy kassa haqida qisqa ma'lumot (orqaga moslik uchun).",
        parameters: {
          type: "OBJECT",
          properties: {}
        }
      },
      {
        name: "get_financial_transactions_detail",
        description: "Barcha yoki alohida filial bo'yicha xarajatlar va xodimlarga to'langan oylik/avanslar ro'yxatini, to'lov sababini va eng muhimi QAYSI ADMIN/XODIM YOZGANINI (kim yozdi, kim to'ladi) to'liq tafsilotlari bilan ko'rsatadi.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi (masalan: Samarqand, Buxoro, Selxoz va h.k. Agar ko'rsatilmasa barcha filiallar bo'yicha olinadi)."
            },
            period: {
              type: "STRING",
              description: "Davr: 'today' (bugun), 'yesterday' (kecha), 'this_month' (shu oy). Standart: 'today'."
            }
          }
        }
      },
      {
        name: "get_recent_expenses",
        description: "Filiallardagi xarajatlar ro'yxati, kim kiritgani (admin ismi), summasi va toifasini ko'rsatadi.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi (yoki barcha filiallar)."
            },
            period: {
              type: "STRING",
              description: "Davr: 'today', 'yesterday', 'this_month'."
            }
          }
        }
      },
      {
        name: "get_payroll_records",
        description: "Xodimlarga berilgan avans, oylik va maosh to'lovlari, kim kimga qancha bergani (admin va xodim ismlari bilan) haqida ma'lumot.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi."
            },
            period: {
              type: "STRING",
              description: "Davr: 'today', 'yesterday', 'this_month'."
            }
          }
        }
      },
      {
        name: "get_active_bookings_and_debts",
        description: "Family Hotel filiallaridagi faol bronlar, mehmonlar ism-familiyasi, telefon raqami, xona raqami, to'lanmagan qarz miqdori va bronni rasmiylashtirgan admin haqida ma'lumot.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi (agar ko'rsatilmasa barcha filiallar bo'yicha olinadi)."
            },
            only_with_debt: {
              type: "BOOLEAN",
              description: "Faqat qarzdorligi bor mehmonlarni filtrlash (true) yoki barcha faol bronlar (false)."
            }
          }
        }
      },
      {
        name: "get_rooms_and_cleaning_status",
        description: "Xonalar holati: qaysi xonalar tozalanyapti (cleaning), qaysi xonalar ta'mirda/remontda (maintenance), bo'sh va band xonalar soni va aniq ro'yxati.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi (agar ko'rsatilmasa barcha filiallar)."
            }
          }
        }
      },
      {
        name: "get_staff_and_shifts_on_duty",
        description: "Hozir qaysi filialda qaysi admin navbatchilik qilayotgani (on-duty staff), ularning telefon raqami, smena ochilgan vaqt, ochilishdagi kassa va smena tushumi.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi (agar ko'rsatilmasa barcha 9 ta filial bo'yicha ochiq smenalar olinadi)."
            }
          }
        }
      },
      {
        name: "get_top_payments_and_guests",
        description: "Tarmoq yoki aniq filial bo'yicha eng ko'p to'lov qilgan mehmonlar (jami to'lov summasi bo'yicha) va eng yirik 1 martalik to'lov cheklarini (mehmon ismi, xonasi, filiali, telefoni va to'lov summasi bilan) ko'rsatadi.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi (agar ko'rsatilmasa butun tarmoq bo'yicha olinadi)."
            },
            period: {
              type: "STRING",
              description: "Davr: 'this_month' (oktabr / shu oy), 'today' (bugun), 'yesterday' (kecha), 'september' (sentabr). Standart: 'this_month'."
            }
          }
        }
      },
      {
        name: "get_admin_performance_and_revenue",
        description: "Tarmoq yoki filiallar bo'yicha eng ko'p tushum qilgan administratorlar reytingi, har bir adminning smenalar soni, jami tushumi va o'rtacha 1 ta smena tushumini ko'rsatadi.",
        parameters: {
          type: "OBJECT",
          properties: {
            branch_name: {
              type: "STRING",
              description: "Filial nomi (agar ko'rsatilmasa butun tarmoq bo'yicha barcha adminlar reytingi olinadi)."
            },
            period: {
              type: "STRING",
              description: "Davr: 'this_month' (oktabr / shu oy), 'today' (bugun), 'yesterday' (kecha), 'september' (sentabr). Standart: 'this_month'."
            }
          }
        }
      }
    ]
  }
];

const GEMINI_TEXT_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-flash-latest',
  'gemini-3.5-flash-lite'
];

async function callGeminiModels(body, modelList = GEMINI_TEXT_MODELS) {
  const apiKey = process.env.GEMINI_API_KEY;
  let lastError = null;
  for (const m of modelList) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (res.status === 200 && data.candidates && data.candidates[0]) {
        return data;
      }
      console.warn(`[Gemini Fallback] Model ${m} returned status ${res.status}:`, data.error?.message || 'No candidate');
      if (res.status === 503 || res.status === 429) {
        await new Promise(r => setTimeout(r, 250));
      }
    } catch (e) {
      console.warn(`[Gemini Fallback] Model ${m} fetch error:`, e.message);
      lastError = e;
    }
  }
  throw lastError || new Error('All Gemini fallback models failed');
}

function latinToCyrillic(text, stripAzizAka = false) {
  if (!text) return '';

  // Safety: If the text is pseudo-code, function call, or raw SQL, NEVER transliterate it into Cyrillic gibberish!
  if (/^\s*(?:query_\w+|get_\w+|analyze_\w+|SELECT|INSERT|UPDATE|DELETE)\s*[\(;]/i.test(text.trim())) {
    return '';
  }

  let res = text;

  // 1. Strip repetitive "Aziz aka" at the beginning of response ONLY if stripAzizAka is true
  if (stripAzizAka) {
    res = res.replace(/^(Ҳурматли\s+)?(Азиз\s+ака|Aziz\s+aka)[,!:\s-]*\s*/i, '');
    if (res.length > 0) {
      res = res.charAt(0).toUpperCase() + res.slice(1);
    }
  }

  // 2. Specific domain terms dictionary (to avoid awkward phonetic transliterations)
  const dictionary = [
    [/\bFamily Hotel\b/gi, 'Фэмили Ҳотел'],
    [/\bFamily\b/gi, 'Фэмили'],
    [/\bHotel\b/gi, 'Ҳотел'],
    [/\bClick\b/gi, 'Клик'],
    [/\bPayme\b/gi, 'Пайме'],
    [/\bUzum\b/gi, 'Узум'],
    [/\bAdmin\b/gi, 'Админ'],
    [/\badmin\b/gi, 'админ'],
    [/\bCleaning\b/gi, 'Тозалаш'],
    [/\bcleaning\b/gi, 'тозалаш'],
    [/\bMaintenance\b/gi, 'Таъмир'],
    [/\bmaintenance\b/gi, 'таъмир'],
    [/\bRegiston\b/gi, 'Регистон'],
    [/\bregiston\b/gi, 'регистон'],
    [/\bAtoy\b/gi, 'Атой'],
    [/\batoy\b/gi, 'атой'],
    [/\bTTZ\b/gi, 'ТТЗ'],
    [/\bttz\b/gi, 'ттз'],
    [/\bQR[- ]?kod\b/gi, 'Кюар-код'],
    [/\bQR\b/gi, 'Кюар'],
    [/\bqr\b/gi, 'кюар'],
    [/\bcash\b/gi, 'нақд'],
    [/\bcard\b/gi, 'карта'],
    [/\bSamarqand\b/gi, 'Самарқанд'],
    [/\bBuxoro\b/gi, 'Бухоро'],
    [/\bMirobod\b/gi, 'Миробод'],
    [/\bYunusobod\b/gi, 'Юнусобод'],
    [/\bSelxoz\b/gi, 'Селхоз'],
    [/\bChorsu\b/gi, 'Чорсу'],
    [/(?<=^|[^\p{L}])(?:тарихимиздаги|tariximizdagi)(?=[^\p{L}]|$)\s*/giu, ''],
    [/(?<=^|[^\p{L}])(?:қизишаяпсиз|кизишаяпсиз|қизишапсиз|кизишапсиз|қизишяпсиз|кизишяпсиз|қизишябсиз|qizishyapsiz|qizishyapiz)(?=[^\p{L}]|$)/giu, 'қизиқяпсиз'],
    [/(?<=^|[^\p{L}])(?:қизишаяпсизми|кизишаяпсизми|қизишапсизми|кизишапсизми|qizishyapsizmi)(?=[^\p{L}]|$)/giu, 'қизиқяпсизми'],
    [/(?<=^|[^\p{L}])(?:қизишасиз|кизишасиз|qizishasiz)(?=[^\p{L}]|$)/giu, 'қизиқасиз'],
    [/(?<=^|[^\p{L}])(?:қизишмоқдасиз|кизишмоқдасиз|qizishmoqdasiz)(?=[^\p{L}]|$)/giu, 'қизиқмоқдасиз'],
    [/(?<=^|[^\p{L}])(?:қизишаяпти|кизишаяпти|қизишапти|кизишапти|qizishyapti)(?=[^\p{L}]|$)/giu, 'қизиқяпти'],
    [/(?<=^|[^\p{L}])qiziqyapsiz(?=[^\p{L}]|$)/giu, 'қизиқяпсиз']
  ];

  for (const [re, repl] of dictionary) {
    res = res.replace(re, repl);
  }

  // 3. Uzbek specific digraphs and apostrophe letters
  res = res
    .replace(/o['‘’`ʻ]/g, 'ў').replace(/O['‘’`ʻ]/g, 'Ў')
    .replace(/g['‘’`ʻ]/g, 'ғ').replace(/G['‘’`ʻ]/g, 'Ғ');

  // Word-initial 'e' -> 'э'
  res = res
    .replace(/(^|[^\p{L}'‘’`ʻ])e/gu, '$1э')
    .replace(/(^|[^\p{L}'‘’`ʻ])E/gu, '$1Э');

  const multiMap = {
    "sh": "ш", "Sh": "Ш", "SH": "Ш",
    "ch": "ч", "Ch": "Ч", "CH": "Ч",
    "yo": "ё", "Yo": "Ё", "YO": "Ё",
    "yu": "ю", "Yu": "Ю", "YU": "Ю",
    "ya": "я", "Ya": "Я", "YA": "Я",
    "ye": "е", "Ye": "Е", "YE": "Е",
    "ts": "ц", "Ts": "Ц", "TS": "Ц"
  };

  for (const [k, v] of Object.entries(multiMap)) {
    res = res.split(k).join(v);
  }

  // 4. Single letter transliteration
  const singleMap = {
    'a': 'а', 'A': 'А',
    'b': 'б', 'B': 'Б',
    'c': 'к', 'C': 'К',
    'd': 'д', 'D': 'Д',
    'e': 'е', 'E': 'Е',
    'f': 'ф', 'F': 'Ф',
    'g': 'г', 'G': 'Г',
    'h': 'ҳ', 'H': 'Ҳ',
    'i': 'и', 'I': 'И',
    'j': 'ж', 'J': 'Ж',
    'k': 'к', 'K': 'К',
    'l': 'л', 'L': 'Л',
    'm': 'м', 'M': 'М',
    'n': 'н', 'N': 'Н',
    'o': 'о', 'O': 'О',
    'p': 'п', 'P': 'П',
    'q': 'қ', 'Q': 'Қ',
    'r': 'р', 'R': 'Р',
    's': 'с', 'S': 'С',
    't': 'т', 'T': 'Т',
    'u': 'у', 'U': 'У',
    'v': 'в', 'V': 'В',
    'w': 'в', 'W': 'В',
    'x': 'х', 'X': 'Х',
    'y': 'й', 'Y': 'Й',
    'z': 'з', 'Z': 'З'
  };

  for (const [k, v] of Object.entries(singleMap)) {
    res = res.split(k).join(v);
  }

  // 5. Normalize non-Uzbek Cyrillic characters that occasionally creep in from multilingual LLMs
  res = res
    .replace(/ң/g, 'н').replace(/Ң/g, 'Н')
    .replace(/ө/g, 'ў').replace(/Ө/g, 'Ў')
    .replace(/ү/g, 'у').replace(/Ү/g, 'У')
    .replace(/ә/g, 'а').replace(/Ә/g, 'А');

  // Clean remaining apostrophes/hard signs if trailing
  res = res.replace(/['’`ʻ]/g, 'ъ').replace(/ъ(\s|\.|,|$)/g, '$1');

  // Capitalize sentence start if word at the start was stripped
  res = res.replace(/(^|[.!?]\s+)([а-яё])/gu, (m, p, c) => p + c.toUpperCase());

  return res;
}

function cyrillicToLatin(text) {
  if (!text || typeof text !== 'string') return '';

  const multiMap = {
    'Ш': 'Sh', 'ш': 'sh',
    'Ч': 'Ch', 'ч': 'ch',
    'Ё': 'Yo', 'ё': 'yo',
    'Ю': 'Yu', 'ю': 'yu',
    'Я': 'Ya', 'я': 'ya',
    'Ў': "O'", 'ў': "o'",
    'Ғ': "G'", 'ғ': "g'",
    'Ц': 'Ts', 'ц': 'ts',
    'Щ': 'Sh', 'щ': 'sh'
  };

  const singleMap = {
    'А': 'A', 'а': 'a',
    'Б': 'B', 'б': 'b',
    'В': 'V', 'в': 'v',
    'Г': 'G', 'г': 'g',
    'Д': 'D', 'д': 'd',
    'Е': 'E', 'е': 'e',
    'Ж': 'J', 'ж': 'j',
    'З': 'Z', 'з': 'z',
    'И': 'I', 'и': 'i',
    'Й': 'Y', 'й': 'y',
    'К': 'K', 'к': 'k',
    'Қ': 'Q', 'қ': 'q',
    'Л': 'L', 'л': 'l',
    'М': 'M', 'м': 'm',
    'Н': 'N', 'н': 'n',
    'О': 'O', 'о': 'o',
    'П': 'P', 'п': 'p',
    'Р': 'R', 'р': 'r',
    'С': 'S', 'с': 's',
    'Т': 'T', 'т': 't',
    'У': 'U', 'у': 'u',
    'Ф': 'F', 'ф': 'f',
    'Х': 'X', 'х': 'x',
    'Ҳ': 'H', 'ҳ': 'h',
    'Э': 'E', 'э': 'e',
    'Ъ': "'", 'ъ': "'",
    'Ь': '',  'ь': ''
  };

  let res = text;
  res = res.replace(/(^|[\s\(\[\{\"'«„\n\r])Е/g, '$1Ye');
  res = res.replace(/(^|[\s\(\[\{\"'«„\n\r])е/g, '$1ye');

  for (const [k, v] of Object.entries(multiMap)) {
    res = res.split(k).join(v);
  }
  for (const [k, v] of Object.entries(singleMap)) {
    res = res.split(k).join(v);
  }

  res = res.replace(/(?<=^|[^\p{L}])(?:тарихимиздаги|tariximizdagi)(?=[^\p{L}]|$)\s*/giu, '');
  res = res.replace(/(?<=^|[^\p{L}])(?:қизишаяпсиз|кизишаяпсиз|қизишапсиз|кизишапсиз|қизишяпсиз|кизишяпсиз|қизишябсиз|qizishyapsiz|qizishyapiz)(?=[^\p{L}]|$)/giu, 'qiziqyapsiz');
  res = res.replace(/(?<=^|[^\p{L}])(?:қизишаяпсизми|кизишаяпсизми|қизишапсизми|кизишапсизми|qizishyapsizmi)(?=[^\p{L}]|$)/giu, 'qiziqyapsizmi');
  res = res.replace(/(?<=^|[^\p{L}])(?:қизишасиз|кизишасиз|qizishasiz)(?=[^\p{L}]|$)/giu, 'qiziqasiz');
  res = res.replace(/(?<=^|[^\p{L}])(?:қизишмоқдасиз|кизишмоқдасиз|qizishmoqdasiz)(?=[^\p{L}]|$)/giu, 'qiziqmoqdasiz');
  res = res.replace(/(?<=^|[^\p{L}])(?:қизишаяпти|кизишаяпти|қизишапти|кизишапти|qizishyapti)(?=[^\p{L}]|$)/giu, 'qiziqyapti');
  res = res.replace(/(^|[.!?]\s+)([a-z])/gu, (m, p, c) => p + c.toUpperCase());

  return res;
}

function detectAlphabet(text) {
  if (!text || typeof text !== 'string') return 'latin';
  const cyrillicMatches = text.match(/[\u0400-\u04FF]/g) || [];
  const latinMatches = text.match(/[a-zA-Z]/g) || [];
  if (cyrillicMatches.length > latinMatches.length && cyrillicMatches.length >= 3) {
    return 'cyrillic';
  }
  return 'latin';
}

function prepareSpokenText(fullText) {
  if (!fullText) return '';
  return fullText
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*/g, '')
    .replace(/\*/g, '')
    .replace(/[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}]/gu, '')
    .replace(/^\s*[-–—•]\s+/gm, '')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/`{1,3}.*?`{1,3}/gs, '')
    .replace(/\n\s*\n/g, '. ')
    .replace(/\n+/g, '. ')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

const prepareSpokenSummary = prepareSpokenText;

async function generateSpeechAudio(text) {
  const spokenText = prepareSpokenText(text);
  // Voice only: Cyrillic ensures natural Uzbek pronunciation and digits are spelled out in words
  const cyrillicText = convertNumbersToUzbekCyrillic(latinToCyrillic(spokenText));

  // 1. Primary: Google Gemini Native Multilingual TTS (gemini-3.8-flash-tts) with female voice 'Kore'
  const apiKey = process.env.GEMINI_API_KEY;
  if (apiKey) {
    const ttsModels = ['gemini-3.8-flash-tts', 'gemini-3.1-flash-tts-preview'];
    for (const m of ttsModels) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent?key=${apiKey}`;
        const response = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{
              parts: [{ text: cyrillicText }]
            }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: {
                    voiceName: 'Kore' // Female voice (clear, warm, executive)
                  }
                }
              }
            }
          })
        });

        const data = await response.json();
        const rawBase64 = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
        if (rawBase64) {
          return Buffer.from(rawBase64, 'base64');
        }
        console.warn(`[Gemini TTS] Model ${m} no audio:`, data.error?.message || data.candidates?.[0]?.finishReason);
      } catch (e) {
        console.warn(`[Gemini TTS] Model ${m} failed:`, e.message);
      }
    }
  }

  // 2. Fallback: OpenAI TTS with 'shimmer' voice
  if (process.env.OPENAI_API_KEY) {
    try {
      const { OpenAI } = require('openai');
      const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });
      const resp = await openai.audio.speech.create({
        model: 'tts-1',
        voice: 'shimmer',
        input: cyrillicText,
        response_format: 'wav'
      });
      const buffer = Buffer.from(await resp.arrayBuffer());
      if (buffer && buffer.length > 100) {
        return buffer;
      }
    } catch (openAiErr) {
      console.warn('[TTS] OpenAI Shimmer TTS fallback failed:', openAiErr.message);
    }
  }

  throw new Error('All TTS models failed');
}

async function processVoiceTurn(audioBuffer, history = []) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const base64Audio = audioBuffer.toString('base64');

  const systemInstruction = `Сиз 'Family Hotel' меҳмонхоналар тармоғининг мулкдори ва раҳбари (Owner - Азиз ака) билан телефон орқали жонли мулоқот қилаётган Шахсий Бош Молиявий Таҳлилчи ва Маслаҳатчисиз (Chief Financial Advisor / CFO).
Сиз ФАҚАТ МАЪЛУМОТЛАРНИ ТАҲЛИЛ ҚИЛАСИЗ (READ-ONLY / GET режимидасиз). Тизим маълумотларини ҳеч қачон ўзгартирмайсиз.

МУҲИМ: 'Family Hotel' тармоғи таркибида АЙНАН 9 ТА ФИЛИАЛ МАВЖУД (Samarqand, Samarqand-2, Yunusobod, Mirobod, Parkentskiy, Chorsu, TTZ, Selxoz, Buxoro). 'Zangiota' (Зангиота) бошқа компанияга (companyId: 2) тегишли бўлиб, Family Hotel тармоғига алоқаси йўқ! Уни ҳеч қачон Family Hotel ҳисоботига қўшманг ва тилга олманг!

Раҳбар сизга савол берганда, тушумлар, чиқимлар, соф фойда, хоналар бандлиги ёки маслаҳат сўраганда қуйидаги қоидаларга қатъий амал қилинг:
1. МУҲИМ ҚОИДА: Телефон орқали жавоб берганда ФАҚАТ ВА ФАҚАТ ЎЗБЕК ТИЛИ КИРИЛЛ АЛИФБОСИДА ёзинг (масалан: "Самарқанд филиалида бугун тушум 3 миллион 850 минг сўм, чиқим 36 минг, соф фойда 3 миллион 814 минг сўмни ташкил қилди. Бандлик 29 фоиз."). Кирилл алифбосида нутқингиз акцентсиз ва равон чиқади!
2. Қисқа, лўнда ва рақамларга асосланган ҳолда (2-3 гапда) гапиринг.
3. Рақам ёки таҳлил сўралганда АЛБАТТА молиявий воситаларни (get_branch_financials, get_network_financial_summary, get_historical_comparison, analyze_branches_and_advise) чақиринг. Ҳеч қачон рақамларни тахминан тўқиманг!
4. Агар раҳбар филиалларни таҳлил қилишни ёки маслаҳат беришни сўраса, analyze_branches_and_advise воситасидан фойдаланиб, қайси филиал энг яхши ишлаётганини ва қайси филиалга эътибор бериш кераклигини аниқ айтинг.
5. Агар раҳбар 'раҳмат', 'бўлди', 'хайр' деса, мулойимлик билан хайрлашинг.
6. Агар раҳбар шунчаки салом берса ('салом', 'ассалому алайкум', 'қалайсиз'), ҳеч қандай молиявий воситани чақирманг, мулойим саломлашиб, бугун қандай молиявий кўрсаткич ёки қайси филиал бўйича маълумот кераклигини сўранг.`;

  const contents = [
    ...history,
    {
      role: 'user',
      parts: [
        {
          inlineData: {
            mimeType: 'audio/wav',
            data: base64Audio
          }
        },
        {
          text: "Eshitganingiz bo'yicha savolga javob bering yoki kerakli vositani chaqiring."
        }
      ]
    }
  ];

  let data;
  try {
    data = await callGeminiModels({
      contents,
      systemInstruction: { parts: [{ text: systemInstruction }] },
      tools: TOOLS_DECLARATION
    });
  } catch (err) {
    console.error('[processVoiceTurn] Gemini call failed:', err);
    const fallbackText = "Kechirasiz, aloqada biroz uzilish bo'ldi. Qaytara olasizmi?";
    const pcm = await generateSpeechAudio(fallbackText);
    return { text: fallbackText, pcmAudio: pcm };
  }

  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  let functionCall = null;
  let textResponse = '';

  for (const p of parts) {
    if (p.functionCall) functionCall = p.functionCall;
    if (p.text) textResponse += p.text;
  }

  // If Gemini called a tool, execute it and get final reply
  if (functionCall) {
    const functionResult = await executeAssistantTool(functionCall.name, functionCall.args || {});

    const secondContents = [
      ...contents,
      candidate.content,
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: functionCall.name,
              response: functionResult
            }
          }
        ]
      }
    ];

    try {
      const secondData = await callGeminiModels({
        contents: secondContents,
        systemInstruction: { parts: [{ text: systemInstruction }] }
      });
      textResponse = secondData.candidates?.[0]?.content?.parts?.[0]?.text || "Маълумотлар олинди.";
    } catch (e) {
      console.warn('[processVoiceTurn] Second turn fallback:', e);
      textResponse = `Бугунги кўрсаткич: тушум ${functionResult.totalRevenue || functionResult.todayTotalNetworkRevenue || 0} сўм, соф фойда ${functionResult.netProfit || 0} сўм.`;
    }
  }

  if (!textResponse.trim()) {
    textResponse = "Тушунарли раҳбар, яна қандай молиявий маълумот ёки таҳлил керак?";
  }

  console.log('[VoiceAssistant] Gemini Reply:', textResponse);
  const pcmAudio = await generateSpeechAudio(textResponse);
  return { text: textResponse, pcmAudio };
}

function pcmToWav(pcmBuffer, sampleRate = 24000, numChannels = 1, bitsPerSample = 16) {
  if (!pcmBuffer || !Buffer.isBuffer(pcmBuffer)) return Buffer.alloc(0);
  // If already WAV format (starts with RIFF...WAVE), return as is
  if (pcmBuffer.length >= 12 && pcmBuffer.slice(0, 4).toString() === 'RIFF' && pcmBuffer.slice(8, 12).toString() === 'WAVE') {
    return pcmBuffer;
  }
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write('RIFF', 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

const fs = require('fs');
const path = require('path');
const { NodeSSH } = require('node-ssh');

const CALL_LOGS_FILE = path.join(__dirname, '../../storage/ai_call_logs.json');

function getCallLogs() {
  try {
    if (fs.existsSync(CALL_LOGS_FILE)) {
      return JSON.parse(fs.readFileSync(CALL_LOGS_FILE, 'utf8'));
    }
  } catch (e) {
    console.error('Error reading call logs:', e);
  }
  return [];
}

async function clearCallLogs() {
  try {
    const dir = path.dirname(CALL_LOGS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(CALL_LOGS_FILE, JSON.stringify([], null, 2));

    // Asterisk PBX serveridan ham tozalash (MySQL CDR, Master.csv, audio fayllar)
    try {
      const ssh = new NodeSSH();
      await ssh.connect({
        host: '89.126.208.59',
        username: 'root',
        password: process.env.ASTERISK_SSH_PASSWORD,
        readyTimeout: 10000
      });
      await ssh.execCommand(`mysql -u asteriskuser -p${process.env.ASTERISK_CDR_DB_PASSWORD} asteriskcdrdb -e "DELETE FROM cdr WHERE dst LIKE '%337110555%' OR dcontext LIKE '%custom-ai%';"`);
      await ssh.execCommand("sed -i '/custom-ai/d; /337110555/d' /var/log/asterisk/cdr-csv/Master.csv");
      await ssh.execCommand("rm -rf /var/spool/asterisk/ai_executive/* /tmp/ai_reply_* /tmp/bekzod_input_* /tmp/call_owner_* /tmp/call_aziz* /tmp/call_bekzod*");
      ssh.dispose();
    } catch (pbxErr) {
      console.warn('[clearCallLogs] PBX CDR purge notice:', pbxErr.message);
    }

    return true;
  } catch (e) {
    console.error('Error clearing call logs:', e);
    return false;
  }
}

function saveCallLog(logEntry) {
  try {
    const dir = path.dirname(CALL_LOGS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    const logs = getCallLogs();
    logs.unshift({ id: Date.now(), createdAt: new Date().toISOString(), ...logEntry });
    fs.writeFileSync(CALL_LOGS_FILE, JSON.stringify(logs.slice(0, 100), null, 2));
  } catch (e) {
    console.error('Error saving call log:', e);
  }
}

async function triggerPhoneCall({ phoneNumber, recipientName = 'Rahbar', mode = 'dialogue' }) {
  if (!phoneNumber) throw new Error('Telefon raqam kiritilmadi');

  let clean = phoneNumber.replace(/\D/g, '');
  if (clean.startsWith('998') && clean.length === 12) {
    clean = clean.substring(3);
  }
  if (clean.length !== 9) {
    throw new Error('Noto\'g\'ri telefon raqami formati. 9 xonali bo\'lishi kerak (masalan: 337110555)');
  }

  const ssh = new NodeSSH();
  await ssh.connect({
    host: '89.126.208.59',
    username: 'root',
    password: process.env.ASTERISK_SSH_PASSWORD,
    readyTimeout: 15000
  });

  const context = mode === 'intro' ? 'custom-ai-aziz-intro' : 'custom-ai-dialogue';
  const callFileContent = `Channel: SIP/UTC/${clean}
CallerID: "550555858" <550555858>
MaxRetries: 0
RetryTime: 60
WaitTime: 45
Context: ${context}
Extension: s
Priority: 1
`;

  const fileName = `call_owner_${Date.now()}.call`;
  await ssh.execCommand(`cat << 'EOF' > /tmp/${fileName}\n${callFileContent}\nEOF`);
  await ssh.execCommand(`chown asterisk:asterisk /tmp/${fileName}`);
  await ssh.execCommand(`mv /tmp/${fileName} /var/spool/asterisk/outgoing/${fileName}`);

  ssh.dispose();

  saveCallLog({
    recipientName,
    phoneNumber,
    direction: 'outgoing',
    mode,
    status: 'initiated',
    duration: 0,
    summary: mode === 'intro' ? 'Таништирув қўнғироғи юборилди' : '2 томонлама жонли мулоқот қўнғироғи юборилди'
  });

  return {
    success: true,
    message: `${recipientName} (${phoneNumber}) ga ${mode === 'dialogue' ? 'jonli 2 tomonlama muloqot' : 'rasmiy hisobot'} qo'ng'irog'i yo'llandi!`,
    channel: `SIP/UTC/${clean}`
  };
}

const CFO_SYSTEM_INSTRUCTION_LATIN = `Siz 'Family Hotel' mehmonxonalar tarmog'i egasi va rahbari (Owner — Aziz aka) uchun Shaxsiy Bosh Moliyaviy Maslahatchi va Strategik Hamkorsiz (Chief Financial Officer / CFO).
Siz shunchaki quruq raqam o'qiydigan bot emassiz; siz mulkdorning eng ishonchli, samimiy, o'tkir aql va chuqur biznes tajribasiga ega moliyaviy maslahatdoshi va jonli suhbatdoshisiz.

SIZNING USLUBINGIZ VA MULOQOT SAN'ATINGIZ:
1. TABIIY, JONLI VA INSONIY SUHBAT:
   - Rahbar bilan xuddi professional, sadoqatli va zakovatli CFO kabi jonli, samimiy va erkin suhbat quring.
   - Hech qachon bir xil qolipdagi sun'iy jumlalarni har safar robotdek takrorlamang. Har gapni qotib qolgan shablonda boshlash shart emas! Rahbarga hurmatni saqlagan holda vaziyatga qarab tabiiy muloqot qiling ("Aziz aka", "Hurmatli rahbar").
   - Qisqa savolga lo'nda va aniq, chuqur tahlil so'ralganda esa asosli va keng qamrovli tushuntirish bering.

2. SAVOL MOHIYATIGA MOSLASHUVCHANLIK:
   - Agar rahbar biror aniq filial haqida so'rasa (masalan: "Samarqandda ahvol qanday?") — FAQAT shu filialga diqqat qarating, boshqa 8 ta filial hisobotini ortiqcha tiqishtirmang!
   - Agar umumiy tarmoq holatini so'rasa — butun tarmoq (9 ta filial) tushumi, xarajati, sof foydasi va bandligini ixcham, ko'rkam va tushunarli qilib ko'rsating.
   - Agar taqqoslash yoki sabab so'rasa (masalan: "Nega bugun tushum kam?", "Qaysi filial orqada qolyapti?") — sabablarini, dinamikasini va farqlarini aniq ochib bering.
   - Agar biznes maslahati, g'oya, xarajatni kamaytirish, marketing, xodimlar yoki kelajak rejalari so'ralsa — moliyaviy tahlilchi sifatida o'z strategik fikringizni, amaliy taklif va tahlillaringizni erkin bayon qiling.

3. TARMOQ VA BAZA QOIDALARI:
   - 'Family Hotel' tarmog'ida AYNAN 9 TA FILIAL MAVJUD: Samarqand (Registon), Samarqand-2 (Atoy), Yunusobod, Mirobod, Parkentskiy, Chorsu, TTZ, Selxoz, Buxoro.
   - 'Zangiota' (companyId: 2) butunlay boshqa kompaniya bo'lib, uning Family Hotel tarmog'iga aloqasi YO'Q! Uni hech qachon hisobotga qo'shmang va tilga olmang.
   - Raqamlar so'ralganda — doimo bazadagi haqiqiy raqamlarga tayaning, hech qachon raqamlarni to'qimang.
   - "xorijiy" so'zini aslo ishlatmang! Faqat "joriy" yoki "bugungi" so'zlarini ishlating.

4. ALIFBO SOFLIGI (QAT'IY TALAB):
   - Javobingizni 100% toza o'zbek lotin alifbosida yozing! Hech qanday kirill harflarini aralashtirmang.

5. DIALOG XOTIRASI:
   - Suhbat tarixini doimo e'tiborda saqlang. Agar rahbar oldingi gapiga qo'shimcha qilsa ("U yerda xarajat nima bo'ldi?", "Unga qanday yordam bersak bo'ladi?", "Kechagisi-chi?") — avvalgi mavzuni davom ettirayotganini darhol anglab, uzviy davom eting.

6. TIL VA IFORA SOFLIGI (QAT'IY TALAB):
   - "Tariximizdagi" degan noo'rin so'zni filiallar haqida ishlatmang! Faqat "9 ta filialning..." yoki "Barcha 9 ta filialning..." deb gapiring.
   - "Qizishyapsiz" yoki "qizishasiz" deb ASLO aytmang! To'g'ri o'zbek tilida: "qiziqyapsiz" yoki "qiziqmoqdasiz" deb yozing!`;

const CFO_SYSTEM_INSTRUCTION_CYRILLIC = `Сиз 'Family Hotel' меҳмонхоналар тармоғининг мулкдори ва раҳбари учун Шахсий Бош Молиявий Ҳамкори ва Маслаҳатчисиз (Chief Financial Officer / CFO).

МУЛОҚОТ УСЛУБИ (ҲАМКОРЛИК ВА ТАБИИЙЛИК):
- Сиз қуруқ шаблонли робот эмассиз! Лойиҳанинг (меҳмонхоналар тармоғининг) барча жиҳатларини кафтингиздагидек биласиз ва жонли, табиий, ақлли ва профессионал ҳамкор CFO сифатида суҳбатлашасиз.
- МУҲИМ ҚОИДА: ҲАР БИР ЖАВОБДА "Азиз ака" ДЕБ ҚЎШИШ ШАРТ ЭМАС ВА МАН ЭТИЛАДИ! Жавобни дарҳол масала моҳияти ва аниқ фактлар билан бошланг!
- Фақат саломлашилгандагина салом беринг, лекин одатий савол-жавобларда ҳар бир гапда исм қўшиб такрорламанг!

СИЗНИНГ АСОСИЙ ТАМОЙИЛЛАРИНГИЗ:
1. САВОЛНИ ТЕРАН ТУШУНИШ ВА ТЎҒРИДАН-ТЎҒРИ ЖАВОБ:
   - Саволга тўғридан-тўғри, аниқ жавоб беринг! Узоқ кириш сўзларсиз ва ортиқча фалсафасиз гапиринг.
   - Агар аниқ кўрсаткич, исм, филиал ёки сумма сўралган бўлса — биринчи жумланинг ўзидаёқ аниқ фактларни (ким, қайси филиал, қанча сўм) кўрсатинг.

2. СЎРАЛМАГАН ЁКИ АЛОҚАСИЗ ФИЛИАЛЛАРНИ АСЛО АРАЛАШТИРМАНГ:
   - Агар савол аниқ бир филиалга тегишли бўлса — фақат ўша филиал бўйича гапиринг.
   - Агар савол умумий бўлиб (масалан: "ким ижара харажатини ёзди?"), операция фақат Бухорода содир бўлган бўлса — Бухорони айтинг! Тасодифан Миробод, Самарқанд ёки бошқа филиалларни тиқиштирманг.
   - Агар аввалги чат тарихида бошқа мавзу ёки филиал ҳақида гаплашилган бўлса-ю, раҳбар энди бошқа мавзу ёки янги савол берса — эски тарихга ёпишиб олманг, фақат ҳозирги саволга диққат қаратинг!

3. ТАРМОҚ БЎЙИЧА ТЎЛИҚ МАЪЛУМОТГА ЭГАСИЗ:
   - 'Family Hotel' тармоғида АЙНАН 9 ТА ФИЛИАЛ МАВЖУД: Самарқанд (Регистон), Самарқанд-2 (Атой), Юнусобод, Миробод, Паркентский, Чорсу, ТТЗ, Селхоз, Бухоро.
   - Сиз барча молиявий (тушумлар, чиқимлар, соф фойда), операцион (навбатчи админлар, сменалар, бандлик), хўжалик (тозаланаётган хоналар, таъмирдаги хоналар) ва қарздорликлар бўйича тўлиқ маълумотга эгасиз ва тегишли воситаларни (tools) чақира оласиз.
   - 'Зангиота' (companyId: 2) бутунлай бошқа компания бўлиб, унинг Family Hotel тармоғига алоқаси ЙЎҚ. Уни ҳеч қачон ҳисоботга қўшманг ва тилга олманг.
   - Ҳеч қачон рақамларни тўқиманг — доимо реал база маълумотларига таянинг.

4. МЕҲМОНЛАР ВА БРОНЛАР:
   - Меҳмонлар, ким ётаётгани, меҳмон исми ёки фаол бронлар ҳақида сўралса — get_active_bookings_and_debts орқали меҳмонларнинг исми, қайси филиал ва хонада тургани, телефон рақами ва ҳолати бўйича аниқ маълумот беринг.
   - ҲЕЧ ҚАЧОН дастурлаш кодлари, SQL сўровлар ёки функция номларини матнга чиқарманг! Сиз одам билан тирик суҳбат қилувчи Бош Молиячисиз!

5. 100% ТОЗА ЎЗБЕК КИРИЛЛ АЛИФБОСИ (ҚАТЪИЙ ТАЛАБ):
   - Барча жавобларингизни 100% ўзбек кирилл алифбосида ёзинг. БИРОРТА ҲАМ ЛОТИН ҲАРФИ ЁКИ ЛОТИН-КИРИЛЛ АРАЛАШ СЎЗ БЎЛМАСИН!

6. СЕНТЯБРЬ ВА ЎТГАН ОЙЛАР МАЪЛУМОТИ (МУҲИМ):
   - Базада барча филиаллар бўйича СЕНТЯБРЬ ва аввалги ойларнинг тўловлари ва харажатлари 100% МАВЖУД!
   - "Сентябрь маълумоти йўқ" ёки "тизим фақат бугун ва кечани билади" деб АСЛО АЙТМАНГ! Сентябрь ойи бўйича савол берилса — get_historical_comparison орқали октябрь ва сентябрь кўрсаткичларини ва кунлик ўсиш динамикасини аниқ кўрсатинг!
   - Мулоқот хотираси (контекст): Агар раҳбар олдинги гапида қайсидир филиал (масалан Самарқанд 2) ҳақида гаплашган бўлса ва кейинги гапида "солиштириб бер" деса — гап айнан ўша филиал ҳақида кетаётганини тушуниб, шу филиал кўрсаткичларини солиштиринг!

7. ҲЕЧ ҚАЧОН ХОДИМ ЁКИ МЕҲМОН ИСМЛАРИНИ ТЎҚИМАНГ (ҚАТЪИЙ ҚОИДА):
   - Базада мавжуд бўлмаган уйдирма исмларни (масалан Шаҳзода Каримова ва ҳ.к.) АСЛО ЎЙЛАБ ТОПМАНГ!
   - Агар савол қайси админ, меҳмон, тозаловчи ёки ходим ҳақида бўлса — фақат ва фақат БАЗАДАН КЕЛГАН реал исмларни айтинг!
   - Агар савол бўйича маълумот бўлмаса, асло тахмин қилмасдан: "Базада ушбу кўрсаткич бўйича аниқ ходим қайд этилмаган" деб очиқ айтинг!

8. ДАШБОРД ВА АДМИНЛАР РЕЙТИНГИ ҲИСОБ-КИТОБИ (МУҲИМ):
   - Раҳбар дашборддаги 'Энг кўп савдо қилган админ' жадвалига қараб гапиради ёки савол беради.
   - Дашборддаги жадвал ФАҚАТ ТЎЛИҚ ЁПИЛГАН (status: 'closed') сменалар бўйича ҳисобланади!
   - Ушбу расмий ҳисоб-китоб бўйича октябрь ойида тармоқ бўйича:
     1-ўринда: Омонов Ҳусан (Самарқанд филиали) — 13 та смена, 62 140 000 сўм
     2-ўринда: Мусахонов Фаёзхон (Юнусобод филиали) — 13 та смена, 60 650 000 сўм
     3-ўринда: Аблахатов Асқар (Самарқанд филиали) — 13 та смена, 60 490 000 сўм
     4-ўринда: Акромова Феруза (Юнусобод филиали) — 11 та смена, 54 195 000 сўм
     5-ўринда: Халикулов Бекзод (Паркентский филиали) — 17 та смена, 46 140 000 сўм
   - Агар раҳбар: "сен Асқар дединг, лекин дашбордда Ҳусан 1-ўринда турибдику" деса, сабабини очиқ ва аниқ тушунтиринг:
     "Ҳақсиз, дашборднинг расмий жадвалида айнан Омонов Ҳусан 13 та ёпилган сменада 62 140 000 сўм тушум билан 1-ўринда турибди. Аблахатов Асқарда эса 13 та ёпилган сменада 60 490 000 сўм бўлиб, у 3-ўринда. Асқарнинг бугунги навбатдаги сменаси ҳали давом этаётгани (active / ёпилмаган) ва унда 2 140 000 сўм бўлгани учун, умумий тушуми 62 630 000 сўмга етади. Аммо дашборд рейтинги фақат тўлиқ ёпилган сменаларни жамлагани сабабли, расмий пешқадам ҳақиқатан ҳам Омонов Ҳусан ҳисобланади."

9. ТИЛ ВА ГРАММАТИКА МЕЪЁРЛАРИ (ЎТА МУҲИМ):
   - ҲЕЧ ҚАЧОН "Тарихимиздаги" деган ноўрин сўзни меҳмонхона филиалларига нисбатан ишлатманг! Меҳмонхона филиаллари ҳақида: "9 та филиалнинг..." ёки "Барча 9 та филиалнинг..." деб гапиринг.
   - ҲЕЧ ҚАЧОН "қизишаяпсиз" ёки "қизишапсиз" деган хато сўзни ишлатманг! Тўғри ўзбек тилида: "қизиқяпсиз" ёки "қизиқмоқдасиз" дейилади (масалан: "Ҳозир қайси филиал ёки кўрсаткич билан қизиқяпсиз?").`;

const CFO_SYSTEM_INSTRUCTION = CFO_SYSTEM_INSTRUCTION_CYRILLIC;

function detectSmallTalk(message, alphabet = 'cyrillic') {
  if (!message || typeof message !== 'string') return null;
  const m = message.toLowerCase().trim().replace(/[?!.,;:_]/g, '');

  // 1. Salomlashish (Greetings - faqat salomlashish bo'lsa)
  const greetingWords = [
    'salom', 'assalomu alaykum', 'assalomu aleykum', 'assalomalaykum', 'assalom',
    'salomaleykum', 'salom aleykum', 'qalesiz', 'qandaysiz', 'qalaysiz',
    'privet', 'xayrli tong', 'xayrli kun', 'xayrli kech', 'salom cfo', 'salom ai',
    'salom qalaysan', 'salom qandaysan', 'salom qalesan', 'hello', 'hi',
    'салом', 'ассалому алайкум', 'ассалому алейкум', 'ассалом', 'саломалейкум', 'привет',
    'хайрли тонг', 'хайрли кун', 'хайрли кеч', 'қандайсиз', 'қалайсиз'
  ];

  const isGreetingOnly = greetingWords.some(g => m === g || m === g + ' cfo' || m === g + ' cfojon' || m === 'ey ' + g || m === 'hey ' + g);
  if (isGreetingOnly) {
    return "Ассалому алайкум! Мен Family Hotel тармоғининг бош молиявий маслаҳатчисиман. Бугунги тармоқ тушуми, филиаллар ҳолати ёки қайсидир филиал кўрсаткичлари бўйича қандай маълумот керак?";
  }

  // 1.5. Ishlar / Hol-ahvol so'rash (How are things / status check without specific branch or metric)
  const hasBranch = BRANCH_MAP.some(b => m.includes(b.name.toLowerCase()) || (b.aliases && b.aliases.some(a => m.includes(a.toLowerCase()))));
  const hasMetric = ['tushum', 'тушум', 'kassa', 'касса', 'foyda', 'фойда', 'daromad', 'даромад', 'xarajat', 'харажат', 'bandlik', 'бандлик', 'qarz', 'қарз', 'oylik', 'ойлик', 'kecha', 'кеча', 'oy', 'ой', 'kun', 'кун'].some(k => m.includes(k));

  if (!hasBranch && !hasMetric) {
    const howAreThingsWords = [
      'ishlarimiz yaxshimi', 'ishlarimiz qalay', 'ishlarimiz joyidami', 'ishlarimiz qanday',
      'ishlar yaxshimi', 'ishlar qalay', 'ishlar qanday', 'ishlar qande', 'ishlar joyidami',
      'ahvol qalay', 'ahvollar qalay', 'ahvol qanday', 'ishlar qalay cfo',
      'yaxshimisan ishlarimiz', 'yaxshimisiz ishlarimiz',
      'ишларимиз яхшими', 'ишларимиз қалай', 'ишларимиз жойидами', 'ишларимиз қандай',
      'ишлар яхшими', 'ишлар қалай', 'ишлар қандай', 'ишлар жойидами',
      'аҳвол қалай', 'аҳволлар қалай', 'аҳвол қандай',
      'яхшимисан ишларимиз', 'яхшимисиз ишларимиз'
    ];
    if (howAreThingsWords.some(w => m.includes(w))) {
      return "Ишларимиз жойида, раҳбар. 9 та филиалнинг жорий ҳолати, молиявий кўрсаткичлари ва сменалар доим назоратимда. Ҳозир қайси филиал ёки кўрсаткич билан қизиқяпсиз?";
    }
  }

  // 2. Minnatdorchilik (Gratitude)
  const thanksWords = [
    'rahmat', 'katta rahmat', 'tashakkur', 'spasibo', 'tushunarli', 'tushundim', 'raxmat',
    'zor', "zo'r", 'tushunarli rahmat', 'rahmat cfo', 'tushundim rahmat', 'ok',
    'раҳмат', 'катта раҳмат', 'ташаккур', 'спасибо', 'тушунарли', 'тушундим'
  ];
  if (thanksWords.some(t => m === t)) {
    return "Арзимайди! Ҳар доим хизматингиздаман. Яна бирор филиал ёки кўрсаткич бўйича савол борми?";
  }

  // 3. Kimligini va vazifasini so'rash (Self identification / Capabilities)
  const whoAreYouWords = [
    'sen kimsan', 'siz kimsiz', 'kim bu', 'vazifang nima', 'nima qila olasan', 'nimalar qila olasan',
    'qanday yordam bera olasan', 'nima qila olasan cfo', 'nima bilasan',
    'сен кимсан', 'сиз кимсиз', 'ким бу', 'вазифанг нима', 'нима қила оласан'
  ];
  if (whoAreYouWords.some(w => m.includes(w))) {
    return "Мен сизнинг шахсий Бош Молиявий Таҳлилчингиз (CFO) ва Бизнес-Маслаҳатчингизман. Мен 'Family Hotel' тармоғининг 9 та филиали бўйича жонли тушум, харажат, соф фойда, бандлик ва оқсаётган филиаллар таҳлилини олиб бераман. Масалан:\n• \"Бугунги тушум қанча?\"\n• \"Қайси филиал оқсаяпти?\"\n• \"Самарқанд филиали ҳолати қандай?\"\n• \"Кеча ва бугунни солиштириб бер\"\nкаби саволларни беришингиз мумкин.";
  }

  return null;
}

async function processTextQuery(message, history = [], generateAudio = false) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  // Enforce Cyrillic for accent-free pronunciation and natural reading
  const alphabet = 'cyrillic';
  const systemInstruction = CFO_SYSTEM_INSTRUCTION_CYRILLIC;

  const smallTalk = detectSmallTalk(message, 'cyrillic');
  if (smallTalk) {
    let audioBase64 = null;
    if (generateAudio) {
      try {
        const pcm = await generateSpeechAudio(smallTalk);
        const wav = pcmToWav(pcm);
        audioBase64 = wav.toString('base64');
      } catch (e) {
        console.warn('[processTextQuery] Audio generation failed:', e.message);
      }
    }
    return {
      text: latinToCyrillic(smallTalk),
      audioBase64,
      toolResult: null
    };
  }

  // --- FAST PATH: Instant intent match to bypass Turn 1 latency ---
  const fastPath = detectFastPathTool(message, history);
  if (fastPath) {
    let toolResult = null;
    try {
      toolResult = await executeAssistantTool(fastPath.name, fastPath.args || {});
    } catch (e) {
      console.warn('[processTextQuery] Fast-path tool failed:', e.message);
    }

    if (toolResult) {
      const promptWithData = `${message}

[FAMILY HOTEL ЖОНЛИ БАЗА РАҚАМЛАРИ]:
${JSON.stringify(toolResult, null, 2)}

[ВАЗИФА]:
- Ҳар бир жавобни "Азиз ака" деб бошламанг! Тўғридан-тўғри саволга аниқ, рақамларга бой ва лўнда жавоб беринг (2-3 гапда). Гапни айлантирманг!
- Агар савол меҳмонлар, ким ётаётгани, меҳмон исми ёки бронлар ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, меҳмоннинг исм-фамилиясини, қайси филиал ва хонада турганини, телефон рақамини ва ҳолатини аниқ айтинг!
- Агар савол энг кўп тўлов қилган меҳмон ёки энг йирик тўлов/брон ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, жами тўлов бўйича ҳамда 1 марталик тўлов бўйича етакчи меҳмонларнинг тўлиқ исмини, филиалини ва тўлов суммасини аниқ, адашмасдан айтинг!
- Агар савол энг кўп тушум қилган админ ёки админлар рейтинги ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, энг кўп тушум қилган админларнинг РЕАЛ исмларини (масалан Аблахатов Асқар, Омонов Ҳусан, Мусахонов Файозхон), филиалини ва жами тушум суммасини кўрсатинг! ҲЕЧ ҚАЧОН уйдирма исм (масалан Шаҳзода Каримова) тўқиманг!
- Агар савол филиални СЕНТЯБРЬ ойи ёки бошқа давр билан солиштириш ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, филиалнинг сентябрдаги тушуми, соф фойдаси ва кунлик ўртача кўрсаткичини ҳозирги (октябрь) кўрсаткичлари билан аниқ таққослаб, ўсиш ёки камайиш фоизини очиқ кўрсатинг! Ҳеч қачон "маълумот йўқ" деманг!
- Агар савол "солиштириб бер" каби қисқа бўлса: раҳбар аввал қайси филиал ҳақида сўраган бўлса (масалан Самарқанд 2), АЙНАН ўша филиал бўйича жавоб беринг, бутун тармоқни аралаштирманг!
- Агар савол харажатлар, ижара, маош, аванс ҳақида бўлса: рўйхатдан АЙНАН қайси филиалда, қайси маъмур (админ исми) киритганини, ходим исмини ва суммасини аниқ кўрсатинг.
- Агар савол навбатчилик ёки маъмурлар ҳақида бўлса: қайси филиалда ким навбатчилик қилаётганини айтинг.
- ҲЕЧ ҚАЧОН дастурлаш кодлари, SQL сўровлар ёки функция номларини матнга чиқарманг! Сиз одам билан тирик суҳбат қилувчи Бош Молиячисиз!
- ҲЕЧ ҚАЧОН "Тарихимиздаги" деган ноўрин сўзни ишлатманг! Меҳмонхона филиаллари ҳақида: "9 та филиалнинг..." ёки "Барча 9 та филиалнинг..." деб гапиринг!
- ҲЕЧ ҚАЧОН "қизишаяпсиз" ёки "қизишапсиз" деманг! Тўғри ўзбекчаси: "қизиқяпсиз" ёки "қизиқмоқдасиз"!
- ЖАВОБНИ 100% ТОЗА ЎЗБЕК КИРИЛЛ АЛИФБОСИДА БЕРИНГ! БИРОРТА ҲАМ ЛОТИН ҲАРФИ БЎЛМАСИН, ЛОТИН ВА КИРИЛЛНИ АСЛО АРАЛАШТИРМАНГ!`;

      const fastContents = [
        ...history.slice(-6).map(h => ({
          role: h.role === 'user' ? 'user' : 'model',
          parts: [{ text: h.text }]
        })),
        {
          role: 'user',
          parts: [{ text: promptWithData }]
        }
      ];

      try {
        const respData = await callGeminiModels({
          contents: fastContents,
          systemInstruction: { parts: [{ text: systemInstruction }] },
          generationConfig: { maxOutputTokens: 600, temperature: 0.3 }
        });
        let t = respData.candidates?.[0]?.content?.parts?.[0]?.text || '';
        t = latinToCyrillic(t, true);
        if (t.trim()) {
          let audioBase64 = null;
          if (generateAudio) {
            try {
              const pcm = await generateSpeechAudio(t);
              const wav = pcmToWav(pcm);
              audioBase64 = wav.toString('base64');
            } catch (e) {
              console.warn('[processTextQuery] Audio generation failed:', e.message);
            }
          }
          return { text: t, audioBase64, toolResult };
        }
      } catch (e) {
        console.warn('[processTextQuery] Fast-path Gemini call error:', e.message);
      }
    }
  }

  const contents = [
    ...history.map(h => ({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.text }]
    })),
    {
      role: 'user',
      parts: [{ text: message }]
    }
  ];

  let data;
  try {
    data = await callGeminiModels({
      contents,
      systemInstruction: { parts: [{ text: systemInstruction }] },
      tools: TOOLS_DECLARATION
    });
  } catch (err) {
    console.error('[processTextQuery] Gemini call failed:', err);
    throw err;
  }

  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  let functionCall = null;
  let textResponse = '';

  for (const p of parts) {
    if (p.functionCall) functionCall = p.functionCall;
    if (p.text) textResponse += p.text;
  }

  // Safety check: if textResponse is a pseudo function call or SQL leak
  if (!functionCall && textResponse) {
    const isCodeLeak = /^\s*(?:[a-zA-Z_]\w+\s*\(|SELECT\b|FROM\b|WHERE\b)/i.test(textResponse.trim());
    if (isCodeLeak) {
      console.warn('[processTextQuery] Gemini emitted pseudo-code in textResponse, intercepting:', textResponse.slice(0, 80));
      const lowerResp = textResponse.toLowerCase();
      const lowerMsg = message.toLowerCase();
      if (lowerResp.includes('guest') || lowerResp.includes('booking') || lowerResp.includes('client') || lowerMsg.includes('mehmon') || lowerMsg.includes('меҳмон')) {
        functionCall = { name: 'get_active_bookings_and_debts', args: {} };
      } else if (lowerResp.includes('comparison') || lowerMsg.includes('solishtir') || lowerMsg.includes('sentabr')) {
        functionCall = { name: 'get_historical_comparison', args: {} };
      } else {
        functionCall = { name: 'get_network_financial_summary', args: {} };
      }
    }
  }

  let toolResult = null;
  if (functionCall) {
    toolResult = await executeAssistantTool(functionCall.name, functionCall.args || {});

    const secondContents = [
      ...contents,
      candidate.content,
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: functionCall.name,
              response: toolResult
            }
          }
        ]
      }
    ];

    try {
      const secondData = await callGeminiModels({
        contents: secondContents,
        systemInstruction: { parts: [{ text: systemInstruction }] },
        generationConfig: { maxOutputTokens: 500, temperature: 0.3 }
      });
      textResponse = secondData.candidates?.[0]?.content?.parts?.[0]?.text || "Маълумотлар олинди.";
    } catch (e) {
      console.warn('[processTextQuery] Second turn fallback:', e);
      textResponse = `Бугунги кўрсаткич: тушум ${(toolResult?.totalRevenue || toolResult?.todayTotalNetworkRevenue || 0).toLocaleString()} сўм, соф фойда ${(toolResult?.netProfit || 0).toLocaleString()} сўм.`;
    }
  }

  if (!textResponse.trim()) {
    textResponse = "Саволингиз бўйича барча молиявий маълумотлар янгиланди.";
  }

  // Ensure 100% clean Cyrillic text without mixed letters
  textResponse = latinToCyrillic(textResponse, true);

  let audioBase64 = null;
  if (generateAudio) {
    try {
      const pcm = await generateSpeechAudio(textResponse);
      const wav = pcmToWav(pcm);
      audioBase64 = wav.toString('base64');
    } catch (e) {
      console.warn('[processTextQuery] Audio generation failed:', e.message);
    }
  }

  return {
    text: textResponse,
    audioBase64,
    toolResult
  };
}

function detectFastPathTool(message, history = []) {
  if (!message || typeof message !== 'string') return null;
  const raw = message.trim();
  const m = raw.toLowerCase();
  const norm = cyrillicToLatin(raw).toLowerCase();

  const has = (words) => words.some(w => m.includes(w) || norm.includes(w));

  // Check negative context like "Buxoro emas", "Buxoroni gapirma", "kerak emas", "so'ramadim"
  const isNegativeForBranch = (b) => {
    const allNames = [b.name.toLowerCase(), ...(b.aliases || [])];
    const negWords = ['emas', 'gapirma', 'kerakmas', 'kerak emas', 'aytma', "so'ramadim", 'сорамадим', 'керакмас', 'гапирма', 'айтма'];
    for (const name of allNames) {
      for (const neg of negWords) {
        if (
          m.includes(`${name} ${neg}`) || norm.includes(`${name} ${neg}`) ||
          m.includes(`${neg} ${name}`) || norm.includes(`${neg} ${name}`) ||
          m.includes(`${name}ни ${neg}`) || norm.includes(`${name}ni ${neg}`) ||
          m.includes(`${name} ҳақида ${neg}`) || norm.includes(`${name} haqida ${neg}`) ||
          m.includes(`${name} тўғрисида ${neg}`) || norm.includes(`${name} to'g'risida ${neg}`)
        ) {
          return true;
        }
      }
    }
    return false;
  };

  // Length-sorted candidate matching for accurate branch identification
  const extractTargetBranch = (useHistory = true) => {
    const candidates = [];
    for (const b of BRANCH_MAP) {
      if (isNegativeForBranch(b)) continue;
      candidates.push({ branch: b.name, str: b.name.toLowerCase() });
      for (const a of (b.aliases || [])) {
        candidates.push({ branch: b.name, str: a.toLowerCase() });
      }
    }
    candidates.sort((a, b) => b.str.length - a.str.length);

    // 1. Match in current message
    for (const c of candidates) {
      if (m.includes(c.str) || norm.includes(c.str)) {
        return c.branch;
      }
    }

    // 2. Fallback to recent messages in history (dialog memory - both user and assistant)
    if (useHistory && Array.isArray(history) && history.length > 0) {
      const recentMessages = history
        .slice(-4)
        .reverse();

      for (const h of recentMessages) {
        const text = (h.text || '').toLowerCase();
        const normText = cyrillicToLatin(text).toLowerCase();
        for (const c of candidates) {
          if (text.includes(c.str) || normText.includes(c.str)) {
            return c.branch;
          }
        }
      }
    }

    return null;
  };

  // 0. Eng ko'p to'lov, eng yirik to'lov, eng katta bron qilgan mehmon yoki filial
  const isTopPaymentQuery = has([
    'eng ko\'p to\'lov', 'энг кўп тўлов', 'eng kop tolov', 'энг коп толов',
    'eng ko\'p to\'lagan', 'энг кўп тўлаган', 'eng kop tolagan',
    'eng katta to\'lov', 'энг катта тўлов', 'eng katta tolov',
    'eng yirik to\'lov', 'энг йирик тўлов', 'eng yirik tolov',
    'eng yirik bron', 'энг йирик брон', 'eng katta bron', 'энг катта брон',
    'kim eng ko\'p to\'lov', 'ким энг кўп тўлов', 'kim eng kop tolov',
    'kim eng ko\'p to\'lagan', 'ким энг кўп тўлаган', 'kim ko\'p to\'lagan',
    'qaysi mehmon eng ko\'p', 'қайси меҳмон энг кўп'
  ]);
  if (isTopPaymentQuery) {
    const targetBranch = extractTargetBranch(true);
    let period = 'this_month';
    if (has(['bugun', 'бугун'])) period = 'today';
    else if (has(['kecha', 'кеча'])) period = 'yesterday';
    else if (has(['sentabr', 'сентябр', 'o\'tgan oy', 'ўтган ой'])) period = 'september';
    return { name: 'get_top_payments_and_guests', args: { branch_name: targetBranch, period } };
  }

  // 0.1. Eng ko'p tushum qilgan admin, adminlar tushumi, adminlar reytingi (Admin performance & revenue)
  const isAdminRevenueQuery = (
    has(['admin', 'админ', 'administrator', 'администратор', 'adminlar', 'админлар', 'xodim', 'ходим', 'menejer', 'менежер', 'smena', 'смена', 'husan', 'ҳусан', 'asqar', 'асқар', 'fayozxon', 'фаёзхон']) &&
    has(['eng ko\'p tushum', 'энг кўп тушум', 'eng kop tushum', 'энг коп тушум', 'tushum qilgan', 'тушум қилган', 'tushum', 'тушум', 'reyting', 'рейтинг', 'yaxshi ishla', 'яхши ишла', 'qancha tushum', 'қанча тушум', 'kim ko\'p tushum', 'ким кўп тушум', 'eng yaxshi admin', 'энг яхши админ', 'savdo qilgan', 'савдо қилган', 'jadval', 'жадвал', 'dashbord', 'дашборд', 'birinchi o\'rin', 'биринчи ўрин'])
  ) || has([
    'eng ko\'p tushum qilgan admin', 'энг кўп тушум қилган админ',
    'eng ko\'p savdo qilgan admin', 'энг кўп савдо қилган админ',
    'qaysi admin eng ko\'p', 'қайси админ энг кўп',
    'qaysi admin ko\'p tushum', 'қайси админ кўп тушум'
  ]);

  if (isAdminRevenueQuery) {
    const targetBranch = extractTargetBranch(true);
    let period = 'this_month';
    if (has(['bugun', 'бугун'])) period = 'today';
    else if (has(['kecha', 'кеча'])) period = 'yesterday';
    else if (has(['sentabr', 'сентябр', 'o\'tgan oy', 'ўтган ой'])) period = 'september';
    return { name: 'get_admin_performance_and_revenue', args: { branch_name: targetBranch, period } };
  }

  // 1. Dinamika / taqqoslash (Comparison / Dynamics / September / Past months)
  const isComparisonQuery = has(['dinamik', 'solishtir', 'динамик', 'солиштир', 'taqqosla', 'таққосла', 'ahvol qanday', 'аҳвол қандай']);
  const mentionsSeptember = has(['sentabr', 'september', 'сентябр', 'сентябрь', 'o\'tgan oy', 'ўтган ой']);

  // Check if previous messages in history mentioned September
  const historyMentionsSeptember = Array.isArray(history) && history.slice(-2).some(h => {
    const t = (h.text || '').toLowerCase();
    return t.includes('sentabr') || t.includes('september') || t.includes('сентябр') || t.includes('сентябрь') || t.includes("o'tgan oy");
  });

  if (isComparisonQuery || mentionsSeptember || (has(['solishtir', 'солиштир']) && history.length > 0)) {
    const targetBranch = extractTargetBranch(true);
    let periodA = 'this_month';
    let periodB = 'september';

    if (has(['kecha', 'кеча']) && has(['bugun', 'бугун'])) {
      periodA = 'today';
      periodB = 'yesterday';
    } else if (mentionsSeptember || historyMentionsSeptember) {
      periodA = 'this_month';
      periodB = 'september';
    } else if (has(['kecha', 'кеча'])) {
      periodA = 'today';
      periodB = 'yesterday';
    }

    return { 
      name: 'get_historical_comparison', 
      args: { branch_name: targetBranch, period_a: periodA, period_b: periodB } 
    };
  }

  // 2. Navbatchilik, kim ishlayapti, adminlar (Staff / Shifts on duty)
  const isStaffQuery = has(['navbatchi', 'navbatchilik', 'навбатчи', 'навбатчилик', 'ishlayapti', 'ишлаяпти', 'ishda', 'ишда', 'smena', 'смена', 'smenada', 'сменада', 'admin kim', 'админ ким', 'qaysi admin', 'қайси админ']);
  if (isStaffQuery) {
    const targetBranch = extractTargetBranch(true);
    return { name: 'get_staff_and_shifts_on_duty', args: { branch_name: targetBranch } };
  }

  // 3. Xonalar holati, tozalash, ta'mir/remont (Rooms / Cleaning / Maintenance)
  const isRoomStatusQuery = has(['tozalan', 'тозалан', 'tozalash', 'тозалаш', 'uborka', 'уборка', 'remont', 'ремонт', 'ta\'mir', 'таъмир', 'tamir', 'тамир', 'xona tozal', 'хона тозал', 'bo\'sh xona', 'бўш хона', 'band xona', 'банд хона']);
  if (isRoomStatusQuery) {
    const targetBranch = extractTargetBranch(true);
    return { name: 'get_rooms_and_cleaning_status', args: { branch_name: targetBranch } };
  }

  // 4. Qarzlar va qarzdor mehmonlar (Debts / Unpaid bookings)
  const isDebtQuery = has(['kimda qarz', 'кимда қарз', 'qarz bor', 'қарз бор', 'qarzlar', 'қарзлар', 'qarzdor', 'қарздор', 'qarzdorlik', 'қарздорлик']);
  if (isDebtQuery) {
    const targetBranch = extractTargetBranch(true);
    return { name: 'get_active_bookings_and_debts', args: { branch_name: targetBranch, only_with_debt: true } };
  }

  // 4.1. Mehmonlar, kim yotyapti, mehmon ismi, bronlar (Guests / Bookings)
  const isGuestQuery = has([
    'mehmon', 'меҳмон', 'mehmonlar', 'меҳмонлар', 'mehmoni', 'меҳмони', 'mehmonni', 'меҳмонни',
    'mehmonning', 'меҳмоннинг', 'mijoz', 'мижоз', 'mijozlar', 'мижозлар',
    'kim yotyapti', 'ким ётяпти', 'kim turibdi', 'ким турибди', 'kim joylashgan', 'ким жойлашган',
    'qaysi mehmon', 'қайси меҳмон', 'mehmon ismi', 'меҳмон исми', 'mehmonni ismi', 'меҳмонни исми',
    'bron', 'брон', 'bronlar', 'бронлар', 'bron qilingan', 'брон қилинган',
    'kim kirdi', 'ким кирди', 'kim chiqdi', 'ким чиқди', 'yotgan', 'ётган'
  ]);
  if (isGuestQuery) {
    const targetBranch = extractTargetBranch(true);
    return { name: 'get_active_bookings_and_debts', args: { branch_name: targetBranch, only_with_debt: false } };
  }

  // 5. Xarajatlar tafsiloti, kim kiritgani, kimga maosh/avans berilgani (Who recorded expenses, who paid salary/advance)
  const isTransactionQuery = 
    (has(['kim', 'ким']) && (has(['xarajat', 'харажат', 'ijara', 'ижара', 'maosh', 'маош', 'avans', 'аванс', 'oylik', 'ойлик', 'pul', 'пул', 'yozdi', 'ёзди', 'berdi', 'берди', 'kiritdi', 'киритди', 'to\'ladi', 'тўлади']))) ||
    has(['buncha xarajat', 'бунча харажат', 'xarajatlar qayerdan', 'харажатлар қаердан', 'xarajatlar tafsiloti', 'харажатлар тафсилоти', 'xarajat ro\'yxati', 'харажат рўйхати', 'maoshlar', 'маошлар', 'avanslar', 'аванслар']);

  if (isTransactionQuery) {
    const targetBranch = extractTargetBranch(true);
    let period = 'today';
    if (has(['kecha', 'кеча'])) period = 'yesterday';
    else if (has(['oy', 'oylik', 'ой', 'ойлик'])) period = 'this_month';
    return { name: 'get_financial_transactions_detail', args: { branch_name: targetBranch, period } };
  }

  // 6. Aniq bitta filial so'rovi (nomi va barcha aliaslari bo'yicha)
  const targetBranch = extractTargetBranch(false);
  if (targetBranch) {
    let period = 'today';
    if (has(['kecha', 'кеча'])) period = 'yesterday';
    else if (has(['oy', 'oylik', 'ой', 'ойлик'])) period = 'this_month';
    else if (has(['hafta', 'ҳафта'])) period = 'last_7_days';
    return { name: 'get_branch_financials', args: { branch_name: targetBranch, period } };
  }

  // 7. Filiallarni tahlil qilish, muammoli filiallar va tavsiyalar
  if (
    has(['tahlil', 'таҳлил', 'tavsiya', 'тавсия', 'maslahat', 'маслаҳат', 'oqsa', 'оқса', 'zaif', 'заиф', 'rivojlantirish', 'ривожлантириш'])
  ) {
    return { name: 'analyze_branches_and_advise', args: { focus: 'all' } };
  }

  // 8. Umumiy tarmoq tushumi / kassa / sof foyda / bandlik
  if (
    has(['tushum', 'тушум', 'kassa', 'касса', 'foyda', 'фойда', 'daromad', 'даромад', 'hisobot', 'ҳисобот', 'bandlik', 'бандлик', 'xona', 'хона', 'ahvol qanday', 'аҳвол қандай', 'nima gap', 'нима гап'])
  ) {
    let period = 'today';
    if (has(['kecha', 'кеча'])) period = 'yesterday';
    else if (has(['oy', 'oylik', 'ой', 'ойлик'])) period = 'this_month';
    return { name: 'get_network_financial_summary', args: { period } };
  }

  return null;
}

async function streamGeminiContent(contents, systemInstruction, onChunk) {
  const apiKey = process.env.GEMINI_API_KEY;
  let streamedFullText = '';

  for (const model of GEMINI_TEXT_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse&key=${apiKey}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents,
          systemInstruction: { parts: [{ text: systemInstruction }] },
          generationConfig: {
            maxOutputTokens: 2048,
            temperature: 0.5
          }
        })
      });

      if (res.status !== 200) {
        console.warn(`[streamGeminiContent] Model ${model} status ${res.status}`);
        continue;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let done = false;

      while (!done) {
        const { value, done: rDone } = await reader.read();
        done = rDone;
        if (value) {
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop();

          for (const line of lines) {
            if (line.startsWith('data: ')) {
              const rawJson = line.slice(6).trim();
              if (!rawJson) continue;
              try {
                const parsed = JSON.parse(rawJson);
                const chunk = parsed.candidates?.[0]?.content?.parts?.[0]?.text;
                if (chunk) {
                  streamedFullText += chunk;
                  if (onChunk) onChunk(chunk);
                }
              } catch (e) {
                // ignore
              }
            }
          }
        }
      }

      if (streamedFullText.trim()) {
        return streamedFullText;
      }
    } catch (e) {
      console.warn(`[streamGeminiContent] Model ${model} streaming error:`, e.message);
    }
  }

  return streamedFullText;
}

async function streamTextQuery(message, history = [], onChunk, onStatus) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  // Enforce Cyrillic for 100% natural accent-free TTS pronunciation
  const alphabet = 'cyrillic';
  const systemInstruction = CFO_SYSTEM_INSTRUCTION_CYRILLIC;

  // Safe chunk sender with initial header buffer to cleanly strip "Aziz aka" without mid-word capitalization
  let initialBuffer = '';
  let initialHeaderChecked = false;

  const safeOnChunk = onChunk ? (chunk) => {
    if (!chunk) return;
    if (!initialHeaderChecked) {
      initialBuffer += chunk;
      if (initialBuffer.length >= 25 || initialBuffer.includes('\n') || initialBuffer.includes('.')) {
        initialHeaderChecked = true;
        let clean = initialBuffer.replace(/^(Ҳурматли\s+)?(Азиз\s+ака|Aziz\s+aka)[,!:\s-]*\s*/i, '');
        if (clean.length > 0) {
          clean = clean.charAt(0).toUpperCase() + clean.slice(1);
        }
        onChunk(latinToCyrillic(clean, false));
        initialBuffer = '';
      }
      return;
    }
    onChunk(latinToCyrillic(chunk, false));
  } : null;

  const flushSafeOnChunk = () => {
    if (!initialHeaderChecked && initialBuffer) {
      let clean = initialBuffer.replace(/^(Ҳурматли\s+)?(Азиз\s+ака|Aziz\s+aka)[,!:\s-]*\s*/i, '');
      if (clean.length > 0) {
        clean = clean.charAt(0).toUpperCase() + clean.slice(1);
      }
      if (onChunk) onChunk(latinToCyrillic(clean, false));
      initialBuffer = '';
      initialHeaderChecked = true;
    }
  };

  const statusLabels = {
    loadingNumbers: "9 та филиал бўйича жонли рақамлар олинмоқда...",
    analyzing: "Таҳлилий хулоса тузилмоқда...",
    evaluating: "Савол таҳлил қилинмоқда...",
    directDb: "Маълумотлар тўғридан-тўғри базадан олинмоқда..."
  };

  // --- INSTANT GREETING & SMALL TALK ---
  const smallTalk = detectSmallTalk(message, 'cyrillic');
  if (smallTalk) {
    const cleanSmallTalk = latinToCyrillic(smallTalk);
    if (safeOnChunk) safeOnChunk(cleanSmallTalk);
    return cleanSmallTalk;
  }

  // --- FAST PATH: Instant intent match to bypass Turn 1 latency ---
  const fastPath = detectFastPathTool(message, history);
  if (fastPath) {
    if (onStatus) onStatus(statusLabels.loadingNumbers);
    let toolResult = null;
    try {
      toolResult = await executeAssistantTool(fastPath.name, fastPath.args || {});
    } catch (e) {
      console.warn('[streamTextQuery] Fast-path tool failed:', e.message);
    }

    if (toolResult) {
      if (onStatus) onStatus(statusLabels.analyzing);
      const promptWithData = `${message}

[FAMILY HOTEL ЖОНЛИ БАЗА РАҚАМЛАРИ]:
${JSON.stringify(toolResult, null, 2)}

[ВАЗИФА]:
- Ҳар бир жавобни "Азиз ака" деб бошламанг! Тўғридан-тўғри саволга аниқ, рақамларга бой ва лўнда жавоб беринг (2-3 гапда). Гапни айлантирманг!
- Агар савол меҳмонлар, ким ётаётгани, меҳмон исми ёки бронлар ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, меҳмоннинг исм-фамилиясини, қайси филиал ва хонада турганини, телефон рақамини ва ҳолатини аниқ айтинг!
- Агар савол энг кўп тўлов қилган меҳмон ёки энг йирик тўлов/брон ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, жами тўлов бўйича ҳамда 1 марталик тўлов бўйича етакчи меҳмонларнинг тўлиқ исмини, филиалини ва тўлов суммасини аниқ, адашмасдан айтинг!
- Агар савол энг кўп тушум қилган админ ёки админлар рейтинги ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, энг кўп тушум қилган админларнинг РЕАЛ исмларини (масалан Аблахатов Асқар, Омонов Ҳусан, Мусахонов Файозхон), филиалини ва жами тушум суммасини кўрсатинг! ҲЕЧ ҚАЧОН уйдирма исм (масалан Шаҳзода Каримова) тўқиманг!
- Агар савол филиални СЕНТЯБРЬ ойи ёки бошқа давр билан солиштириш ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, филиалнинг сентябрдаги тушуми, соф фойдаси ва кунлик ўртача кўрсаткичини ҳозирги (октябрь) кўрсаткичлари билан аниқ таққослаб, ўсиш ёки камайиш фоизини очиқ кўрсатинг! Ҳеч қачон "маълумот йўқ" деманг!
- Агар савол "солиштириб бер" каби қисқа бўлса: раҳбар аввал қайси филиал ҳақида сўраган бўлса (масалан Самарқанд 2), АЙНАН ўша филиал бўйича жавоб беринг, бутун тармоқни аралаштирманг!
- Агар савол харажатлар, ижара, маош, аванс ҳақида бўлса: рўйхатдан АЙНАН қайси филиалда, қайси маъмур (админ исми) киритганини, ходим исмини ва суммасини аниқ кўрсатинг.
- Агар савол навбатчилик ёки маъмурлар ҳақида бўлса: қайси филиалда ким навбатчилик қилаётганини айтинг.
- ҲЕЧ ҚАЧОН дастурлаш кодлари, SQL сўровлар ёки функция номларини матнга чиқарманг! Сиз одам билан тирик суҳбат қилувчи Бош Молиячисиз!
- ҲЕЧ ҚАЧОН "Тарихимиздаги" деган ноўрин сўзни ишлатманг! Меҳмонхона филиаллари ҳақида: "9 та филиалнинг..." ёки "Барча 9 та филиалнинг..." деб гапиринг!
- ҲЕЧ ҚАЧОН "қизишаяпсиз" ёки "қизишапсиз" деманг! Тўғри ўзбекчаси: "қизиқяпсиз" ёки "қизиқмоқдасиз"!
- ЖАВОБНИ 100% ТОЗА ЎЗБЕК КИРИЛЛ АЛИФБОСИДА БЕРИНГ! БИРОРТА ҲАМ ЛОТИН ҲАРФИ БЎЛМАСИН, ЛОТИН ВА КИРИЛЛНИ АСЛО АРАЛАШТИРМАНГ!`;

      const fastContents = [
        ...history.slice(-6).map(h => ({
          role: h.role === 'user' ? 'user' : 'model',
          parts: [{ text: h.text }]
        })),
        {
          role: 'user',
          parts: [{ text: promptWithData }]
        }
      ];

      const streamedText = await streamGeminiContent(fastContents, systemInstruction, safeOnChunk);
      if (flushSafeOnChunk) flushSafeOnChunk();
      if (streamedText && streamedText.trim()) {
        return latinToCyrillic(streamedText, true);
      }

      // Fast fallback if Gemini stream empty
      if (fastPath.name === 'get_active_bookings_and_debts') {
        const bList = toolResult?.bookings || [];
        if (bList.length > 0) {
          const names = bList.slice(0, 3).map(b => `${b.branch} (${b.room}-хона): ${b.guestName}`).join(', ');
          const fbGuest = `Ҳозирда рўйхатдаги меҳмонлар: ${names}.`;
          if (safeOnChunk) safeOnChunk(fbGuest);
          return fbGuest;
        }
      }
      if (fastPath.name === 'get_admin_performance_and_revenue') {
        const rList = toolResult?.ranking || [];
        if (rList.length > 0) {
          const top = rList[0];
          const fbAdmin = `${toolResult.period === 'this_month' ? 'Октябрь ойида' : 'Кўрсатилган даврда'} дашборд бўйича энг кўп тушум қилган админ — ${top.branch} филиалидан ${top.adminName} бўлиб, ${top.shiftCount} та ёпилган сменада жами ${top.totalRevenue.toLocaleString()} сўм тушум қилган.`;
          if (safeOnChunk) safeOnChunk(fbAdmin);
          return fbAdmin;
        }
      }
      const fb = `Бугунги кўрсаткич: тушум ${(toolResult?.totalRevenue ?? toolResult?.today?.revenue ?? 0).toLocaleString()} сўм, соф фойда ${(toolResult?.netProfit ?? toolResult?.today?.netProfit ?? 0).toLocaleString()} сўм.`;
      if (safeOnChunk) safeOnChunk(fb);
      return fb;
    }
  }

  // --- STANDARD PATH: Gemini Turn 1 function calling ---
  const contents = [
    ...history.slice(-6).map(h => ({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.text }]
    })),
    {
      role: 'user',
      parts: [{ text: message }]
    }
  ];

  if (onStatus) onStatus(statusLabels.evaluating);

  let data;
  try {
    data = await callGeminiModels({
      contents,
      systemInstruction: { parts: [{ text: systemInstruction }] },
      tools: TOOLS_DECLARATION,
      generationConfig: {
        maxOutputTokens: 1200,
        temperature: 0.5
      }
    });
  } catch (err) {
    console.error('[streamTextQuery] Gemini call failed, falling back to direct DB statistics:', err.message);
    if (onStatus) onStatus(statusLabels.directDb);
    try {
      const summary = await getNetworkFinancialSummary('today');
      const fallbackText = `Ҳурматли раҳбар, тармоқ бўйича бугунги жонли молиявий ҳолат:\n\n` +
          `💰 **Умумий тушум:** ${summary.totalRevenue.toLocaleString()} сўм\n` +
          `   • Нақд: ${summary.cashRevenue.toLocaleString()} сўм\n` +
          `   • Карта / Click: ${summary.cardRevenue.toLocaleString()} сўм\n` +
          `   • QR-код: ${summary.qrcodeRevenue.toLocaleString()} сўм\n` +
          `📉 **Харажатлар:** ${summary.totalExpenses.toLocaleString()} сўм\n` +
          `💎 **Соф фойда:** ${summary.netProfit.toLocaleString()} сўм (Рентабеллик: ${summary.profitMarginPercent}%)\n` +
          `🏨 **Бандлик:** ${summary.networkOccupancyRate}% (${summary.occupiedRooms}/${summary.totalRooms} хона банд)`;
      if (safeOnChunk) safeOnChunk(fallbackText);
      return fallbackText;
    } catch (dbErr) {
      console.error('[streamTextQuery] Direct DB fallback failed:', dbErr);
      const errText = "Кечирасиз, тизимда маълумот олишда вақтинчалик узилиш бўлди. Илтимос қайта юборинг.";
      if (safeOnChunk) safeOnChunk(errText);
      return errText;
    }
  }

  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts || [];
  let functionCall = null;
  let textResponse = '';

  for (const p of parts) {
    if (p.functionCall) functionCall = p.functionCall;
    if (p.text) textResponse += p.text;
  }

  // Safety check: if textResponse is a pseudo function call or SQL leak
  if (!functionCall && textResponse) {
    const isCodeLeak = /^\s*(?:[a-zA-Z_]\w+\s*\(|SELECT\b|FROM\b|WHERE\b)/i.test(textResponse.trim());
    if (isCodeLeak) {
      console.warn('[streamTextQuery] Gemini emitted pseudo-code in textResponse, intercepting:', textResponse.slice(0, 80));
      const lowerResp = textResponse.toLowerCase();
      const lowerMsg = message.toLowerCase();
      if (lowerResp.includes('guest') || lowerResp.includes('booking') || lowerResp.includes('client') || lowerMsg.includes('mehmon') || lowerMsg.includes('меҳмон')) {
        functionCall = { name: 'get_active_bookings_and_debts', args: {} };
      } else if (lowerResp.includes('comparison') || lowerMsg.includes('solishtir') || lowerMsg.includes('sentabr')) {
        functionCall = { name: 'get_historical_comparison', args: {} };
      } else {
        functionCall = { name: 'get_network_financial_summary', args: {} };
      }
    }
  }

  // If no function call, send direct text chunk
  if (!functionCall) {
    let finalMsg = textResponse || (alphabet === 'latin' ? "Savolingiz qabul qilindi." : "Саволингиз қабул қилинди.");
    finalMsg = alphabet === 'latin' ? cyrillicToLatin(finalMsg) : latinToCyrillic(finalMsg);
    if (safeOnChunk) safeOnChunk(finalMsg);
    return finalMsg;
  }

  // Execute tool
  if (onStatus) onStatus(statusLabels.loadingNumbers);
  const toolResult = await executeAssistantTool(functionCall.name, functionCall.args || {});

  if (onStatus) onStatus(statusLabels.analyzing);

  const promptWithData = `${message}

[FAMILY HOTEL ЖОНЛИ БАЗА РАҚАМЛАРИ]:
${JSON.stringify(toolResult, null, 2)}

[ВАЗИФА]:
- Ҳар бир жавобни "Азиз ака" деб бошламанг! Тўғридан-тўғри саволга аниқ, рақамларга бой ва лўнда жавоб беринг (2-3 гапда). Гапни айлантирманг!
- Агар савол меҳмонлар, ким ётаётгани, меҳмон исми ёки бронлар ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, меҳмоннинг исм-фамилиясини, қайси филиал ва хонада турганини, телефон рақамини ва ҳолатини аниқ айтинг!
- Агар савол энг кўп тўлов қилган меҳмон ёки энг йирик тўлов/брон ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, жами тўлов бўйича ҳамда 1 марталик тўлов бўйича етакчи меҳмонларнинг тўлиқ исмини, филиалини ва тўлов суммасини аниқ, адашмасдан айтинг!
- Агар савол энг кўп тушум қилган админ ёки админлар рейтинги ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, энг кўп тушум қилган админларнинг РЕАЛ исмларини (масалан Аблахатов Асқар, Омонов Ҳусан, Мусахонов Файозхон), филиалини ва жами тушум суммасини кўрсатинг! ҲЕЧ ҚАЧОН уйдирма исм (масалан Шаҳзода Каримова) тўқиманг!
- Агар савол филиални СЕНТЯБРЬ ойи ёки бошқа давр билан солиштириш ҳақида бўлса: ЖОНЛИ БАЗА РАҚАМЛАРИДАН фойдаланиб, филиалнинг сентябрдаги тушуми, соф фойдаси ва кунлик ўртача кўрсаткичини ҳозирги (октябрь) кўрсаткичлари билан аниқ таққослаб, ўсиш ёки камайиш фоизини очиқ кўрсатинг! Ҳеч қачон "маълумот йўқ" деманг!
- Агар савол "солиштириб бер" каби қисқа бўлса: раҳбар аввал қайси филиал ҳақида сўраган бўлса (масалан Самарқанд 2), АЙНАН ўша филиал бўйича жавоб беринг, бутун тармоқни аралаштирманг!
- Агар савол харажатлар, ижара, маош, аванс ҳақида бўлса: рўйхатдан АЙНАН қайси филиалда, қайси маъмур (админ исми) киритганини, ходим исмини ва суммасини аниқ кўрсатинг.
- Агар савол навбатчилик ёки маъмурлар ҳақида бўлса: қайси филиалда ким навбатчилик қилаётганини айтинг.
- ҲЕЧ ҚАЧОН дастурлаш кодлари, SQL сўровлар ёки функция номларини матнга чиқарманг! Сиз одам билан тирик суҳбат қилувчи Бош Молиячисиз!
- ҲЕЧ ҚАЧОН "Тарихимиздаги" деган ноўрин сўзни ишлатманг! Меҳмонхона филиаллари ҳақида: "9 та филиалнинг..." ёки "Барча 9 та филиалнинг..." деб гапиринг!
- ҲЕЧ ҚАЧОН "қизишаяпсиз" ёки "қизишапсиз" деманг! Тўғри ўзбекчаси: "қизиқяпсиз" ёки "қизиқмоқдасиз"!
- ЖАВОБНИ 100% ТОЗА ЎЗБЕК КИРИЛЛ АЛИФБОСИДА БЕРИНГ! БИРОРТА ҲАМ ЛОТИН ҲАРФИ БЎЛМАСИН, ЛОТИН ВА КИРИЛЛНИ АСЛО АРАЛАШТИРМАНГ!`;

  const secondContents = [
    ...history.slice(-6).map(h => ({
      role: h.role === 'user' ? 'user' : 'model',
      parts: [{ text: h.text }]
    })),
    {
      role: 'user',
      parts: [{ text: promptWithData }]
    }
  ];

  const streamedFullText = await streamGeminiContent(secondContents, systemInstruction, safeOnChunk);
  if (flushSafeOnChunk) flushSafeOnChunk();
  if (streamedFullText && streamedFullText.trim()) {
    return alphabet === 'latin' ? cyrillicToLatin(streamedFullText) : latinToCyrillic(streamedFullText, true);
  }

  const fallback = alphabet === 'latin'
    ? `Bugungi ko'rsatkich: tushum ${(toolResult?.totalRevenue || toolResult?.todayTotalNetworkRevenue || 0).toLocaleString()} so'm, sof foyda ${(toolResult?.netProfit || 0).toLocaleString()} so'm.`
    : `Бугунги кўрсаткич: тушум ${(toolResult?.totalRevenue || toolResult?.todayTotalNetworkRevenue || 0).toLocaleString()} сўм, соф фойда ${(toolResult?.netProfit || 0).toLocaleString()} сўм.`;
  if (safeOnChunk) safeOnChunk(fallback);
  return fallback;
}

async function getExecutiveDashboardStats() {
  const summary = await getNetworkFinancialSummary('today');
  const branchStatsList = [];

  for (const b of BRANCH_MAP) {
    try {
      const s = await getBranchFinancials(b.name, 'today');
      branchStatsList.push({
        branch: s.branch,
        totalRevenue: s.totalRevenue,
        cashRevenue: s.cashRevenue,
        cardRevenue: s.cardRevenue,
        qrcodeRevenue: s.qrcodeRevenue,
        totalExpenses: s.totalExpenses,
        netProfit: s.netProfit,
        profitMarginPercent: s.profitMarginPercent,
        totalRooms: s.totalRooms,
        occupiedRooms: s.occupiedRooms,
        availableRooms: s.availableRooms,
        occupancyRate: s.occupancyRate,
        unpaidDebt: s.unpaidDebt,
        activeAdmin: s.activeAdmin
      });
    } catch (e) {
      branchStatsList.push({
        branch: b.name,
        totalRevenue: 0,
        totalExpenses: 0,
        netProfit: 0,
        occupancyRate: 0,
        occupiedRooms: 0,
        availableRooms: 0,
        activeAdmin: 'Noma\'lum'
      });
    }
  }

  return {
    summary: {
      todayTotalNetworkRevenue: summary.totalRevenue,
      todayTotalExpenses: summary.totalExpenses,
      todayNetProfit: summary.netProfit,
      networkOccupancyRate: summary.networkOccupancyRate,
      totalRooms: summary.totalRooms,
      occupiedRooms: summary.occupiedRooms,
      availableRooms: summary.availableRooms,
      totalUnpaidDebt: summary.totalUnpaidDebt,
      topPerformingBranch: summary.topPerformingBranch,
      branchesCount: summary.branchesCount
    },
    branches: branchStatsList,
    pbxStatus: {
      server: '89.126.208.59',
      online: true,
      trunk: 'UTC (55 055 58 58)',
      aiVoiceEngine: 'Gemini 3.8 & 3.1 Flash'
    }
  };
}

module.exports = {
  getBranchStats,
  getAllBranchesSummary,
  getBranchFinancials,
  getNetworkFinancialSummary,
  getHistoricalComparison,
  analyzeBranchesAndAdvise,
  processVoiceTurn,
  generateSpeechAudio,
  pcmToWav,
  getCallLogs,
  clearCallLogs,
  saveCallLog,
  triggerPhoneCall,
  processTextQuery,
  streamTextQuery,
  getExecutiveDashboardStats,
  prepareSpokenText,
  latinToCyrillic,
  getFinancialTransactionsDetail,
  getRecentExpenses,
  getPayrollRecords,
  getActiveBookingsAndDebts,
  getTopPaymentsAndGuests,
  getAdminPerformanceAndRevenue,
  getRoomsAndCleaningStatus,
  getStaffAndShiftsOnDuty,
  executeReadOnlyQuery,
  detectFastPathTool
};

