import React, { useState, useEffect } from 'react';
import {
  TrendingUp,
  DollarSign,
  Building2,
  Calendar,
  Lock,
  ShieldCheck,
  Wallet,
  Smartphone,
  CreditCard,
  LogOut,
  Eye,
  EyeOff,
  BedDouble,
  PieChart as PieIcon,
  Table2,
  Award,
  LayoutDashboard,
  Info,
  Check,
  Download,
  X,
  Loader2,
  MessageSquare,
  SlidersHorizontal,
  Users
} from 'lucide-react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  Legend,
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis
} from 'recharts';
import * as XLSX from 'xlsx';
import api from '../../lib/api';
import toast from 'react-hot-toast';

const MONTHS_RU = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'
];

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'
];

function fmt(val) {
  const n = Math.round(Number(val || 0));
  return n.toLocaleString('ru-RU');
}

export default function InvestorDashboardPage({ view = 'dashboard' }) {
  const now = new Date();
  const activeTab = view; // 'dashboard' | 'cashflow' | 'profit'

  const [loading, setLoading] = useState(true);
  const [month, setMonth] = useState(
    `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  );
  const [year, setYear] = useState(now.getFullYear());
  const [investorId, setInvestorId] = useState('');
  const [branchId, setBranchId] = useState('all');
  const [data, setData] = useState(null);
  const [chartMode, setChartMode] = useState('methods'); // 'methods' | 'overview'

  // Statement (CashFlow + Profit) state
  const [statementData, setStatementData] = useState(null);
  const [statementLoading, setStatementLoading] = useState(false);
  const [hideZeroRows, setHideZeroRows] = useState(false);
  const [visibleMonths, setVisibleMonths] = useState(() => Array(12).fill(true));
  const [showTotalCol, setShowTotalCol] = useState(true);
  const [showColumnsMenu, setShowColumnsMenu] = useState(false);

  // Profit comments draft & saving state (for Owner/Director)
  const [commentDrafts, setCommentDrafts] = useState({});
  const [savingMonthIdx, setSavingMonthIdx] = useState(null);

  // Drilldown modal state
  const [drilldownModal, setDrilldownModal] = useState(null);
  const [drilldownItems, setDrilldownItems] = useState([]);
  const [drilldownLoading, setDrilldownLoading] = useState(false);

  const fetchDashboard = async () => {
    setLoading(true);
    try {
      const res = await api.get('/investor/dashboard', {
        params: { month, branchId, ...(investorId ? { investorId } : {}) }
      });
      if (res.data?.success) {
        setData(res.data.data);
      }
    } catch (error) {
      console.error('Error fetching investor dashboard:', error);
      toast.error("Dashboard ma'lumotlarini yuklashda xatolik");
    } finally {
      setLoading(false);
    }
  };

  const fetchStatement = async () => {
    setStatementLoading(true);
    try {
      const res = await api.get('/investor/statement', {
        params: { year, branchId, ...(investorId ? { investorId } : {}) }
      });
      if (res.data?.success) {
        const d = res.data.data;
        setStatementData(d);
        const drafts = {};
        for (const r of d.profit?.rows || []) {
          drafts[r.monthIndex] = r.comment || '';
        }
        setCommentDrafts(drafts);
      }
    } catch (error) {
      console.error('Error fetching investor statement:', error);
      toast.error("CashFlow va Profit hisobotini yuklashda xatolik");
    } finally {
      setStatementLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, [month, branchId, investorId]);

  useEffect(() => {
    if (activeTab === 'cashflow' || activeTab === 'profit') {
      fetchStatement();
    }
  }, [activeTab, year, branchId, investorId]);

  const openDrilldown = async ({ title, monthIndex, rowKey, type }) => {
    setDrilldownModal({ title, year, monthIndex, rowKey, type });
    setDrilldownLoading(true);
    setDrilldownItems([]);
    try {
      const res = await api.get('/investor/drilldown', {
        params: {
          year,
          monthIndex: monthIndex !== undefined ? monthIndex : 'all',
          branchId: statementData?.selectedBranchId || branchId,
          rowKey,
          type
        }
      });
      setDrilldownItems(res.data?.data || []);
    } catch (error) {
      toast.error("Operatsiyalar ro'yxatini yuklab bo'lmadi");
    } finally {
      setDrilldownLoading(false);
    }
  };

  const handleUpdateProfitStatus = async (monthIndex, payload) => {
    if (!statementData?.canEditStatus) return;
    setSavingMonthIdx(monthIndex);
    try {
      const targetBranch = statementData?.selectedBranchId || branchId;
      const res = await api.put('/investor/profit-status', {
        branchId: targetBranch,
        year,
        monthIndex,
        ...payload
      });
      if (res.data?.success) {
        const updated = res.data.data;
        setStatementData(prev => {
          if (!prev) return prev;
          const rows = prev.profit.rows.map(r =>
            r.monthIndex === monthIndex
              ? { ...r, isPaid: Boolean(updated.isPaid), comment: updated.comment || '' }
              : r
          );
          const paidCount = rows.filter(r => r.isPaid).length;
          return {
            ...prev,
            profit: {
              ...prev.profit,
              rows,
              totals: { ...prev.profit.totals, paidCount }
            }
          };
        });
        toast.success('Saqlandi');
      }
    } catch (error) {
      toast.error("Holatni saqlashda xatolik yuz berdi");
    } finally {
      setSavingMonthIdx(null);
    }
  };

  const handleExportExcel = () => {
    if (!statementData) return toast.error("Eksport uchun ma'lumot yo'q");
    const wb = XLSX.utils.book_new();
    const cf = statementData.cashFlow;
    const pr = statementData.profit;
    const sharePct = statementData.sharePercentage || 0;

    // 1. CashFlow sheet
    const cfRows = [];
    cfRows.push(['Кирим ва Чиким', ...MONTHS_RU.map(m => `${m} ${year}`), `ИТОГО (${year})`]);
    cfRows.push(['доходы, в том числе:', ...cf.totalIncomeByMonth, cf.grandTotalIncome]);
    for (const r of cf.incomeRows) {
      cfRows.push([r.name, ...r.months, r.total]);
    }
    cfRows.push([]);
    cfRows.push([`Управляющая компания (${statementData.managementFeePercent}%)`, ...cf.managementFeeByMonth, cf.grandTotalManagementFee]);
    for (const r of cf.expenseRows) {
      if (hideZeroRows && r.total === 0) continue;
      cfRows.push([r.name, ...r.months, r.total]);
    }
    cfRows.push(['расходы, в том числе:', ...cf.totalExpenseByMonth, cf.grandTotalExpense]);

    const ws1 = XLSX.utils.aoa_to_sheet(cfRows);
    ws1['!cols'] = [{ wch: 44 }, ...Array(13).fill({ wch: 15 })];
    XLSX.utils.book_append_sheet(wb, ws1, 'CashFlow');

    // 2. Profit sheet
    const prRows = [
      ['Ой', 'Даромад', 'Харажат', 'Фойда / Зарар', `Инвестор улуши (${sharePct}%)`, 'Олинди / олинмади', 'Коментарии']
    ];
    for (const r of pr.rows) {
      prRows.push([
        `${MONTHS_RU[r.monthIndex]} ${year}`,
        r.revenue,
        r.totalExpense,
        r.profit,
        r.investorShare,
        r.isPaid ? 'Олинди' : 'Олинмади',
        r.comment || ''
      ]);
    }
    prRows.push([
      `ЖАМИ (${year})`,
      pr.totals.revenue,
      pr.totals.totalExpense,
      pr.totals.profit,
      pr.totals.investorShare,
      `${pr.totals.paidCount} / 12`,
      ''
    ]);
    const ws2 = XLSX.utils.aoa_to_sheet(prRows);
    ws2['!cols'] = [{ wch: 18 }, { wch: 16 }, { wch: 16 }, { wch: 16 }, { wch: 20 }, { wch: 18 }, { wch: 30 }];
    XLSX.utils.book_append_sheet(wb, ws2, 'Profit');

    const activeBranches = statementData.branches || data?.branches || [];
    const selectedBranchObj = activeBranches.find(
      b => String(b.id) === String(statementData.selectedBranchId || branchId)
    );
    const branchLabel = selectedBranchObj ? selectedBranchObj.name.replace(/\s+/g, '_') : 'Investor';
    XLSX.writeFile(wb, `Investor_${branchLabel}_CashFlow_Profit_${year}.xlsx`);
    toast.success('Excel hisobot yuklab olindi!');
  };

  const metrics = data?.metrics || {};
  const investors = statementData?.investors?.length ? statementData.investors : (data?.investors || []);
  const activeInvestorId = investorId || (statementData?.selectedInvestorId || data?.selectedInvestorId || '');
  const branches = statementData?.branches?.length ? statementData.branches : (data?.branches || []);
  const activeBranchName = branches.length === 1
    ? branches[0].name
    : (branches.find(b => String(b.id) === String(branchId))?.name || 'Barcha biriktirilgan filiallar');

  // Mehmonxona oylik bandligi hisobi
  const totalBandDays = data?.occupancyStats?.reduce((sum, item) => sum + (item.band || 0), 0) || 0;
  const daysWithData = data?.occupancyStats?.filter(item => item.band !== null)?.length || 1;
  const totalAvailableDays = (metrics.totalRooms || 0) * daysWithData;
  const monthlyOccupancyRate = totalAvailableDays > 0 ? ((totalBandDays / totalAvailableDays) * 100).toFixed(1) : 0;
  const averagePrice = totalBandDays > 0 ? Math.round((metrics.totalRevenue || 0) / totalBandDays) : 0;
  const avgDailyRooms = daysWithData > 0 ? (totalBandDays / daysWithData).toFixed(1) : 0;

  // Asosiy 4 ta KPI kartochka (Tushum, Operatsion xarajat, Boshqaruv kompaniyasi 15%, Sof foyda)
  const kpis = [
    {
      label: 'Oylik tushum',
      value: (metrics.totalRevenue || 0).toLocaleString('ru-RU'),
      unit: "so'm",
      icon: DollarSign,
      gradient: 'linear-gradient(135deg, #7B5EA7 0%, #9B59B6 100%)',
      shadow: 'rgba(123, 94, 167, 0.4)',
    },
    {
      label: 'Xarajat oylik',
      value: (metrics.totalExpenses || 0).toLocaleString('ru-RU'),
      unit: "so'm",
      icon: LogOut,
      gradient: 'linear-gradient(135deg, #eb3349 0%, #f45c43 100%)',
      shadow: 'rgba(235, 51, 73, 0.4)',
    },
    {
      label: `Boshqaruv kompaniyasi (${metrics.managementFeePercent || 15}%)`,
      value: (metrics.managementFee || 0).toLocaleString('ru-RU'),
      unit: "so'm",
      icon: LogOut,
      gradient: 'linear-gradient(135deg, #d93848 0%, #ef5350 100%)',
      shadow: 'rgba(217, 56, 72, 0.4)',
    },
    {
      label: 'Sof foyda',
      value: (metrics.netProfit || 0).toLocaleString('ru-RU'),
      unit: "so'm",
      icon: TrendingUp,
      gradient: (metrics.netProfit || 0) >= 0
        ? 'linear-gradient(135deg, #059669 0%, #10B981 100%)'
        : 'linear-gradient(135deg, #DC2626 0%, #EF4444 100%)',
      shadow: (metrics.netProfit || 0) >= 0 ? 'rgba(16, 185, 129, 0.4)' : 'rgba(239, 68, 68, 0.4)',
    }
  ];

  // Pie chart ma'lumotlari (To'lov turlari bo'yicha)
  const paymentMethodsPie = [
    { name: 'Kassa (Naqd)', value: metrics.revenueByMethod?.cash || 0, color: '#2980b9' },
    { name: 'QrCode', value: metrics.revenueByMethod?.qrcode || 0, color: '#F7971E' },
    { name: 'Terminal', value: metrics.revenueByMethod?.card || 0, color: '#10b981' },
    { name: 'Kartadan kartaga', value: metrics.revenueByMethod?.transfer || 0, color: '#8b5cf6' },
    { name: 'Perechisleniya', value: metrics.revenueByMethod?.perechisleniya || 0, color: '#6366f1' },
    { name: 'Valyuta hisob raqam', value: metrics.revenueByMethod?.valyuta_hisob || 0, color: '#0891b2' },
  ].filter(item => item.value > 0);

  // Tushum vs Chiqim taqsimoti
  const flowPie = [
    { name: 'Sof foyda', value: Math.max(0, metrics.netProfit || 0), color: '#10b981' },
    { name: 'Xarajat', value: metrics.totalExpenses || 0, color: '#eb3349' },
    { name: `Boshqaruv kompaniyasi (${metrics.managementFeePercent || 15}%)`, value: metrics.managementFee || 0, color: '#f97316' },
  ].filter(item => item.value > 0);

  const activePieData = chartMode === 'methods' ? paymentMethodsPie : flowPie;

  const yearOptions = [];
  for (let y = 2024; y <= now.getFullYear() + 1; y++) {
    yearOptions.push(y);
  }

  const cf = statementData?.cashFlow;
  const pr = statementData?.profit;

  return (
    <div className="space-y-6 pb-10">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 p-6 rounded-2xl text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border border-indigo-500/20">
        <div>
          <div className="flex items-center gap-2 text-indigo-400 text-xs font-bold uppercase tracking-wider mb-1">
            <ShieldCheck size={16} /> Investor Kabineti • {activeBranchName}
          </div>
          <h1 className="text-2xl font-bold tracking-tight">
            {activeTab === 'cashflow'
              ? 'CashFlow (Кирим ва Чиқим)'
              : activeTab === 'profit'
                ? 'Profit (Фойда ва Улуш)'
                : 'Investor Financial Analytics'}
          </h1>
          <p className="text-slate-400 text-sm mt-1">
            {activeTab === 'cashflow'
              ? "Biriktirilgan filialning 12 oylik kirim va chiqim hisoboti"
              : activeTab === 'profit'
                ? "Biriktirilgan filialning oylik foyda, zarar va investor ulushi jadvali"
                : "Biriktirilgan filial tushumlari, to'lov turlari va xarajatlari nazorati"}
          </p>
        </div>

        {/* Filter Toolbar */}
        <div className="flex flex-wrap items-center gap-3">
          {investors.length > 0 && (
            <div className="bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 flex items-center gap-2 text-sm">
              <Users size={16} className="text-emerald-400" />
              <select
                value={String(activeInvestorId)}
                onChange={(e) => {
                  setInvestorId(e.target.value);
                  setBranchId('all');
                }}
                className="bg-transparent text-white focus:outline-none cursor-pointer [&>option]:text-slate-900 font-medium"
              >
                {investors.map(inv => (
                  <option key={inv.id} value={String(inv.id)}>
                    {inv.name} ({inv.sharePercentage}%)
                  </option>
                ))}
              </select>
            </div>
          )}

          {branches.length > 1 && (
            <div className="bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 flex items-center gap-2 text-sm">
              <Building2 size={16} className="text-indigo-400" />
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="bg-transparent text-white focus:outline-none cursor-pointer [&>option]:text-slate-900"
              >
                <option value="all">Barcha filiallar ({branches.length})</option>
                {branches.map(b => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
          )}

          {activeTab === 'dashboard' ? (
            <div className="bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 flex items-center gap-2 text-sm">
              <Calendar size={16} className="text-indigo-400" />
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="bg-transparent text-white focus:outline-none cursor-pointer [&::-webkit-calendar-picker-indicator]:invert"
              />
            </div>
          ) : (
            <>
              <div className="bg-white/10 backdrop-blur-md px-3 py-1.5 rounded-xl border border-white/10 flex items-center gap-2 text-sm">
                <Calendar size={16} className="text-indigo-400" />
                <select
                  value={year}
                  onChange={(e) => setYear(Number(e.target.value))}
                  className="bg-transparent text-white focus:outline-none cursor-pointer [&>option]:text-slate-900"
                >
                  {yearOptions.map(y => (
                    <option key={y} value={y}>{y}-yil</option>
                  ))}
                </select>
              </div>

              <button
                onClick={handleExportExcel}
                disabled={!statementData}
                className="bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/30 text-emerald-200 px-3.5 py-1.5 rounded-xl text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Download size={15} />
                <span>Excel</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* =====================================================================
          1-TAB: DASHBOARD
         ===================================================================== */}
      {activeTab === 'dashboard' && (
        loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600"></div>
          </div>
        ) : (
          <>
            {/* Main KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {kpis.map((card, idx) => {
                const Icon = card.icon;
                return (
                  <div
                    key={idx}
                    className="rounded-2xl overflow-hidden relative transition-all duration-300 hover:-translate-y-1 p-4 flex flex-col items-center justify-center text-center min-w-0"
                    style={{
                      background: card.gradient,
                      boxShadow: `0 8px 24px ${card.shadow}`,
                    }}
                  >
                    <div className="flex flex-col items-center justify-center text-center w-full min-w-0">
                      <p className="text-white/95 font-semibold text-xs sm:text-sm mb-1.5 leading-tight truncate max-w-full px-1">
                        {card.label}
                      </p>
                      <div className="flex items-center justify-center gap-1 my-1">
                        <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center backdrop-blur-sm shadow-inner">
                          <Icon size={16} className="text-white drop-shadow-sm" />
                        </div>
                      </div>
                      <div className="flex items-baseline justify-center gap-0.5 mt-1 w-full px-0.5 whitespace-nowrap">
                        <span className="text-white font-extrabold text-base sm:text-lg xl:text-[clamp(11px,0.86vw,15px)] tracking-tighter tabular-nums drop-shadow-sm">
                          {card.value}
                        </span>
                        <span className="text-white/85 text-[10px] xl:text-[9.5px] font-medium">
                          {card.unit}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Secondary Section: Pie Chart & Expense Transparency */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Pie Chart Card */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="font-bold text-slate-900 flex items-center gap-2 text-base">
                      <PieIcon className="text-indigo-600" size={19} /> Moliyaviy Taqsimot
                    </h3>
                    <div className="flex bg-slate-100 p-0.5 rounded-lg text-[11px] font-semibold">
                      <button
                        onClick={() => setChartMode('methods')}
                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${chartMode === 'methods' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                        To'lovlar
                      </button>
                      <button
                        onClick={() => setChartMode('overview')}
                        className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${chartMode === 'overview' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                      >
                        Kirim/Chiqim
                      </button>
                    </div>
                  </div>
                  <p className="text-slate-500 text-xs mb-3">
                    {chartMode === 'methods'
                      ? "Yuqoridagi to'lov turlari (Naqd, QrCode, Terminal, O'tkazma) ulushi"
                      : "Sof foyda va umumiy xarajatlar mutanosibligi"}
                  </p>

                  <div className="h-56 w-full flex items-center justify-center">
                    {activePieData.length === 0 ? (
                      <div className="text-center text-slate-400 py-10 text-xs italic">
                        Ushbu oyda tahlil uchun ma'lumot mavjud emas
                      </div>
                    ) : (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={activePieData}
                            cx="50%"
                            cy="50%"
                            innerRadius={52}
                            outerRadius={78}
                            paddingAngle={4}
                            dataKey="value"
                          >
                            {activePieData.map((entry, index) => (
                              <Cell key={`cell-${index}`} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip
                            contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 4px 12px rgba(0,0,0,0.08)', fontSize: '12px' }}
                            formatter={(v) => [`${Number(v).toLocaleString('ru-RU')} so'm`, 'Summa']}
                          />
                          <Legend
                            verticalAlign="bottom"
                            height={36}
                            iconType="circle"
                            wrapperStyle={{ fontSize: '11px', fontWeight: 500, color: '#475569' }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 pt-4 border-t border-slate-100 text-center mt-2">
                  <div className="bg-slate-50 p-2.5 rounded-xl">
                    <div className="text-[11px] text-slate-500 font-medium">Jami Tushum</div>
                    <div className="text-sm font-bold text-slate-900">
                      {(metrics.totalRevenue || 0).toLocaleString('ru-RU')} so'm
                    </div>
                  </div>
                  <div className="bg-emerald-50 p-2.5 rounded-xl">
                    <div className="text-[11px] text-emerald-600 font-medium">Sof Foyda</div>
                    <div className={`text-sm font-bold ${(metrics.netProfit || 0) >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                      {(metrics.netProfit || 0).toLocaleString('ru-RU')} so'm
                    </div>
                  </div>
                </div>
              </div>

              {/* Expenses List Transparency */}
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm lg:col-span-2">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2.5">
                    <h3 className="font-bold text-slate-900 flex items-center gap-2">
                      <Wallet className="text-slate-600" size={20} /> Xarajatlar
                    </h3>
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">
                      Jami: {(data?.expenses || []).length} ta
                    </span>
                  </div>
                  <span className="text-xs text-slate-400 flex items-center gap-1">
                    <Lock size={12} /> Faqat ko'rish rejimi
                  </span>
                </div>

                <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-xl border border-slate-100">
                  <table className="w-full text-left text-sm text-slate-700">
                    <thead className="bg-slate-50 text-xs uppercase text-slate-500 font-semibold border-b border-slate-200 sticky top-0 z-10">
                      <tr>
                        <th className="px-4 py-3">Sana</th>
                        <th className="px-4 py-3">Xarajat nomi</th>
                        <th className="px-4 py-3">Kategoriya</th>
                        <th className="px-4 py-3 text-right">Summa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data?.expenses || []).map((exp, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-4 py-3 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                            {exp.createdAt ? new Date(exp.createdAt).toLocaleDateString('ru-RU') : '—'}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">{exp.title || "Operatsion xarajat"}</td>
                          <td className="px-4 py-3 text-slate-500">
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                              {exp.category || "General"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-rose-600 whitespace-nowrap tabular-nums">
                            -{(exp.amount || 0).toLocaleString('ru-RU')} so'm
                          </td>
                        </tr>
                      ))}
                      {(!data?.expenses || data.expenses.length === 0) && (
                        <tr>
                          <td colSpan={4} className="px-4 py-8 text-center text-slate-400 italic">
                            Ushbu oyda xarajatlar mavjud emas
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Mehmonxonaning bandligi grafigi */}
            {data?.occupancyStats?.length > 0 && (
              <div className="bg-white p-6 rounded-2xl border border-slate-200/80 shadow-sm mt-6">
                <div className="text-center mb-6 relative">
                  <h3 className="text-[17px] font-bold text-slate-800 tracking-tight flex items-center justify-center gap-2">
                    <BedDouble className="text-indigo-600" size={20} /> Mehmonxonaning bandligi
                  </h3>
                  <p className="text-[13px] font-semibold mt-1 flex items-center justify-center gap-2 flex-wrap text-slate-600">
                    <span className="text-emerald-600">{monthlyOccupancyRate}% oylik bandlik</span>
                    <span className="text-slate-300 font-normal">•</span>
                    <span className="text-indigo-600">O'rtacha narx: {averagePrice.toLocaleString('ru-RU')} so'm</span>
                    <span className="text-slate-300 font-normal">•</span>
                    <span className="text-purple-600">Sotilgan xonalar: {totalBandDays.toLocaleString('ru-RU')} ta <span className="text-purple-500/80 font-normal">[kuniga o'rtacha {avgDailyRooms} ta]</span></span>
                  </p>
                </div>
                <div className="h-72 w-full mt-4">
                  <ResponsiveContainer width="99%" height={280}>
                    <AreaChart
                      data={data.occupancyStats.map(item => ({
                        ...item,
                        percentage: (item.band !== null && metrics.totalRooms)
                          ? parseFloat(((item.band / metrics.totalRooms) * 100).toFixed(1))
                          : null,
                        avgPrice: item.avgPrice || 0
                      }))}
                      margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
                    >
                      <defs>
                        <linearGradient id="colorInvestorPercentage" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.5} />
                          <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={true} horizontal={true} />
                      <XAxis
                        dataKey="date"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: '#64748b', fontSize: 11, fontWeight: 500 }}
                        dy={10}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: '#64748b', fontSize: 11, fontWeight: 500 }}
                        label={{
                          value: "Xonalar bo'yicha % bandlik",
                          angle: -90,
                          position: 'insideLeft',
                          offset: -5,
                          style: { textAnchor: 'middle', fill: '#475569', fontSize: 12, fontWeight: 600 }
                        }}
                        ticks={[0, 25, 50, 75, 100, 125, 150]}
                        domain={[0, 150]}
                      />
                      <Tooltip
                        content={({ active, payload, label }) => {
                          if (active && payload && payload.length) {
                            const point = payload[0].payload;
                            const pointAvgPrice = point.avgPrice > 0 ? point.avgPrice : (point.band > 0 ? averagePrice : 0);
                            return (
                              <div className="bg-white p-3 rounded-xl border border-slate-200 shadow-xl text-xs space-y-1.5 min-w-[180px]">
                                <p className="font-bold text-slate-800 border-b border-slate-100 pb-1 flex items-center justify-between">
                                  <span>Sana: {label}</span>
                                  {point.band !== null && (
                                    <span className="text-slate-500 font-normal">({point.band} ta xona)</span>
                                  )}
                                </p>
                                <div className="flex items-center justify-between gap-3">
                                  <span className="text-slate-500 font-medium">Bandlik:</span>
                                  <span className="font-bold text-blue-600">
                                    {point.percentage !== null ? `${point.percentage}%` : "Ma'lumot yo'q"}
                                  </span>
                                </div>
                                {pointAvgPrice > 0 && (
                                  <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-100">
                                    <span className="text-slate-500 font-medium">O'rtacha narx:</span>
                                    <span className="font-bold text-emerald-600">
                                      {pointAvgPrice.toLocaleString('ru-RU')} so'm
                                    </span>
                                  </div>
                                )}
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Area
                        type="linear"
                        dataKey="percentage"
                        stroke="#3b82f6"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#colorInvestorPercentage)"
                        connectNulls={false}
                        activeDot={{ r: 5, fill: '#3b82f6', stroke: '#fff', strokeWidth: 2 }}
                        dot={{ r: 3, fill: '#3b82f6', strokeWidth: 0 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </>
        )
      )}

      {/* =====================================================================
          2-TAB: CASHFLOW (КИРИМ ВА ЧИҚИМ)
         ===================================================================== */}
      {activeTab === 'cashflow' && (
        statementLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600"></div>
          </div>
        ) : cf ? (() => {
          const visibleMonthIndices = MONTHS_RU.map((_, i) => i).filter(i => visibleMonths[i]);
          const visibleCount = visibleMonthIndices.length;
          const totalColSpan = 1 + visibleCount + (showTotalCol ? 1 : 0);

          const toggleMonthCol = (idx) => {
            setVisibleMonths(prev => {
              const next = [...prev];
              next[idx] = !next[idx];
              return next;
            });
          };

          const showOnlyNonEmptyMonths = () => {
            const next = MONTHS_RU.map((_, i) => (cf.totalIncomeByMonth[i] || 0) > 0 || (cf.totalExpenseByMonth[i] || 0) > 0);
            setVisibleMonths(next.some(Boolean) ? next : Array(12).fill(true));
          };

          return (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-visible">
              {/* Toolbar */}
              <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70 rounded-t-2xl">
                <div>
                  <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Table2 size={18} className="text-indigo-600" />
                    CashFlow — Кирим ва Чиқим ({year}-yil)
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Управляющая компания = (Даромад − Харажат) × {statementData.managementFeePercent}%. Katakchani bosib operatsiyalar tafsilotini ko'rishingiz mumkin.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                  {/* Ustunlar (Oylar) filtri */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setShowColumnsMenu(prev => !prev)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors ${visibleCount < 12 || !showTotalCol
                          ? 'border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                          : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                        }`}
                    >
                      <SlidersHorizontal size={14} />
                      <span>Ustunlar ({visibleCount}/12)</span>
                    </button>

                    {showColumnsMenu && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setShowColumnsMenu(false)}
                        />
                        <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl border border-slate-200 shadow-xl p-3 z-40 space-y-2.5">
                          <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                            <span className="text-xs font-bold text-slate-800">Ko'rinadigan ustunlar</span>
                            <button
                              type="button"
                              onClick={() => setShowColumnsMenu(false)}
                              className="p-0.5 rounded hover:bg-slate-100 text-slate-400 cursor-pointer"
                            >
                              <X size={14} />
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() => { setVisibleMonths(Array(12).fill(true)); setShowTotalCol(true); }}
                              className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              Barchasi
                            </button>
                            <button
                              type="button"
                              onClick={showOnlyNonEmptyMonths}
                              className="px-2 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-700 cursor-pointer"
                            >
                              Faqat ma'lumotli oylar
                            </button>
                            <button
                              type="button"
                              onClick={() => setVisibleMonths(MONTHS_RU.map((_, i) => i === now.getMonth()))}
                              className="px-2 py-1 rounded-md bg-slate-100 hover:bg-slate-200 text-[11px] font-semibold text-slate-700 cursor-pointer"
                            >
                              Joriy oy
                            </button>
                          </div>

                          <div className="grid grid-cols-2 gap-1.5 pt-1">
                            {MONTHS_RU.map((mName, idx) => (
                              <label
                                key={idx}
                                className="flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-50 cursor-pointer text-xs text-slate-700 select-none"
                              >
                                <input
                                  type="checkbox"
                                  checked={visibleMonths[idx]}
                                  onChange={() => toggleMonthCol(idx)}
                                  className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                />
                                <span className="truncate">{mName}</span>
                              </label>
                            ))}
                          </div>

                          <div className="pt-2 border-t border-slate-100">
                            <label className="flex items-center gap-2 px-2 py-1 rounded-lg hover:bg-slate-50 cursor-pointer text-xs font-semibold text-slate-800 select-none">
                              <input
                                type="checkbox"
                                checked={showTotalCol}
                                onChange={() => setShowTotalCol(prev => !prev)}
                                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                              />
                              <span>ИТОГО ({year}) ustuni</span>
                            </label>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  <button
                    onClick={() => setHideZeroRows(prev => !prev)}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    {hideZeroRows ? <Eye size={14} /> : <EyeOff size={14} />}
                    <span>{hideZeroRows ? "Barcha qatorlarni ko'rsatish" : "0 qatorlarni yashirish"}</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto rounded-b-2xl">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                      <th className="py-3 px-4 text-left sticky left-0 bg-slate-100 z-20 min-w-[290px] border-r border-slate-200">
                        Кирим ва Чиқим
                      </th>
                      {visibleMonthIndices.map((idx) => (
                        <th key={idx} className="py-3 px-3 text-right min-w-[115px] border-r border-slate-200">
                          {MONTHS_RU[idx]} {year}
                        </th>
                      ))}
                      {showTotalCol && (
                        <th className="py-3 px-3 text-right min-w-[130px] bg-slate-200/70">
                          ИТОГО ({year})
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {/* ДОХОДЫ, В ТОМ ЧИСЛЕ */}
                    <tr className="bg-emerald-500 text-white font-bold">
                      <td className="py-2.5 px-4 sticky left-0 bg-emerald-500 z-10 border-r border-emerald-400">
                        доходы, в том числе:
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = cf.totalIncomeByMonth[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            onClick={() => val > 0 && openDrilldown({
                              title: `Jami daromad — ${MONTHS_UZ[mIdx]} ${year}`,
                              monthIndex: mIdx,
                              rowKey: 'all',
                              type: 'income'
                            })}
                            className={`py-2.5 px-3 text-right tabular-nums border-r border-emerald-400/70 ${val > 0 ? 'cursor-pointer hover:bg-emerald-600' : ''
                              }`}
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      {showTotalCol && (
                        <td
                          onClick={() => cf.grandTotalIncome > 0 && openDrilldown({
                            title: `Jami daromad — ${year}-yil`,
                            monthIndex: 'all',
                            rowKey: 'all',
                            type: 'income'
                          })}
                          className={`py-2.5 px-3 text-right tabular-nums bg-emerald-600 ${cf.grandTotalIncome > 0 ? 'cursor-pointer hover:bg-emerald-700' : ''
                            }`}
                        >
                          {fmt(cf.grandTotalIncome)}
                        </td>
                      )}
                    </tr>

                    {/* Income sub-rows */}
                    {cf.incomeRows.map((row) => (
                      <tr key={row.key} className="bg-blue-50/40 hover:bg-blue-50/80">
                        <td className="py-2 px-4 pl-6 text-slate-800 font-medium sticky left-0 bg-blue-50/60 z-10 border-r border-slate-200">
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
                                type: 'income'
                              })}
                              className={`py-2 px-3 text-right tabular-nums border-r border-slate-200/70 ${val > 0 ? 'text-slate-900 font-medium cursor-pointer hover:bg-blue-100/70' : 'text-slate-400'
                                }`}
                            >
                              {val > 0 ? fmt(val) : '0'}
                            </td>
                          );
                        })}
                        {showTotalCol && (
                          <td
                            onClick={() => row.total > 0 && openDrilldown({
                              title: `${row.name} — ${year}-yil`,
                              monthIndex: 'all',
                              rowKey: row.key,
                              type: 'income'
                            })}
                            className={`py-2 px-3 text-right font-semibold tabular-nums bg-slate-50/80 ${row.total > 0 ? 'text-slate-900 cursor-pointer hover:bg-slate-100' : 'text-slate-400'
                              }`}
                          >
                            {fmt(row.total)}
                          </td>
                        )}
                      </tr>
                    ))}

                    {/* Spacer */}
                    <tr className="bg-white">
                      <td colSpan={totalColSpan} className="h-2.5"></td>
                    </tr>

                    {/* УПРАВЛЯЮЩАЯ КОМПАНИЯ (15%) */}
                    <tr className="bg-indigo-50/90 text-slate-900 font-bold border-y-2 border-indigo-200">
                      <td className="py-2.5 px-4 sticky left-0 bg-indigo-50 z-10 border-r border-indigo-200">
                        <div className="flex items-center gap-1.5">
                          <span>Управляющая компания ({statementData.managementFeePercent}%)</span>
                          <span
                            className="inline-flex items-center text-indigo-500 cursor-help"
                            title={`Formula: (Даромад − Харажат) × ${statementData.managementFeePercent}%. Agar (Даромад − Харажат) ≤ 0 bo'lsa, 0 so'm hisoblanadi.`}
                          >
                            <Info size={14} />
                          </span>
                        </div>
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = cf.managementFeeByMonth[mIdx] || 0;
                        const meta = cf.managementFeeMetaByMonth?.[mIdx] || { rawDiff: 0, isLossOrZero: true };
                        const isNegativeLoss = meta.rawDiff < 0;
                        const tooltipText = isNegativeLoss
                          ? `Даромад − Харажат = ${fmt(meta.rawDiff)} so'm (< 0). Ushbu oyda xarajat daromaddan ko'p bo'lgani uchun Управляющая компания (${statementData.managementFeePercent}%) 0 so'm hisoblandi.`
                          : meta.rawDiff === 0
                            ? `Даромад − Харажат = 0 so'm bo'lgani uchun 0 so'm.`
                            : `(${fmt(cf.totalIncomeByMonth[mIdx])} − ${fmt(cf.totalExpenseByMonth[mIdx])}) × ${statementData.managementFeePercent}% = ${fmt(val)} so'm`;

                        return (
                          <td
                            key={mIdx}
                            className="py-2.5 px-3 text-right tabular-nums border-r border-indigo-200/70 relative group"
                          >
                            <div className="inline-flex items-center justify-end gap-1">
                              {isNegativeLoss && (
                                <span className="text-amber-600 cursor-help inline-flex">
                                  <Info size={13} />
                                </span>
                              )}
                              <span className={val > 0 ? 'text-indigo-900' : 'text-slate-500'}>
                                {fmt(val)}
                              </span>
                            </div>
                            <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full right-1 mb-1.5 z-30 w-64 p-2.5 rounded-xl bg-slate-900 text-white text-[11px] font-normal text-left shadow-xl leading-relaxed">
                              {tooltipText}
                            </div>
                          </td>
                        );
                      })}
                      {showTotalCol && (
                        <td className="py-2.5 px-3 text-right tabular-nums bg-indigo-100/80 text-indigo-950">
                          {fmt(cf.grandTotalManagementFee)}
                        </td>
                      )}
                    </tr>

                    {/* Xarajat qatorlari */}
                    {cf.expenseRows
                      .filter(r => !hideZeroRows || r.total > 0)
                      .map((row, rIdx) => (
                        <tr
                          key={row.key}
                          className={rIdx % 2 === 0 ? 'bg-white hover:bg-slate-50' : 'bg-slate-50/50 hover:bg-slate-100/60'}
                        >
                          <td className={`py-2 px-4 text-slate-800 sticky left-0 z-10 border-r border-slate-200 ${rIdx % 2 === 0 ? 'bg-white' : 'bg-slate-50'}`}>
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
                                className={`py-2 px-3 text-right tabular-nums border-r border-slate-200/60 ${val > 0 ? 'text-slate-900 font-medium cursor-pointer hover:bg-indigo-50' : 'text-slate-400'
                                  }`}
                              >
                                {val > 0 ? fmt(val) : '0'}
                              </td>
                            );
                          })}
                          {showTotalCol && (
                            <td
                              onClick={() => row.total > 0 && openDrilldown({
                                title: `${row.name} — ${year}-yil`,
                                monthIndex: 'all',
                                rowKey: row.key,
                                type: 'expense'
                              })}
                              className={`py-2 px-3 text-right font-semibold tabular-nums bg-slate-100/60 ${row.total > 0 ? 'text-slate-900 cursor-pointer hover:bg-indigo-50' : 'text-slate-400'
                                }`}
                            >
                              {fmt(row.total)}
                            </td>
                          )}
                        </tr>
                      ))}

                    {/* РАСХОДЫ, В ТОМ ЧИСЛЕ */}
                    <tr className="bg-rose-600 text-white font-bold">
                      <td className="py-2.5 px-4 sticky left-0 bg-rose-600 z-10 border-r border-rose-500">
                        расходы, в том числе:
                      </td>
                      {visibleMonthIndices.map((mIdx) => {
                        const val = cf.totalExpenseByMonth[mIdx] || 0;
                        return (
                          <td
                            key={mIdx}
                            onClick={() => val > 0 && openDrilldown({
                              title: `Barcha xarajatlar — ${MONTHS_UZ[mIdx]} ${year}`,
                              monthIndex: mIdx,
                              rowKey: 'all_expenses',
                              type: 'expense'
                            })}
                            className={`py-2.5 px-3 text-right tabular-nums border-r border-rose-500/70 ${val > 0 ? 'cursor-pointer hover:bg-rose-700' : ''
                              }`}
                          >
                            {fmt(val)}
                          </td>
                        );
                      })}
                      {showTotalCol && (
                        <td
                          onClick={() => cf.grandTotalExpense > 0 && openDrilldown({
                            title: `Barcha xarajatlar — ${year}-yil`,
                            monthIndex: 'all',
                            rowKey: 'all_expenses',
                            type: 'expense'
                          })}
                          className={`py-2.5 px-3 text-right tabular-nums bg-rose-700 ${cf.grandTotalExpense > 0 ? 'cursor-pointer hover:bg-rose-800' : ''
                            }`}
                        >
                          {fmt(cf.grandTotalExpense)}
                        </td>
                      )}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          );
        })() : null
      )}

      {/* =====================================================================
          3-TAB: PROFIT (ФОЙДА ВА УЛУШ)
         ===================================================================== */}
      {activeTab === 'profit' && (
        statementLoading ? (
          <div className="flex items-center justify-center py-20">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-indigo-600"></div>
          </div>
        ) : pr ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 bg-slate-50/70">
              <div>
                <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                  <Award size={18} className="text-indigo-600" />
                  Profit — Ойлик Фойда ва Инвестор Улуши ({year}-yil)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Харажат = CashFlow харажатлари + Управляющая компания ({statementData.managementFeePercent}%). Инвестор улуши = Фойда × {statementData.sharePercentage}%.
                </p>
              </div>
              <span className="text-xs font-semibold text-indigo-700 bg-indigo-50 px-2.5 py-1 rounded-full self-start sm:self-auto">
                Olingan: {pr.totals.paidCount} / 12 oy
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#1e3a6e] text-white font-bold text-xs sm:text-sm">
                    <th className="py-3.5 px-4 text-left min-w-[140px] border-r border-white/15">Ой</th>
                    <th className="py-3.5 px-4 text-right min-w-[140px] border-r border-white/15">Даромад</th>
                    <th className="py-3.5 px-4 text-right min-w-[140px] border-r border-white/15">Харажат</th>
                    <th className="py-3.5 px-4 text-right min-w-[145px] border-r border-white/15">Фойда / Зарар</th>
                    <th className="py-3.5 px-4 text-right min-w-[165px] border-r border-white/15">
                      Инвестор улуши {statementData.sharePercentage}%
                    </th>
                    <th className="py-3.5 px-4 text-center min-w-[140px] bg-blue-600 border-r border-white/15">
                      Олинди / олинмади
                    </th>
                    <th className="py-3.5 px-4 text-left min-w-[220px] bg-white text-slate-800 border-b border-slate-200">
                      Коментарии
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {pr.rows.map((row) => {
                    const isLoss = row.profit < 0;
                    const isSaving = savingMonthIdx === row.monthIndex;

                    return (
                      <tr key={row.monthIndex} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-4 font-semibold italic text-slate-800 bg-blue-50/50 border-r border-slate-200">
                          {MONTHS_RU[row.monthIndex]} {year}
                        </td>

                        <td className="py-3 px-4 text-right font-semibold tabular-nums text-slate-900 border-r border-slate-200">
                          {row.revenue > 0 ? fmt(row.revenue) : '0'}
                        </td>

                        <td className="py-3 px-4 text-right font-medium tabular-nums text-slate-800 border-r border-slate-200 relative group">
                          <span>{fmt(row.totalExpense)}</span>
                          {(row.operatingExpenses > 0 || row.managementFee > 0) && (
                            <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full right-2 mb-1.5 z-30 w-60 p-2.5 rounded-xl bg-slate-900 text-white text-[11px] font-normal text-left shadow-xl space-y-1">
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-300">Operatsion xarajat:</span>
                                <span className="font-semibold">{fmt(row.operatingExpenses)}</span>
                              </div>
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-300">UK ({statementData.managementFeePercent}%):</span>
                                <span className="font-semibold">{fmt(row.managementFee)}</span>
                              </div>
                              <div className="flex justify-between gap-2 pt-1 border-t border-slate-700 font-bold">
                                <span>Jami xarajat:</span>
                                <span>{fmt(row.totalExpense)}</span>
                              </div>
                            </div>
                          )}
                        </td>

                        <td className={`py-3 px-4 text-right font-bold tabular-nums border-r border-slate-200 ${isLoss ? 'text-rose-600 bg-rose-50/40' : row.profit > 0 ? 'text-emerald-700' : 'text-slate-400'
                          }`}>
                          {fmt(row.profit)}
                        </td>

                        <td className="py-3 px-4 text-right font-bold tabular-nums text-indigo-900 border-r border-slate-200 relative group">
                          <div className="inline-flex items-center justify-end gap-1">
                            {isLoss && (
                              <span className="text-amber-600 cursor-help inline-flex">
                                <Info size={14} />
                              </span>
                            )}
                            <span className={row.investorShare > 0 ? 'text-indigo-900' : 'text-slate-400'}>
                              {fmt(row.investorShare)}
                            </span>
                          </div>
                          {isLoss && (
                            <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute bottom-full right-2 mb-1.5 z-30 w-60 p-2.5 rounded-xl bg-slate-900 text-white text-[11px] font-normal text-left shadow-xl">
                              Ushbu oyda zarar ({fmt(row.profit)} so'm) bo'lgani uchun investor ulushi 0 so'm hisoblandi.
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-4 text-center border-r border-slate-200">
                          {statementData.canEditStatus ? (
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleUpdateProfitStatus(row.monthIndex, { isPaid: !row.isPaid })}
                              className={`w-6 h-6 rounded-md inline-flex items-center justify-center border transition-all cursor-pointer ${row.isPaid
                                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                  : 'bg-white border-slate-300 text-transparent hover:border-indigo-400'
                                }`}
                              title={row.isPaid ? 'Olingan (bekor qilish uchun bosing)' : 'Olinmagan (olindi deb belgilash)'}
                            >
                              {isSaving ? <Loader2 size={12} className="animate-spin text-indigo-600" /> : <Check size={14} strokeWidth={3} />}
                            </button>
                          ) : (
                            <span
                              title={row.isPaid ? "Olindi (Owner tomonidan tasdiqlangan)" : "Hali olinmagan (faqat Owner belgilaydi)"}
                              className={`w-6 h-6 rounded-md inline-flex items-center justify-center border ${row.isPaid
                                  ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                                  : 'bg-slate-50 border-slate-300 text-transparent'
                                }`}
                            >
                              <Check size={14} strokeWidth={3} />
                            </span>
                          )}
                        </td>

                        <td className="py-2.5 px-4 text-left text-slate-700">
                          {statementData.canEditStatus ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={commentDrafts[row.monthIndex] ?? ''}
                                onChange={(e) =>
                                  setCommentDrafts(prev => ({ ...prev, [row.monthIndex]: e.target.value }))
                                }
                                onBlur={() => {
                                  const draft = (commentDrafts[row.monthIndex] ?? '').trim();
                                  if (draft !== (row.comment || '').trim()) {
                                    handleUpdateProfitStatus(row.monthIndex, { comment: draft });
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                placeholder="Izoh yozish..."
                                className="w-full px-2.5 py-1 text-xs rounded-lg border border-transparent hover:border-slate-200 focus:border-indigo-400 focus:bg-white bg-transparent focus:outline-none transition-colors"
                              />
                            </div>
                          ) : row.comment ? (
                            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                              <MessageSquare size={12} className="text-slate-400 flex-shrink-0" />
                              {row.comment}
                            </span>
                          ) : (
                            <span className="text-slate-300 text-xs">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {/* JAMI QATORI */}
                  <tr className="bg-slate-100 font-bold text-slate-900 border-t-2 border-slate-300">
                    <td className="py-3.5 px-4 border-r border-slate-200">ЖАМИ ({year})</td>
                    <td className="py-3.5 px-4 text-right tabular-nums border-r border-slate-200">
                      {fmt(pr.totals.revenue)}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums border-r border-slate-200">
                      {fmt(pr.totals.totalExpense)}
                    </td>
                    <td className={`py-3.5 px-4 text-right tabular-nums border-r border-slate-200 ${pr.totals.profit < 0 ? 'text-rose-600' : 'text-emerald-700'
                      }`}>
                      {fmt(pr.totals.profit)}
                    </td>
                    <td className="py-3.5 px-4 text-right tabular-nums text-indigo-900 border-r border-slate-200">
                      {fmt(pr.totals.investorShare)}
                    </td>
                    <td className="py-3.5 px-4 text-center text-xs text-slate-600 border-r border-slate-200">
                      {pr.totals.paidCount} / 12 oy
                    </td>
                    <td className="py-3.5 px-4"></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        ) : null
      )}

      {/* =====================================================================
          DRILLDOWN MODAL (CashFlow katakchasi tafsilotlari)
         ===================================================================== */}
      {drilldownModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setDrilldownModal(null)}
        >
          <div
            className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[82vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">{drilldownModal.title}</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Jami: {drilldownItems.length} ta operatsiya •{' '}
                  {fmt(drilldownItems.reduce((s, it) => s + (it.amount || 0), 0))} so'm
                </p>
              </div>
              <button
                onClick={() => setDrilldownModal(null)}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-500 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-4">
              {drilldownLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 size={24} className="animate-spin text-indigo-600" />
                </div>
              ) : drilldownItems.length === 0 ? (
                <p className="text-center text-slate-400 text-sm py-10 italic">
                  Operatsiyalar topilmadi
                </p>
              ) : (
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-slate-50 text-slate-500 text-xs uppercase border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">Sana</th>
                      <th className="py-2.5 px-3">Tavsif</th>
                      <th className="py-2.5 px-3">Manba</th>
                      <th className="py-2.5 px-3 text-right">Summa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {drilldownItems.map((it) => (
                      <tr key={it.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                          {new Date(it.date).toLocaleDateString('ru-RU')}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-slate-800">
                          <div>{it.title}</div>
                          {it.categoryName && (
                            <div className="text-[11px] text-slate-400">{it.categoryName}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-slate-500 capitalize text-xs">
                          {it.method || '-'}
                        </td>
                        <td className={`py-2.5 px-3 text-right font-bold tabular-nums whitespace-nowrap ${drilldownModal.type === 'income' ? 'text-emerald-600' : 'text-rose-600'
                          }`}>
                          {drilldownModal.type === 'income' ? '+' : '-'}{fmt(it.amount)} so'm
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
