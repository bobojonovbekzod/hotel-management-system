const express = require('express');
const fs = require('fs');
const path = require('path');
const { PrismaClient } = require('@prisma/client');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();
const prisma = new PrismaClient();

const STORAGE_DIR = path.join(__dirname, '../../storage');
const BALANCE_ITEMS_FILE = path.join(STORAGE_DIR, 'finance_balance_items.json');

function ensureStorageDir() {
  if (!fs.existsSync(STORAGE_DIR)) {
    try {
      fs.mkdirSync(STORAGE_DIR, { recursive: true });
    } catch (e) {}
  }
}

function readBalanceItems(companyId) {
  try {
    ensureStorageDir();
    if (!fs.existsSync(BALANCE_ITEMS_FILE)) return [];
    const raw = fs.readFileSync(BALANCE_ITEMS_FILE, 'utf8');
    const all = JSON.parse(raw || '[]');
    return Array.isArray(all) ? all.filter(item => Number(item.companyId || 1) === Number(companyId || 1)) : [];
  } catch (e) {
    return [];
  }
}

function writeBalanceItems(items) {
  ensureStorageDir();
  fs.writeFileSync(BALANCE_ITEMS_FILE, JSON.stringify(items, null, 2), 'utf8');
}

const roundSalary = (amount) => {
  if (!amount || isNaN(amount)) return 0;
  return Math.round(amount / 100) * 100;
};

// Smena biznes kuni bo'yicha qaysi oyga (0..11) va yilga tegishli ekanini aniqlash
// Dashboard.js bilan 100% bir xil mantiq: 08:00 dan oldingi operatsiyalar kechagi biznes kuniga kiradi
function getBusinessYearMonth(dateInput) {
  const d = new Date(dateInput);
  if (d.getHours() < 8) {
    d.setDate(d.getDate() - 1);
  }
  return {
    year: d.getFullYear(),
    monthIndex: d.getMonth() // 0..11
  };
}

// Xarajatning haqiqiy biznes sanasini olish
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

// Xarajat kategoriyasini mantiqiy P&L guruhlariga va standart nomga ajratish
function classifyExpense(rawCategoryName, paymentSource, isCompanyExpense) {
  const name = (rawCategoryName || 'Boshqa xarajatlar').trim();
  const lower = name.toLowerCase();

  if (lower.includes('inkassatsiya')) {
    return {
      isInkassatsiya: true,
      rowKey: 'inkassatsiya',
      displayName: 'Ichki transfer (Inkassatsiya)',
      pnlGroup: 'transfer',
      sortOrder: 999
    };
  }

  // Dividend / investorga to'lov: foyda taqsimoti, operatsion xarajat emas (P&L ga kirmaydi, pul chiqimi hisoblanadi)
  if (lower.includes('dividend') || lower.includes('дивиденд')) {
    return {
      isInkassatsiya: false,
      isDividend: true,
      rowKey: 'distribution_dividend',
      displayName: "Dividend (investorlarga to'lov)",
      pnlGroup: 'distribution',
      sortOrder: 900
    };
  }

  // Bank komissiyasi: soliq emas, operatsion (moliyaviy) xarajat
  if (lower.includes('komissiya') || lower.includes('комиссия')) {
    return {
      isInkassatsiya: false,
      rowKey: 'admin_bank_commission',
      displayName: 'Bank komissiyasi',
      pnlGroup: 'opex_admin',
      sortOrder: 303
    };
  }

  // 1. Ijara (Naqd va Bank/Perechisleniye alohida — xuddi Owner Google Sheet'idagidek)
  if (lower.includes('ijara') || lower.includes('arenda') || lower.includes('аренда')) {
    if (lower.includes('soliq') || lower.includes('solig') || lower.includes('налог')) {
      return {
        isInkassatsiya: false,
        rowKey: 'tax_rent',
        displayName: "Arendadan daromad solig'i",
        pnlGroup: 'taxes',
        sortOrder: 405
      };
    }
    const isBank = paymentSource === 'bank';
    return {
      isInkassatsiya: false,
      rowKey: isBank ? 'rent_bank' : 'rent_cash',
      displayName: isBank ? 'Ijara (Perechisleniye / Bank)' : 'Ijara (Naqd / Karta)',
      pnlGroup: 'opex_rent',
      sortOrder: isBank ? 210 : 211
    };
  }

  // 2. Soliqlar va majburiy to'lovlar (Taxes)
  if (
    lower.includes('soliq') ||
    lower.includes('solig') ||
    lower.includes('inps') ||
    lower.includes('инпс') ||
    lower.includes('ндс') ||
    lower.includes('qqs') ||
    lower.includes('ндфл') ||
    lower.includes('ndfl') ||
    lower.includes('налог')
  ) {
    return {
      isInkassatsiya: false,
      rowKey: `tax_${lower}`,
      displayName: name,
      pnlGroup: 'taxes',
      sortOrder: 400
    };
  }

  // 3. COGS — Bevosita xona va mehmon xizmati xarajatlari
  if (
    lower.includes('oziq') ||
    lower.includes('продукт') ||
    lower.includes('nonushta') ||
    lower.includes('tozalik') ||
    lower.includes('моющий') ||
    lower.includes('yuvish') ||
    lower.includes('gigenik') ||
    lower.includes('gigiyena') ||
    lower.includes('pastel') ||
    lower.includes('kunlik ishchi') ||
    lower.includes('turizm') ||
    lower.includes('tur. sbor') ||
    lower.includes('тур. сбор') ||
    lower.includes('e-mehmon') ||
    lower.includes('e-mehmon')
  ) {
    let sortOrder = 150;
    if (lower.includes('oziq') || lower.includes('продукт')) sortOrder = 101;
    else if (lower.includes('nonushta')) sortOrder = 102;
    else if (lower.includes('tozalik') || lower.includes('моющий')) sortOrder = 103;
    else if (lower.includes('gigenik') || lower.includes('gigiyena')) sortOrder = 104;
    else if (lower.includes('pastel')) sortOrder = 105;
    else if (lower.includes('kunlik')) sortOrder = 106;
    else if (lower.includes('turizm') || lower.includes('sbor') || lower.includes('mehmon')) sortOrder = 107;

    return {
      isInkassatsiya: false,
      rowKey: `cogs_${lower}`,
      displayName: name,
      pnlGroup: 'cogs',
      sortOrder
    };
  }

  // 4. Ish haqi va Buxgalteriya (Payroll)
  if (
    lower.includes('maosh') ||
    lower.includes('oylik') ||
    lower.includes('зарплата') ||
    lower.includes('avans') ||
    lower.includes('buxgalter') ||
    lower.includes('бухгалтер')
  ) {
    const isBux = lower.includes('buxgalter') || lower.includes('бухгалтер');
    return {
      isInkassatsiya: false,
      rowKey: isBux ? 'payroll_accounting' : 'payroll_salary',
      displayName: isBux ? 'Buxgalteriya xizmati' : 'Xodimlar maoshi (Зарплата)',
      pnlGroup: 'opex_payroll',
      sortOrder: isBux ? 202 : 201
    };
  }

  // 5. Kommunal va Doimiy abonent to'lovlari (Utilities & Subscriptions)
  if (
    lower.includes('kommunal') ||
    lower.includes('elektr') ||
    lower.includes('электро') ||
    lower.includes('gaz') ||
    lower.includes('газ') ||
    lower.includes('suv') ||
    lower.includes('водо') ||
    lower.includes('musor') ||
    lower.includes('мусор') ||
    lower.includes('chiqindi') ||
    lower.includes('telekom') ||
    lower.includes('internet') ||
    lower.includes('интернет') ||
    lower.includes('server') ||
    lower.includes('oxrana') ||
    lower.includes('охрана') ||
    lower.includes("qo'riqlash") ||
    lower.includes('kassa apparat') ||
    lower.includes('касса') ||
    lower.includes('abonent') ||
    lower.includes('абонент')
  ) {
    let sortOrder = 230;
    if (lower.includes('elektr') || lower.includes('электро')) sortOrder = 221;
    else if (lower.includes('gaz') || lower.includes('газ')) sortOrder = 222;
    else if (lower.includes('suv') || lower.includes('водо')) sortOrder = 223;
    else if (lower.includes('kommunal')) sortOrder = 224;
    else if (lower.includes('musor') || lower.includes('мусор') || lower.includes('chiqindi')) sortOrder = 225;
    else if (lower.includes('telekom') || lower.includes('internet')) sortOrder = 226;
    else if (lower.includes('server') || lower.includes('it ')) sortOrder = 227;
    else if (lower.includes('oxrana') || lower.includes('охрана') || lower.includes("qo'riqlash")) sortOrder = 228;
    else if (lower.includes('kassa') || lower.includes('касса')) sortOrder = 229;

    return {
      isInkassatsiya: false,
      rowKey: `util_${lower}`,
      displayName: name,
      pnlGroup: 'opex_utilities',
      sortOrder
    };
  }

  // 6. Ta'mirlash (Remont)
  if (lower.includes('remont') || lower.includes('ремонт') || lower.includes("ta'mir")) {
    return {
      isInkassatsiya: false,
      rowKey: 'opex_repair',
      displayName: "Ta'mirlash (Remont)",
      pnlGroup: 'opex_maintenance',
      sortOrder: 250
    };
  }

  // 7. Marketing, Bosh ofis va Ma'muriy xarajatlar
  let sortOrder = 310;
  if (lower.includes('marketing') || lower.includes('reklama')) sortOrder = 301;
  else if (lower.includes('bosh ofis') || lower.includes('admin') || lower.includes('админ')) sortOrder = 302;
  else if (lower.includes('umumiy')) sortOrder = 305;

  return {
    isInkassatsiya: false,
    rowKey: `admin_${lower}`,
    displayName: name,
    pnlGroup: 'opex_admin',
    sortOrder
  };
}

