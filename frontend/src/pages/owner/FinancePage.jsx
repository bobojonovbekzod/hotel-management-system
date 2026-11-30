import { useState, useEffect, useMemo } from 'react';
import api from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import {
  Wallet,
  TrendingUp,
  Scale,
  Building2,
  Download,
  RefreshCw,
  Plus,
  Trash2,
  ChevronDown,
  ChevronRight,
  Landmark,
  ArrowUpRight,
  ArrowDownRight,
  ArrowRightLeft,
  FileSpreadsheet,
  CheckCircle2,
  Info,
  X,
  Eye,
  EyeOff,
  Loader2
} from 'lucide-react';
import { formatNumberInput, parseNumberInput } from '../../lib/formatters';

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'
];

const MONTHS_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

function fmt(val) {
  const n = Math.round(Number(val || 0));
  return n.toLocaleString('ru-RU');
}

export default function FinancePage() {
  const { user } = useAuth();
  const isOwner = user?.role === 'owner';

  // Asosiy 3 ta Tab: 'cashflow' | 'pnl' | 'balance'
  const [activeTab, setActiveTab] = useState('cashflow');

  // Cash Flow ichidagi 2 ta ko'rinish:
  // 'branches_matrix' (Filiallar svodkasi) | 'categories_matrix' (Moddalar detalizatsiyasi)
  const [cashFlowSubView, setCashFlowSubView] = useState('branches_matrix');

  // P&L hisoblash rejimi: 'cash' (Kassa bo'yicha) | 'accrual' (Hisoblash usuli)
  const [pnlMode, setPnlMode] = useState('cash');

  // Filtrlar
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [selectedMonth, setSelectedMonth] = useState('all'); // 'all' yoki 1..12
  const [selectedBranch, setSelectedBranch] = useState('all'); // 'all' | 'company' | branchId
  const [hideZeroRows, setHideZeroRows] = useState(true);

  const [reportData, setReportData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [seedingCategories, setSeedingCategories] = useState(false);

  // Balansdagi ro'yxatlarni ochib-yopish (Expandable sections)
  const [expandedBalanceSections, setExpandedBalanceSections] = useState({
    branchCash: true,
    guestDebts: false,
    staffOverAdvances: false,
    inventoryMain: false,
    inventoryBranches: false,
    staffPayables: true,
    clientAdvances: false
  });

  // Balansga qo'shimcha Aktiv / Passiv bandini qo'shish modali
  const [showBalanceModal, setShowBalanceModal] = useState(false);
  const [balanceForm, setBalanceForm] = useState({
    side: 'asset',
    category: 'fixed_asset',
    title: '',
    amount: '',
    branchId: 'all',
    notes: ''
  });
  const [savingBalanceItem, setSavingBalanceItem] = useState(false);

  // Drilldown Modal (Katakchaga bosilganda ichidagi operatsiyalar ro'yxati)
  const [drilldownModal, setDrilldownModal] = useState(null);
  const [drilldownItems, setDrilldownItems] = useState([]);
  const [drilldownLoading, setDrilldownLoading] = useState(false);

  useEffect(() => {
    fetchFinanceReport();
  }, [year, selectedMonth, selectedBranch]);

  const fetchFinanceReport = async () => {
    setLoading(true);
    try {
      const res = await api.get('/finance/report', {
        params: {
          year,
          month: selectedMonth,
          branchId: selectedBranch
        }
      });
      if (res.data?.success) {
        setReportData(res.data.data);
      }
    } catch (error) {
      console.error(error);
      toast.error("Moliya hisobotini yuklashda xatolik yuz berdi");
    } finally {
      setLoading(false);
    }
  };

  const openDrilldown = async ({ title, monthIndex, branchId, rowKey, type }) => {
    const targetBranch = branchId !== undefined ? branchId : selectedBranch;
    setDrilldownModal({ title, year, monthIndex, branchId: targetBranch, rowKey, type });
    setDrilldownLoading(true);
    setDrilldownItems([]);
    try {
      const res = await api.get('/finance/drilldown', {
        params: {
          year,
          monthIndex: monthIndex !== undefined ? monthIndex : 'all',
          branchId: targetBranch,
          rowKey,
          type
        }
      });
      setDrilldownItems(res.data?.data || []);
    } catch (e) {
      toast.error("Operatsiyalar ro'yxatini yuklab bo'lmadi");
    } finally {
      setDrilldownLoading(false);
    }
  };

  const handleSeedStandardCategories = async () => {
    setSeedingCategories(true);
    try {
      const res = await api.post('/finance/seed-standard-categories');
      toast.success(res.data?.message || "Standart kategoriyalar tekshirildi");
      fetchFinanceReport();
    } catch (e) {
      toast.error("Kategoriyalarni qo'shishda xatolik");
    } finally {
      setSeedingCategories(false);
    }
  };

  const handleSaveBalanceItem = async (e) => {
    e.preventDefault();
    const numericAmount = parseFloat(parseNumberInput(balanceForm.amount));
    if (!balanceForm.title.trim() || isNaN(numericAmount) || numericAmount <= 0) {
      toast.error("Iltimos, band nomi va to'g'ri summani kiriting");
      return;
    }
    setSavingBalanceItem(true);
    try {
      await api.post('/finance/balance-items', {
        ...balanceForm,
        amount: numericAmount
      });
      toast.success("Balans bandi muvaffaqiyatli saqlandi");
      setShowBalanceModal(false);
      setBalanceForm({
        side: 'asset',
        category: 'fixed_asset',
        title: '',
        amount: '',
        branchId: selectedBranch !== 'all' && selectedBranch !== 'company' ? String(selectedBranch) : 'all',
        notes: ''
      });
      fetchFinanceReport();
    } catch (err) {
      toast.error(err.response?.data?.message || "Saqlashda xatolik");
    } finally {
      setSavingBalanceItem(false);
    }
  };

  const handleDeleteBalanceItem = async (id) => {
    try {
      await api.delete(`/finance/balance-items/${id}`);
      toast.success("Balans bandi o'chirildi");
      fetchFinanceReport();
    } catch (err) {
      toast.error("O'chirishda xatolik");
    }
  };

  const toggleBalanceSection = (key) => {
    setExpandedBalanceSections(prev => ({ ...prev, [key]: !prev[key] }));
  };

  // Excel Eksport funksiyasi
  const handleExportExcel = () => {
    if (!reportData) return toast.error("Eksport uchun ma'lumot yo'q");

    const wb = XLSX.utils.book_new();
    const bm = reportData.cashFlow.branchMatrix;
    const cm = reportData.cashFlow.categoryMatrix;
    const pnlSeries = pnlMode === 'accrual' ? reportData.pnl.accrualBasis : reportData.pnl.cashBasis;
    const bs = reportData.balanceSheet;

    // 1-VARAQ: Filiallar Svodkasi
    const sheet1Rows = [];
    sheet1Rows.push(['ПРИХОД (TUSHUM - FILIALLAR KESIMIDA)', 'ИТОГО', ...MONTHS_RU.map(m => `${m} ${year}`)]);
    for (const r of bm.rows.filter(x => !x.isCompanyRow)) {
      sheet1Rows.push([r.branchName, r.totalInflow, ...r.inflowMonths]);
    }
    sheet1Rows.push(['ИТОГО ПРИХОД', bm.totals.totalInflow, ...bm.totals.inflowMonths]);
    sheet1Rows.push([]);

    sheet1Rows.push(['РАСХОД (XARAJAT - FILIALLAR KESIMIDA)', 'ИТОГО', ...MONTHS_RU.map(m => `${m} ${year}`)]);
    for (const r of bm.rows) {
      sheet1Rows.push([r.branchName, r.totalOutflow, ...r.outflowMonths]);
    }
    sheet1Rows.push(['ИТОГО РАСХОД', bm.totals.totalOutflow, ...bm.totals.outflowMonths]);
    sheet1Rows.push([]);

    sheet1Rows.push(['ИНКАССАЦИЯ (NAQD -> BANK TOPSHIRILGAN)', 'ИТОГО', ...MONTHS_RU.map(m => `${m} ${year}`)]);
    for (const r of bm.rows.filter(x => !x.isCompanyRow)) {
      sheet1Rows.push([r.branchName, r.totalInkassatsiya || 0, ...(r.inkassatsiyaMonths || Array(12).fill(0))]);
    }
    sheet1Rows.push(['ИТОГО ИНКАССАЦИЯ', bm.totals.totalInkassatsiya || 0, ...(bm.totals.inkassatsiyaMonths || Array(12).fill(0))]);
    sheet1Rows.push([]);

    sheet1Rows.push(['ОСТАТОК В КАССЕ (KASSADAGI OSTATKA PUL = NAQD - XARAJAT - INKASSATSIYA)', 'ИТОГО', ...MONTHS_RU.map(m => `${m} ${year}`)]);
    for (const r of bm.rows.filter(x => !x.isCompanyRow)) {
      sheet1Rows.push([r.branchName, r.totalKassaOstatka || 0, ...(r.kassaOstatkaMonths || Array(12).fill(0))]);
    }
    sheet1Rows.push(['ИТОГО ОСТАТОК В КАССЕ', bm.totals.totalKassaOstatka || 0, ...(bm.totals.kassaOstatkaMonths || Array(12).fill(0))]);
    sheet1Rows.push([]);

    sheet1Rows.push(['ЧИСТАЯ ПРИБЫЛЬ / ДЕНЕЖНЫЙ ПОТОК (ПРИХОД - РАСХОД)', 'ИТОГО', ...MONTHS_RU.map(m => `${m} ${year}`)]);
    for (const r of bm.rows) {
      sheet1Rows.push([r.branchName, r.totalNet, ...r.netMonths]);
    }
    sheet1Rows.push(['ИТОГО ЧИСТЫЙ ПОТОК', bm.totals.totalNet, ...bm.totals.netMonths]);

    const ws1 = XLSX.utils.aoa_to_sheet(sheet1Rows);
    ws1['!cols'] = [{ wch: 34 }, { wch: 18 }, ...Array(12).fill({ wch: 15 })];
    XLSX.utils.book_append_sheet(wb, ws1, 'Cash_Filiallar');

    // 2-VARAQ: Moddalar bo'yicha 12 oylik Cash Flow & P&L
    const sheet2Rows = [];
    sheet2Rows.push(['СТАТЬЯ / KO\'RSATKICH', ...MONTHS_RU.map(m => `${m} ${year}`), 'ИТОГО За Год', 'Улуши (%)']);
    sheet2Rows.push(['доходы, в том числе (Jami tushum):', ...cm.totalIncomeByMonth, cm.grandTotalIncome, '100%']);
    for (const r of cm.incomeRows.filter(x => x.key !== 'cash')) {
      sheet2Rows.push([`− ${r.name}`, ...r.months, r.total, `${r.sharePercent}%`]);
    }
    for (const r of cm.incomeRows.filter(x => x.key === 'cash')) {
      sheet2Rows.push(['= НАКД (Kassaga naqd tushgan tushum)', ...r.months, r.total, `${r.sharePercent}%`]);
    }
    sheet2Rows.push([]);
    const mgmtByMonth = Array.isArray(cm.managementFeeByMonth)
      ? cm.managementFeeByMonth
      : (cm.totalIncomeByMonth || Array(12).fill(0)).map((inc, idx) => {
          const net = inc - ((cm.totalExpenseByMonth && cm.totalExpenseByMonth[idx]) || 0);
          return net > 0 ? Math.round(net * 0.15) : 0;
        });
    const mgmtTotal = mgmtByMonth.reduce((a, b) => a + b, 0);
    sheet2Rows.push(['Управляющая компания (Boshqaruv kompaniyasi — 15%)', ...mgmtByMonth, mgmtTotal, '15% (Sof foyda)']);
    for (const r of cm.expenseRows) {
      if (hideZeroRows && r.total === 0) continue;
      sheet2Rows.push([r.name, ...r.months, r.total, `${r.sharePercent}%`]);
    }
    sheet2Rows.push(['− расходы, в том числе (Jami xarajatlar):', ...cm.totalExpenseByMonth, cm.grandTotalExpense, '100%']);
    sheet2Rows.push(['− Bankka inkassatsiya (Naqd -> Bank):', ...cm.inkassatsiyaByMonth, cm.grandTotalInkassatsiya, 'Naqd -> Bank']);
    sheet2Rows.push(['= КАССАДАГИ ОСТАТКА ПУЛ (Нақд − Харажат − Инкассация):', ...(cm.kassaOstatkaByMonth || Array(12).fill(0)), cm.grandTotalKassaOstatka || 0, 'Kassa']);
    sheet2Rows.push(['+ Hisob raqam (Bank: QR + Terminal + Perechisleniya + Inkassatsiya):', ...(cm.bankOstatkaByMonth || Array(12).fill(0)), cm.grandTotalBankOstatka || 0, 'Bank']);
    sheet2Rows.push(['= ЖАМИ СОФ ФОЙДА (Касса остатка + Банк):', ...cm.netCashFlowByMonth, cm.grandTotalNetCashFlow, 'Sof foyda']);
    sheet2Rows.push([]);
    sheet2Rows.push(['ВАЛОВАЯ ПРИБЫЛЬ (Yalpi foyda)', ...pnlSeries.grossProfitByMonth, pnlSeries.totalGrossProfit, `${pnlSeries.grossMarginPercent}%`]);
    sheet2Rows.push(['EBITDA (Operatsion foyda)', ...pnlSeries.ebitdaByMonth, pnlSeries.totalEbitda, `${pnlSeries.ebitdaMarginPercent}%`]);
    sheet2Rows.push(['ЧИСТАЯ ПРИБЫЛЬ (Sof foyda)', ...pnlSeries.netProfitByMonth, pnlSeries.totalNetProfit, `${pnlSeries.netMarginPercent}%`]);

    const ws2 = XLSX.utils.aoa_to_sheet(sheet2Rows);
    ws2['!cols'] = [{ wch: 42 }, ...Array(12).fill({ wch: 15 }), { wch: 18 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Detalizatsiya_PnL');

    // 3-VARAQ: Balans (Aktiv va Passiv)
    const sheet3Rows = [
      ['БАЛАНС (AKTIV VA PASSIV HISOBOTI)', `Holat: ${selectedMonth === 'all' ? `${year}-yil` : `${MONTHS_UZ[selectedMonth - 1]} ${year}`}`],
      [],
      ['АКТИВЫ (BIZNES MULKI VA HAQLARI)', 'Summa (so\'m)', 'ПАССИВЫ (MAJBURIYATLAR VA KAPITAL)', 'Summa (so\'m)'],
      ['1. Pul mablag\'lari (Jami)', bs.assets.cashAndEquivalents.total, '1. Qisqa muddatli majburiyatlar (Jami)', bs.passives.shortTermLiabilities.total],
      ['   - Naqd kassa qoldig\'i', bs.assets.cashAndEquivalents.cash, '   - Xodimlar oldidagi maosh qarzi', bs.passives.shortTermLiabilities.payrollPayableTotal],
      ['   - Bank hisob raqami', bs.assets.cashAndEquivalents.bank, '   - Mehmonlardan olingan avanslar', bs.passives.shortTermLiabilities.clientAdvancesTotal],
      ['   - Karta / Perechisleniye', bs.assets.cashAndEquivalents.transfer, '   - Investorlar ulushi majburiyati', bs.passives.shortTermLiabilities.investorPayableTotal],
      ['2. Debitorlik qarzdorligi (Jami)', bs.assets.receivables.total, '   - Boshqa joriy majburiyatlar', bs.passives.shortTermLiabilities.customPayablesTotal],
      ['   - Mehmonlarning qarzi', bs.assets.receivables.guestDebtsTotal, '2. Uzoq muddatli kredit va qarzlar', bs.passives.longTermLiabilities.total],
      ['   - Xodimlarga berilgan ortiqcha avans', bs.assets.receivables.staffOverAdvancesTotal, '3. Xususiy Kapital (Sof aktivlar)', bs.passives.equity.totalEquity],
      ['3. Ombor zaxiralari (Bosh ombor + Filiallar)', bs.assets.inventory.total, '   - Davr sof foydasi', bs.passives.equity.periodNetProfit],
      ['4. Asosiy vositalar va Jihozlar', bs.assets.fixedAssets.total, '   - Asosiy va jamlangan kapital', bs.passives.equity.ownerBaseCapital],
      [],
      ['ЖАМИ АКТИВЛАР (TOTAL ASSETS)', bs.assets.totalAssets, 'ЖАМИ ПАССИВЛАР (TOTAL PASSIVES)', bs.passives.totalPassives]
    ];
    const ws3 = XLSX.utils.aoa_to_sheet(sheet3Rows);
    ws3['!cols'] = [{ wch: 42 }, { wch: 20 }, { wch: 42 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, ws3, 'Balans_Aktiv_Passiv');

    const branchLabel = selectedBranch === 'all'
      ? 'Barcha_Filiallar'
      : selectedBranch === 'company'
        ? 'Bosh_Ofis'
        : (reportData.meta?.branches?.find(b => String(b.id) === String(selectedBranch))?.name || 'Filial');

    XLSX.writeFile(wb, `Hotelbase_Moliya_CashFlow_PnL_Balans_${branchLabel}_${year}.xlsx`);
    toast.success("Excel hisobot muvaffaqiyatli yuklab olindi!");
  };

  const branches = reportData?.meta?.branches || [];
  const ws = reportData?.walletSummary;
  const bm = reportData?.cashFlow?.branchMatrix;
  const cm = reportData?.cashFlow?.categoryMatrix;
  const pnl = reportData?.pnl;
  const activePnlSeries = pnlMode === 'accrual' ? pnl?.accrualBasis : pnl?.cashBasis;
  const bs = reportData?.balanceSheet;

  const pnlKpi = useMemo(() => {
    if (!activePnlSeries) return null;
    const idx = selectedMonth === 'all' ? null : Number(selectedMonth) - 1;
    const revenue = idx === null ? activePnlSeries.totalRevenue : (activePnlSeries.revenueByMonth[idx] || 0);
    const cogs = idx === null ? activePnlSeries.totalCogs : (activePnlSeries.totalCogsByMonth[idx] || 0);
    const grossProfit = idx === null ? activePnlSeries.totalGrossProfit : (activePnlSeries.grossProfitByMonth[idx] || 0);
    const opex = idx === null ? activePnlSeries.totalOpex : (activePnlSeries.opexByMonth[idx] || 0);
    const ebitda = idx === null ? activePnlSeries.totalEbitda : (activePnlSeries.ebitdaByMonth[idx] || 0);
    const tax = idx === null ? activePnlSeries.totalTax : (activePnlSeries.totalTaxByMonth[idx] || 0);
    const netProfit = idx === null ? activePnlSeries.totalNetProfit : (activePnlSeries.netProfitByMonth[idx] || 0);
    const pct = (num) => (revenue > 0 ? Number(((num / revenue) * 100).toFixed(1)) : 0);
    return {
      revenue,
      cogs,
      grossProfit,
      grossMarginPercent: pct(grossProfit),
      opex,
      ebitda,
      ebitdaMarginPercent: pct(ebitda),
      tax,
      netProfit,
      netMarginPercent: pct(netProfit)
    };
  }, [activePnlSeries, selectedMonth]);

  const selectedBranchName = useMemo(() => {
    if (selectedBranch === 'all') return 'Barcha filiallar (Konsolidatsiya)';
    if (selectedBranch === 'company') return 'Bosh ofis (Kompaniya umumiy)';
    return branches.find(b => String(b.id) === String(selectedBranch))?.name || 'Filial';
  }, [selectedBranch, branches]);

  // Tanlangan oy bo'yicha ko'rsatiladigan ustun indekslari (0..11)
  const visibleMonthIndices = useMemo(() => {
    if (selectedMonth !== 'all' && Number(selectedMonth) >= 1 && Number(selectedMonth) <= 12) {
      return [Number(selectedMonth) - 1];
    }
    return [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  }, [selectedMonth]);

  const sumVisible = (arr) => visibleMonthIndices.reduce((acc, mIdx) => acc + ((arr && arr[mIdx]) || 0), 0);

  // Boshqaruv kompaniyasi daromadi (Управляющая компания — Sof foydaning 15% i)
  const managementFeeData = useMemo(() => {
    if (!cm) return { percent: 15, byMonth: Array(12).fill(0), total: 0 };
    const percent = cm.managementFeePercent || 15;
    const byMonth = Array.isArray(cm.managementFeeByMonth)
      ? cm.managementFeeByMonth
      : (cm.totalIncomeByMonth || Array(12).fill(0)).map((inc, idx) => {
          const net = inc - ((cm.totalExpenseByMonth && cm.totalExpenseByMonth[idx]) || 0);
          return net > 0 ? Math.round(net * (percent / 100)) : 0;
        });
    const total = byMonth.reduce((a, b) => a + b, 0);
    return { percent, byMonth, total };
  }, [cm]);

  // Filiallar svodkasini tanlangan filial bo'yicha filtrlash
  const displayedBm = useMemo(() => {
    if (!bm) return null;
    const rows = selectedBranch === 'all'
      ? bm.rows
      : selectedBranch === 'company'
        ? bm.rows.filter(r => r.isCompanyRow)
        : bm.rows.filter(r => String(r.branchId) === String(selectedBranch));

    const totals = {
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

    for (const r of rows) {
      for (let m = 0; m < 12; m++) {
        const inf = r.inflowMonths?.[m] || 0;
        const cashInf = r.cashInflowMonths?.[m] ?? inf;
        const nonCashInf = r.nonCashInflowMonths?.[m] ?? Math.max(0, inf - cashInf);
        const outf = r.outflowMonths?.[m] || 0;
        const cashOutf = r.cashOutflowMonths?.[m] ?? outf;
        totals.inflowMonths[m] += inf;
        totals.cashInflowMonths[m] += cashInf;
        totals.nonCashInflowMonths[m] += nonCashInf;
        totals.outflowMonths[m] += outf;
        totals.cashOutflowMonths[m] += cashOutf;
        totals.inkassatsiyaMonths[m] += (r.inkassatsiyaMonths?.[m] || 0);
        totals.kassaOstatkaMonths[m] += (r.kassaOstatkaMonths?.[m] || 0);
        totals.netMonths[m] += (r.netMonths?.[m] || 0);
      }
    }
    totals.totalInflow = sumVisible(totals.inflowMonths);
    totals.totalCashInflow = sumVisible(totals.cashInflowMonths);
    totals.totalNonCashInflow = sumVisible(totals.nonCashInflowMonths);
    totals.totalOutflow = sumVisible(totals.outflowMonths);
    totals.totalCashOutflow = sumVisible(totals.cashOutflowMonths);
    totals.totalInkassatsiya = sumVisible(totals.inkassatsiyaMonths);
    totals.totalKassaOstatka = sumVisible(totals.kassaOstatkaMonths);
    totals.totalNet = sumVisible(totals.netMonths);
    totals.margin = totals.totalInflow > 0
      ? Number(((totals.totalNet / totals.totalInflow) * 100).toFixed(1))
      : 0;

    return { rows, totals };
  }, [bm, selectedBranch, visibleMonthIndices]);

  // Cash Flow yuqoridagi 5 ta kartochkani tanlangan filial va oy bo'yicha darhol (0ms) hisoblash
  const activeWs = useMemo(() => {
    if (!displayedBm) return ws;
    const t = displayedBm.totals;
    const totalInflow = t.totalInflow;
    const cashIn = t.totalCashInflow;
    const nonCashIn = t.totalNonCashInflow;
    const totalOutflow = t.totalOutflow;
    const cashOut = t.totalCashOutflow;
    const bankOut = Math.max(0, totalOutflow - cashOut);
    const inkassatsiya = t.totalInkassatsiya;
    const periodCashBalance = t.totalKassaOstatka;
    const periodBankBalance = nonCashIn + inkassatsiya - bankOut;
    const netCashFlow = totalInflow - totalOutflow;
    return {
      totalInflow,
      totalOutflow,
      inkassatsiya,
      periodCashBalance,
      periodBankBalance,
      periodNonCashInflow: nonCashIn,
      netCashFlow,
      wallets: {
        cash: { in: cashIn, out: cashOut },
        bank: { in: nonCashIn, out: bankOut }
      }
    };
  }, [displayedBm, ws]);

  // Boshqaruv kompaniyasi daromadi (Управляющая компания — Sof foydaning 15% i) — tanlangan filial bo'yicha darhol hisoblanadi
  const branchManagementFeeByMonth = useMemo(() => {
    if (displayedBm) {
      return displayedBm.totals.netMonths.map(net => (net > 0 ? Math.round(net * 0.15) : 0));
    }
    return managementFeeData.byMonth;
  }, [displayedBm, managementFeeData]);

  const filteredExpenseRows = useMemo(() => {
    if (!cm?.expenseRows) return [];
    if (!hideZeroRows) return cm.expenseRows;
    if (selectedMonth !== 'all' && Number(selectedMonth) >= 1 && Number(selectedMonth) <= 12) {
      const mIdx = Number(selectedMonth) - 1;
      return cm.expenseRows.filter(r => (r.months?.[mIdx] || 0) > 0);
    }
    return cm.expenseRows.filter(r => r.total > 0);
  }, [cm, hideZeroRows, selectedMonth]);

  if (loading && !reportData) {
    return (
      <div className="flex items-center justify-center h-80">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-slate-200 border-t-slate-700 rounded-full animate-spin mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-600">Moliyaviy hisobotlar hisoblanmoqda...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header & Global Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
              P&L, Cash Flow va Balans
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              {selectedBranchName} • {selectedMonth === 'all' ? `${year}-yil (12 oylik)` : `${MONTHS_UZ[selectedMonth - 1]} ${year}`}
            </p>
          </div>

          {/* Filter controls */}
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
              className="input-field w-auto min-w-[185px] h-10 text-sm font-medium bg-white border-slate-200"
            >
              <option value="all">Barcha filiallar (Jami)</option>
              {branches.map(b => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
              <option value="company">Bosh ofis (Kompaniya)</option>
            </select>

            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="input-field w-auto h-10 text-sm font-semibold bg-white border-slate-200"
            >
              {[2025, 2026, 2027].map(y => (
                <option key={y} value={y}>{y}-yil</option>
              ))}
            </select>

            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              className="input-field w-auto min-w-[140px] h-10 text-sm font-medium bg-white border-slate-200"
            >
              <option value="all">Yillik (12 oy)</option>
              {MONTHS_UZ.map((mName, idx) => (
                <option key={idx + 1} value={idx + 1}>{mName}</option>
              ))}
            </select>

            <button
              onClick={fetchFinanceReport}
              disabled={loading}
              className={`h-10 px-3.5 rounded-xl border flex items-center gap-1.5 text-xs font-semibold transition-all cursor-pointer ${
                loading
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
              title="Ma'lumotlarni yangilash"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin text-indigo-600' : ''} />
              <span>{loading ? "Yuklanmoqda..." : "Yangilash"}</span>
            </button>

            <button
              onClick={handleExportExcel}
              className="h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 flex items-center gap-2 text-xs font-semibold transition-all cursor-pointer"
            >
              <Download size={15} />
              <span>Excel (.xlsx)</span>
            </button>
          </div>
        </div>

        {/* 3 Main Navigation Tabs */}
        <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveTab('cashflow')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeTab === 'cashflow'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Wallet size={16} className="text-slate-500" />
              <span>1. Cash Flow (Pul Oqimi)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('pnl')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeTab === 'pnl'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <TrendingUp size={16} className="text-slate-500" />
              <span>2. P&L (Foyda va Zarar)</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('balance')}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeTab === 'balance'
                  ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Scale size={16} className="text-slate-500" />
              <span>3. Balans (Aktiv va Passiv)</span>
            </button>
          </div>

          {loading && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-700 text-xs font-semibold animate-pulse">
              <div className="w-3.5 h-3.5 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
              <span>Ma'lumotlar yangilanmoqda...</span>
            </div>
          )}
        </div>
      </div>

      {/* =====================================================================
          1-TAB: CASH FLOW (PUL OQIMI VA GOOGLE SHEET JADVALLARI)
         ===================================================================== */}
      {activeTab === 'cashflow' && activeWs && bm && cm && (
        <div className="space-y-6 relative">
          {/* Loading Spinner Overlay when refreshing */}
          {loading && (
            <div className="absolute inset-0 z-30 bg-white/50 backdrop-blur-[1px] rounded-2xl flex items-start justify-center pt-24 pointer-events-none">
              <div className="bg-white/95 border border-indigo-200 shadow-lg rounded-2xl px-5 py-3 flex items-center gap-3">
                <div className="w-5 h-5 border-2 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
                <span className="text-xs sm:text-sm font-bold text-slate-800">
                  Hisobot ma'lumotlari yuklanmoqda...
                </span>
              </div>
            </div>
          )}

          {/* Hamyonlar va Davr Pul Oqimi Kartalari */}
          <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 transition-opacity duration-200 ${loading ? 'opacity-70' : 'opacity-100'}`}>
            {/* 1. Jami Kirim (Приход) */}
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>1. Jami Tushum (Приход)</span>
                <ArrowUpRight size={15} className="text-slate-400" />
              </div>
              <p className="text-lg font-bold text-slate-900 mt-1.5 tabular-nums">
                {fmt(activeWs.totalInflow)} <span className="text-xs font-normal text-slate-500">so'm</span>
              </p>
              <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 flex justify-between">
                <span>Naqd: {fmt(activeWs.wallets.cash.in)}</span>
                <span>Naqdsiz: {fmt(activeWs.periodNonCashInflow ?? activeWs.wallets.bank.in)}</span>
              </div>
            </div>

            {/* 2. Jami Chiqim (Расход) */}
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>2. Jami Xarajat (Расход)</span>
                <ArrowDownRight size={15} className="text-slate-400" />
              </div>
              <p className="text-lg font-bold text-slate-900 mt-1.5 tabular-nums">
                −{fmt(activeWs.totalOutflow)} <span className="text-xs font-normal text-slate-500">so'm</span>
              </p>
              <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 flex justify-between">
                <span>Naqd: {fmt(activeWs.wallets.cash.out)}</span>
                <span>Bank: {fmt(activeWs.wallets.bank.out)}</span>
              </div>
            </div>

            {/* 3. Bankka inkassatsiya (Naqd -> Bank) */}
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>3. Bankka inkassatsiya (Naqd ➔ Bank)</span>
                <ArrowRightLeft size={15} className="text-slate-400" />
              </div>
              <p className="text-lg font-bold text-slate-900 mt-1.5 tabular-nums">
                −{fmt(activeWs.inkassatsiya)} <span className="text-xs font-normal text-slate-500">so'm</span>
              </p>
              <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500 flex justify-between">
                <span>Ichki o'tkazma</span>
                <span>Kassadan bankka</span>
              </div>
            </div>

            {/* 4. Kassadagi Ostatka Pul (Naqd qoldiq) */}
            <div className="bg-white rounded-xl border border-slate-300 p-4">
              <div className="flex items-center justify-between text-slate-700 text-xs font-bold">
                <span>4. Kassadagi Ostatka (Naqd)</span>
                <Wallet size={15} className="text-slate-600" />
              </div>
              <p className="text-lg font-bold text-slate-900 mt-1.5 tabular-nums">
                {fmt(activeWs.periodCashBalance ?? (activeWs.wallets.cash.in - activeWs.wallets.cash.out - activeWs.inkassatsiya))} <span className="text-xs font-normal text-slate-500">so'm</span>
              </p>
              <div className="mt-2 pt-2 border-t border-slate-100 text-[10.5px] text-slate-500 flex justify-between">
                <span>Naqd − Xarajat − Inkass.</span>
              </div>
            </div>

            {/* 5. Bank hisob raqami va Jami Sof Foyda */}
            <div className="bg-white rounded-xl border border-slate-200 p-4">
              <div className="flex items-center justify-between text-slate-500 text-xs font-medium">
                <span>5. Hisob raqam (Bank)</span>
                <Landmark size={15} className="text-slate-400" />
              </div>
              <p className="text-lg font-bold text-slate-900 mt-1.5 tabular-nums">
                {fmt(activeWs.periodBankBalance ?? (activeWs.wallets.bank.in + activeWs.inkassatsiya - activeWs.wallets.bank.out))} <span className="text-xs font-normal text-slate-500">so'm</span>
              </p>
              <div className="mt-2 pt-2 border-t border-slate-100 text-[11px] text-slate-600 space-y-0.5 font-medium">
                <div className="flex justify-between gap-1">
                  <span>Sof foyda (Jami):</span>
                  <span className="font-bold text-slate-900">{fmt(activeWs.netCashFlow)}</span>
                </div>
                <div className="flex justify-between gap-1 text-indigo-700">
                  <span>Boshqaruv komp. (15%):</span>
                  <span className="font-bold">{fmt(activeWs.netCashFlow > 0 ? Math.round(activeWs.netCashFlow * 0.15) : 0)}</span>
                </div>
              </div>
            </div>
          </div>

          {/* Sub-View Switcher */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-3.5 rounded-xl border border-slate-200">
            <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 border border-slate-200 rounded-xl">
              <button
                onClick={() => setCashFlowSubView('branches_matrix')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                  cashFlowSubView === 'branches_matrix'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Building2 size={14} />
                <span>1. Filiallar bo'yicha Svodka (ПРИХОД / РАСХОД)</span>
              </button>

              <button
                onClick={() => setCashFlowSubView('categories_matrix')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-all cursor-pointer ${
                  cashFlowSubView === 'categories_matrix'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileSpreadsheet size={14} />
                <span>2. Moddalar bo'yicha Detalizatsiya ({selectedBranchName})</span>
              </button>
            </div>

            {cashFlowSubView === 'categories_matrix' && (
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setHideZeroRows(!hideZeroRows)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {hideZeroRows ? <Eye size={14} /> : <EyeOff size={14} />}
                  <span>{hideZeroRows ? "Barcha qatorlarni ko'rsatish" : "0 so'mlik qatorlarni yashirish"}</span>
                </button>
                {isOwner && (
                  <button
                    onClick={handleSeedStandardCategories}
                    disabled={seedingCategories}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                    title="Standart kategoriyalarni bazaga qo'shish"
                  >
                    <Plus size={14} />
                    <span>Standart kategoriyalar</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* SUB-VIEW A: FILIALLAR KESIMIDA SVODKA */}
          {cashFlowSubView === 'branches_matrix' && displayedBm && (
            <div className="space-y-6">
              {/* 1-BLOK: ПРИХОД (TUSHUM) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wide">
                    ПРИХОД — Filiallar bo'yicha tushum ({selectedBranchName} • {selectedMonth === 'all' ? `${year}-yil` : `${MONTHS_UZ[selectedMonth - 1]} ${year}`})
                  </h3>
                  <span className="text-xs text-slate-500">
                    Filial ustiga bossangiz moddalar bo'yicha detalizatsiya ochiladi
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                        <th className="py-3 px-4 text-left sticky left-0 bg-slate-50 z-10 min-w-[170px] border-r border-slate-200">
                          Филиал
                        </th>
                        <th className="py-3 px-3 text-right min-w-[130px] bg-slate-50 border-r border-slate-200">
                          ИТОГО ({selectedMonth === 'all' ? year : MONTHS_RU[selectedMonth - 1]})
                        </th>
                        {visibleMonthIndices.map((idx) => (
                          <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                            {MONTHS_RU[idx]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayedBm.rows.filter(r => !r.isCompanyRow).map((row) => (
                        <tr
                          key={row.branchId}
                          className="bg-white hover:bg-slate-50 transition-colors cursor-pointer"
                          onClick={() => {
                            setSelectedBranch(String(row.branchId));
                            setCashFlowSubView('categories_matrix');
                          }}
                        >
                          <td className="py-2.5 px-4 font-semibold text-slate-900 sticky left-0 bg-white border-r border-slate-200 flex items-center justify-between gap-2">
                            <span>{row.branchName}</span>
                            <ChevronRight size={14} className="text-slate-400" />
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                            {fmt(sumVisible(row.inflowMonths))}
                          </td>
                          {visibleMonthIndices.map((mIdx) => {
                            const val = row.inflowMonths[mIdx] || 0;
                            return (
                              <td
                                key={mIdx}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (val > 0) {
                                    openDrilldown({
                                      title: `${row.branchName} — ${MONTHS_UZ[mIdx]} ${year} (Tushumlar)`,
                                      monthIndex: mIdx,
                                      branchId: row.branchId,
                                      type: 'income'
                                    });
                                  }
                                }}
                                className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-100 hover:bg-slate-100 ${
                                  val > 0 ? 'text-slate-800 font-medium' : 'text-slate-400'
                                }`}
                              >
                                {val > 0 ? fmt(val) : '0'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      {/* ИТОГО ПРИХОД */}
                      <tr className="bg-slate-50 text-slate-900 font-bold text-xs border-t-2 border-slate-300">
                        <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                          ИТОГО ПРИХОД
                        </td>
                        <td className="py-3 px-3 text-right border-r border-slate-200 tabular-nums">
                          {fmt(displayedBm.totals.totalInflow)}
                        </td>
                        {visibleMonthIndices.map((mIdx) => (
                          <td key={mIdx} className="py-3 px-3 text-right tabular-nums border-r border-slate-200">
                            {fmt(displayedBm.totals.inflowMonths[mIdx] || 0)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 2-BLOK: РАСХОД (XARAJAT) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wide">
                    РАСХОД — Filiallar va Kompaniya bo'yicha xarajat ({selectedBranchName} • {selectedMonth === 'all' ? `${year}-yil` : `${MONTHS_UZ[selectedMonth - 1]} ${year}`})
                  </h3>
                  <span className="text-xs text-slate-500">
                    Katakcha ustiga bossangiz o'sha oydagi barcha xarajatlar ochiladi
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                        <th className="py-3 px-4 text-left sticky left-0 bg-slate-50 z-10 min-w-[170px] border-r border-slate-200">
                          Филиал / Modda
                        </th>
                        <th className="py-3 px-3 text-right min-w-[130px] bg-slate-50 border-r border-slate-200">
                          ИТОГО ({selectedMonth === 'all' ? year : MONTHS_RU[selectedMonth - 1]})
                        </th>
                        {visibleMonthIndices.map((idx) => (
                          <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                            {MONTHS_RU[idx]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {/* Boshqaruv kompaniyasi daromadi (Sof foydaning 15% i) — Xarajatlar ro'yxatining eng tepasida */}
                      <tr className="bg-indigo-50/90 text-slate-900 font-bold border-b-2 border-indigo-200">
                        <td className="py-2.5 px-4 sticky left-0 bg-indigo-50 z-10 border-r border-indigo-200">
                          <div className="flex items-center gap-1.5">
                            <span>🏢 Boshqaruv kompaniyasi daromadi ({managementFeeData.percent}% — Sof foydadan)</span>
                            <span
                              className="inline-flex items-center text-indigo-500 cursor-help"
                              title={`Formula: (Tushum − Xarajat) × ${managementFeeData.percent}%. Agar Sof foyda ≤ 0 bo'lsa, 0 so'm hisoblanadi.`}
                            >
                              <Info size={14} />
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-extrabold text-indigo-950 bg-indigo-100/80 border-r border-indigo-200 tabular-nums">
                          {fmt(sumVisible(branchManagementFeeByMonth))}
                        </td>
                        {visibleMonthIndices.map((mIdx) => {
                          const val = branchManagementFeeByMonth[mIdx] || 0;
                          return (
                            <td
                              key={mIdx}
                              className="py-2.5 px-3 text-right tabular-nums border-r border-indigo-200/70 text-indigo-900 font-bold"
                            >
                              {fmt(val)}
                            </td>
                          );
                        })}
                      </tr>

                      {displayedBm.rows.map((row) => (
                        <tr
                          key={row.branchId}
                          className="bg-white hover:bg-slate-50 transition-colors cursor-pointer"
                          onClick={() => {
                            setSelectedBranch(String(row.branchId));
                            setCashFlowSubView('categories_matrix');
                          }}
                        >
                          <td className="py-2.5 px-4 font-semibold text-slate-900 sticky left-0 bg-white border-r border-slate-200 flex items-center justify-between gap-2">
                            <span>{row.branchName}</span>
                            <ChevronRight size={14} className="text-slate-400" />
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                            {fmt(sumVisible(row.outflowMonths))}
                          </td>
                          {visibleMonthIndices.map((mIdx) => {
                            const val = row.outflowMonths[mIdx] || 0;
                            return (
                              <td
                                key={mIdx}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (val > 0) {
                                    openDrilldown({
                                      title: `${row.branchName} — ${MONTHS_UZ[mIdx]} ${year} (Barcha Xarajatlar)`,
                                      monthIndex: mIdx,
                                      branchId: row.branchId,
                                      rowKey: 'all_expenses',
                                      type: 'expense'
                                    });
                                  }
                                }}
                                className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-100 hover:bg-slate-100 ${
                                  val > 0 ? 'text-slate-800 font-medium' : 'text-slate-400'
                                }`}
                              >
                                {val > 0 ? fmt(val) : '0'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      {/* ИТОГО РАСХОД */}
                      <tr className="bg-slate-50 text-slate-900 font-bold text-xs border-t-2 border-slate-300">
                        <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                          ИТОГО РАСХОД
                        </td>
                        <td className="py-3 px-3 text-right border-r border-slate-200 tabular-nums">
                          {fmt(displayedBm.totals.totalOutflow)}
                        </td>
                        {visibleMonthIndices.map((mIdx) => (
                          <td key={mIdx} className="py-3 px-3 text-right tabular-nums border-r border-slate-200">
                            {fmt(displayedBm.totals.outflowMonths[mIdx] || 0)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 3-BLOK: BANKKA INKASSATSIYA (NAQD -> BANK / ICHKI O'TKAZMA) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wide">
                    ИНКАССАЦИЯ — Bankka inkassatsiya (Naqd ➔ Bank / Ichki o'tkazma — {year})
                  </h3>
                  <span className="text-xs text-slate-500">
                    Resepshn naqd kassasidan bank hisob raqamiga topshirilgan summalar
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                        <th className="py-3 px-4 text-left sticky left-0 bg-slate-50 z-10 min-w-[170px] border-r border-slate-200">
                          Филиал
                        </th>
                        <th className="py-3 px-3 text-right min-w-[130px] bg-slate-50 border-r border-slate-200">
                          ИТОГО ({selectedMonth === 'all' ? year : MONTHS_RU[selectedMonth - 1]})
                        </th>
                        {visibleMonthIndices.map((idx) => (
                          <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                            {MONTHS_RU[idx]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayedBm.rows.filter(r => !r.isCompanyRow).map((row) => (
                        <tr key={row.branchId} className="bg-white hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 px-4 font-semibold text-slate-900 sticky left-0 bg-white border-r border-slate-200">
                            {row.branchName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                            {fmt(sumVisible(row.inkassatsiyaMonths))}
                          </td>
                          {visibleMonthIndices.map((mIdx) => {
                            const val = (row.inkassatsiyaMonths || [])[mIdx] || 0;
                            return (
                              <td
                                key={mIdx}
                                onClick={() => {
                                  if (val > 0) {
                                    openDrilldown({
                                      title: `${row.branchName} — ${MONTHS_UZ[mIdx]} ${year} (Bankka inkassatsiya: Naqd ➔ Bank)`,
                                      monthIndex: mIdx,
                                      branchId: row.branchId,
                                      rowKey: 'inkassatsiya',
                                      type: 'expense'
                                    });
                                  }
                                }}
                                className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-100 ${
                                  val > 0 ? 'text-slate-900 font-semibold cursor-pointer hover:bg-slate-100' : 'text-slate-400'
                                }`}
                              >
                                {val > 0 ? fmt(val) : '0'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      <tr className="bg-slate-50 text-slate-900 font-bold text-xs border-t-2 border-slate-300">
                        <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                          ИТОГО ИНКАССАЦИЯ
                        </td>
                        <td className="py-3 px-3 text-right border-r border-slate-200 tabular-nums">
                          {fmt(displayedBm.totals.totalInkassatsiya || 0)}
                        </td>
                        {visibleMonthIndices.map((mIdx) => (
                          <td key={mIdx} className="py-3 px-3 text-right tabular-nums border-r border-slate-200">
                            {fmt((displayedBm.totals.inkassatsiyaMonths || [])[mIdx] || 0)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 4-BLOK: КАССАДАГИ ОСТАТКА ПУЛ (ОСТАТОК В КАССЕ) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wide">
                    ОСТАТОК В КАССЕ — Filiallar bo'yicha Kassadagi Ostatka Pul ({year})
                  </h3>
                  <span className="text-xs text-slate-500">
                    Formula: Jami tushum − (QR + Terminal + Karta + Perechisleniya) − Naqd xarajat − Inkassatsiya
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                        <th className="py-3 px-4 text-left sticky left-0 bg-slate-50 z-10 min-w-[170px] border-r border-slate-200">
                          Филиал
                        </th>
                        <th className="py-3 px-3 text-right min-w-[130px] bg-slate-50 border-r border-slate-200">
                          ИТОГО КАССА ({selectedMonth === 'all' ? year : MONTHS_RU[selectedMonth - 1]})
                        </th>
                        {visibleMonthIndices.map((idx) => (
                          <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                            {MONTHS_RU[idx]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayedBm.rows.filter(r => !r.isCompanyRow).map((row) => (
                        <tr key={row.branchId} className="bg-white hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 px-4 font-semibold text-slate-900 sticky left-0 bg-white border-r border-slate-200">
                            {row.branchName}
                          </td>
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                            {fmt(sumVisible(row.kassaOstatkaMonths))}
                          </td>
                          {visibleMonthIndices.map((mIdx) => {
                            const val = (row.kassaOstatkaMonths || [])[mIdx] || 0;
                            return (
                              <td
                                key={mIdx}
                                className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-100 font-semibold ${
                                  val < 0 ? 'text-rose-600' : val > 0 ? 'text-slate-900' : 'text-slate-400 font-normal'
                                }`}
                              >
                                {val !== 0 ? fmt(val) : '0'}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                      <tr className="bg-slate-50 text-slate-900 font-bold text-xs border-t-2 border-slate-300">
                        <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                          ИТОГО ОСТАТОК В КАССЕ
                        </td>
                        <td className="py-3 px-3 text-right border-r border-slate-200 tabular-nums">
                          {fmt(displayedBm.totals.totalKassaOstatka || 0)}
                        </td>
                        {visibleMonthIndices.map((mIdx) => {
                          const val = (displayedBm.totals.kassaOstatkaMonths || [])[mIdx] || 0;
                          return (
                            <td
                              key={mIdx}
                              className={`py-3 px-3 text-right tabular-nums border-r border-slate-200 ${
                                val < 0 ? 'text-rose-600' : 'text-slate-900'
                              }`}
                            >
                              {fmt(val)}
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              {/* 5-BLOK: ЧИСТЫЙ ПОТОК (ПРИХОД - РАСХОД) */}
              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="bg-white border-b border-slate-200 px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wide">
                    ЧИСТЫЙ ПОТОК / СОФ ФОЙДА (ПРИХОД − РАСХОД = Касса + Банк — {year})
                  </h3>
                  <span className="text-xs font-semibold text-slate-600">
                    Umumiy rentabellik: {displayedBm.totals.margin}%
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                        <th className="py-3 px-4 text-left sticky left-0 bg-slate-50 z-10 min-w-[170px] border-r border-slate-200">
                          Филиал
                        </th>
                        <th className="py-3 px-3 text-right min-w-[130px] bg-slate-50 border-r border-slate-200">
                          ИТОГО СОФ
                        </th>
                        <th className="py-3 px-2.5 text-right min-w-[75px] bg-slate-50 border-r border-slate-200">
                          Маржа %
                        </th>
                        {visibleMonthIndices.map((idx) => (
                          <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                            {MONTHS_RU[idx]}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {displayedBm.rows.map((row) => {
                        const rowInflow = sumVisible(row.inflowMonths);
                        const rowNet = sumVisible(row.netMonths);
                        const rowMargin = rowInflow > 0 ? Number(((rowNet / rowInflow) * 100).toFixed(1)) : 0;
                        return (
                          <tr key={row.branchId} className="bg-white hover:bg-slate-50 transition-colors">
                            <td className="py-2.5 px-4 font-semibold text-slate-900 sticky left-0 bg-white border-r border-slate-200">
                              {row.branchName}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                              {fmt(rowNet)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-medium text-slate-600 border-r border-slate-200 tabular-nums">
                              {row.isCompanyRow ? '-' : `${rowMargin}%`}
                            </td>
                            {visibleMonthIndices.map((mIdx) => {
                              const val = (row.netMonths || [])[mIdx] || 0;
                              return (
                                <td
                                  key={mIdx}
                                  className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-100 font-medium ${
                                    val < 0 ? 'text-rose-600' : val > 0 ? 'text-slate-800' : 'text-slate-400'
                                  }`}
                                >
                                  {val !== 0 ? fmt(val) : '0'}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                      {/* ИТОГО ЧИСТЫЙ ПОТОК */}
                      <tr className="bg-slate-50 text-slate-900 font-bold text-xs border-t-2 border-slate-300">
                        <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                          ИТОГО СОФ ФОЙДА
                        </td>
                        <td className="py-3 px-3 text-right border-r border-slate-200 tabular-nums">
                          {fmt(displayedBm.totals.totalNet)}
                        </td>
                        <td className="py-3 px-2.5 text-right border-r border-slate-200 tabular-nums">
                          {displayedBm.totals.margin}%
                        </td>
                        {visibleMonthIndices.map((mIdx) => {
                          const val = (displayedBm.totals.netMonths || [])[mIdx] || 0;
                          return (
                            <td
                              key={mIdx}
                              className={`py-3 px-3 text-right tabular-nums border-r border-slate-200 ${
                                val < 0 ? 'text-rose-600' : 'text-slate-900'
                              }`}
                            >
                              {fmt(val)}
                            </td>
                          );
                        })}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUB-VIEW B: MODDALAR BO'YICHA DETALIZATSIYA */}
          {cashFlowSubView === 'categories_matrix' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wide">
                    {selectedBranchName} — {selectedMonth === 'all' ? `${year}-yil Oylik` : `${MONTHS_UZ[selectedMonth - 1]} ${year}`} Tushum va Xarajat Moddalari
                  </h3>
                  <p className="text-xs text-slate-500">
                    Boshqaruv kompaniyasi = (Jami tushum − Jami xarajat) × {managementFeeData.percent}%. Istalgan raqam ustiga bossangiz tafsilotlar ochiladi.
                  </p>
                </div>
                {selectedBranch !== 'all' && (
                  <button
                    onClick={() => setSelectedBranch('all')}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 self-start sm:self-auto cursor-pointer"
                  >
                    ← Barcha filiallarga qaytish
                  </button>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                      <th className="py-3 px-4 text-left sticky left-0 bg-slate-50 z-10 min-w-[250px] border-r border-slate-200">
                        Ko'rsatkich / Modda nomi
                      </th>
                      {visibleMonthIndices.map((idx) => (
                        <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                          {MONTHS_RU[idx]} {year}
                        </th>
                      ))}
                      <th className="py-3 px-3 text-right min-w-[135px] bg-slate-50 border-r border-slate-200">
                        ИТОГО ({selectedMonth === 'all' ? year : MONTHS_RU[selectedMonth - 1]})
                      </th>
                      <th className="py-3 px-2.5 text-right min-w-[70px] bg-slate-50">
                        Ulushi
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {/* ДОХОДЫ, В ТОМ ЧИСЛЕ */}
                    <tr className="bg-slate-50 text-slate-900 font-bold border-b border-slate-200">
                      <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                        доходы, в том числе (Jami tushum):
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = cm.totalIncomeByMonth[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            onClick={() => val > 0 && openDrilldown({
                              title: `${selectedBranchName} — ${MONTHS_UZ[mIdx]} ${year} (Jami Tushumlar)`,
                              monthIndex: mIdx,
                              type: 'income'
                            })}
                            className="py-2.5 px-3 text-right tabular-nums border-r border-slate-200 cursor-pointer hover:bg-slate-100"
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right tabular-nums border-r border-slate-200">
                        {fmt(sumVisible(cm.totalIncomeByMonth))}
                      </td>
                      <td className="py-2.5 px-2.5 text-right tabular-nums">
                        100%
                      </td>
                    </tr>

                    {/* Naqdsiz tushum kanallari: CLICK/QR, Терминал, Картага (Jami tushumdan ayiriladi) */}
                    {cm.incomeRows.filter(r => r.key !== 'cash').map((row) => {
                      const rowVisibleSum = sumVisible(row.months);
                      const totVisibleInc = sumVisible(cm.totalIncomeByMonth);
                      const rowShare = totVisibleInc > 0 ? Number(((rowVisibleSum / totVisibleInc) * 100).toFixed(1)) : 0;
                      return (
                        <tr key={row.key} className="bg-white hover:bg-slate-50">
                          <td className="py-2 px-4 font-medium text-slate-700 sticky left-0 bg-white z-10 border-r border-slate-200">
                            − {row.name}
                          </td>
                          {visibleMonthIndices.map((mIdx) => {
                            const val = row.months[mIdx] || 0;
                            return (
                              <td
                                key={mIdx}
                                onClick={() => val > 0 && openDrilldown({
                                  title: `${row.name} — ${MONTHS_UZ[mIdx]} ${year}`,
                                  monthIndex: mIdx,
                                  rowKey: row.key,
                                  type: 'income'
                                })}
                                className={`py-2 px-3 text-right tabular-nums border-r border-slate-100 ${
                                  val > 0 ? 'text-slate-900 font-medium cursor-pointer hover:bg-slate-100' : 'text-slate-400'
                                }`}
                              >
                                {fmt(val)}
                              </td>
                            );
                          })}
                          <td className="py-2 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                            {fmt(rowVisibleSum)}
                          </td>
                          <td className="py-2 px-2.5 text-right font-medium text-slate-600 tabular-nums">
                            {rowShare}%
                          </td>
                        </tr>
                      );
                    })}

                    {/* = НАКД (Kassaga naqd tushgan tushum = Jami - QR - Terminal - Karta) */}
                    {cm.incomeRows.filter(r => r.key === 'cash').map((row) => {
                      const rowVisibleSum = sumVisible(row.months);
                      const totVisibleInc = sumVisible(cm.totalIncomeByMonth);
                      const rowShare = totVisibleInc > 0 ? Number(((rowVisibleSum / totVisibleInc) * 100).toFixed(1)) : 0;
                      return (
                        <tr key={row.key} className="bg-slate-50/80 hover:bg-slate-100 text-slate-900 font-bold border-t border-slate-200">
                          <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                            = НАКД (Kassaga naqd tushgan tushum)
                          </td>
                          {visibleMonthIndices.map((mIdx) => {
                            const val = row.months[mIdx] || 0;
                            return (
                              <td
                                key={mIdx}
                                onClick={() => val > 0 && openDrilldown({
                                  title: `${row.name} — ${MONTHS_UZ[mIdx]} ${year}`,
                                  monthIndex: mIdx,
                                  rowKey: row.key,
                                  type: 'income'
                                })}
                                className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 ${
                                  val > 0 ? 'text-slate-900 font-bold cursor-pointer hover:bg-slate-200/60' : 'text-slate-400 font-normal'
                                }`}
                              >
                                {fmt(val)}
                              </td>
                            );
                          })}
                          <td className="py-2.5 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                            {fmt(rowVisibleSum)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-semibold text-slate-700 tabular-nums">
                            {rowShare}%
                          </td>
                        </tr>
                      );
                    })}

                    {/* Bo'sh ajratuvchi qator */}
                    <tr className="h-3 bg-slate-50/50">
                      <td colSpan={visibleMonthIndices.length + 3} />
                    </tr>

                    {/* УПРАВЛЯЮЩАЯ КОМПАНИЯ (Boshqaruv kompaniyasi daromadi — Sof foydaning 15% i) — XARAJATLAR RO'YXATINING ENG TEPASIDA */}
                    <tr className="bg-indigo-50/90 text-slate-900 font-bold border-y-2 border-indigo-200">
                      <td className="py-2.5 px-4 sticky left-0 bg-indigo-50 z-10 border-r border-indigo-200">
                        <div className="flex items-center gap-1.5">
                          <span>🏢 Boshqaruv kompaniyasi (Управляющая компания — {managementFeeData.percent}%)</span>
                          <span
                            className="inline-flex items-center text-indigo-500 cursor-help"
                            title={`Formula: (Jami tushum − Jami xarajat) × ${managementFeeData.percent}%. Agar Sof foyda ≤ 0 bo'lsa, 0 so'm hisoblanadi.`}
                          >
                            <Info size={14} />
                          </span>
                        </div>
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = managementFeeData.byMonth[mIdx] || 0;
                        const inc = cm.totalIncomeByMonth[mIdx] || 0;
                        const exp = cm.totalExpenseByMonth[mIdx] || 0;
                        const rawDiff = inc - exp;
                        const tooltipText = rawDiff <= 0
                          ? `Sof foyda = ${fmt(rawDiff)} so'm (≤ 0) bo'lgani uchun 0 so'm.`
                          : `(${fmt(inc)} − ${fmt(exp)}) × ${managementFeeData.percent}% = ${fmt(val)} so'm`;
                        return (
                          <td
                            key={mIdx}
                            title={tooltipText}
                            className="py-2.5 px-3 text-right tabular-nums border-r border-indigo-200/70 text-indigo-900 font-bold"
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-extrabold tabular-nums bg-indigo-100/80 text-indigo-950 border-r border-indigo-200">
                        {fmt(sumVisible(managementFeeData.byMonth))}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[11px] font-bold text-indigo-700 tabular-nums">
                        {managementFeeData.percent}%
                      </td>
                    </tr>

                    {/* Xarajat moddalari */}
                    {filteredExpenseRows.map((row) => {
                      const rowVisibleSum = sumVisible(row.months);
                      const totVisibleExp = sumVisible(cm.totalExpenseByMonth);
                      const rowShare = totVisibleExp > 0 ? Number(((rowVisibleSum / totVisibleExp) * 100).toFixed(1)) : 0;
                      return (
                        <tr key={row.key} className="bg-white hover:bg-slate-50">
                          <td className="py-2 px-4 font-medium text-slate-800 sticky left-0 bg-white z-10 border-r border-slate-200">
                            {row.name}
                          </td>
                          {visibleMonthIndices.map((mIdx) => {
                            const val = row.months[mIdx] || 0;
                            return (
                              <td
                                key={mIdx}
                                onClick={() => val > 0 && openDrilldown({
                                  title: `${row.name} — ${MONTHS_UZ[mIdx]} ${year}`,
                                  monthIndex: mIdx,
                                  rowKey: row.key,
                                  type: 'expense'
                                })}
                                className={`py-2 px-3 text-right tabular-nums border-r border-slate-100 ${
                                  val > 0 ? 'text-slate-900 font-medium cursor-pointer hover:bg-slate-100' : 'text-slate-400'
                                }`}
                              >
                                {val > 0 ? fmt(val) : '0'}
                              </td>
                            );
                          })}
                          <td className="py-2 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                            {fmt(rowVisibleSum)}
                          </td>
                          <td className="py-2 px-2.5 text-right font-medium text-slate-600 tabular-nums">
                            {rowShare}%
                          </td>
                        </tr>
                      );
                    })}

                    {/* РАСХОДЫ, В ТОМ ЧИСЛЕ */}
                    <tr className="bg-slate-50 text-slate-900 font-bold border-t-2 border-slate-200">
                      <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                        − расходы, в том числе (Jami xarajatlar):
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = cm.totalExpenseByMonth[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            onClick={() => val > 0 && openDrilldown({
                              title: `${selectedBranchName} — ${MONTHS_UZ[mIdx]} ${year} (Jami Xarajatlar)`,
                              monthIndex: mIdx,
                              rowKey: 'all_expenses',
                              type: 'expense'
                            })}
                            className="py-2.5 px-3 text-right tabular-nums border-r border-slate-200 cursor-pointer hover:bg-slate-100"
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right tabular-nums border-r border-slate-200">
                        {fmt(sumVisible(cm.totalExpenseByMonth))}
                      </td>
                      <td className="py-2.5 px-2.5 text-right tabular-nums">
                        100%
                      </td>
                    </tr>

                    {/* − BANKKA INKASSATSIYA (NAQD -> BANK) */}
                    <tr className="bg-slate-50 text-slate-900 font-bold border-t border-slate-200">
                      <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200 flex items-center gap-1.5">
                        <ArrowRightLeft size={13} className="text-slate-500 shrink-0" />
                        <span>− Bankka inkassatsiya (Naqd ➔ Bank topshirilgan):</span>
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = cm.inkassatsiyaByMonth[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            onClick={() => val > 0 && openDrilldown({
                              title: `Bankka inkassatsiya (Naqd ➔ Bank) — ${MONTHS_UZ[mIdx]} ${year}`,
                              monthIndex: mIdx,
                              rowKey: 'inkassatsiya',
                              type: 'expense'
                            })}
                            className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 ${
                              val > 0 ? 'text-slate-900 font-bold cursor-pointer hover:bg-slate-100' : 'text-slate-400 font-normal'
                            }`}
                          >
                            {val > 0 ? fmt(val) : '0'}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900 border-r border-slate-200 tabular-nums">
                        {fmt(sumVisible(cm.inkassatsiyaByMonth))}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[11px] font-medium text-slate-500">
                        Naqd ➔ Bank
                      </td>
                    </tr>

                    {/* = КАССАДАГИ ОСТАТКА ПУЛ (ОСТАТОК В КАССЕ) */}
                    <tr className="bg-slate-100 text-slate-900 font-extrabold border-t-2 border-slate-300">
                      <td className="py-3 px-4 sticky left-0 bg-slate-100 z-10 border-r border-slate-200">
                        = КАССАДАГИ ОСТАТКА ПУЛ (Нақд − Харажат − Инкассация)
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = (cm.kassaOstatkaByMonth || [])[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            className={`py-3 px-3 text-right tabular-nums border-r border-slate-200 ${
                              val < 0 ? 'text-rose-600' : 'text-slate-900'
                            }`}
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      <td className={`py-3 px-3 text-right tabular-nums border-r border-slate-200 ${
                        sumVisible(cm.kassaOstatkaByMonth) < 0 ? 'text-rose-600' : 'text-slate-900'
                      }`}>
                        {fmt(sumVisible(cm.kassaOstatkaByMonth))}
                      </td>
                      <td className="py-3 px-2.5 text-right tabular-nums text-[11px] text-slate-600">
                        Kassa
                      </td>
                    </tr>

                    {/* Банк ҳисоб рақамидаги пул (QR + Терминал + Инкассация - Банк харажат) */}
                    <tr className="bg-white text-slate-800 font-semibold border-t border-slate-200">
                      <td className="py-2.5 px-4 sticky left-0 bg-white z-10 border-r border-slate-200">
                        + Hisob raqam (Bank: QR + Terminal + Perechisleniya + Inkassatsiya)
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = (cm.bankOstatkaByMonth || [])[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            className="py-2.5 px-3 text-right tabular-nums border-r border-slate-100 text-slate-800"
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      <td className="py-2.5 px-3 text-right font-bold tabular-nums border-r border-slate-200 text-slate-900">
                        {fmt(sumVisible(cm.bankOstatkaByMonth))}
                      </td>
                      <td className="py-2.5 px-2.5 text-right text-[11px] text-slate-500">
                        Bank
                      </td>
                    </tr>

                    {/* ЧИСТЫЙ ДЕНЕЖНЫЙ ПОТОК (ДОХОДЫ - РАСХОДЫ = КАССА + БАНК) */}
                    <tr className="bg-slate-50 text-slate-900 font-bold border-t border-slate-200">
                      <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                        = ЖАМИ СОФ ФОЙДА (Касса остатка + Банк = Доходы − Расходы)
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = cm.netCashFlowByMonth[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 ${
                              val < 0 ? 'text-rose-600' : 'text-slate-900'
                            }`}
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      <td className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 ${
                        sumVisible(cm.netCashFlowByMonth) < 0 ? 'text-rose-600' : 'text-slate-900'
                      }`}>
                        {fmt(sumVisible(cm.netCashFlowByMonth))}
                      </td>
                      <td className="py-2.5 px-2.5 text-right tabular-nums text-slate-700">
                        {sumVisible(cm.totalIncomeByMonth) > 0
                          ? `${((sumVisible(cm.netCashFlowByMonth) / sumVisible(cm.totalIncomeByMonth)) * 100).toFixed(1)}%`
                          : '0%'}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =====================================================================
          2-TAB: P&L (FOYDA VA ZARAR HISOBOTI — ОПиУ)
         ===================================================================== */}
      {activeTab === 'pnl' && pnl && activePnlSeries && (
        <div className="space-y-6">
          {/* P&L Mode Switcher */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-slate-100 text-slate-600 mt-0.5">
                <Info size={16} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  P&L (Foyda va Zarar) hisoblash usuli
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {pnlMode === 'cash'
                    ? "Kassa usuli: Haqiqatda kassaga tushgan to'lovlar va to'lab berilgan oyliklar asosida."
                    : "Hisoblash usuli (Accrual): Mehmonlar shu oyda haqiqatda yashab o'tgan xona-kunlar daromadi va xodimlarning shu oyda ishlab topgan jami maosh fondi asosida."}
                </p>
              </div>
            </div>

            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 self-start md:self-auto flex-shrink-0">
              <button
                onClick={() => setPnlMode('cash')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  pnlMode === 'cash'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Kassa bo'yicha (Cash P&L)
              </button>
              <button
                onClick={() => setPnlMode('accrual')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  pnlMode === 'accrual'
                    ? 'bg-white text-slate-900 shadow-xs border border-slate-200/80'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Hisoblash usuli (Accrual P&L)
              </button>
            </div>
          </div>

          {/* 4 Pog'onali P&L KPI Kartalari */}
          {pnlKpi && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* 1. Выручка */}
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">1. Выручка (Daromad)</span>
                  <span className="text-xs font-semibold text-slate-600">100%</span>
                </div>
                <p className="text-xl font-bold text-slate-900 mt-2 tabular-nums">
                  {fmt(pnlKpi.revenue)} <span className="text-xs font-normal text-slate-500">so'm</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Bevosita xarajat (COGS): -{fmt(pnlKpi.cogs)} so'm
                </p>
              </div>

              {/* 2. Валовая прибыль */}
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">2. Yalpi Foyda (Gross)</span>
                  <span className="text-xs font-semibold text-slate-600">
                    Marja: {pnlKpi.grossMarginPercent}%
                  </span>
                </div>
                <p className="text-xl font-bold text-slate-900 mt-2 tabular-nums">
                  {fmt(pnlKpi.grossProfit)} <span className="text-xs font-normal text-slate-500">so'm</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Operatsion xarajat (OPEX): -{fmt(pnlKpi.opex)} so'm
                </p>
              </div>

              {/* 3. EBITDA */}
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">3. EBITDA (Operatsion)</span>
                  <span className="text-xs font-semibold text-slate-600">
                    EBITDA: {pnlKpi.ebitdaMarginPercent}%
                  </span>
                </div>
                <p className="text-xl font-bold text-slate-900 mt-2 tabular-nums">
                  {fmt(pnlKpi.ebitda)} <span className="text-xs font-normal text-slate-500">so'm</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Soliqlar va yig'imlar: -{fmt(pnlKpi.tax)} so'm
                </p>
              </div>

              {/* 4. Чистая прибыль */}
              <div className="bg-white rounded-xl border border-slate-200 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-500">4. Чистая Прибыль (Sof)</span>
                  <span className="text-xs font-semibold text-slate-700">
                    Rentabellik: {pnlKpi.netMarginPercent}%
                  </span>
                </div>
                <p className="text-xl font-bold text-slate-900 mt-2 tabular-nums">
                  {fmt(pnlKpi.netProfit)} <span className="text-xs font-normal text-slate-500">so'm</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Soliq va barcha xarajatlardan keyingi sof foyda
                </p>
              </div>
            </div>
          )}

          {/* 12 Oylik Pog'onali P&L Jadvali */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 bg-white border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm text-slate-900 uppercase tracking-wide">
                  Pog'onali P&L Hisoboti (ОПиУ — Foyda va Zarar, {year}-yil)
                </h3>
                <p className="text-xs text-slate-500">
                  Daromad → Bevosita xarajatlar (COGS) → Yalpi Foyda → Doimiy xarajatlar (OPEX) → EBITDA → Soliqlar → Sof Foyda. Katakchani bosib operatsiyalar tafsilotini ko'rishingiz mumkin.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                    <th className="py-3 px-4 text-left sticky left-0 bg-slate-50 z-10 min-w-[260px] border-r border-slate-200">
                      P&L Ko'rsatkichlari
                    </th>
                    {MONTHS_RU.map((mName, idx) => (
                      <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                        {mName}
                      </th>
                    ))}
                    <th className="py-3 px-3 text-right min-w-[135px] bg-slate-50 border-r border-slate-200">
                      ИТОГО ({year})
                    </th>
                    <th className="py-3 px-2.5 text-right min-w-[75px] bg-slate-50">
                      % Выручки
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {/* OPERATSION METRIKALAR */}
                  <tr className="bg-white text-slate-600">
                    <td className="py-2 px-4 sticky left-0 bg-white z-10 border-r border-slate-200">
                      Bandlik (Загрузка номеров, %)
                    </td>
                    {pnl.operationalMetrics.occupancyRateByMonth.map((val, mIdx) => (
                      <td key={mIdx} className="py-2 px-3 text-right tabular-nums border-r border-slate-100 font-medium">
                        {val > 0 ? `${val}%` : '-'}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-semibold border-r border-slate-200">
                      {pnl.operationalMetrics.totalRooms} ta xona
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-400">KPI</td>
                  </tr>
                  <tr className="bg-white text-slate-600">
                    <td className="py-2 px-4 sticky left-0 bg-white z-10 border-r border-slate-200">
                      RevPAR (1 xonaga o'rtacha daromad)
                    </td>
                    {pnl.operationalMetrics.revParByMonth.map((val, mIdx) => (
                      <td key={mIdx} className="py-2 px-3 text-right tabular-nums border-r border-slate-100">
                        {val > 0 ? fmt(val) : '-'}
                      </td>
                    ))}
                    <td className="py-2 px-3 text-right font-semibold border-r border-slate-200">-</td>
                    <td className="py-2 px-2.5 text-right text-slate-400">KPI</td>
                  </tr>

                  {/* 1. ВЫРУЧКА (REVENUE) */}
                  <tr className="bg-slate-50 text-slate-900 font-bold border-t-2 border-slate-200">
                    <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      1. ВЫРУЧКА (JAMI DAROMAD)
                    </td>
                    {activePnlSeries.revenueByMonth.map((val, mIdx) => (
                      <td
                        key={mIdx}
                        onClick={() => pnlMode === 'cash' && val > 0 && openDrilldown({
                          title: `${selectedBranchName} — ${MONTHS_UZ[mIdx]} ${year} (Jami Daromad)`,
                          monthIndex: mIdx,
                          type: 'income'
                        })}
                        className={`py-3 px-3 text-right tabular-nums border-r border-slate-200 ${
                          pnlMode === 'cash' && val > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {fmt(val)}
                      </td>
                    ))}
                    <td
                      onClick={() => pnlMode === 'cash' && activePnlSeries.totalRevenue > 0 && openDrilldown({
                        title: `${selectedBranchName} — ${year}-yil (Jami Daromad)`,
                        monthIndex: 'all',
                        type: 'income'
                      })}
                      className={`py-3 px-3 text-right tabular-nums border-r border-slate-200 ${
                        pnlMode === 'cash' && activePnlSeries.totalRevenue > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                      }`}
                    >
                      {fmt(activePnlSeries.totalRevenue)}
                    </td>
                    <td className="py-3 px-2.5 text-right tabular-nums">
                      100%
                    </td>
                  </tr>

                  {/* 2. COGS (BEVOSITA XARAJATLAR) */}
                  <tr className="bg-slate-50/70 text-slate-900 font-semibold">
                    <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      2. Прямые расходы номеров (COGS — Bevosita xarajatlar)
                    </td>
                    {activePnlSeries.totalCogsByMonth.map((val, mIdx) => (
                      <td
                        key={mIdx}
                        onClick={() => val > 0 && openDrilldown({
                          title: `COGS (Bevosita xarajatlar) — ${MONTHS_UZ[mIdx]} ${year}`,
                          monthIndex: mIdx,
                          rowKey: 'cogs',
                          type: 'expense'
                        })}
                        className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 text-slate-800 ${
                          val > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {val > 0 ? `-${fmt(val)}` : '0'}
                      </td>
                    ))}
                    <td
                      onClick={() => activePnlSeries.totalCogs > 0 && openDrilldown({
                        title: `COGS (Bevosita xarajatlar) — ${year}-yil`,
                        monthIndex: 'all',
                        rowKey: 'cogs',
                        type: 'expense'
                      })}
                      className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 text-slate-900 ${
                        activePnlSeries.totalCogs > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                      }`}
                    >
                      -{fmt(activePnlSeries.totalCogs)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-slate-600">
                      {activePnlSeries.totalRevenue > 0
                        ? `${((activePnlSeries.totalCogs / activePnlSeries.totalRevenue) * 100).toFixed(1)}%`
                        : '0%'}
                    </td>
                  </tr>
                  {pnl.groups.cogsRows.filter(r => !hideZeroRows || r.total > 0).map((row) => (
                    <tr key={row.key} className="bg-white hover:bg-slate-50">
                      <td className="py-2 pl-7 pr-4 text-slate-700 sticky left-0 bg-white z-10 border-r border-slate-200">
                        • {row.name}
                      </td>
                      {row.months.map((val, mIdx) => (
                        <td
                          key={mIdx}
                          onClick={() => val > 0 && openDrilldown({
                            title: `${row.name} — ${MONTHS_UZ[mIdx]} ${year}`,
                            monthIndex: mIdx,
                            rowKey: row.key,
                            type: 'expense'
                          })}
                          className={`py-2 px-3 text-right tabular-nums border-r border-slate-100 ${
                            val > 0 ? 'text-slate-700 cursor-pointer hover:bg-slate-100' : 'text-slate-400'
                          }`}
                        >
                          {val > 0 ? fmt(val) : '0'}
                        </td>
                      ))}
                      <td
                        onClick={() => row.total > 0 && openDrilldown({
                          title: `${row.name} — ${year}-yil`,
                          monthIndex: 'all',
                          rowKey: row.key,
                          type: 'expense'
                        })}
                        className={`py-2 px-3 text-right font-semibold tabular-nums border-r border-slate-200 ${
                          row.total > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {fmt(row.total)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-500 tabular-nums">
                        {activePnlSeries.totalRevenue > 0
                          ? `${((row.total / activePnlSeries.totalRevenue) * 100).toFixed(1)}%`
                          : '0%'}
                      </td>
                    </tr>
                  ))}

                  {/* ВАЛОВАЯ ПРИБЫЛЬ (GROSS PROFIT) */}
                  <tr className="bg-slate-50 text-slate-900 font-bold border-y-2 border-slate-200">
                    <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      = ВАЛОВАЯ ПРИБЫЛЬ (YALPI FOYDA / GROSS PROFIT)
                    </td>
                    {activePnlSeries.grossProfitByMonth.map((val, mIdx) => (
                      <td key={mIdx} className="py-3 px-3 text-right tabular-nums border-r border-slate-200">
                        {fmt(val)}
                      </td>
                    ))}
                    <td className="py-3 px-3 text-right tabular-nums border-r border-slate-200">
                      {fmt(activePnlSeries.totalGrossProfit)}
                    </td>
                    <td className="py-3 px-2.5 text-right tabular-nums text-slate-700">
                      {activePnlSeries.grossMarginPercent}%
                    </td>
                  </tr>

                  {/* 3. OPEX (DOIMIY VA OPERATSION XARAJATLAR) */}
                  <tr className="bg-slate-50/70 text-slate-900 font-semibold">
                    <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      3. Операционные расходы (OPEX — Maosh, Ijara, Kommunal, Boshqaruv)
                    </td>
                    {activePnlSeries.opexByMonth.map((val, mIdx) => (
                      <td
                        key={mIdx}
                        onClick={() => pnlMode === 'cash' && val > 0 && openDrilldown({
                          title: `OPEX (Operatsion xarajatlar) — ${MONTHS_UZ[mIdx]} ${year}`,
                          monthIndex: mIdx,
                          rowKey: 'opex',
                          type: 'expense'
                        })}
                        className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 text-slate-800 ${
                          pnlMode === 'cash' && val > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {val > 0 ? `-${fmt(val)}` : '0'}
                      </td>
                    ))}
                    <td
                      onClick={() => pnlMode === 'cash' && activePnlSeries.totalOpex > 0 && openDrilldown({
                        title: `OPEX (Operatsion xarajatlar) — ${year}-yil`,
                        monthIndex: 'all',
                        rowKey: 'opex',
                        type: 'expense'
                      })}
                      className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 text-slate-900 ${
                        pnlMode === 'cash' && activePnlSeries.totalOpex > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                      }`}
                    >
                      -{fmt(activePnlSeries.totalOpex)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-slate-600">
                      {activePnlSeries.totalRevenue > 0
                        ? `${((activePnlSeries.totalOpex / activePnlSeries.totalRevenue) * 100).toFixed(1)}%`
                        : '0%'}
                    </td>
                  </tr>

                  {/* Ish haqi fondi qatori */}
                  <tr className="bg-white hover:bg-slate-50 font-medium">
                    <td className="py-2 pl-7 pr-4 text-slate-800 sticky left-0 bg-white z-10 border-r border-slate-200">
                      • Mehnatga haq to'lash fondi (Зарплата — {pnlMode === 'accrual' ? 'Hisoblangan' : "To'langan"})
                    </td>
                    {activePnlSeries.payrollByMonth.map((val, mIdx) => (
                      <td
                        key={mIdx}
                        onClick={() => pnlMode === 'cash' && val > 0 && openDrilldown({
                          title: `Mehnatga haq to'lash fondi — ${MONTHS_UZ[mIdx]} ${year}`,
                          monthIndex: mIdx,
                          rowKey: 'opex_payroll',
                          type: 'expense'
                        })}
                        className={`py-2 px-3 text-right tabular-nums border-r border-slate-100 text-slate-800 ${
                          pnlMode === 'cash' && val > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {val > 0 ? fmt(val) : '0'}
                      </td>
                    ))}
                    <td
                      onClick={() => pnlMode === 'cash' && activePnlSeries.totalPayroll > 0 && openDrilldown({
                        title: `Mehnatga haq to'lash fondi — ${year}-yil`,
                        monthIndex: 'all',
                        rowKey: 'opex_payroll',
                        type: 'expense'
                      })}
                      className={`py-2 px-3 text-right font-bold tabular-nums border-r border-slate-200 ${
                        pnlMode === 'cash' && activePnlSeries.totalPayroll > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                      }`}
                    >
                      {fmt(activePnlSeries.totalPayroll)}
                    </td>
                    <td className="py-2 px-2.5 text-right text-slate-600 tabular-nums">
                      {activePnlSeries.totalRevenue > 0
                        ? `${((activePnlSeries.totalPayroll / activePnlSeries.totalRevenue) * 100).toFixed(1)}%`
                        : '0%'}
                    </td>
                  </tr>

                  {/* Qolgan OPEX qatorlari */}
                  {[
                    ...pnl.groups.opexRentRows,
                    ...pnl.groups.opexUtilRows,
                    ...pnl.groups.opexRepairRows,
                    ...pnl.groups.opexAdminRows
                  ].filter(r => !hideZeroRows || r.total > 0).map((row) => (
                    <tr key={row.key} className="bg-white hover:bg-slate-50">
                      <td className="py-2 pl-7 pr-4 text-slate-700 sticky left-0 bg-white z-10 border-r border-slate-200">
                        • {row.name}
                      </td>
                      {row.months.map((val, mIdx) => (
                        <td
                          key={mIdx}
                          onClick={() => val > 0 && openDrilldown({
                            title: `${row.name} — ${MONTHS_UZ[mIdx]} ${year}`,
                            monthIndex: mIdx,
                            rowKey: row.key,
                            type: 'expense'
                          })}
                          className={`py-2 px-3 text-right tabular-nums border-r border-slate-100 ${
                            val > 0 ? 'text-slate-700 cursor-pointer hover:bg-slate-100' : 'text-slate-400'
                          }`}
                        >
                          {val > 0 ? fmt(val) : '0'}
                        </td>
                      ))}
                      <td
                        onClick={() => row.total > 0 && openDrilldown({
                          title: `${row.name} — ${year}-yil`,
                          monthIndex: 'all',
                          rowKey: row.key,
                          type: 'expense'
                        })}
                        className={`py-2 px-3 text-right font-semibold tabular-nums border-r border-slate-200 ${
                          row.total > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {fmt(row.total)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-500 tabular-nums">
                        {activePnlSeries.totalRevenue > 0
                          ? `${((row.total / activePnlSeries.totalRevenue) * 100).toFixed(1)}%`
                          : '0%'}
                      </td>
                    </tr>
                  ))}

                  {/* EBITDA (OPERATING PROFIT) */}
                  <tr className="bg-slate-50 text-slate-900 font-bold border-y-2 border-slate-200">
                    <td className="py-3 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      = EBITDA (OPERATSION FOYDA — Soliqlardan oldin)
                    </td>
                    {activePnlSeries.ebitdaByMonth.map((val, mIdx) => (
                      <td
                        key={mIdx}
                        className={`py-3 px-3 text-right tabular-nums border-r border-slate-200 ${
                          val < 0 ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {fmt(val)}
                      </td>
                    ))}
                    <td className="py-3 px-3 text-right tabular-nums border-r border-slate-200">
                      {fmt(activePnlSeries.totalEbitda)}
                    </td>
                    <td className="py-3 px-2.5 text-right tabular-nums text-slate-700">
                      {activePnlSeries.ebitdaMarginPercent}%
                    </td>
                  </tr>

                  {/* 4. SOLIQLAR (TAXES) */}
                  <tr className="bg-slate-50/70 text-slate-900 font-semibold">
                    <td className="py-2.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      4. Налоги и обязательные платежи (Soliqlar va Bank)
                    </td>
                    {activePnlSeries.totalTaxByMonth.map((val, mIdx) => (
                      <td
                        key={mIdx}
                        onClick={() => val > 0 && openDrilldown({
                          title: `Soliqlar — ${MONTHS_UZ[mIdx]} ${year}`,
                          monthIndex: mIdx,
                          rowKey: 'taxes',
                          type: 'expense'
                        })}
                        className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 text-slate-800 ${
                          val > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {val > 0 ? `-${fmt(val)}` : '0'}
                      </td>
                    ))}
                    <td
                      onClick={() => activePnlSeries.totalTax > 0 && openDrilldown({
                        title: `Soliqlar — ${year}-yil`,
                        monthIndex: 'all',
                        rowKey: 'taxes',
                        type: 'expense'
                      })}
                      className={`py-2.5 px-3 text-right tabular-nums border-r border-slate-200 text-slate-900 ${
                        activePnlSeries.totalTax > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                      }`}
                    >
                      -{fmt(activePnlSeries.totalTax)}
                    </td>
                    <td className="py-2.5 px-2.5 text-right tabular-nums text-slate-600">
                      {activePnlSeries.totalRevenue > 0
                        ? `${((activePnlSeries.totalTax / activePnlSeries.totalRevenue) * 100).toFixed(1)}%`
                        : '0%'}
                    </td>
                  </tr>
                  {pnl.groups.taxRows.filter(r => !hideZeroRows || r.total > 0).map((row) => (
                    <tr key={row.key} className="bg-white hover:bg-slate-50">
                      <td className="py-2 pl-7 pr-4 text-slate-700 sticky left-0 bg-white z-10 border-r border-slate-200">
                        • {row.name}
                      </td>
                      {row.months.map((val, mIdx) => (
                        <td
                          key={mIdx}
                          onClick={() => val > 0 && openDrilldown({
                            title: `${row.name} — ${MONTHS_UZ[mIdx]} ${year}`,
                            monthIndex: mIdx,
                            rowKey: row.key,
                            type: 'expense'
                          })}
                          className={`py-2 px-3 text-right tabular-nums border-r border-slate-100 ${
                            val > 0 ? 'text-slate-700 cursor-pointer hover:bg-slate-100' : 'text-slate-400'
                          }`}
                        >
                          {val > 0 ? fmt(val) : '0'}
                        </td>
                      ))}
                      <td
                        onClick={() => row.total > 0 && openDrilldown({
                          title: `${row.name} — ${year}-yil`,
                          monthIndex: 'all',
                          rowKey: row.key,
                          type: 'expense'
                        })}
                        className={`py-2 px-3 text-right font-semibold tabular-nums border-r border-slate-200 ${
                          row.total > 0 ? 'cursor-pointer hover:bg-slate-100' : ''
                        }`}
                      >
                        {fmt(row.total)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-500 tabular-nums">
                        {activePnlSeries.totalRevenue > 0
                          ? `${((row.total / activePnlSeries.totalRevenue) * 100).toFixed(1)}%`
                          : '0%'}
                      </td>
                    </tr>
                  ))}

                  {/* ЧИСТАЯ ПРИБЫЛЬ (NET PROFIT) */}
                  <tr className="bg-slate-50 text-slate-900 font-bold text-xs border-t-2 border-slate-300">
                    <td className="py-3.5 px-4 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      = ЧИСТАЯ ПРИБЫЛЬ (SOF FOYDA / NET PROFIT)
                    </td>
                    {activePnlSeries.netProfitByMonth.map((val, mIdx) => (
                      <td
                        key={mIdx}
                        className={`py-3.5 px-3 text-right tabular-nums border-r border-slate-200 ${
                          val < 0 ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {fmt(val)}
                      </td>
                    ))}
                    <td className={`py-3.5 px-3 text-right tabular-nums border-r border-slate-200 ${
                      activePnlSeries.totalNetProfit < 0 ? 'text-rose-600' : 'text-slate-900'
                    }`}>
                      {fmt(activePnlSeries.totalNetProfit)}
                    </td>
                    <td className="py-3.5 px-2.5 text-right tabular-nums text-slate-700">
                      {activePnlSeries.netMarginPercent}%
                    </td>
                  </tr>

                  {/* Investorlar ulushi */}
                  {pnl.investorShares
                    ?.filter((inv) => {
                      if (selectedBranch === 'company') return false;
                      if (selectedBranch !== 'all') {
                        return inv.branchIds?.includes(Number(selectedBranch)) || inv.total > 0;
                      }
                      return inv.total > 0;
                    })
                    .map((inv) => (
                    <tr key={inv.id} className="bg-white text-slate-800 font-medium">
                      <td className="py-2 px-4 sticky left-0 bg-white z-10 border-r border-slate-200">
                        Investor ulushi: {inv.name} ({inv.sharePercentage}%, UK 15% dan keyin)
                      </td>
                      {inv.months.map((val, mIdx) => (
                        <td key={mIdx} className="py-2 px-3 text-right tabular-nums border-r border-slate-100">
                          {val > 0 ? fmt(val) : '0'}
                        </td>
                      ))}
                      <td className="py-2 px-3 text-right font-bold tabular-nums border-r border-slate-200">
                        {fmt(inv.total)}
                      </td>
                      <td className="py-2 px-2.5 text-right text-slate-600">
                        {inv.sharePercentage}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          3-TAB: BALANS (AKTIV VA PASSIV — MOLIYAVIY HOLAT HISOBOTI)
         ===================================================================== */}
      {activeTab === 'balance' && bs && (
        <div className="space-y-6">
          {/* Balans Tengligi Banneri va Moliyaviy Koeffitsientlar */}
          <div className="bg-white rounded-xl border border-slate-200 p-5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <div className="inline-flex items-center gap-1.5 text-slate-600 text-xs font-semibold mb-1">
                  <CheckCircle2 size={14} className="text-slate-500" />
                  <span>Balans tengligi saqlangan (Jami Aktivlar = Jami Passivlar)</span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900">
                  Boshqaruv Balansi: Aktivlar = Majburiyatlar + Xususiy Kapital
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Chap tomonda biznesning barcha mulki va pullari (AKTIV), o'ng tomonda esa ularning manbalari (PASSIV) ko'rsatilgan.
                </p>
              </div>

              {isOwner && (
                <button
                  onClick={() => setShowBalanceModal(true)}
                  className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-semibold text-xs flex items-center gap-2 transition-all self-start lg:self-auto flex-shrink-0 cursor-pointer"
                >
                  <Plus size={15} />
                  <span>Aktiv / Passiv / Qoldiq kiritish</span>
                </button>
              )}
            </div>

            {/* 4 ta Asosiy Balans Ko'rsatkichi */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 mt-4 pt-4 border-t border-slate-100">
              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/70">
                <p className="text-[11px] font-medium text-slate-500 uppercase">Jami Aktivlar (Mulk)</p>
                <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">{fmt(bs.assets.totalAssets)} so'm</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Pul + Debitor + Ombor + Jihozlar</p>
              </div>

              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/70">
                <p className="text-[11px] font-medium text-slate-500 uppercase">Jami Majburiyatlar (Qarz)</p>
                <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">{fmt(bs.passives.totalLiabilities)} so'm</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Qarz yuki: {bs.ratios.debtToAssetsPercent}% aktivga nisbatan</p>
              </div>

              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/70">
                <p className="text-[11px] font-medium text-slate-500 uppercase">Xususiy Kapital (Sof Aktiv)</p>
                <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">{fmt(bs.passives.equity.totalEquity)} so'm</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Moliyaviy mustaqillik: {bs.ratios.equityPercent}%</p>
              </div>

              <div className="bg-slate-50 rounded-xl p-3.5 border border-slate-200/70">
                <p className="text-[11px] font-medium text-slate-500 uppercase">To'lovga qobiliyatlilik (Cash Ratio)</p>
                <p className="text-lg font-bold text-slate-900 mt-1 tabular-nums">
                  {bs.ratios.cashRatio !== null ? `${bs.ratios.cashRatio}x` : "Qarz yo'q (100%)"}
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {bs.ratios.cashRatio === null || bs.ratios.cashRatio >= 1
                    ? 'Naqd pul barcha joriy qarzlarni yopadi'
                    : "Joriy qarzlar naqd puldan ko'p"}
                </p>
              </div>
            </div>
          </div>

          {/* YONMA-YON 2 USTUN: CHAPDA AKTIVLAR, O'NGDA PASSIVLAR */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            {/* ==================== CHAP USTUN: AKTIVLAR ==================== */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Chap taraf • Assets</span>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 uppercase">
                    АКТИВЛАР (Biznesda nima bor?)
                  </h3>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Jami Aktivlar:</span>
                  <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">{fmt(bs.assets.totalAssets)} so'm</span>
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {/* I. PUL MABLAG'LARI */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                        I
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900">Pul mablag'lari (Денежные средства)</h4>
                        <p className="text-[11px] text-slate-500">Kassa, Bank va Karta qoldiqlari</p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 tabular-nums">
                      {fmt(bs.assets.cashAndEquivalents.total)} so'm
                    </span>
                  </div>

                  <div className="pl-9 space-y-2 text-xs">
                    {/* Naqd Kassa */}
                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <div
                        onClick={() => toggleBalanceSection('branchCash')}
                        className="flex items-center justify-between cursor-pointer font-medium text-slate-800"
                      >
                        <span className="flex items-center gap-1.5">
                          {expandedBalanceSections.branchCash ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          Naqd kassa qoldig'i (Filiallar kassasi)
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">{fmt(bs.assets.cashAndEquivalents.cash)} so'm</span>
                      </div>
                      {expandedBalanceSections.branchCash && bs.assets.cashAndEquivalents.branchCashBreakdown?.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 space-y-1 pl-4">
                          {bs.assets.cashAndEquivalents.branchCashBreakdown.map(b => (
                            <div key={b.branchId} className="flex justify-between text-[11px] text-slate-600">
                              <span>• {b.branchName} kassasi:</span>
                              <span className="font-semibold text-slate-800 tabular-nums">{fmt(b.amount)} so'm</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Bank Hisob Raqami */}
                    <div className="flex items-center justify-between bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <span className="font-medium text-slate-800">Bank hisob raqami (Terminal + QR + Perechisleniya + Inkassatsiya)</span>
                      <span className="font-bold text-slate-900 tabular-nums">{fmt(bs.assets.cashAndEquivalents.bank)} so'm</span>
                    </div>

                    {/* Karta / Transfer */}
                    <div className="flex items-center justify-between bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <span className="font-medium text-slate-800">Karta / O'tkazma balansi (Transfer)</span>
                      <span className="font-bold text-slate-900 tabular-nums">{fmt(bs.assets.cashAndEquivalents.transfer)} so'm</span>
                    </div>
                  </div>
                </div>

                {/* II. DEBITORLIK QARZDORLIGI */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                        II
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900">Debitorlik qarzdorligi (Дебиторка)</h4>
                        <p className="text-[11px] text-slate-500">Bizga to'lab berishlari kerak bo'lgan haqlarimiz</p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 tabular-nums">
                      {fmt(bs.assets.receivables.total)} so'm
                    </span>
                  </div>

                  <div className="pl-9 space-y-2 text-xs">
                    {/* Mehmonlarning qarzi */}
                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <div
                        onClick={() => toggleBalanceSection('guestDebts')}
                        className="flex items-center justify-between cursor-pointer font-medium text-slate-800"
                      >
                        <span className="flex items-center gap-1.5">
                          {expandedBalanceSections.guestDebts ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          Faol mehmonlarning to'lanmagan qarzi ({bs.assets.receivables.guestDebtsList.length} ta)
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">{fmt(bs.assets.receivables.guestDebtsTotal)} so'm</span>
                      </div>
                      {expandedBalanceSections.guestDebts && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 space-y-1.5 pl-3">
                          {bs.assets.receivables.guestDebtsList.length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">Hozirda qarzdor mehmonlar yo'q</p>
                          ) : (
                            bs.assets.receivables.guestDebtsList.map(g => (
                              <div key={g.bookingId} className="flex justify-between items-center text-[11px] text-slate-700 bg-white p-1.5 rounded border border-slate-200/60">
                                <span>
                                  <strong>{g.guestName}</strong> ({g.branchName}, #{g.roomNumber}-xona)
                                </span>
                                <span className="font-bold text-slate-900 tabular-nums">{fmt(g.debtAmount)} so'm</span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Xodimlarga ortiqcha berilgan avanslar */}
                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <div
                        onClick={() => toggleBalanceSection('staffOverAdvances')}
                        className="flex items-center justify-between cursor-pointer font-medium text-slate-800"
                      >
                        <span className="flex items-center gap-1.5">
                          {expandedBalanceSections.staffOverAdvances ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          Xodimlarga ishlaganidan ko'p berilgan avans ({bs.assets.receivables.staffOverAdvancesList.length} ta)
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">{fmt(bs.assets.receivables.staffOverAdvancesTotal)} so'm</span>
                      </div>
                      {expandedBalanceSections.staffOverAdvances && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 space-y-1 pl-3">
                          {bs.assets.receivables.staffOverAdvancesList.length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">Ortiqcha avans olgan xodimlar yo'q</p>
                          ) : (
                            bs.assets.receivables.staffOverAdvancesList.map(st => (
                              <div key={st.userId} className="flex justify-between text-[11px] text-slate-700">
                                <span>• {st.name} ({st.branchName}):</span>
                                <span className="font-bold text-slate-900 tabular-nums">{fmt(st.overAdvance)} so'm</span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Qo'shimcha debitorlik bandlari */}
                    {bs.assets.receivables.customReceivables?.map(item => (
                      <div key={item.id} className="flex items-center justify-between bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                        <span className="font-medium text-slate-800">{item.title}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 tabular-nums">{fmt(item.amount)} so'm</span>
                          {isOwner && (
                            <button onClick={() => handleDeleteBalanceItem(item.id)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* III. OMBOR ZAXIRALARI */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                        III
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900">Ombor zaxiralari (Запасы / ТМЦ)</h4>
                        <p className="text-[11px] text-slate-500">Bosh ombor va filiallardagi mahsulotlar qiymati</p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 tabular-nums">
                      {fmt(bs.assets.inventory.total)} so'm
                    </span>
                  </div>

                  <div className="pl-9 space-y-2 text-xs">
                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <div
                        onClick={() => toggleBalanceSection('inventoryMain')}
                        className="flex items-center justify-between cursor-pointer font-medium text-slate-800"
                      >
                        <span className="flex items-center gap-1.5">
                          {expandedBalanceSections.inventoryMain ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          Bosh ombor va Filiallar ombori ({bs.assets.inventory.items.length} partiya)
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          Bosh: {fmt(bs.assets.inventory.mainWarehouseValue)} | Filial: {fmt(bs.assets.inventory.branchWarehouseValue)}
                        </span>
                      </div>
                      {expandedBalanceSections.inventoryMain && bs.assets.inventory.items.length > 0 && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 max-h-48 overflow-y-auto space-y-1 pl-3">
                          {bs.assets.inventory.items.map(it => (
                            <div key={it.batchId} className="flex justify-between text-[11px] text-slate-600">
                              <span>• {it.productName} ({it.location}: {it.quantity} {it.unit})</span>
                              <span className="font-semibold text-slate-800 tabular-nums">{fmt(it.totalValue)} so'm</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* IV. ASOSIY VOSITALAR VA JIHOZLAR */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                        IV
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900">Asosiy vositalar (Внеоборотные активы)</h4>
                        <p className="text-[11px] text-slate-500">Mebel, maishiy texnika, jihozlar va bino qiymati</p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 tabular-nums">
                      {fmt(bs.assets.fixedAssets.total)} so'm
                    </span>
                  </div>

                  <div className="pl-9 space-y-2 text-xs">
                    {bs.assets.fixedAssets.items.length === 0 ? (
                      <div className="bg-slate-50 rounded-lg p-2.5 border border-dashed border-slate-300 text-slate-500 flex items-center justify-between">
                        <span className="text-[11px]">Mebel, texnika yoki bino qiymatini qo'shishingiz mumkin</span>
                        {isOwner && (
                          <button
                            onClick={() => {
                              setBalanceForm(f => ({ ...f, side: 'asset', category: 'fixed_asset' }));
                              setShowBalanceModal(true);
                            }}
                            className="text-slate-800 font-bold text-[11px] hover:underline cursor-pointer"
                          >
                            + Qo'shish
                          </button>
                        )}
                      </div>
                    ) : (
                      bs.assets.fixedAssets.items.map(item => (
                        <div key={item.id} className="flex items-center justify-between bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                          <span className="font-medium text-slate-800">{item.title}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 tabular-nums">{fmt(item.amount)} so'm</span>
                            {isOwner && (
                              <button onClick={() => handleDeleteBalanceItem(item.id)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* JAMI AKTIVLAR FOOTER */}
                <div className="bg-slate-50 border-t border-slate-200 text-slate-900 px-5 py-3.5 flex items-center justify-between font-bold text-sm">
                  <span>ЖАМИ АКТИВЛАР (БАЛАНС):</span>
                  <span className="tabular-nums text-base">{fmt(bs.assets.totalAssets)} so'm</span>
                </div>
              </div>
            </div>

            {/* ==================== O'NG USTUN: PASSIVLAR ==================== */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="bg-slate-50 border-b border-slate-200 px-5 py-3.5 flex items-center justify-between">
                <div>
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">O'ng taraf • Liabilities & Equity</span>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 uppercase">
                    ПАССИВЛАР (Qarzlar va Kapital)
                  </h3>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-slate-500 block">Jami Passivlar:</span>
                  <span className="text-sm sm:text-base font-bold text-slate-900 tabular-nums">{fmt(bs.passives.totalPassives)} so'm</span>
                </div>
              </div>

              <div className="divide-y divide-slate-200">
                {/* I. QISQA MUDDATLI MAJBURIYATLAR */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                        I
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900">Kreditorlik qarzdorligi (Обязательства)</h4>
                        <p className="text-[11px] text-slate-500">Biz to'lab berishimiz kerak bo'lgan joriy qarzlar</p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 tabular-nums">
                      {fmt(bs.passives.shortTermLiabilities.total)} so'm
                    </span>
                  </div>

                  <div className="pl-9 space-y-2 text-xs">
                    {/* Xodimlar oldidagi oylik maosh qarzi */}
                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <div
                        onClick={() => toggleBalanceSection('staffPayables')}
                        className="flex items-center justify-between cursor-pointer font-medium text-slate-800"
                      >
                        <span className="flex items-center gap-1.5">
                          {expandedBalanceSections.staffPayables ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          Xodimlar oldidagi maosh qarzi ({bs.passives.shortTermLiabilities.staffPayablesList.length} xodim)
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {fmt(bs.passives.shortTermLiabilities.payrollPayableTotal)} so'm
                        </span>
                      </div>
                      {expandedBalanceSections.staffPayables && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 max-h-48 overflow-y-auto space-y-1 pl-3">
                          {bs.passives.shortTermLiabilities.staffPayablesList.length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">Xodimlar oldida to'lanmagan maosh qarzi yo'q</p>
                          ) : (
                            bs.passives.shortTermLiabilities.staffPayablesList.map(st => (
                              <div key={st.userId} className="flex justify-between text-[11px] text-slate-700">
                                <span>• {st.name} ({st.branchName}):</span>
                                <span className="font-bold text-slate-900 tabular-nums">{fmt(st.payable)} so'm</span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Mehmonlardan olingan avanslar */}
                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                      <div
                        onClick={() => toggleBalanceSection('clientAdvances')}
                        className="flex items-center justify-between cursor-pointer font-medium text-slate-800"
                      >
                        <span className="flex items-center gap-1.5">
                          {expandedBalanceSections.clientAdvances ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          Mehmonlardan olingan avans / oldindan to'lovlar ({bs.passives.shortTermLiabilities.clientAdvancesList.length} ta)
                        </span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {fmt(bs.passives.shortTermLiabilities.clientAdvancesTotal)} so'm
                        </span>
                      </div>
                      {expandedBalanceSections.clientAdvances && (
                        <div className="mt-2 pt-2 border-t border-slate-200/80 space-y-1 pl-3">
                          {bs.passives.shortTermLiabilities.clientAdvancesList.length === 0 ? (
                            <p className="text-[11px] text-slate-400 italic">Oldindan olingan bron avanslari yo'q</p>
                          ) : (
                            bs.passives.shortTermLiabilities.clientAdvancesList.map(c => (
                              <div key={c.bookingId} className="flex justify-between text-[11px] text-slate-700">
                                <span>• {c.guestName} ({c.branchName}, #{c.roomNumber}):</span>
                                <span className="font-semibold text-slate-900 tabular-nums">{fmt(c.amount)} so'm</span>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>

                    {/* Investor ulushi */}
                    {bs.passives.shortTermLiabilities.investorPayableTotal > 0 && (
                      <div className="flex items-center justify-between bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                        <span className="font-medium text-slate-800">Investorlarga hisoblangan dividend ulushi</span>
                        <span className="font-bold text-slate-900 tabular-nums">
                          {fmt(bs.passives.shortTermLiabilities.investorPayableTotal)} so'm
                        </span>
                      </div>
                    )}

                    {/* Qo'lda kiritilgan kreditorlik majburiyatlari */}
                    {bs.passives.shortTermLiabilities.customPayables?.map(item => (
                      <div key={item.id} className="flex items-center justify-between bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                        <span className="font-medium text-slate-800">{item.title}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-slate-900 tabular-nums">{fmt(item.amount)} so'm</span>
                          {isOwner && (
                            <button onClick={() => handleDeleteBalanceItem(item.id)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* II. UZOQ MUDDATLI KREDIT VA QARZLAR */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                        II
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900">Kredit va Qarz mablag'lari (Кредиты и Займы)</h4>
                        <p className="text-[11px] text-slate-500">Bank kreditlari yoki tashqi investitsion qarzlar</p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 tabular-nums">
                      {fmt(bs.passives.longTermLiabilities.total)} so'm
                    </span>
                  </div>

                  <div className="pl-9 space-y-2 text-xs">
                    {bs.passives.longTermLiabilities.items.length === 0 ? (
                      <div className="bg-slate-50 rounded-lg p-2.5 border border-dashed border-slate-300 text-slate-500 flex items-center justify-between">
                        <span className="text-[11px]">Kredit yoki tashqi qarzlar kiritilmagan</span>
                        {isOwner && (
                          <button
                            onClick={() => {
                              setBalanceForm(f => ({ ...f, side: 'passive', category: 'loan' }));
                              setShowBalanceModal(true);
                            }}
                            className="text-slate-800 font-bold text-[11px] hover:underline cursor-pointer"
                          >
                            + Qarz qo'shish
                          </button>
                        )}
                      </div>
                    ) : (
                      bs.passives.longTermLiabilities.items.map(item => (
                        <div key={item.id} className="flex items-center justify-between bg-slate-50 rounded-lg p-2.5 border border-slate-200/70">
                          <span className="font-medium text-slate-800">{item.title}</span>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-900 tabular-nums">{fmt(item.amount)} so'm</span>
                            {isOwner && (
                              <button onClick={() => handleDeleteBalanceItem(item.id)} className="text-slate-400 hover:text-rose-600 cursor-pointer">
                                <Trash2 size={13} />
                              </button>
                            )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* III. XUSUSIY KAPITAL */}
                <div className="p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-7 h-7 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center font-bold text-xs">
                        III
                      </div>
                      <div>
                        <h4 className="font-bold text-sm text-slate-900">Xususiy Kapital (Собственный капитал)</h4>
                        <p className="text-[11px] text-slate-500">Biznes egasining sof kapitali (Jami Aktivlar − Jami Qarzlar)</p>
                      </div>
                    </div>
                    <span className="font-bold text-sm text-slate-900 tabular-nums">
                      {fmt(bs.passives.equity.totalEquity)} so'm
                    </span>
                  </div>

                  <div className="pl-9 space-y-2 text-xs">
                    <div className="bg-slate-50 rounded-lg p-2.5 border border-slate-200/70 space-y-1.5">
                      <p className="font-semibold text-slate-800">Kapital qanday yig'ildi</p>
                      {[
                        ["Egasining kiritgan kapitali", bs.passives.equity.declaredOwnerCapital],
                        ["Oldingi yillar qoldig'i", bs.passives.equity.priorYearsCash],
                        ["Yil boshidan sof foyda (kassa usuli)", bs.passives.equity.ytdNetProfit],
                        ["To'langan dividend", -bs.passives.equity.dividendsPaid],
                        ["Ombor zaxirasi", bs.passives.equity.bridge?.inventory],
                        ["Mehmonlar qarzi", bs.passives.equity.bridge?.guestDebts],
                        ["Xodimlardagi ortiqcha avans", bs.passives.equity.bridge?.staffOverAdvances],
                        ["Mehmonlardan olingan avans", -(bs.passives.equity.bridge?.clientAdvances || 0)],
                        ["Xodimlarga oylik qarzi", -(bs.passives.equity.bridge?.payrollPayable || 0)],
                        ["Investorlarga qarz", -(bs.passives.equity.bridge?.investorPayable || 0)]
                      ].filter(([, value]) => value).map(([label, value]) => (
                        <div key={label} className="flex items-center justify-between">
                          <span className="text-slate-600">{label}</span>
                          <span className={`font-medium tabular-nums ${value < 0 ? 'text-rose-600' : 'text-slate-900'}`}>{fmt(value)} so'm</span>
                        </div>
                      ))}
                      <div className="flex items-center justify-between border-t border-slate-200 pt-1.5">
                        <span className="font-medium text-slate-800">Jami hisoblangan kapital</span>
                        <span className="font-bold text-slate-900 tabular-nums">{fmt(bs.passives.equity.independentEquity)} so'm</span>
                      </div>
                    </div>
                    <div className={`flex items-center justify-between rounded-lg p-2.5 border ${
                      bs.passives.equity.isBalanced
                        ? 'bg-slate-50 border-slate-200/70'
                        : 'bg-rose-50 border-rose-200'
                    }`}>
                      <span className={`font-semibold ${bs.passives.equity.isBalanced ? 'text-slate-800' : 'text-rose-700'}`}>
                        {bs.passives.equity.isBalanced ? 'Balans tekshiruvi: mos keladi' : "Balans tekshiruvi: tafovut bor (tushuntirilmagan qoldiq)"}
                      </span>
                      <span className={`font-bold tabular-nums ${bs.passives.equity.isBalanced ? 'text-slate-900' : 'text-rose-700'}`}>
                        {fmt(bs.passives.equity.balanceDifference)} so'm
                      </span>
                    </div>
                    {!bs.passives.equity.isBalanced && (
                      <p className="text-[11px] text-slate-500">
                        Qo'lda kiritilgan bandlar (boshlang'ich qoldiq, asosiy vosita, kredit, qo'shimcha qarz) kapital bilan yopilmagan
                        yoki kassa va P&L raqamlari mos emas. Avval qo'lda kiritilgan bandlarni va "Egasining kiritgan kapitali"ni tekshiring.
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500">
                      Bu tekshiruv faqat hisob-kitob ichki mosligini ko'rsatadi. Kassadagi haqiqiy pulni tasdiqlamaydi: egasi olib ketgan
                      pul tizimga yozilmasa, kassa qoldig'i ko'p ko'rinadi. Uni kassa sanog'i bilan solishtiring.
                    </p>
                    {bs.asOfNote && (
                      <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2">{bs.asOfNote}</p>
                    )}
                  </div>
                </div>

                {/* JAMI PASSIVLAR FOOTER */}
                <div className="bg-slate-50 border-t border-slate-200 text-slate-900 px-5 py-3.5 flex items-center justify-between font-bold text-sm">
                  <span>ЖАМИ ПАССИВЛАР (БАЛАНС):</span>
                  <span className="tabular-nums text-base">{fmt(bs.passives.totalPassives)} so'm</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 1: DRILL-DOWN (KATAKCHA ICHIDAGI OPERATSIYALAR RO'YXATI)
         ===================================================================== */}
      {drilldownModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setDrilldownModal(null)}>
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[82vh] flex flex-col overflow-hidden shadow-xl border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm sm:text-base text-slate-900">{drilldownModal.title}</h3>
                <p className="text-xs text-slate-500">Jami topilgan yozuvlar: {drilldownItems.length} ta</p>
              </div>
              <button onClick={() => setDrilldownModal(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {drilldownLoading ? (
                <div className="py-12 text-center text-slate-500">
                  <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2 text-slate-600" />
                  <p className="text-xs font-medium">Operatsiyalar yuklanmoqda...</p>
                </div>
              ) : drilldownItems.length === 0 ? (
                <div className="py-12 text-center text-slate-500 text-sm">
                  Ushbu davr uchun yozuvlar topilmadi.
                </div>
              ) : (
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 text-slate-700 font-semibold border-b border-slate-200">
                      <th className="py-2.5 px-3 text-left">Sana</th>
                      <th className="py-2.5 px-3 text-left">Filial</th>
                      <th className="py-2.5 px-3 text-left">Tavsif / Izoh</th>
                      <th className="py-2.5 px-3 text-left">Manba</th>
                      <th className="py-2.5 px-3 text-right">Summa (so'm)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drilldownItems.map(item => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-2 px-3 text-slate-600 whitespace-nowrap">
                          {new Date(item.date).toLocaleDateString('ru-RU')}
                        </td>
                        <td className="py-2 px-3 font-medium text-slate-800">{item.branchName}</td>
                        <td className="py-2 px-3 text-slate-700">{item.title}</td>
                        <td className="py-2 px-3 uppercase text-[10px] font-semibold text-slate-500">{item.method}</td>
                        <td className="py-2 px-3 text-right font-bold text-slate-900 tabular-nums">{fmt(item.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="px-5 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs font-bold text-slate-900">
              <span>JAMI SUMMA:</span>
              <span className="text-sm tabular-nums">
                {fmt(drilldownItems.reduce((s, i) => s + (i.amount || 0), 0))} so'm
              </span>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          MODAL 2: BALANSGA QO'SHIMCHA AKTIV / PASSIV KIRITISH
         ===================================================================== */}
      {showBalanceModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4" onClick={() => setShowBalanceModal(false)}>
          <div className="bg-white rounded-2xl max-w-md w-full overflow-hidden shadow-xl border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="px-5 py-4 bg-white border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-bold text-sm text-slate-900">Balans bandini qo'shish (Aktiv / Passiv)</h3>
              <button onClick={() => setShowBalanceModal(false)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveBalanceItem} className="p-5 space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Band turi</label>
                <select
                  value={balanceForm.category}
                  onChange={(e) => {
                    const cat = e.target.value;
                    const isPassive = ['payable', 'loan', 'owner_capital'].includes(cat);
                    setBalanceForm(f => ({ ...f, category: cat, side: isPassive ? 'passive' : 'asset' }));
                  }}
                  className="input-field w-full text-xs font-medium"
                >
                  <option value="fixed_asset">Aktiv: Asosiy vosita (Mebel, Texnika, Bino)</option>
                  <option value="receivable">Aktiv: Qo'shimcha Debitorlik haqimiz (Bizga qarz)</option>
                  <option value="payable">Passiv: Joriy majburiyat (Ijara, Soliq, Ta'minotchidan qarz)</option>
                  <option value="loan">Passiv: Uzoq muddatli Kredit / Qarz</option>
                  <option value="owner_capital">Passiv: Egasining kiritgan kapitali (balans tekshiruvi uchun)</option>
                  <option value="opening_cash">Boshlang'ich Naqd Kassa qoldig'i</option>
                  <option value="opening_bank">Boshlang'ich Bank hisob raqam qoldig'i</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Filial (ixtiyoriy)</label>
                <select
                  value={balanceForm.branchId}
                  onChange={(e) => setBalanceForm(f => ({ ...f, branchId: e.target.value }))}
                  className="input-field w-full text-xs"
                >
                  <option value="all">Umumiy kompaniya bo'yicha</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Nomi / Izoh</label>
                <input
                  type="text"
                  placeholder="Masalan: Samarqand filiali mebel va konditsionerlari"
                  value={balanceForm.title}
                  onChange={(e) => setBalanceForm(f => ({ ...f, title: e.target.value }))}
                  className="input-field w-full text-xs"
                  required
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1.5">Summa (so'm)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  placeholder="Masalan: 150 000 000"
                  value={formatNumberInput(balanceForm.amount)}
                  onChange={(e) => setBalanceForm(f => ({ ...f, amount: e.target.value }))}
                  className="input-field w-full text-sm font-bold"
                  required
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowBalanceModal(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={savingBalanceItem}
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer"
                >
                  {savingBalanceItem ? 'Saqlanmoqda...' : 'Saqlash'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