// GET /api/finance/report
router.get('/report', authenticate, authorize('owner'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const now = new Date();
    const businessNow = new Date(now);
    if (businessNow.getHours() < 8) {
      businessNow.setDate(businessNow.getDate() - 1);
    }

    const year = req.query.year ? parseInt(req.query.year, 10) : businessNow.getFullYear();
    const selectedMonth = req.query.month && req.query.month !== 'all'
      ? parseInt(req.query.month, 10)
      : null; // 1..12 or null (full year)

    let selectedBranchId = null;
    let isCompanyOnlyFilter = false;
    if (req.user.role === 'director') {
      selectedBranchId = req.user.branchId;
    } else if (req.query.branchId === 'company') {
      isCompanyOnlyFilter = true;
    } else if (req.query.branchId && req.query.branchId !== 'all') {
      selectedBranchId = parseInt(req.query.branchId, 10);
    }

    // Yil chegarasi (Biznes kun bo'yicha: 1-Yanvar 08:00 dan keyingi yil 1-Yanvar 07:59:59 gacha)
    const yearStart = new Date(year, 0, 1, 8, 0, 0, 0);
    const yearEnd = new Date(year + 1, 0, 1, 7, 59, 59, 999);

    // Tanlangan davr chegarasi (Balans va Top KPI kartalar uchun)
    let periodStart, periodEnd;
    if (selectedMonth && selectedMonth >= 1 && selectedMonth <= 12) {
      periodStart = new Date(year, selectedMonth - 1, 1, 8, 0, 0, 0);
      periodEnd = new Date(year, selectedMonth, 1, 7, 59, 59, 999);
    } else {
      periodStart = yearStart;
      periodEnd = yearEnd;
    }

    // 1–4. Filiallar, Xonalar, To'lovlar va Xarajatlarni parallel olish (Tezkor javob uchun Promise.all)
    const maxQueryDate = periodEnd > yearEnd ? periodEnd : yearEnd;
    const directorBranchFilter = (req.user.role === 'director' && req.user.branchId) ? { branchId: req.user.branchId } : {};

    const [branches, rooms, allPaymentsAllBranches, allExpensesAllBranches] = await Promise.all([
      prisma.branch.findMany({
        where: {
          companyId,
          isActive: true,
          ...(req.user.role === 'director' && req.user.branchId ? { id: req.user.branchId } : {})
        },
        orderBy: { id: 'asc' },
        select: { id: true, name: true, adminKpiTiers: true }
      }),
      prisma.room.findMany({
        where: {
          companyId,
          ...(selectedBranchId ? { branchId: selectedBranchId } : {})
        },
        select: { id: true, branchId: true, roomNumber: true, pricePerNight: true, status: true }
      }),
      prisma.payment.findMany({
        where: {
          booking: {
            companyId,
            ...directorBranchFilter
          },
          createdAt: { lte: maxQueryDate }
        },
        select: {
          id: true,
          amount: true,
          method: true,
          type: true,
          createdAt: true,
          booking: {
            select: {
              id: true,
              branchId: true
            }
          }
        }
      }),
      prisma.expense.findMany({
        where: {
          companyId,
          ...directorBranchFilter
        },
        select: {
          id: true,
          branchId: true,
          categoryId: true,
          amount: true,
          description: true,
          paymentSource: true,
          isCompanyExpense: true,
          expenseDate: true,
          createdAt: true,
          category: { select: { id: true, name: true } },
          shift: { select: { startTime: true, shiftType: true } }
        }
      })
    ]);

    const branchIds = branches.map(b => b.id);
    const totalRoomsCount = isCompanyOnlyFilter ? 0 : rooms.length;

    const allPayments = isCompanyOnlyFilter
      ? []
      : selectedBranchId
        ? allPaymentsAllBranches.filter(p => p.booking?.branchId === selectedBranchId)
        : allPaymentsAllBranches;

    const yearPaymentsAllBranches = allPaymentsAllBranches.filter(
      p => p.createdAt >= yearStart && p.createdAt <= yearEnd
    );

    // Bosh ofis filtri va filial filtri bir-birini takrorlamasligi uchun:
    // branchId === null bo'lganlar Bosh ofisga, branchId !== null bo'lganlar o'sha filialga kiradi (branchMatrixMap bilan 100% bir xil)
    const allExpenses = isCompanyOnlyFilter
      ? allExpensesAllBranches.filter(e => e.branchId === null)
      : selectedBranchId
        ? allExpensesAllBranches.filter(e => e.branchId === selectedBranchId)
        : allExpensesAllBranches;

    // 5. Cash Flow: Filiallar kesimida 12 oylik Svodka (2-rasmdagi `Cash` jadvali)
    const branchMatrixMap = {};
    for (const b of branches) {
      branchMatrixMap[b.id] = {
        branchId: b.id,
        branchName: b.name,
        isCompanyRow: false,
        inflowMonths: Array(12).fill(0),
        cashInflowMonths: Array(12).fill(0),
        nonCashInflowMonths: Array(12).fill(0),
        outflowMonths: Array(12).fill(0),
        cashOutflowMonths: Array(12).fill(0),
        inkassatsiyaMonths: Array(12).fill(0),
        kassaOstatkaMonths: Array(12).fill(0),
        netMonths: Array(12).fill(0),
        totalInflow: 0,
        totalCashInflow: 0,
        totalNonCashInflow: 0,
        totalOutflow: 0,
        totalCashOutflow: 0,
        totalInkassatsiya: 0,
        totalKassaOstatka: 0,
        totalNet: 0,
        margin: 0
      };
    }
    // Kompaniya umumiy / Bosh ofis xarajatlari qatori (branchId === null yoki isCompanyExpense)
    const companyMatrixRow = {
      branchId: 'company',
      branchName: 'Bosh ofis (Kompaniya umumiy)',
      isCompanyRow: true,
      inflowMonths: Array(12).fill(0),
      cashInflowMonths: Array(12).fill(0),
      nonCashInflowMonths: Array(12).fill(0),
      outflowMonths: Array(12).fill(0),
      cashOutflowMonths: Array(12).fill(0),
      inkassatsiyaMonths: Array(12).fill(0),
      kassaOstatkaMonths: Array(12).fill(0),
      netMonths: Array(12).fill(0),
      totalInflow: 0,
      totalCashInflow: 0,
      totalNonCashInflow: 0,
      totalOutflow: 0,
      totalCashOutflow: 0,
      totalInkassatsiya: 0,
      totalKassaOstatka: 0,
      totalNet: 0,
      margin: 0
    };

    for (const p of yearPaymentsAllBranches) {
      const { year: pYear, monthIndex } = getBusinessYearMonth(p.createdAt);
      if (pYear === year && monthIndex >= 0 && monthIndex < 12) {
        const bId = p.booking?.branchId;
        if (bId && branchMatrixMap[bId]) {
          const amt = p.amount || 0;
          branchMatrixMap[bId].inflowMonths[monthIndex] += amt;
          if (['terminal', 'qrcode', 'transfer', 'perechisleniya', 'valyuta_hisob'].includes(p.method)) {
            branchMatrixMap[bId].nonCashInflowMonths[monthIndex] += amt;
          } else {
            branchMatrixMap[bId].cashInflowMonths[monthIndex] += amt;
          }
        }
      }
    }

    for (const e of allExpensesAllBranches) {
      const effDate = getEffectiveExpenseDate(e);
      if (effDate < yearStart || effDate > yearEnd) continue;
      const { year: eYear, monthIndex } = getBusinessYearMonth(effDate);
      if (eYear !== year || monthIndex < 0 || monthIndex >= 12) continue;

      const amt = e.amount || 0;
      const isCashExp = !['bank', 'transfer'].includes(e.paymentSource);
      const cls = classifyExpense(e.category?.name, e.paymentSource, e.isCompanyExpense);
      if (cls.isInkassatsiya) {
        if (e.branchId && branchMatrixMap[e.branchId]) {
          branchMatrixMap[e.branchId].inkassatsiyaMonths[monthIndex] += amt;
        } else if (req.user.role !== 'director') {
          companyMatrixRow.inkassatsiyaMonths[monthIndex] += amt;
        }
        continue; // Inkassatsiya operatsion xarajat emas
      }

      if (e.branchId && branchMatrixMap[e.branchId]) {
        branchMatrixMap[e.branchId].outflowMonths[monthIndex] += amt;
        if (isCashExp) branchMatrixMap[e.branchId].cashOutflowMonths[monthIndex] += amt;
      } else if (req.user.role !== 'director') {
        companyMatrixRow.outflowMonths[monthIndex] += amt;
        if (isCashExp) companyMatrixRow.cashOutflowMonths[monthIndex] += amt;
      }
    }

    const branchMatrixRows = Object.values(branchMatrixMap);
    const hasCompanyExpenses = companyMatrixRow.outflowMonths.some(v => v > 0);
    if (hasCompanyExpenses && req.user.role !== 'director') {
      branchMatrixRows.push(companyMatrixRow);
    }

    const matrixTotals = {
      inflowMonths: Array(12).fill(0),
      cashInflowMonths: Array(12).fill(0),
      nonCashInflowMonths: Array(12).fill(0),
      outflowMonths: Array(12).fill(0),
      cashOutflowMonths: Array(12).fill(0),
      inkassatsiyaMonths: Array(12).fill(0),
      kassaOstatkaMonths: Array(12).fill(0),
      netMonths: Array(12).fill(0),
      totalInflow: 0,
      totalCashInflow: 0,
      totalNonCashInflow: 0,
      totalOutflow: 0,
      totalCashOutflow: 0,
      totalInkassatsiya: 0,
      totalKassaOstatka: 0,
      totalNet: 0,
      margin: 0
    };

    for (const row of branchMatrixRows) {
      row.totalInflow = row.inflowMonths.reduce((a, b) => a + b, 0);
      row.totalCashInflow = row.cashInflowMonths.reduce((a, b) => a + b, 0);
      row.totalNonCashInflow = row.nonCashInflowMonths.reduce((a, b) => a + b, 0);
      row.totalOutflow = row.outflowMonths.reduce((a, b) => a + b, 0);
      row.totalCashOutflow = row.cashOutflowMonths.reduce((a, b) => a + b, 0);
      row.totalInkassatsiya = row.inkassatsiyaMonths.reduce((a, b) => a + b, 0);
      for (let m = 0; m < 12; m++) {
        row.netMonths[m] = row.inflowMonths[m] - row.outflowMonths[m];
        row.kassaOstatkaMonths[m] = row.cashInflowMonths[m] - row.cashOutflowMonths[m] - row.inkassatsiyaMonths[m];
        matrixTotals.inflowMonths[m] += row.inflowMonths[m];
        matrixTotals.cashInflowMonths[m] += row.cashInflowMonths[m];
        matrixTotals.nonCashInflowMonths[m] += row.nonCashInflowMonths[m];
        matrixTotals.outflowMonths[m] += row.outflowMonths[m];
        matrixTotals.cashOutflowMonths[m] += row.cashOutflowMonths[m];
        matrixTotals.inkassatsiyaMonths[m] += row.inkassatsiyaMonths[m];
        matrixTotals.kassaOstatkaMonths[m] += row.kassaOstatkaMonths[m];
        matrixTotals.netMonths[m] += row.netMonths[m];
      }
      row.totalNet = row.totalInflow - row.totalOutflow;
      row.totalKassaOstatka = row.kassaOstatkaMonths.reduce((a, b) => a + b, 0);
      row.margin = row.totalInflow > 0 ? Number(((row.totalNet / row.totalInflow) * 100).toFixed(1)) : 0;
    }
    matrixTotals.totalInflow = matrixTotals.inflowMonths.reduce((a, b) => a + b, 0);
    matrixTotals.totalCashInflow = matrixTotals.cashInflowMonths.reduce((a, b) => a + b, 0);
    matrixTotals.totalNonCashInflow = matrixTotals.nonCashInflowMonths.reduce((a, b) => a + b, 0);
    matrixTotals.totalOutflow = matrixTotals.outflowMonths.reduce((a, b) => a + b, 0);
    matrixTotals.totalCashOutflow = matrixTotals.cashOutflowMonths.reduce((a, b) => a + b, 0);
    matrixTotals.totalInkassatsiya = matrixTotals.inkassatsiyaMonths.reduce((a, b) => a + b, 0);
    matrixTotals.totalKassaOstatka = matrixTotals.kassaOstatkaMonths.reduce((a, b) => a + b, 0);
    matrixTotals.totalNet = matrixTotals.totalInflow - matrixTotals.totalOutflow;
    matrixTotals.margin = matrixTotals.totalInflow > 0
      ? Number(((matrixTotals.totalNet / matrixTotals.totalInflow) * 100).toFixed(1))
      : 0;

    // 6. Cash Flow & Hamyonlar (Opening -> Inflow -> Outflow -> Closing) va 12 oylik Moddalar jadvali (1-rasm)
    // Hamyonlar balansini (periodStart dan oldingi Opening va periodStart..periodEnd ichidagi harakat) hisoblaymiz
    const walletCalc = {
      cash: { opening: 0, in: 0, out: 0, inkassatsiyaOut: 0, closing: 0 },
      bank: { opening: 0, terminalIn: 0, qrcodeIn: 0, perechisleniyaIn: 0, valyutaHisobIn: 0, inkassatsiyaIn: 0, in: 0, out: 0, closing: 0 },
      transfer: { opening: 0, in: 0, out: 0, closing: 0 }
    };

    const incomeByMethodMonths = {
      cash: Array(12).fill(0),
      qrcode: Array(12).fill(0),
      transfer: Array(12).fill(0),
      terminal: Array(12).fill(0),
      perechisleniya: Array(12).fill(0),
      valyuta_hisob: Array(12).fill(0),
      other: Array(12).fill(0)
    };
    const incomeByTypeMonths = {
      room: Array(12).fill(0),
      penalty: Array(12).fill(0),
      advance: Array(12).fill(0),
      other: Array(12).fill(0)
    };
    const totalIncomeByMonth = Array(12).fill(0);
    let priorYearsCash = 0; // tanlangan yildan oldingi yillarning sof pul qoldig'i (balans tekshiruvi uchun)

    for (const p of allPayments) {
      const amt = p.amount || 0;
      const pTime = new Date(p.createdAt);
      const method = p.method || 'cash';
      if (pTime < yearStart) priorYearsCash += amt;

      // Hamyonlar uchun: periodStart dan oldingi = Opening Balance
      if (pTime < periodStart) {
        if (method === 'cash') walletCalc.cash.opening += amt;
        else if (method === 'terminal' || method === 'qrcode' || method === 'perechisleniya' || method === 'valyuta_hisob') walletCalc.bank.opening += amt;
        else if (method === 'transfer') walletCalc.transfer.opening += amt;
        else walletCalc.cash.opening += amt;
      } else if (pTime >= periodStart && pTime <= periodEnd) {
        if (method === 'cash') walletCalc.cash.in += amt;
        else if (method === 'terminal') {
          walletCalc.bank.terminalIn += amt;
          walletCalc.bank.in += amt;
        } else if (method === 'qrcode') {
          walletCalc.bank.qrcodeIn += amt;
          walletCalc.bank.in += amt;
        } else if (method === 'perechisleniya') {
          walletCalc.bank.perechisleniyaIn += amt;
          walletCalc.bank.in += amt;
        } else if (method === 'valyuta_hisob') {
          walletCalc.bank.valyutaHisobIn += amt;
          walletCalc.bank.in += amt;
        } else if (method === 'transfer') {
          walletCalc.transfer.in += amt;
        } else {
          walletCalc.cash.in += amt;
        }
      }

      // Tanlangan yilning 12 oyi uchun
      if (pTime >= yearStart && pTime <= yearEnd) {
        const { year: pYear, monthIndex } = getBusinessYearMonth(pTime);
        if (pYear === year && monthIndex >= 0 && monthIndex < 12) {
          totalIncomeByMonth[monthIndex] += amt;
          if (method === 'cash') incomeByMethodMonths.cash[monthIndex] += amt;
          else if (method === 'qrcode') incomeByMethodMonths.qrcode[monthIndex] += amt;
          else if (method === 'transfer') incomeByMethodMonths.transfer[monthIndex] += amt;
          else if (method === 'terminal') incomeByMethodMonths.terminal[monthIndex] += amt;
          else if (method === 'perechisleniya') incomeByMethodMonths.perechisleniya[monthIndex] += amt;
          else if (method === 'valyuta_hisob') incomeByMethodMonths.valyuta_hisob[monthIndex] += amt;
          else incomeByMethodMonths.other[monthIndex] += amt;

          const pType = p.type || 'room';
          if (pType === 'room') incomeByTypeMonths.room[monthIndex] += amt;
          else if (pType === 'penalty') incomeByTypeMonths.penalty[monthIndex] += amt;
          else if (pType === 'advance') incomeByTypeMonths.advance[monthIndex] += amt;
          else incomeByTypeMonths.other[monthIndex] += amt;
        }
      }
    }

    // Xarajatlarni 12 oyga va Hamyonlarga taqsimlash
    const expenseRowMap = {};
    const totalExpenseByMonth = Array(12).fill(0);
    const cashExpenseByMonth = Array(12).fill(0);
    const bankExpenseByMonth = Array(12).fill(0);
    const inkassatsiyaByMonth = Array(12).fill(0);

    // Biznes egasining Google Sheet'idagi asosiy qatorlar har doim ko'rinib turishi uchun default qatorlarni tayyorlab qo'yamiz
    const defaultSheetRows = [
      { rowKey: 'cogs_oziq ovqat', displayName: 'Oziq-ovqat (Продукта)', pnlGroup: 'cogs', sortOrder: 101 },
      { rowKey: 'cogs_nonushta xarajati', displayName: 'Nonushta xarajati', pnlGroup: 'cogs', sortOrder: 102 },
      { rowKey: 'cogs_tozalik vositalari', displayName: 'Tozalik va yuvish vositalari (Моющий)', pnlGroup: 'cogs', sortOrder: 103 },
      { rowKey: 'cogs_gigenik xarajat', displayName: 'Gigiyena vositalari', pnlGroup: 'cogs', sortOrder: 104 },
      { rowKey: 'cogs_pastel xarajatlari', displayName: 'Pastel va choyshab xarajatlari', pnlGroup: 'cogs', sortOrder: 105 },
      { rowKey: 'cogs_kunlik ishchilar', displayName: 'Kunlik ishchilar', pnlGroup: 'cogs', sortOrder: 106 },
      { rowKey: 'cogs_turizm sayohatlar', displayName: "Turistik yig'im (Тур. Сбор) va E-Mehmon", pnlGroup: 'cogs', sortOrder: 107 },
      { rowKey: 'payroll_salary', displayName: 'Xodimlar maoshi (Зарплата)', pnlGroup: 'opex_payroll', sortOrder: 201 },
      { rowKey: 'payroll_accounting', displayName: 'Buxgalteriya (Бухгалтерия)', pnlGroup: 'opex_payroll', sortOrder: 202 },
      { rowKey: 'rent_bank', displayName: 'Ijara (Perechisleniye / Bank)', pnlGroup: 'opex_rent', sortOrder: 210 },
      { rowKey: 'rent_cash', displayName: 'Ijara (Naqd / Karta)', pnlGroup: 'opex_rent', sortOrder: 211 },
      { rowKey: "util_kommunal to'lovlar", displayName: "Kommunal to'lovlar (Elektr, Gaz, Suv, Musor)", pnlGroup: 'opex_utilities', sortOrder: 224 },
      { rowKey: 'util_telekommunikatsiya', displayName: 'Telekommunikatsiya va Internet (Uztelecom)', pnlGroup: 'opex_utilities', sortOrder: 226 },
      { rowKey: 'util_it va server xarajatlari', displayName: 'IT, Server va Kassa apparat abonent', pnlGroup: 'opex_utilities', sortOrder: 227 },
      { rowKey: 'opex_repair', displayName: "Ta'mirlash (Ремонт)", pnlGroup: 'opex_maintenance', sortOrder: 250 },
      { rowKey: 'admin_marketing va reklama', displayName: 'Marketing va reklama (Target)', pnlGroup: 'opex_admin', sortOrder: 301 },
      { rowKey: 'admin_bosh ofis xarajatlari', displayName: "Bosh ofis va Ma'muriy xarajatlar", pnlGroup: 'opex_admin', sortOrder: 302 },
      { rowKey: 'admin_boshqa xarajatlar', displayName: 'Boshqa operatsion xarajatlar (Прочие)', pnlGroup: 'opex_admin', sortOrder: 310 },
      { rowKey: 'tax_aylanma soliq', displayName: 'Aylanma soliq / QQS (НДС) / Foyda solig\'i', pnlGroup: 'taxes', sortOrder: 400 },
      { rowKey: "tax_daromad solig'i", displayName: "Daromad solig'i (НДФЛ)", pnlGroup: 'taxes', sortOrder: 401 },
      { rowKey: 'tax_ijtimoiy soliq', displayName: 'Ijtimoiy soliq (Социальный налог)', pnlGroup: 'taxes', sortOrder: 402 },
      { rowKey: 'tax_inps', displayName: 'INPS (ИНПС)', pnlGroup: 'taxes', sortOrder: 403 },
      { rowKey: 'tax_rent', displayName: "Arendadan daromad solig'i", pnlGroup: 'taxes', sortOrder: 405 }
    ];

    for (const def of defaultSheetRows) {
      expenseRowMap[def.rowKey] = {
        key: def.rowKey,
        name: def.displayName,
        pnlGroup: def.pnlGroup,
        sortOrder: def.sortOrder,
        months: Array(12).fill(0),
        total: 0,
        sharePercent: 0
      };
    }

    let dividendsPaidYear = 0; // tanlangan yilda (davr oxirigacha) investorlarga to'langan dividend
    for (const e of allExpenses) {
      const amt = e.amount || 0;
      const effDate = getEffectiveExpenseDate(e);
      const source = e.paymentSource || 'cash';
      const cls = classifyExpense(e.category?.name, source, e.isCompanyExpense);
      if (cls.isDividend && effDate >= yearStart && effDate <= periodEnd) dividendsPaidYear += amt;
      if (!cls.isInkassatsiya && effDate < yearStart) priorYearsCash -= amt;

      // Hamyonlar balansi uchun
      if (effDate < periodStart) {
        if (cls.isInkassatsiya) {
          walletCalc.cash.opening -= amt;
          walletCalc.bank.opening += amt;
        } else if (source === 'bank') {
          walletCalc.bank.opening -= amt;
        } else if (source === 'transfer') {
          walletCalc.transfer.opening -= amt;
        } else {
          walletCalc.cash.opening -= amt;
        }
      } else if (effDate >= periodStart && effDate <= periodEnd) {
        if (cls.isInkassatsiya) {
          walletCalc.cash.inkassatsiyaOut += amt;
          walletCalc.bank.inkassatsiyaIn += amt;
        } else if (source === 'bank') {
          walletCalc.bank.out += amt;
        } else if (source === 'transfer') {
          walletCalc.transfer.out += amt;
        } else {
          walletCalc.cash.out += amt;
        }
      }

      // Tanlangan yilning 12 oyi uchun
      if (effDate >= yearStart && effDate <= yearEnd) {
        const { year: eYear, monthIndex } = getBusinessYearMonth(effDate);
        if (eYear === year && monthIndex >= 0 && monthIndex < 12) {
          if (cls.isInkassatsiya) {
            inkassatsiyaByMonth[monthIndex] += amt;
          } else {
            totalExpenseByMonth[monthIndex] += amt;
            if (source === 'bank' || source === 'transfer') {
              bankExpenseByMonth[monthIndex] += amt;
            } else {
              cashExpenseByMonth[monthIndex] += amt;
            }
            if (!expenseRowMap[cls.rowKey]) {
              expenseRowMap[cls.rowKey] = {
                key: cls.rowKey,
                name: cls.displayName,
                pnlGroup: cls.pnlGroup,
                sortOrder: cls.sortOrder,
                months: Array(12).fill(0),
                total: 0,
                sharePercent: 0
              };
            }
            expenseRowMap[cls.rowKey].months[monthIndex] += amt;
          }
        }
      }
    }

    // Custom Balance Items ichida boshlang'ich hamyon qoldiqlari bo'lsa qo'shamiz
    const customBalanceItems = readBalanceItems(companyId);
    // Filial filtri: aniq filial tanlansa faqat shu filialga biriktirilganlar; "Bosh ofis" da faqat biriktirilmaganlar;
    // "Barcha filiallar"da hammasi. Filialga biriktirilmaganlar endi har bir filial filtriga qo'shilmaydi.
    const itemMatchesFilter = (item) => {
      const itemBranch = item.branchId ? Number(item.branchId) : null;
      if (selectedBranchId) return itemBranch === Number(selectedBranchId);
      if (isCompanyOnlyFilter) return itemBranch === null;
      return true;
    };
    for (const item of customBalanceItems) {
      if (!itemMatchesFilter(item)) continue;
      if (item.category === 'opening_cash') walletCalc.cash.opening += Number(item.amount || 0);
      if (item.category === 'opening_bank') walletCalc.bank.opening += Number(item.amount || 0);
      if (item.category === 'opening_transfer') walletCalc.transfer.opening += Number(item.amount || 0);
    }

    walletCalc.cash.closing = walletCalc.cash.opening + walletCalc.cash.in - walletCalc.cash.out - walletCalc.cash.inkassatsiyaOut;
    walletCalc.bank.closing = walletCalc.bank.opening + walletCalc.bank.in + walletCalc.bank.inkassatsiyaIn - walletCalc.bank.out;
    walletCalc.transfer.closing = walletCalc.transfer.opening + walletCalc.transfer.in - walletCalc.transfer.out;

    const totalOpeningBalance = walletCalc.cash.opening + walletCalc.bank.opening + walletCalc.transfer.opening;
    const totalPeriodInflow = walletCalc.cash.in + walletCalc.bank.in + walletCalc.transfer.in;
    const totalPeriodOutflow = walletCalc.cash.out + walletCalc.bank.out + walletCalc.transfer.out;
    const totalPeriodNetCashFlow = totalPeriodInflow - totalPeriodOutflow;
    const totalClosingBalance = walletCalc.cash.closing + walletCalc.bank.closing + walletCalc.transfer.closing;

    const grandTotalIncome = totalIncomeByMonth.reduce((a, b) => a + b, 0);
    const grandTotalExpense = totalExpenseByMonth.reduce((a, b) => a + b, 0);

    const expenseRows = Object.values(expenseRowMap)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(row => {
        const total = row.months.reduce((a, b) => a + b, 0);
        return {
          ...row,
          total,
          sharePercent: grandTotalExpense > 0 ? Number(((total / grandTotalExpense) * 100).toFixed(1)) : 0
        };
      });

    const incomeRows = [
      {
        key: 'cash',
        name: 'НАКД (Naqd tushum)',
        months: incomeByMethodMonths.cash,
        total: incomeByMethodMonths.cash.reduce((a, b) => a + b, 0)
      },
      {
        key: 'qrcode',
        name: 'CLICK / QR-код (Ilova)',
        months: incomeByMethodMonths.qrcode,
        total: incomeByMethodMonths.qrcode.reduce((a, b) => a + b, 0)
      },
      {
        key: 'transfer',
        name: 'Картага (Karta / P2P)',
        months: incomeByMethodMonths.transfer,
        total: incomeByMethodMonths.transfer.reduce((a, b) => a + b, 0)
      },
      {
        key: 'terminal',
        name: 'Терминалдан тушган тушум',
        months: incomeByMethodMonths.terminal,
        total: incomeByMethodMonths.terminal.reduce((a, b) => a + b, 0)
      },
      {
        key: 'perechisleniya',
        name: 'Перечисление (Hisob raqamiga)',
        months: incomeByMethodMonths.perechisleniya,
        total: incomeByMethodMonths.perechisleniya.reduce((a, b) => a + b, 0)
      },
      {
        key: 'valyuta_hisob',
        name: 'Valyuta hisob raqam',
        months: incomeByMethodMonths.valyuta_hisob,
        total: incomeByMethodMonths.valyuta_hisob.reduce((a, b) => a + b, 0)
      }
    ].map(r => ({
      ...r,
      sharePercent: grandTotalIncome > 0 ? Number(((r.total / grandTotalIncome) * 100).toFixed(1)) : 0
    }));

    const otherMethodTotal = incomeByMethodMonths.other.reduce((a, b) => a + b, 0);
    const additionalServicesMonths = incomeByTypeMonths.penalty.map((v, i) => v + incomeByTypeMonths.other[i]);
    const additionalServicesTotal = additionalServicesMonths.reduce((a, b) => a + b, 0);

    const netCashFlowByMonth = totalIncomeByMonth.map((inc, idx) => inc - totalExpenseByMonth[idx]);
    // Boshqaruv kompaniyasi daromadi (Управляющая компания — Sof foydaning 15% i, agar sof foyda > 0 bo'lsa)
    const managementFeePercent = 15;
    const managementFeeByMonth = netCashFlowByMonth.map(net => (net > 0 ? Math.round(net * (managementFeePercent / 100)) : 0));
    const grandTotalManagementFee = managementFeeByMonth.reduce((a, b) => a + b, 0);
    // Kassadagi ostatka pul (har bir oy uchun):
    // Umumiy tushum - (QR + Terminal + Karta + Perechisleniya) - Naqd xarajat - Inkassatsiya = Naqd tushum - Naqd xarajat - Inkassatsiya
    const kassaOstatkaByMonth = totalIncomeByMonth.map((inc, idx) => {
      const nonCashInc = (incomeByMethodMonths.qrcode[idx] || 0) + (incomeByMethodMonths.terminal[idx] || 0) + (incomeByMethodMonths.transfer[idx] || 0) + (incomeByMethodMonths.perechisleniya[idx] || 0) + (incomeByMethodMonths.valyuta_hisob[idx] || 0);
      const cashInc = inc - nonCashInc;
      return cashInc - (cashExpenseByMonth[idx] || 0) - (inkassatsiyaByMonth[idx] || 0);
    });
    const bankOstatkaByMonth = totalIncomeByMonth.map((_, idx) => {
      const nonCashInc = (incomeByMethodMonths.qrcode[idx] || 0) + (incomeByMethodMonths.terminal[idx] || 0) + (incomeByMethodMonths.transfer[idx] || 0) + (incomeByMethodMonths.perechisleniya[idx] || 0) + (incomeByMethodMonths.valyuta_hisob[idx] || 0);
      return nonCashInc + (inkassatsiyaByMonth[idx] || 0) - (bankExpenseByMonth[idx] || 0);
    });
    const grandTotalKassaOstatka = kassaOstatkaByMonth.reduce((a, b) => a + b, 0);
    const grandTotalBankOstatka = bankOstatkaByMonth.reduce((a, b) => a + b, 0);

    // 7. P&L hisob-kitoblari: Earned Revenue (Yashab o'tilgan kunlar) va Accrued Payroll (Hisoblangan oylik)
    const overlappingBookings = isCompanyOnlyFilter ? [] : await prisma.booking.findMany({
      where: {
        companyId,
        ...(selectedBranchId ? { branchId: selectedBranchId } : {}),
        status: { in: ['active', 'checked_out'] },
        checkIn: { lte: yearEnd },
        OR: [
          { checkOutActual: { gte: yearStart } },
          { checkOutExpected: { gte: yearStart }, status: 'active' }
        ]
      },
      select: {
        id: true,
        roomId: true,
        branchId: true,
        checkIn: true,
        checkOutActual: true,
        checkOutExpected: true,
        status: true,
        totalPrice: true,
        paidAmount: true,
        room: { select: { pricePerNight: true } }
      }
    });

    const earnedRoomRevenueByMonth = Array(12).fill(0);
    const soldRoomNightsByMonth = Array(12).fill(0);
    const capacityRoomNightsByMonth = Array(12).fill(0);

    // Tun biznes kuniga tegishli: 08:00 dan oldingi vaqt oldingi kunga kiradi
    const BIZ_SHIFT_MS = 8 * 60 * 60 * 1000;
    const toBizDay = (dt) => {
      const x = new Date(new Date(dt).getTime() - BIZ_SHIFT_MS);
      return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    };
    const nextDayMs = (ms) => {
      const x = new Date(ms);
      return new Date(x.getFullYear(), x.getMonth(), x.getDate() + 1).getTime();
    };

    // Har bir bronni o'zi band qilgan kunlarga oldindan yoyamiz (har kun uchun barcha bronlarni aylanish serverni qotirib qo'yardi)
    const firstYearDayMs = new Date(year, 0, 1).getTime();
    const lastYearDayMs = new Date(year, 11, 31).getTime();
    const dayStats = new Map();
    for (const b of overlappingBookings) {
      const cIn = new Date(b.checkIn);
      const cOut = b.status === 'checked_out' && b.checkOutActual ? new Date(b.checkOutActual) : new Date(b.checkOutExpected);
      const inDay = toBizDay(cIn);
      const outDay = toBizDay(cOut);
      const nights = Math.max(1, Math.round((outDay - inDay) / (1000 * 60 * 60 * 24)));
      const dailyRate = b.totalPrice > 0 ? (b.totalPrice / nights) : (b.room?.pricePerNight || 0);
      // Chiqib ketish kuni band tun emas (outDay hisobga olinmaydi). Kun ichida kirib-chiqqan bron 1 tun hisoblanadi.
      const endDayExclusive = outDay > inDay ? outDay : nextDayMs(inDay);
      for (let dayMs = Math.max(inDay, firstYearDayMs); dayMs < endDayExclusive && dayMs <= lastYearDayMs; dayMs = nextDayMs(dayMs)) {
        if (!dayStats.has(dayMs)) dayStats.set(dayMs, { rooms: new Set(), revenue: 0 });
        const stat = dayStats.get(dayMs);
        // Bir xonada bir kunda bir nechta bron bo'lsa, hammasining daromadi qo'shiladi (xona esa bir marta band hisoblanadi)
        stat.rooms.add(b.roomId);
        stat.revenue += dailyRate;
      }
    }

    for (let m = 0; m < 12; m++) {
      const daysInMonth = new Date(year, m + 1, 0).getDate();
      const isFutureMonth = year > now.getFullYear() || (year === now.getFullYear() && m > now.getMonth());
      if (isFutureMonth) {
        capacityRoomNightsByMonth[m] = totalRoomsCount * daysInMonth;
        continue;
      }
      const isCurrentMonth = year === now.getFullYear() && m === now.getMonth();
      const evalDays = isCurrentMonth ? Math.max(1, Math.min(now.getDate(), daysInMonth)) : daysInMonth;
      capacityRoomNightsByMonth[m] = totalRoomsCount * evalDays;

      for (let d = 1; d <= evalDays; d++) {
        const stat = dayStats.get(new Date(year, m, d).getTime());
        if (!stat) continue;
        soldRoomNightsByMonth[m] += stat.rooms.size;
        earnedRoomRevenueByMonth[m] += Math.round(stat.revenue);
      }
    }

    const earnedTotalRevenueByMonth = earnedRoomRevenueByMonth.map((rev, m) => rev + additionalServicesMonths[m]);

    // 8. Payroll (Hisoblangan maosh va Xodimlar oldidagi joriy qarz — Balans va P&L uchun)
    const staffUsers = await prisma.user.findMany({
      where: {
        companyId,
        role: { notIn: ['owner', 'investor', 'superadmin'] }
      },
      include: {
        branch: { select: { id: true, name: true, adminKpiTiers: true } }
      }
    });
    const staffIds = staffUsers.map(u => u.id);

    const calYearStart = new Date(year, 0, 1);
    const calYearEnd = new Date(year, 11, 31, 23, 59, 59, 999);

    const [salaryHistories, yearClosedShifts, yearAttendances, yearCleanings, yearPayrollTxs] = await Promise.all([
      prisma.userSalaryHistory.findMany({
        where: {
          userId: { in: staffIds },
          month: { startsWith: `${year}-` }
        }
      }),
      prisma.shift.findMany({
        where: {
          companyId,
          status: 'closed',
          createdAt: { gte: calYearStart, lte: calYearEnd }
        },
        select: { id: true, adminId: true, branchId: true, shiftType: true, totalIncome: true, createdAt: true }
      }),
      prisma.attendance.findMany({
        where: {
          companyId,
          userId: { in: staffIds },
          workDate: { gte: calYearStart, lte: calYearEnd }
        },
        select: { userId: true, branchId: true, workDate: true }
      }),
      prisma.cleaningTask.findMany({
        where: {
          companyId,
          cleanerId: { in: staffIds },
          status: 'completed',
          createdAt: { gte: calYearStart, lte: calYearEnd }
        },
        select: { cleanerId: true, branchId: true, createdAt: true }
      }),
      prisma.payrollTransaction.findMany({
        where: {
          companyId,
          userId: { in: staffIds },
          date: { gte: calYearStart, lte: calYearEnd }
        },
        select: { userId: true, branchId: true, type: true, amount: true, date: true }
      })
    ]);

    const salaryHistoryMap = {};
    for (const sh of salaryHistories) {
      salaryHistoryMap[`${sh.userId}_${sh.month}`] = sh;
    }

    const accruedPayrollByMonth = Array(12).fill(0);
    const targetBalanceMonthIndex = selectedMonth ? selectedMonth - 1 : businessNow.getMonth();
    const staffPayablesList = [];
    const staffOverAdvancesList = [];
    const userRunning = {};
    for (let m = 0; m < 12; m++) {
      const isFuture = year > now.getFullYear() || (year === now.getFullYear() && m > now.getMonth());
      if (isFuture) continue;

      const mStr = `${year}-${String(m + 1).padStart(2, '0')}`;
      const mEndDate = new Date(year, m + 1, 0, 23, 59, 59, 999);

      const mShifts = yearClosedShifts.filter(s => {
        const d = new Date(s.createdAt);
        return d.getFullYear() === year && d.getMonth() === m && (!selectedBranchId || s.branchId === selectedBranchId);
      });

      const branchIncomeInMonth = {};
      const userShiftStats = {};
      for (const s of mShifts) {
        branchIncomeInMonth[s.branchId] = (branchIncomeInMonth[s.branchId] || 0) + (s.totalIncome || 0);
        if (!userShiftStats[s.adminId]) userShiftStats[s.adminId] = { count: 0, income: 0 };
        userShiftStats[s.adminId].count += 1;
        userShiftStats[s.adminId].income += (s.totalIncome || 0);
      }

      const userAttDays = {};
      for (const a of yearAttendances) {
        const d = new Date(a.workDate);
        if (d.getFullYear() === year && d.getMonth() === m && (!selectedBranchId || a.branchId === selectedBranchId)) {
          if (!userAttDays[a.userId]) userAttDays[a.userId] = new Set();
          userAttDays[a.userId].add(d.toISOString().slice(0, 10));
        }
      }

      const userCleanedCount = {};
      for (const c of yearCleanings) {
        const d = new Date(c.createdAt);
        if (d.getFullYear() === year && d.getMonth() === m && (!selectedBranchId || c.branchId === selectedBranchId)) {
          userCleanedCount[c.cleanerId] = (userCleanedCount[c.cleanerId] || 0) + 1;
        }
      }

      const userTxMap = {};
      for (const t of yearPayrollTxs) {
        const d = new Date(t.date);
        if (d.getFullYear() === year && d.getMonth() === m && (!selectedBranchId || t.branchId === selectedBranchId)) {
          if (!userTxMap[t.userId]) userTxMap[t.userId] = { advance: 0, penalty: 0, bonus: 0, salary_payment: 0 };
          if (userTxMap[t.userId][t.type] !== undefined) {
            userTxMap[t.userId][t.type] += (t.amount || 0);
          }
        }
      }

      for (const u of staffUsers) {
        if (isCompanyOnlyFilter) continue;
        const shiftCount = userShiftStats[u.id]?.count || 0;
        const shiftIncome = userShiftStats[u.id]?.income || 0;
        const attCount = userAttDays[u.id]?.size || 0;
        const cleanCount = userCleanedCount[u.id] || 0;
        const tx = userTxMap[u.id] || { advance: 0, penalty: 0, bonus: 0, salary_payment: 0 };
        const hasActivity = shiftCount > 0 || attCount > 0 || cleanCount > 0 || (tx.advance + tx.penalty + tx.bonus + tx.salary_payment) > 0;

        if (u.createdAt && new Date(u.createdAt) > mEndDate && !hasActivity) continue;
        if (!u.isActive && !hasActivity) continue;
        if (selectedBranchId && u.branchId !== selectedBranchId && !hasActivity) continue;

        const sh = salaryHistoryMap[`${u.id}_${mStr}`];
        const effSalary = sh?.salary !== undefined ? sh.salary : (u.salary || 0);
        const effType = sh?.salaryType || u.salaryType;

        let shiftEarnings = 0;
        if (effType === 'per_shift') {
          if (['admin', 'owner', 'supervisor', 'director'].includes(u.role)) {
            shiftEarnings = shiftCount * effSalary;
          } else {
            shiftEarnings = attCount * effSalary;
          }
        } else if (effType === 'per_room') {
          shiftEarnings = cleanCount * effSalary;
        }
        shiftEarnings = roundSalary(shiftEarnings);

        let effKpiPct = u.kpiPercentage || 0;
        let appliedFixedSalary = null;
        if (u.role === 'admin' && u.branch?.adminKpiTiers) {
          let tiers = [];
          try {
            tiers = typeof u.branch.adminKpiTiers === 'string' ? JSON.parse(u.branch.adminKpiTiers) : u.branch.adminKpiTiers;
          } catch (e) {}
          if (Array.isArray(tiers) && tiers.length > 0) {
            const bTotal = branchIncomeInMonth[u.branchId] || 0;
            tiers.sort((a, b) => b.threshold - a.threshold);
            let met = false;
            for (const tier of tiers) {
              if (bTotal >= tier.threshold) {
                effKpiPct = tier.percentage !== undefined && tier.percentage !== '' ? Number(tier.percentage) : 0;
                appliedFixedSalary = tier.fixedSalary !== undefined && tier.fixedSalary !== '' ? Number(tier.fixedSalary) : null;
                met = true;
                break;
              }
            }
            if (!met) effKpiPct = 0;
          }
        }

        const kpiEarnings = effKpiPct > 0 ? roundSalary(shiftIncome * (effKpiPct / 100)) : 0;
        const baseSalary = roundSalary(appliedFixedSalary !== null ? appliedFixedSalary : (effType === 'static' ? effSalary : shiftEarnings));
        let accruedForUser = Math.max(0, roundSalary(baseSalary + kpiEarnings + tx.bonus - tx.penalty));
        // Direktor oyligini o'zi yozadi (Oylik sahifasidagidek): hisoblangandan ortig'i ham uning oyligi sanaladi, qarz emas
        const isDirectorOverpaid = u.role === 'director' && tx.advance + tx.salary_payment > accruedForUser;
        if (isDirectorOverpaid) accruedForUser = roundSalary(tx.advance + tx.salary_payment);
        accruedPayrollByMonth[m] += accruedForUser;

        // Qarz oylar bo'yicha YIG'ILIB boradi: oldingi oylardagi to'lanmagan oylik ham majburiyat (yil boshidan tanlangan oygacha)
        if (m <= targetBalanceMonthIndex) {
          const monthNet = isDirectorOverpaid ? 0 : roundSalary(baseSalary + kpiEarnings + tx.bonus - tx.penalty - tx.advance - tx.salary_payment);
          if (!userRunning[u.id]) {
            userRunning[u.id] = { net: 0, accrued: 0, paid: 0, name: u.name, role: u.role, branchName: u.branch?.name || 'Bosh ofis' };
          }
          userRunning[u.id].net += monthNet;
          userRunning[u.id].accrued += accruedForUser;
          userRunning[u.id].paid += tx.advance + tx.salary_payment;
        }
      }
    }

    for (const [uid, r] of Object.entries(userRunning)) {
      const net = roundSalary(r.net);
      if (net > 0) {
        staffPayablesList.push({ userId: Number(uid), name: r.name, role: r.role, branchName: r.branchName, accrued: r.accrued, paid: r.paid, payable: net });
      } else if (net < 0) {
        staffOverAdvancesList.push({ userId: Number(uid), name: r.name, role: r.role, branchName: r.branchName, accrued: r.accrued, paid: r.paid, overAdvance: Math.abs(net) });
      }
    }

    // 9. P&L Pog'onalarini (Waterfall) yig'ish
    const sumRowMonths = (rows) => {
      const arr = Array(12).fill(0);
      for (const r of rows) {
        for (let m = 0; m < 12; m++) arr[m] += r.months[m];
      }
      return arr;
    };

    const cogsRows = expenseRows.filter(r => r.pnlGroup === 'cogs');
    const opexPayrollRows = expenseRows.filter(r => r.pnlGroup === 'opex_payroll');
    const opexRentRows = expenseRows.filter(r => r.pnlGroup === 'opex_rent');
    const opexUtilRows = expenseRows.filter(r => r.pnlGroup === 'opex_utilities');
    const opexRepairRows = expenseRows.filter(r => r.pnlGroup === 'opex_maintenance');
    const opexAdminRows = expenseRows.filter(r => r.pnlGroup === 'opex_admin');
    const taxRows = expenseRows.filter(r => r.pnlGroup === 'taxes');

    const totalCogsByMonth = sumRowMonths(cogsRows);
    const paidPayrollByMonth = sumRowMonths(opexPayrollRows);
    const nonPayrollOpexRows = [...opexRentRows, ...opexUtilRows, ...opexRepairRows, ...opexAdminRows];
    const nonPayrollOpexByMonth = sumRowMonths(nonPayrollOpexRows);
    const totalTaxByMonth = sumRowMonths(taxRows);

    const buildPnlSeries = (revenueMonths, payrollMonths) => {
      const grossProfitByMonth = revenueMonths.map((rev, m) => rev - totalCogsByMonth[m]);
      const opexByMonth = nonPayrollOpexByMonth.map((op, m) => op + payrollMonths[m]);
      const ebitdaByMonth = grossProfitByMonth.map((gp, m) => gp - opexByMonth[m]);
      const netProfitByMonth = ebitdaByMonth.map((eb, m) => eb - totalTaxByMonth[m]);

      const totalRevenue = revenueMonths.reduce((a, b) => a + b, 0);
      const totalCogs = totalCogsByMonth.reduce((a, b) => a + b, 0);
      const totalGrossProfit = grossProfitByMonth.reduce((a, b) => a + b, 0);
      const totalPayroll = payrollMonths.reduce((a, b) => a + b, 0);
      const totalOpex = opexByMonth.reduce((a, b) => a + b, 0);
      const totalEbitda = ebitdaByMonth.reduce((a, b) => a + b, 0);
      const totalTax = totalTaxByMonth.reduce((a, b) => a + b, 0);
      const totalNetProfit = netProfitByMonth.reduce((a, b) => a + b, 0);

      return {
        revenueByMonth: revenueMonths,
        totalRevenue,
        totalCogsByMonth,
        totalCogs,
        grossProfitByMonth,
        totalGrossProfit,
        grossMarginPercent: totalRevenue > 0 ? Number(((totalGrossProfit / totalRevenue) * 100).toFixed(1)) : 0,
        payrollByMonth: payrollMonths,
        totalPayroll,
        opexByMonth,
        totalOpex,
        ebitdaByMonth,
        totalEbitda,
        ebitdaMarginPercent: totalRevenue > 0 ? Number(((totalEbitda / totalRevenue) * 100).toFixed(1)) : 0,
        totalTaxByMonth,
        totalTax,
        netProfitByMonth,
        totalNetProfit,
        netMarginPercent: totalRevenue > 0 ? Number(((totalNetProfit / totalRevenue) * 100).toFixed(1)) : 0
      };
    };

    const accountingByMonth = sumRowMonths(opexPayrollRows.filter(r => r.key === 'payroll_accounting'));
    const accrualPayrollWithAccountingByMonth = accruedPayrollByMonth.map((v, m) => v + (accountingByMonth[m] || 0));
    const cashBasisPnl = buildPnlSeries(totalIncomeByMonth, paidPayrollByMonth);
    const accrualBasisPnl = buildPnlSeries(earnedTotalRevenueByMonth, accrualPayrollWithAccountingByMonth);

    // Investorlar ulushi
    const investors = await prisma.user.findMany({
      where: { companyId, role: 'investor', isActive: true },
      select: { id: true, name: true, investorSharePercentage: true, investorBranchIds: true, branchId: true }
    });

    const investorShares = investors.map(inv => {
      let allowedIds = [];
      if (inv.investorBranchIds) {
        try { allowedIds = JSON.parse(inv.investorBranchIds); } catch (e) {}
      }
      if (allowedIds.length === 0 && inv.branchId) allowedIds = [inv.branchId];

      const sharePct = inv.investorSharePercentage || 0;
      const monthsShare = Array(12).fill(0);
      if (!isCompanyOnlyFilter) {
        for (let m = 0; m < 12; m++) {
          let baseNet = 0;
          if (selectedBranchId) {
            if (allowedIds.length === 0 || allowedIds.includes(selectedBranchId)) {
              baseNet = Math.max(0, cashBasisPnl.netProfitByMonth[m]);
            }
          } else {
            for (const bRow of branchMatrixRows) {
              if (!bRow.isCompanyRow && (allowedIds.length === 0 || allowedIds.includes(bRow.branchId))) {
                baseNet += Math.max(0, bRow.netMonths[m]);
              }
            }
          }
          // Investor Profit jadvali bilan 100% bir xil formula: avval UK 15% ayiriladi, qolganidan investor ulushi olinadi
          const mgmtFee = baseNet > 0 ? Math.round(baseNet * 0.15) : 0;
          const distributableProfit = Math.max(0, baseNet - mgmtFee);
          monthsShare[m] = Math.round(distributableProfit * (sharePct / 100));
        }
      }
      return {
        id: inv.id,
        name: inv.name,
        sharePercentage: sharePct,
        branchIds: allowedIds,
        months: monthsShare,
        total: monthsShare.reduce((a, b) => a + b, 0)
      };
    });

    // 10. BALANS (Balance Sheet — Aktiv va Passiv)
    // A) Filiallar bo'yicha joriy naqd kassa taqsimoti (walletCalc bilan 100% bir xil qoidada)
    const branchCashMap = {};
    for (const b of branches) {
      if (selectedBranchId && b.id !== selectedBranchId) continue;
      if (isCompanyOnlyFilter) continue;
      branchCashMap[b.id] = { branchId: b.id, branchName: b.name, amount: 0 };
    }
    let companyCashAmount = 0;

    for (const p of allPayments) {
      if (new Date(p.createdAt) > periodEnd) continue;
      const method = p.method || 'cash';
      if (['terminal', 'qrcode', 'perechisleniya', 'valyuta_hisob', 'transfer'].includes(method)) continue;
      const bId = p.booking?.branchId;
      if (bId && branchCashMap[bId]) branchCashMap[bId].amount += (p.amount || 0);
      else companyCashAmount += (p.amount || 0);
    }
    for (const e of allExpenses) {
      const effDate = getEffectiveExpenseDate(e);
      if (effDate > periodEnd) continue;
      const source = e.paymentSource || 'cash';
      const cls = classifyExpense(e.category?.name, source, e.isCompanyExpense);
      const isCashOut = cls.isInkassatsiya || !['bank', 'transfer'].includes(source);
      if (!isCashOut) continue;
      if (e.branchId && branchCashMap[e.branchId]) branchCashMap[e.branchId].amount -= (e.amount || 0);
      else companyCashAmount -= (e.amount || 0);
    }
    for (const item of customBalanceItems) {
      if (!itemMatchesFilter(item) || item.category !== 'opening_cash') continue;
      const bId = item.branchId ? Number(item.branchId) : null;
      if (bId && branchCashMap[bId]) branchCashMap[bId].amount += Number(item.amount || 0);
      else companyCashAmount += Number(item.amount || 0);
    }

    const branchCashBreakdown = Object.values(branchCashMap);
    if (companyCashAmount !== 0 && !selectedBranchId) {
      branchCashBreakdown.push({
        branchId: null,
        branchName: 'Bosh ofis (Kompaniya umumiy)',
        amount: companyCashAmount
      });
    }

    // B) Mehmonlar qarzdorligi (Debitorlik — status: 'active' va totalPrice > paidAmount)
    // Hamda Mehmonlardan olingan bo'naklar (Kreditorlik — status: 'reserved' yoki ortiqcha to'lov)
    const activeAndReservedBookings = isCompanyOnlyFilter ? [] : await prisma.booking.findMany({
      where: {
        companyId,
        ...(selectedBranchId ? { branchId: selectedBranchId } : {}),
        status: { in: ['active', 'reserved'] }
      },
      include: {
        branch: { select: { name: true } },
        room: { select: { roomNumber: true, pricePerNight: true } },
        primaryGuest: { select: { firstName: true, lastName: true, phone: true } }
      }
    });

    const guestDebtsList = [];
    const clientAdvancesList = [];

    for (const b of activeAndReservedBookings) {
      const guestFullName = `${b.primaryGuest?.firstName || ''} ${b.primaryGuest?.lastName || ''}`.trim() || "Noma'lum mehmon";
      const total = Number(b.totalPrice || b.monthlyFee || 0);
      const paid = Number(b.paidAmount || 0);

      if (b.status === 'active') {
        const diff = total - paid;
        if (diff > 500) {
          guestDebtsList.push({
            bookingId: b.id,
            guestName: guestFullName,
            phone: b.primaryGuest?.phone || '-',
            branchName: b.branch?.name || '-',
            roomNumber: b.room?.roomNumber || '-',
            totalPrice: total,
            paidAmount: paid,
            debtAmount: Math.round(diff),
            bookingType: b.bookingType
          });
        } else if (paid > total + 500) {
          clientAdvancesList.push({
            bookingId: b.id,
            guestName: guestFullName,
            branchName: b.branch?.name || '-',
            roomNumber: b.room?.roomNumber || '-',
            type: 'Ortiqcha to\'lov (Avans)',
            amount: Math.round(paid - total)
          });
        }
      } else if (b.status === 'reserved' && paid > 0) {
        clientAdvancesList.push({
          bookingId: b.id,
          guestName: guestFullName,
          branchName: b.branch?.name || '-',
          roomNumber: b.room?.roomNumber || '-',
          type: 'Oldindan bron avansi',
          amount: Math.round(paid)
        });
      }
    }

    // C) Omborxona zaxiralari (Inventory — Bosh ombor va Filiallar ombori)
    const activeBatches = await prisma.inventoryBatch.findMany({
      where: {
        companyId,
        quantity: { gt: 0 },
        status: 'active',
        ...(selectedBranchId ? { branchId: selectedBranchId } : {})
      },
      include: {
        product: { include: { category: true } },
        branch: { select: { id: true, name: true } }
      }
    });

    // Filialga o'tkazilgan partiyalarda purchasePrice null bo'lsa, Bosh ombordagi narxini topish uchun barcha narxli partiyalarni olamiz
    const priceReferenceBatches = await prisma.inventoryBatch.findMany({
      where: { companyId, purchasePrice: { not: null, gt: 0 } },
      select: { productId: true, purchasePrice: true },
      orderBy: { purchaseDate: 'desc' }
    });
    const productPriceMap = {};
    for (const pb of priceReferenceBatches) {
      if (!productPriceMap[pb.productId]) {
        productPriceMap[pb.productId] = pb.purchasePrice;
      }
    }

    let mainWarehouseValue = 0;
    let branchWarehouseValue = 0;
    const inventoryBreakdown = [];

    for (const batch of activeBatches) {
      const unitPrice = batch.purchasePrice || productPriceMap[batch.productId] || 0;
      const totalVal = Math.round(batch.quantity * unitPrice);
      if (batch.branchId === null) {
        mainWarehouseValue += totalVal;
      } else {
        branchWarehouseValue += totalVal;
      }
      inventoryBreakdown.push({
        batchId: batch.id,
        productName: batch.product?.name || 'Mahsulot',
        categoryName: batch.product?.category?.name || '-',
        location: batch.branch?.name || 'Bosh ombor',
        isMainWarehouse: batch.branchId === null,
        quantity: batch.quantity,
        unit: batch.product?.measurementUnit || 'dona',
        unitPrice,
        totalValue: totalVal
      });
    }

    // D) Qo'lda kiritilgan Aktiv va Passiv bandlari (Asosiy vositalar, Kreditlar, Qo'shimcha qarzlar)
    const filteredCustomItems = customBalanceItems.filter(item => {
      if (!itemMatchesFilter(item)) return false;
      return !['opening_cash', 'opening_bank', 'opening_transfer'].includes(item.category);
    });

    const customFixedAssets = filteredCustomItems.filter(i => i.side === 'asset' && i.category === 'fixed_asset');
    const customReceivables = filteredCustomItems.filter(i => i.side === 'asset' && i.category === 'receivable');
    const customPayables = filteredCustomItems.filter(i => i.side === 'passive' && i.category === 'payable');
    const customLoans = filteredCustomItems.filter(i => i.side === 'passive' && i.category === 'loan');

    // AKTIVLAR JAMI
    // Manfiy qoldiq 0 ga tenglanmaydi: haqiqiy holat (minus) ko'rinadi va aktivlar jamiga ham shunday kiradi
    const cashAssetVal = walletCalc.cash.closing;
    const bankAssetVal = walletCalc.bank.closing;
    const transferAssetVal = walletCalc.transfer.closing;
    const totalLiquidCash = cashAssetVal + bankAssetVal + transferAssetVal;

    const guestDebtsTotal = guestDebtsList.reduce((s, d) => s + d.debtAmount, 0);
    const staffOverAdvancesTotal = staffOverAdvancesList.reduce((s, d) => s + d.overAdvance, 0);
    const customReceivablesTotal = customReceivables.reduce((s, i) => s + Number(i.amount || 0), 0);
    const totalReceivables = guestDebtsTotal + staffOverAdvancesTotal + customReceivablesTotal;

    const totalInventory = mainWarehouseValue + branchWarehouseValue;
    const totalFixedAssets = customFixedAssets.reduce((s, i) => s + Number(i.amount || 0), 0);

    const totalAssets = totalLiquidCash + totalReceivables + totalInventory + totalFixedAssets;

    // PASSIVLAR (Majburiyatlar + Xususiy Kapital)
    const payrollPayableTotal = staffPayablesList.reduce((s, p) => s + p.payable, 0);
    const clientAdvancesTotal = clientAdvancesList.reduce((s, c) => s + c.amount, 0);
    // Investor majburiyati = hisoblangan ulush − allaqachon to'langan dividend (yil boshidan tanlangan davr oxirigacha).
    // Dividend kategoriyasi bo'yicha xarajatlar (classifyExpense: isDividend) shu yerda ayriladi.
    const investorAccruedTotal = selectedMonth
      ? investorShares.reduce((s, inv) => s + inv.months.slice(0, selectedMonth).reduce((a, b) => a + b, 0), 0)
      : investorShares.reduce((s, inv) => s + inv.total, 0);
    const investorPayableTotal = Math.max(0, investorAccruedTotal - dividendsPaidYear);
    const customPayablesTotal = customPayables.reduce((s, i) => s + Number(i.amount || 0), 0);

    const totalShortTermLiabilities = payrollPayableTotal + clientAdvancesTotal + investorPayableTotal + customPayablesTotal;
    const totalLongTermLiabilities = customLoans.reduce((s, i) => s + Number(i.amount || 0), 0);
    const totalLiabilities = totalShortTermLiabilities + totalLongTermLiabilities;

    // Balans tengligi: Xususiy Kapital (Sof Aktivlar) = Jami Aktivlar - Jami Majburiyatlar
    const periodNetProfit = selectedMonth
      ? cashBasisPnl.netProfitByMonth[selectedMonth - 1]
      : cashBasisPnl.totalNetProfit;
    const totalEquity = totalAssets - totalLiabilities;
    const ownerBaseCapital = totalEquity - periodNetProfit;

    // MUSTAQIL TEKSHIRUV: kapital alohida yig'iladi va "Aktivlar − Majburiyatlar" bilan solishtiriladi.
    // Foyda kassa usulida, balansda esa ombor va qarzlar ham bor, shuning uchun ular alohida qo'shib-ayiriladi (aks holda farq doim chiqardi).
    // Qolgan farq = kapital bilan yopilmagan qo'lda kiritilgan bandlar yoki hamyon va P&L orasidagi nomuvofiqlik.
    const declaredOwnerCapital = customBalanceItems
      .filter(i => itemMatchesFilter(i) && i.side === 'passive' && i.category === 'owner_capital')
      .reduce((s, i) => s + Number(i.amount || 0), 0);
    const ytdNetProfit = cashBasisPnl.netProfitByMonth
      .slice(0, selectedMonth || 12)
      .reduce((a, b) => a + b, 0);
    const balanceAdjustments = totalInventory + guestDebtsTotal + staffOverAdvancesTotal
      - clientAdvancesTotal - payrollPayableTotal - investorPayableTotal;
    const independentEquity = declaredOwnerCapital + priorYearsCash + ytdNetProfit - dividendsPaidYear + balanceAdjustments;
    const isHistoricalPeriod = periodEnd < now;
    const balanceDifference = Math.round(totalEquity - independentEquity);

    const currentAssets = totalLiquidCash + totalReceivables + totalInventory;
    const currentRatio = totalShortTermLiabilities > 0
      ? Number((currentAssets / totalShortTermLiabilities).toFixed(2))
      : null;
    const cashRatio = totalShortTermLiabilities > 0
      ? Number((totalLiquidCash / totalShortTermLiabilities).toFixed(2))
      : null;
    const debtToAssetsPercent = totalAssets > 0
      ? Number(((totalLiabilities / totalAssets) * 100).toFixed(1))
      : 0;
    const equityPercent = totalAssets > 0
      ? Number(((Math.max(0, totalEquity) / totalAssets) * 100).toFixed(1))
      : 100;

    res.json({
      success: true,
      data: {
        meta: {
          year,
          selectedMonth,
          selectedBranchId: isCompanyOnlyFilter ? 'company' : selectedBranchId,
          branches
        },
        walletSummary: {
          openingBalance: totalOpeningBalance,
          totalInflow: totalPeriodInflow,
          totalOutflow: totalPeriodOutflow,
          netCashFlow: totalPeriodNetCashFlow,
          closingBalance: totalClosingBalance,
          inkassatsiya: walletCalc.cash.inkassatsiyaOut,
          periodCashBalance: walletCalc.cash.in - walletCalc.cash.out - walletCalc.cash.inkassatsiyaOut,
          periodBankBalance: (walletCalc.bank.in + walletCalc.transfer.in) + walletCalc.bank.inkassatsiyaIn - (walletCalc.bank.out + walletCalc.transfer.out),
          periodNonCashInflow: walletCalc.bank.in + walletCalc.transfer.in,
          wallets: walletCalc
        },
        cashFlow: {
          branchMatrix: {
            rows: branchMatrixRows,
            totals: matrixTotals
          },
          categoryMatrix: {
            incomeRows,
            otherMethodTotal,
            additionalServicesMonths,
            additionalServicesTotal,
            totalIncomeByMonth,
            grandTotalIncome,
            managementFeePercent,
            managementFeeByMonth,
            grandTotalManagementFee,
            expenseRows,
            totalExpenseByMonth,
            cashExpenseByMonth,
            bankExpenseByMonth,
            grandTotalExpense,
            netCashFlowByMonth,
            grandTotalNetCashFlow: grandTotalIncome - grandTotalExpense,
            inkassatsiyaByMonth,
            grandTotalInkassatsiya: inkassatsiyaByMonth.reduce((a, b) => a + b, 0),
            kassaOstatkaByMonth,
            grandTotalKassaOstatka,
            bankOstatkaByMonth,
            grandTotalBankOstatka
          }
        },
        pnl: {
          cashBasis: cashBasisPnl,
          accrualBasis: accrualBasisPnl,
          operationalMetrics: {
            totalRooms: totalRoomsCount,
            soldRoomNightsByMonth,
            capacityRoomNightsByMonth,
            occupancyRateByMonth: capacityRoomNightsByMonth.map((cap, m) =>
              cap > 0 ? Number(((soldRoomNightsByMonth[m] / cap) * 100).toFixed(1)) : 0
            ),
            adrByMonth: soldRoomNightsByMonth.map((sold, m) =>
              sold > 0 ? Math.round(totalIncomeByMonth[m] / sold) : 0
            ),
            revParByMonth: capacityRoomNightsByMonth.map((cap, m) =>
              cap > 0 ? Math.round(totalIncomeByMonth[m] / cap) : 0
            )
          },
          groups: {
            cogsRows,
            opexPayrollRows,
            opexRentRows,
            opexUtilRows,
            opexRepairRows,
            opexAdminRows,
            taxRows
          },
          investorShares
        },
        balanceSheet: {
          assets: {
            cashAndEquivalents: {
              cash: cashAssetVal,
              bank: bankAssetVal,
              transfer: transferAssetVal,
              total: totalLiquidCash,
              branchCashBreakdown
            },
            receivables: {
              guestDebtsTotal,
              guestDebtsList,
              staffOverAdvancesTotal,
              staffOverAdvancesList,
              customReceivablesTotal,
              customReceivables,
              total: totalReceivables
            },
            inventory: {
              mainWarehouseValue,
              branchWarehouseValue,
              items: inventoryBreakdown,
              total: totalInventory
            },
            fixedAssets: {
              items: customFixedAssets,
              total: totalFixedAssets
            },
            totalAssets
          },
          passives: {
            shortTermLiabilities: {
              payrollPayableTotal,
              staffPayablesList,
              clientAdvancesTotal,
              clientAdvancesList,
              investorPayableTotal,
              investorShares,
              customPayablesTotal,
              customPayables,
              total: totalShortTermLiabilities
            },
            longTermLiabilities: {
              items: customLoans,
              total: totalLongTermLiabilities
            },
            totalLiabilities,
            equity: {
              periodNetProfit,
              ownerBaseCapital,
              totalEquity,
              declaredOwnerCapital,
              independentEquity,
              dividendsPaid: dividendsPaidYear,
              priorYearsCash,
              ytdNetProfit,
              bridge: {
                inventory: totalInventory,
                guestDebts: guestDebtsTotal,
                staffOverAdvances: staffOverAdvancesTotal,
                clientAdvances: clientAdvancesTotal,
                payrollPayable: payrollPayableTotal,
                investorPayable: investorPayableTotal
              },
              balanceDifference,
              isBalanced: Math.abs(balanceDifference) <= 1000
            },
            totalPassives: totalAssets
          },
          asOfNote: isHistoricalPeriod
            ? "Mehmon qarzi, avanslar va ombor qoldig'i tanlangan davr oxiriga emas, BUGUNGI holatga ko'ra ko'rsatilgan."
            : null,
          ratios: {
            currentRatio,
            cashRatio,
            debtToAssetsPercent,
            equityPercent
          },
          customItems: customBalanceItems
        }
      }
    });
  } catch (error) {
    console.error('Error in GET /api/finance/report:', error);
    res.status(500).json({ success: false, message: 'Moliya hisobotini yuklashda server xatosi yuz berdi.' });
  }
});

// GET /api/finance/drilldown - Katakcha ustiga bosilganda ichidagi operatsiyalarni ko'rish
router.get('/drilldown', authenticate, authorize('owner'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { year, monthIndex, branchId, rowKey, type } = req.query;
    const y = parseInt(year, 10) || new Date().getFullYear();
    const m = monthIndex !== undefined && monthIndex !== 'all' ? parseInt(monthIndex, 10) : null;

    let startDate, endDate;
    if (m !== null && m >= 0 && m < 12) {
      startDate = new Date(y, m, 1, 8, 0, 0, 0);
      endDate = new Date(y, m + 1, 1, 7, 59, 59, 999);
    } else {
      startDate = new Date(y, 0, 1, 8, 0, 0, 0);
      endDate = new Date(y + 1, 0, 1, 7, 59, 59, 999);
    }

    let targetBranchId = null;
    let isCompanyOnly = false;
    if (req.user.role === 'director') {
      targetBranchId = req.user.branchId;
    } else if (branchId === 'company') {
      isCompanyOnly = true;
    } else if (branchId && branchId !== 'all') {
      targetBranchId = parseInt(branchId, 10);
    }

    if (type === 'income') {
      if (isCompanyOnly) {
        return res.json({ success: true, data: [] });
      }
      const payments = await prisma.payment.findMany({
        where: {
          booking: {
            companyId,
            ...(targetBranchId ? { branchId: targetBranchId } : {})
          },
          createdAt: { gte: startDate, lte: endDate },
          ...(rowKey && ['cash', 'qrcode', 'transfer', 'terminal', 'perechisleniya', 'valyuta_hisob'].includes(rowKey) ? { method: rowKey } : {})
        },
        include: {
          booking: {
            include: {
              branch: { select: { name: true } },
              room: { select: { roomNumber: true } },
              primaryGuest: { select: { firstName: true, lastName: true } },
              admin: { select: { name: true } }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      });

      const items = payments.map(p => ({
        id: p.id,
        date: p.createdAt,
        amount: p.amount,
        method: p.method,
        branchName: p.booking?.branch?.name || '-',
        title: `${p.booking?.room?.roomNumber || '?'}-xona — ${p.booking?.primaryGuest?.firstName || ''} ${p.booking?.primaryGuest?.lastName || ''}`.trim(),
        adminName: p.booking?.admin?.name || '-'
      }));

      return res.json({ success: true, data: items });
    }

    // Expense drilldown
    const expenses = await prisma.expense.findMany({
      where: {
        companyId,
        ...(targetBranchId ? { branchId: targetBranchId } : {}),
        ...(isCompanyOnly ? { OR: [{ isCompanyExpense: true }, { branchId: null }] } : {})
      },
      include: {
        branch: { select: { name: true } },
        category: { select: { name: true } },
        admin: { select: { name: true } },
        shift: { select: { startTime: true, shiftType: true } }
      },
      orderBy: { expenseDate: 'desc' }
    });

    const filtered = expenses.filter(e => {
      const effDate = getEffectiveExpenseDate(e);
      if (effDate < startDate || effDate > endDate) return false;
      const cls = classifyExpense(e.category?.name, e.paymentSource, e.isCompanyExpense);
      if (!rowKey || rowKey === 'all_expenses') return !cls.isInkassatsiya;
      if (rowKey === 'inkassatsiya') return cls.isInkassatsiya;
      if (rowKey === 'opex') return cls.pnlGroup.startsWith('opex_');
      return cls.rowKey === rowKey || cls.pnlGroup === rowKey;
    });

    const items = filtered.map(e => ({
      id: e.id,
      date: getEffectiveExpenseDate(e),
      amount: e.amount,
      method: e.paymentSource || 'cash',
      branchName: e.branch?.name || 'Bosh ofis',
      categoryName: e.category?.name || 'Boshqa',
      title: e.description || e.category?.name || 'Xarajat',
      adminName: e.admin?.name || '-'
    }));

    res.json({ success: true, data: items });
  } catch (error) {
    console.error('Error in GET /api/finance/drilldown:', error);
    res.status(500).json({ success: false, message: 'Detalizatsiyani yuklashda xatolik.' });
  }
});

// POST /api/finance/balance-items - Balansga qo'shimcha Aktiv / Passiv yoki Boshlang'ich qoldiq qo'shish
router.post('/balance-items', authenticate, authorize('owner'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const { title, side, category, amount, branchId, notes } = req.body;

    if (!title || amount === undefined || isNaN(Number(amount))) {
      return res.status(400).json({ success: false, message: "Nom va summa to'g'ri kiritilishi shart." });
    }

    ensureStorageDir();
    let all = [];
    if (fs.existsSync(BALANCE_ITEMS_FILE)) {
      try { all = JSON.parse(fs.readFileSync(BALANCE_ITEMS_FILE, 'utf8') || '[]'); } catch (e) { all = []; }
    }

    const newItem = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      companyId,
      branchId: branchId && branchId !== 'all' ? parseInt(branchId, 10) : null,
      title: String(title).trim(),
      side: side === 'passive' ? 'passive' : 'asset', // 'asset' | 'passive'
      category: category || 'fixed_asset', // 'fixed_asset' | 'receivable' | 'payable' | 'loan' | 'opening_cash' | 'opening_bank' | 'opening_transfer'
      amount: Number(amount),
      notes: notes ? String(notes).trim() : '',
      createdAt: new Date().toISOString()
    };

    all.push(newItem);
    writeBalanceItems(all);

    res.status(201).json({ success: true, data: newItem, message: "Balans bandi muvaffaqiyatli qo'shildi." });
  } catch (error) {
    console.error('Error in POST /api/finance/balance-items:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// DELETE /api/finance/balance-items/:id
router.delete('/balance-items/:id', authenticate, authorize('owner'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const itemId = req.params.id;
    ensureStorageDir();
    if (!fs.existsSync(BALANCE_ITEMS_FILE)) {
      return res.json({ success: true });
    }
    const all = JSON.parse(fs.readFileSync(BALANCE_ITEMS_FILE, 'utf8') || '[]');
    const updated = all.filter(item => !(item.id === itemId && Number(item.companyId || 1) === Number(companyId)));
    writeBalanceItems(updated);

    res.json({ success: true, message: "Balans bandi o'chirildi." });
  } catch (error) {
    console.error('Error in DELETE /api/finance/balance-items/:id:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

// POST /api/finance/seed-standard-categories - Google Sheet standart xarajat turlarini bazaga qo'shish
router.post('/seed-standard-categories', authenticate, authorize('owner'), async (req, res) => {
  try {
    const companyId = req.user.companyId || 1;
    const standardNames = [
      'Elektr energiyasi (Электроэнергия)',
      'Gaz / Issiqlik (Теплоснабжение)',
      'Suv ta\'minoti (Водоснабжение)',
      'Chiqindi / Musor (МУСОР)',
      'Qo\'riqlash xizmati (Услуги охраны)',
      'E-Mehmon abonent to\'lovi',
      'Kassa apparat abonent to\'lovi',
      'Buxgalteriya (Бухгалтерия)',
      'Bank komissiyasi (Комиссия банка)',
      'Foyda solig\'i',
      'QQS (НДС)',
      'Turistik yig\'im (Тур. Сбор)'
    ];

    const existing = await prisma.expenseCategory.findMany({
      where: { companyId }
    });

    let addedCount = 0;
    for (const name of standardNames) {
      const found = existing.find(c => c.name.toLowerCase() === name.toLowerCase());
      if (!found) {
        await prisma.expenseCategory.create({
          data: { companyId, name, isActive: true }
        });
        addedCount++;
      } else if (!found.isActive) {
        await prisma.expenseCategory.update({
          where: { id: found.id },
          data: { isActive: true }
        });
        addedCount++;
      }
    }

    res.json({
      success: true,
      addedCount,
      message: addedCount > 0
        ? `${addedCount} ta yangi standart xarajat kategoriyasi qo'shildi!`
        : 'Barcha standart kategoriyalar allaqachon mavjud.'
    });
  } catch (error) {
    console.error('Error in POST /api/finance/seed-standard-categories:', error);
    res.status(500).json({ success: false, message: 'Server xatosi.' });
  }
});

module.exports = router;

