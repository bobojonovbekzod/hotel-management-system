import { useState, useEffect, useMemo } from 'react';
import {
  AreaChart, Area, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend
} from 'recharts';
import api from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import { format } from 'date-fns';
import { DollarSign, TrendingUp, LogOut, CheckCircle, Clock, Building2, ClipboardList, Wallet, Smartphone, CreditCard, ArrowUp, ArrowDown, ArrowUpDown, ArrowRightLeft, Landmark, ChevronRight, Users, UserCheck, UserPlus, Info } from 'lucide-react';
import ActiveIssuesBar from '../../components/admin/ActiveIssuesBar';

export default function OwnerDashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedBranch, setSelectedBranch] = useState('');
  const [branches, setBranches] = useState([]);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [year, setYear] = useState(new Date().getFullYear());
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [shiftPage, setShiftPage] = useState(1);
  const [sortConfig, setSortConfig] = useState({ key: null, direction: 'desc' });
  const [loyaltySortConfig, setLoyaltySortConfig] = useState({ key: null, direction: 'desc' });
  const [kommunalExpanded, setKommunalExpanded] = useState(false);
  const [loyaltyBranchesExpanded, setLoyaltyBranchesExpanded] = useState(false);

  useEffect(() => {
    fetchBranches();
  }, []);

  useEffect(() => {
    setShiftPage(1);
    fetchDashboard();
  }, [selectedBranch, month, year, startDate, endDate]);

  const fetchBranches = async () => {
    try {
      const res = await api.get('/branches');
      setBranches(res.data?.data || []);
    } catch { }
  };

  const fetchDashboard = async () => {
    setLoading(true);
    try {
      const params = {};
      if (startDate && endDate) {
        params.start = startDate;
        params.end = endDate;
      } else {
        params.month = month;
        params.year = year;
      }
      if (selectedBranch) params.branchId = selectedBranch;
      const res = await api.get('/dashboard/summary', { params });
      setData(res.data.data);
      setShiftPage(1);
    } catch (error) {
      console.error(error);
      toast.error('Dashboard ma\'lumotlarini yuklashda xatolik');
    } finally {
      setLoading(false);
    }
  };

  const ov = data?.overview;

  const isKommunalExpenseName = (name) => {
    const lower = (name || '').toLowerCase();
    return (
      lower.includes('kommunal') ||
      lower.includes('elektr') ||
      lower.includes('gaz') ||
      lower.includes('issiqlik') ||
      lower.includes('suv') ||
      lower.includes('chiqindi') ||
      lower.includes('musor') ||
      lower.includes('musr')
    );
  };

  const groupedExpensesByCategory = useMemo(() => {
    const raw = data?.expensesByCategory || [];
    const regular = [];
    const kommunalDetails = [];
    let kommunalTotal = 0;

    for (const ec of raw) {
      const amt = Number(ec?._sum?.amount || 0);
      if (isKommunalExpenseName(ec.category)) {
        kommunalTotal += amt;
        const isGeneric = (ec.category || '').toLowerCase().trim() === "kommunal to'lovlar";
        kommunalDetails.push({
          category: isGeneric ? 'Kommunal (umumiy)' : ec.category,
          amount: amt,
        });
      } else {
        regular.push({
          category: ec.category,
          amount: amt,
          isKommunalGroup: false,
        });
      }
    }

    if (kommunalDetails.length > 0) {
      kommunalDetails.sort((a, b) => b.amount - a.amount);
      regular.push({
        category: "Kommunal to'lovlar",
        amount: kommunalTotal,
        isKommunalGroup: true,
        details: kommunalDetails,
      });
    }

    return regular.sort((a, b) => b.amount - a.amount);
  }, [data?.expensesByCategory]);

  const shiftReports = data?.shiftReports || [];
  const itemsPerPage = 10;
  const totalPages = Math.ceil(shiftReports.length / itemsPerPage);
  const paginatedShifts = shiftReports.slice((shiftPage - 1) * itemsPerPage, shiftPage * itemsPerPage);

  const months = [
    'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
    'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'
  ];

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-primary-500/30 border-t-primary-500 rounded-full animate-spin mx-auto mb-4" />
          <p className="text-sm font-medium text-slate-400">Dashboard yuklanmoqda...</p>
        </div>
      </div>
    );
  }

  const handleSort = (key) => {
    let direction = 'desc';
    if (sortConfig.key === key && sortConfig.direction === 'desc') {
      direction = 'asc';
    }
    setSortConfig({ key, direction });
  };

  const renderSortIcon = (key) => {
    if (sortConfig.key !== key) return <ArrowUpDown size={14} className="text-slate-400 opacity-50 group-hover:opacity-100 transition-opacity" />;
    return sortConfig.direction === 'asc' ? <ArrowUp size={14} className="text-primary-500" /> : <ArrowDown size={14} className="text-primary-500" />;
  };

  const sortedBranchStats = [...(data?.branchStats || [])].sort((a, b) => {
    if (!sortConfig.key) return 0;
    const key = sortConfig.key;
    const aValue = a[key] || 0;
    const bValue = b[key] || 0;
    if (aValue < bValue) return sortConfig.direction === 'asc' ? -1 : 1;
    if (aValue > bValue) return sortConfig.direction === 'asc' ? 1 : -1;
    return 0;
  });

  const handleLoyaltySort = (key) => {
    let direction = 'desc';
    if (loyaltySortConfig.key === key && loyaltySortConfig.direction === 'desc') {
      direction = 'asc';
    }
    setLoyaltySortConfig({ key, direction });
  };

  const renderLoyaltySortIcon = (key) => {
    if (loyaltySortConfig.key !== key) return <ArrowUpDown size={14} className="text-slate-400 opacity-50 group-hover:opacity-100 transition-opacity" />;
    return loyaltySortConfig.direction === 'asc' ? <ArrowUp size={14} className="text-primary-500" /> : <ArrowDown size={14} className="text-primary-500" />;
  };

  const sortedLoyaltyBranches = [...(data?.guestLoyalty?.byBranch || [])].sort((a, b) => {
    if (!loyaltySortConfig.key) return 0;
    const aVal = a[loyaltySortConfig.key] || 0;
    const bVal = b[loyaltySortConfig.key] || 0;
    if (aVal < bVal) return loyaltySortConfig.direction === 'asc' ? -1 : 1;
    if (aVal > bVal) return loyaltySortConfig.direction === 'asc' ? 1 : -1;
    return 0;
  });

  // E-mehmon uslubidagi gradient kartochkalar (Asosiy biznes ko'rsatkichlari)
  // Faqat owner, investor va superadminlar uchun sof foyda ko'rsatiladi (direktorlarga ko'rsatilmaydi)
  const isOwnerOrInvestor = ['owner', 'investor', 'superadmin'].includes(user?.role);
  const isOwner = ['owner', 'superadmin'].includes(user?.role);
  const comp = isOwner ? data?.comparison : null;
  const isCustomRange = Boolean(startDate && endDate);
  const formatShortDate = (iso) => {
    const parts = iso.split('-');
    return parts.length === 3 ? `${parts[2]}.${parts[1]}` : iso;
  };
  const rangeTag = isCustomRange
    ? (startDate === endDate ? formatShortDate(startDate) : `${formatShortDate(startDate)}–${formatShortDate(endDate)}`)
    : '';

  const kpis = [
    {
      label: isCustomRange ? `Tushum (${rangeTag})` : 'Oylik tushum',
      value: (ov?.totalIncome || 0).toLocaleString(),
      unit: "so'm",
      icon: DollarSign,
      gradient: 'linear-gradient(135deg, #7B5EA7 0%, #9B59B6 100%)',
      shadow: 'rgba(123, 94, 167, 0.4)',
      changePct: comp?.incomeChangePct,
      prevValue: comp?.prevIncome,
      compLabel: comp?.label,
      invertTrend: false,
    },
    {
      label: isCustomRange ? `Xarajat (${rangeTag})` : 'Xarajat oylik',
      value: (ov?.totalExpenses || 0).toLocaleString(),
      unit: "so'm",
      icon: LogOut,
      gradient: 'linear-gradient(135deg, #eb3349 0%, #f45c43 100%)',
      shadow: 'rgba(235, 51, 73, 0.4)',
      changePct: comp?.expensesChangePct,
      prevValue: comp?.prevExpenses,
      compLabel: comp?.label,
      invertTrend: true,
    },
    ...(isOwnerOrInvestor ? [{
      label: isCustomRange ? `Sof Foyda (${rangeTag})` : 'Oylik Sof Foyda',
      value: (ov?.netProfit || 0).toLocaleString(),
      unit: "so'm",
      icon: TrendingUp,
      gradient: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
      shadow: 'rgba(16, 185, 129, 0.4)',
      changePct: comp?.netProfitChangePct,
      prevValue: comp?.prevNetProfit,
      compLabel: comp?.label,
      invertTrend: false,
    }] : []),
    {
      label: 'Kassa (Naqd)',
      value: (ov?.cashBalance || 0).toLocaleString(),
      unit: "so'm",
      icon: Wallet,
      gradient: 'linear-gradient(135deg, #2980b9 0%, #56CCF2 100%)',
      shadow: 'rgba(41, 128, 185, 0.4)',
    },
    {
      label: 'Hisob raqam (Bank)',
      value: (ov?.bankBalance || 0).toLocaleString(),
      unit: "so'm",
      icon: Building2,
      gradient: 'linear-gradient(135deg, #00b4db 0%, #0083b0 100%)',
      shadow: 'rgba(0, 180, 219, 0.4)',
    },
    {
      label: 'Karta (P2P)',
      value: (ov?.transferBalance || 0).toLocaleString(),
      unit: "so'm",
      icon: CreditCard,
      gradient: 'linear-gradient(135deg, #4f46e5 0%, #6366f1 100%)',
      shadow: 'rgba(79, 70, 229, 0.4)',
    }
  ];


  const totalBandDays = data?.occupancyStats?.reduce((sum, item) => sum + (item.band || 0), 0) || 0;
  const daysWithData = data?.occupancyStats?.filter(item => item.band !== null)?.length || 1;
  const totalAvailableDays = (ov?.totalRooms || 0) * daysWithData;
  const monthlyOccupancyRate = totalAvailableDays > 0 ? ((totalBandDays / totalAvailableDays) * 100).toFixed(1) : 0;
  const averagePrice = totalBandDays > 0 ? Math.round((ov?.totalIncome || 0) / totalBandDays) : 0;
  const avgDailyRooms = daysWithData > 0 ? (totalBandDays / daysWithData).toFixed(1) : 0;

  return (
    <div className="space-y-6">
      <ActiveIssuesBar />
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Bosh Dashboard</h1>
          <p className="text-slate-600 text-sm mt-1 font-medium">
            {user?.role === 'owner' ? 'Barcha filiallar tahlili' : `${user?.branch?.name} tahlili`}
          </p>
        </div>
        <div className="flex gap-3 flex-wrap items-center">
          {['owner', 'supervisor'].includes(user?.role) && (
            <select
              className="input-field w-auto min-w-[160px]"
              value={selectedBranch}
              onChange={(e) => setSelectedBranch(e.target.value)}
            >
              <option value="">Barcha filiallar</option>
              {branches?.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          )}

          <div className="flex items-center gap-2 bg-white p-1 rounded-xl border border-slate-200 shadow-sm">
            <input
              type="date"
              className="input-field bg-transparent border-none px-2 h-9 text-sm w-[130px] focus:ring-0"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <span className="text-slate-600">-</span>
            <input
              type="date"
              className="input-field bg-transparent border-none px-2 h-9 text-sm w-[130px] focus:ring-0"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </div>

          {(!startDate || !endDate) && (
            <div className="flex gap-2">
              <select className="input-field w-auto min-w-[120px]" value={month} onChange={(e) => setMonth(parseInt(e.target.value))}>
                {months.map((m, i) => (
                  <option key={i} value={i + 1}>{m}</option>
                ))}
              </select>
              <select className="input-field w-auto min-w-[100px]" value={year} onChange={(e) => setYear(parseInt(e.target.value))}>
                {Array.from({ length: 7 }, (_, i) => new Date().getFullYear() - 2 + i).map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          )}

          {(startDate || endDate) && (
            <button onClick={() => { setStartDate(''); setEndDate(''); }} className="text-xs text-slate-600 hover:text-slate-800 px-2 py-1 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors">Tozalash</button>
          )}
        </div>
      </div>

      {/* KPI Cards — E-mehmon uslubi */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isOwnerOrInvestor ? 'lg:grid-cols-3' : 'md:grid-cols-3 lg:grid-cols-5'} gap-3 sm:gap-4`}>
        {kpis.map((card, idx) => {
          const hasComparison = card.compLabel && card.prevValue !== undefined;
          const pct = card.changePct;
          const isPositiveNum = pct !== null && pct !== undefined && pct > 0;
          const isNegativeNum = pct !== null && pct !== undefined && pct < 0;
          const isGood = card.invertTrend ? isNegativeNum : isPositiveNum;
          const isBad = card.invertTrend ? isPositiveNum : isNegativeNum;

          return (
            <div
              key={idx}
              className="rounded-2xl overflow-hidden relative transition-all duration-300 hover:-translate-y-1 cursor-pointer p-3.5 sm:p-4 flex flex-col items-center justify-center text-center"
              style={{
                background: card.gradient,
                boxShadow: `0 8px 24px ${card.shadow}`,
              }}
            >
              <div className="flex flex-col items-center justify-center text-center w-full">
                <p className="text-white/90 font-semibold text-xs sm:text-[13px] mb-1.5 truncate max-w-full">
                  {card.label}
                </p>
                <div className="flex items-baseline justify-center gap-1 w-full">
                  <p className="text-base sm:text-xl font-bold text-white tracking-tight leading-tight truncate">
                    {card.value}
                  </p>
                  <p className="text-white/80 text-[11px] font-medium flex-shrink-0">{card.unit}</p>
                </div>
                {hasComparison && (
                  <div className="mt-2 flex flex-wrap items-center justify-center gap-1.5">
                    {pct !== null && pct !== undefined && (
                      <span
                        className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-bold bg-white/95 shadow-sm ${
                          isGood ? 'text-emerald-700' : isBad ? 'text-rose-600' : 'text-slate-600'
                        }`}
                      >
                        {isPositiveNum ? '▲' : isNegativeNum ? '▼' : '•'} {isPositiveNum ? '+' : ''}{pct}%
                      </span>
                    )}
                    <span className="text-[11px] text-white/85 font-medium">
                      {card.compLabel}: {(card.prevValue || 0).toLocaleString()}
                    </span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Today stats */}
      {user?.role === 'admin' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-6">
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center justify-between hover:border-slate-300 hover:bg-slate-50 transition-colors">
            <div>
              <p className="text-[12px] font-semibold text-slate-600 mb-1 uppercase tracking-wider">Bugungi check-in</p>
              <p className="text-2xl font-bold text-slate-900 tracking-tight">{ov?.todayBookings}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-emerald-500">
              <CheckCircle size={22} />
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-xl p-4 shadow-sm flex items-center justify-between hover:border-slate-300 hover:bg-slate-50 transition-colors">
            <div>
              <p className="text-[12px] font-semibold text-slate-600 mb-1 uppercase tracking-wider">Bugungi check-out</p>
              <p className="text-2xl font-bold text-slate-900 tracking-tight">{ov?.todayCheckouts}</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-orange-500">
              <LogOut size={22} />
            </div>
          </div>
        </div>
      )}

      {/* Payment and Expenses Breakdown */}
      {['owner', 'supervisor', 'director'].includes(user?.role) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Payment Methods Pie Chart */}
          <div className="card">
            <h3 className="text-lg font-bold text-slate-900 tracking-tight mb-4 flex items-center gap-2">
              <DollarSign size={20} className="text-primary-500" /> To'lov turlari bo'yicha tushum
            </h3>
            <div className="h-64 w-full mt-2 flex items-center justify-center">
              {(!data?.paymentStats || data.paymentStats.length === 0) ? (
                <p className="text-slate-500 text-sm">Ma'lumot yo'q</p>
              ) : (
                <ResponsiveContainer width="99%" height={250}>
                  <PieChart>
                    <Pie
                      data={data.paymentStats}
                      cx="50%"
                      cy="50%"
                      innerRadius={60}
                      outerRadius={80}
                      paddingAngle={5}
                      dataKey="value"
                    >
                      {data.paymentStats.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={['#10b981', '#3b82f6', '#8b5cf6', '#f59e0b', '#6366f1'][index % 5]} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                      formatter={(v) => [`${v.toLocaleString()} so'm`, 'Summa']}
                    />
                    <Legend verticalAlign="bottom" height={36} iconType="circle" wrapperStyle={{ fontSize: '13px', fontWeight: 500, color: '#475569' }} />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* To'lov turlari bo'yicha har biri alohida qatorda */}
            {data?.paymentStats && data.paymentStats.length > 0 && (
              <div className="mt-4 pt-4 border-t border-slate-100 space-y-2.5">
                {data.paymentStats.map((item, index) => {
                  const palette = [
                    { dot: '#10b981', bar: 'bg-emerald-500', bg: 'bg-emerald-50/60', border: 'border-emerald-200/60', text: 'text-emerald-700' },
                    { dot: '#3b82f6', bar: 'bg-blue-500', bg: 'bg-blue-50/60', border: 'border-blue-200/60', text: 'text-blue-700' },
                    { dot: '#8b5cf6', bar: 'bg-purple-500', bg: 'bg-purple-50/60', border: 'border-purple-200/60', text: 'text-purple-700' },
                    { dot: '#f59e0b', bar: 'bg-amber-500', bg: 'bg-amber-50/60', border: 'border-amber-200/60', text: 'text-amber-700' },
                    { dot: '#6366f1', bar: 'bg-indigo-500', bg: 'bg-indigo-50/60', border: 'border-indigo-200/60', text: 'text-indigo-700' }
                  ][index % 5];
                  const total = ov?.totalIncome || 1;
                  const pct = total > 0 ? Number(((item.value / total) * 100).toFixed(1)) : 0;
                  return (
                    <div
                      key={item.name}
                      className={`p-2.5 rounded-xl border ${palette.border} ${palette.bg} transition-all hover:bg-white`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: palette.dot }} />
                          <span className="text-xs font-bold text-slate-800">
                            {item.name === 'Naqd' && '💵 '}
                            {item.name === 'Terminal' && '💳 '}
                            {item.name === 'QrCode' && '📱 '}
                            {item.name === 'Karta/Karta' && '💳 '}
                            {item.name === 'Perechisleniya' && '🏦 '}
                            {item.name === 'Karta/Karta' ? 'Kartadan kartaga' : item.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <p className="text-xs font-extrabold text-slate-900">
                            {item.value.toLocaleString()} <span className="text-[10px] font-normal text-slate-500">so'm</span>
                          </p>
                          <span className={`text-[11px] font-extrabold px-1.5 py-0.5 rounded-md bg-white border border-slate-200/60 ${palette.text}`}>
                            {pct}%
                          </span>
                        </div>
                      </div>
                      {/* Mini progress line */}
                      <div className="w-full bg-slate-200/60 h-1.5 rounded-full mt-2 overflow-hidden">
                        <div
                          className={`h-full rounded-full ${palette.bar}`}
                          style={{ width: `${Math.min(pct, 100)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}

                {/* Ichki tranzaksiya (Bank inkassatsiyasi: Naqd -> Bank) */}
                {(ov?.inkassatsiyaTotal !== undefined) && (
                  <div className="pt-2">
                    <div className="p-2.5 rounded-xl border border-indigo-200/80 bg-gradient-to-r from-indigo-50/80 to-purple-50/50">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className="w-6 h-6 rounded-lg bg-indigo-600/10 text-indigo-700 flex items-center justify-center shrink-0">
                            <ArrowRightLeft size={13} />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-bold text-slate-900 truncate">
                                Bankka inkassatsiya
                              </span>
                              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-100/80 px-1.5 py-0.5 rounded-md shrink-0 border border-indigo-200/60">
                                Naqd ➔ Bank
                              </span>
                            </div>
                            <p className="text-[10.5px] text-slate-500 mt-0.5 truncate">
                              Resepshn kassasidan bank hisob raqamiga topshirilgan
                            </p>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="text-xs font-extrabold text-indigo-900">
                            {(ov?.inkassatsiyaTotal || 0).toLocaleString()} <span className="text-[10px] font-normal text-slate-500">so'm</span>
                          </p>
                          <span className="text-[10px] font-semibold text-indigo-600">
                            Ichki o'tkazma
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Expenses by Category */}
          <div className="card flex flex-col justify-between">
            <div>
              <h3 className="text-lg font-bold text-slate-900 tracking-tight mb-4 flex items-center gap-2">
                <LogOut size={20} className="text-red-500" /> Xarajatlar toifasi bo'yicha
              </h3>
              <div className="space-y-2.5">
                {groupedExpensesByCategory.map((ec, idx) =>
                  ec.isKommunalGroup ? (
                    <div key="kommunal-group" className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setKommunalExpanded((prev) => !prev)}
                        className="w-full flex items-center justify-between p-3 hover:bg-slate-100/80 transition-colors text-left"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <ChevronRight
                            size={16}
                            className={`text-slate-500 shrink-0 transition-transform duration-200 ${
                              kommunalExpanded ? 'rotate-90 text-slate-800' : ''
                            }`}
                          />
                          <span className="font-semibold text-slate-800 text-sm">{ec.category}</span>
                          <span className="text-[11px] font-medium px-1.5 py-0.5 rounded-md bg-white border border-slate-200 text-slate-500">
                            {ec.details.length} ta
                          </span>
                        </div>
                        <span className="font-bold text-red-600 text-sm shrink-0">
                          −{ec.amount.toLocaleString()} so'm
                        </span>
                      </button>
                      {kommunalExpanded && (
                        <div className="px-3 pb-2.5 pt-1 space-y-1.5 border-t border-slate-200/80 bg-white/70">
                          {ec.details.map((sub, sIdx) => (
                            <div
                              key={sIdx}
                              className="flex items-center justify-between pl-5 pr-1 py-1 text-xs"
                            >
                              <span className="text-slate-700 font-medium">{sub.category}</span>
                              <span className="font-semibold text-red-600">
                                −{sub.amount.toLocaleString()} so'm
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div key={idx} className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-100">
                      <span className="font-medium text-slate-800 capitalize text-sm">{ec.category}</span>
                      <span className="font-bold text-red-600 text-sm">−{ec.amount.toLocaleString()} so'm</span>
                    </div>
                  )
                )}
                {groupedExpensesByCategory.length === 0 && (
                  <p className="text-slate-600 text-center py-4">Ma'lumot yo'q</p>
                )}
              </div>
            </div>

            {/* Pastga qarab ayirganda Kassadagi Ostatka Pul chiqishi */}
            <div className="mt-4 pt-3 border-t border-slate-200 space-y-2">
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-red-50/70 border border-red-100 text-xs">
                <span className="font-semibold text-slate-700">Jami operatsion xarajatlar:</span>
                <span className="font-bold text-red-600">−{(ov?.totalExpenses || 0).toLocaleString()} so'm</span>
              </div>
              {(ov?.inkassatsiyaTotal > 0) && (
                <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-indigo-50/70 border border-indigo-100 text-xs">
                  <span className="font-semibold text-slate-700">Bankka inkassatsiya (Naqd ➔ Bank):</span>
                  <span className="font-bold text-indigo-700">−{(ov?.inkassatsiyaTotal || 0).toLocaleString()} so'm</span>
                </div>
              )}
              <div className="flex items-center justify-between px-3 py-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs">
                <div>
                  <span className="font-bold text-slate-900 block">= Kassadagi ostatka pul (Naqd qoldiq)</span>
                  <span className="text-[10.5px] text-slate-500">
                    Jami tushum − (Terminal + QR + Karta + Perechisleniya + Valyuta hisob) − Xarajat − Inkassatsiya
                  </span>
                </div>
                <span className="font-extrabold text-emerald-700 text-sm shrink-0">
                  {(ov?.cashBalance || 0).toLocaleString()} so'm
                </span>
              </div>
            </div>
          </div>

        </div>
      )}

      {/* Occupancy Line Chart */}
      {['owner', 'supervisor', 'director'].includes(user?.role) && data?.occupancyStats?.length > 0 && (
        <div className="card mt-6">
          <div className="text-center mb-6 relative">
            <h3 className="text-[17px] font-bold text-slate-800 tracking-tight">
              Mehmonxonaning bandligi
            </h3>
            <p className="text-[13px] font-semibold mt-1 flex items-center justify-center gap-2 flex-wrap text-slate-600">
              <span className="text-emerald-600">{monthlyOccupancyRate}% {isCustomRange ? `bandlik (${rangeTag})` : 'oylik bandlik'}</span>
              <span className="text-slate-300 font-normal">•</span>
              <span className="text-blue-600">O'rtacha narx: {averagePrice.toLocaleString()} so'm</span>
              <span className="text-slate-300 font-normal">•</span>
              <span className="text-purple-600">Sotilgan xonalar: {totalBandDays.toLocaleString()} ta <span className="text-purple-500/80 font-normal">[kuniga o'rtacha {avgDailyRooms} ta]</span></span>
            </p>
          </div>
          <div className="h-72 w-full mt-4">
            <ResponsiveContainer width="99%" height={280}>
              <AreaChart
                data={data.occupancyStats.map(item => ({
                  ...item,
                  percentage: (item.band !== null && ov?.totalRooms) ? parseFloat(((item.band / ov.totalRooms) * 100).toFixed(1)) : null,
                  avgPrice: item.avgPrice || 0
                }))}
                margin={{ top: 10, right: 10, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="colorPercentage" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.5}/>
                    <stop offset="95%" stopColor="#3b82f6" stopOpacity={0.02}/>
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={true} horizontal={true} />
                <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: '#64748b', fontSize: 11, fontWeight: 500 }} dy={10} />
                <YAxis
                  axisLine={false}
                  tickLine={false}
                  tick={{ fill: '#64748b', fontSize: 11, fontWeight: 500 }}
                  label={{ value: "Xonalar bo'yicha % bandlik", angle: -90, position: 'insideLeft', offset: -5, style: { textAnchor: 'middle', fill: '#475569', fontSize: 12, fontWeight: 600 } }}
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
                              <span className="text-slate-500 font-normal">({point.band} ta xona band)</span>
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
                                {pointAvgPrice.toLocaleString()} so'm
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
                  fill="url(#colorPercentage)"
                  connectNulls={false}
                  activeDot={{ r: 5, fill: '#3b82f6', stroke: '#fff', strokeWidth: 2 }}
                  dot={{ r: 3, fill: '#3b82f6', strokeWidth: 0 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Smenalar kassa hisoboti */}
      {['supervisor', 'director'].includes(user?.role) && data?.shiftReports?.length > 0 && (
        <div className="card mt-6">
          <h3 className="text-lg font-bold text-slate-900 tracking-tight mb-6 flex items-center gap-2">
            <ClipboardList size={20} className="text-primary-500" /> Smenalar bo'yicha kassa hisoboti
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-th">Sana</th>
                  <th className="table-th">Admin</th>
                  {user?.role !== 'director' && <th className="table-th">Filial</th>}
                  <th className="table-th text-right">Jami tushum</th>
                  <th className="table-th text-right">Naqd</th>
                  <th className="table-th text-right">Terminal</th>
                  <th className="table-th text-right">QR Code</th>
                  <th className="table-th text-right">Karta/Karta</th>
                  <th className="table-th text-right">Perechisleniya</th>
                  <th className="table-th text-right">Valyuta hisob</th>
                  <th className="table-th text-right">Chiqim</th>
                  <th className="table-th text-right font-bold text-emerald-600">Qoldiq kassa</th>
                </tr>
              </thead>
              <tbody>
                {paginatedShifts.map((sr) => (
                  <tr key={sr.id} className={`table-row ${sr.status === 'active' ? 'bg-emerald-50' : ''}`}>
                    <td className="table-td text-slate-600 font-medium">
                      <div className="flex items-center gap-2">
                        {format(new Date(sr.date), 'dd.MM.yyyy')}
                        <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider ${sr.shiftType === 'morning' ? 'bg-amber-50 text-amber-600 border border-amber-200' : 'bg-indigo-50 text-indigo-600 border border-indigo-200'}`}>
                          {sr.shiftType === 'morning' ? 'Kunduzgi' : 'Tungi'}
                        </span>
                        {sr.status === 'active' && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] uppercase font-bold tracking-wider bg-emerald-100 text-emerald-600 border border-emerald-200 animate-pulse">
                            Hali yopilmagan
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="table-td font-medium text-slate-800">{sr.adminName}</td>
                    {user?.role !== 'director' && <td className="table-td text-slate-600">{sr.branchName}</td>}
                    <td className="table-td text-right font-bold text-slate-900">{sr.totalIncome.toLocaleString()}</td>
                    <td className="table-td text-right text-slate-700">{(sr.totalIncome - sr.terminal - sr.qrcode - (sr.transfer || 0) - (sr.perechisleniya || 0) - (sr.valyuta_hisob || 0)).toLocaleString()}</td>
                    <td className="table-td text-right text-slate-700">{sr.terminal.toLocaleString()}</td>
                    <td className="table-td text-right text-slate-700">{sr.qrcode.toLocaleString()}</td>
                    <td className="table-td text-right text-slate-700">{(sr.transfer || 0).toLocaleString()}</td>
                    <td className="table-td text-right text-slate-700">{(sr.perechisleniya || 0).toLocaleString()}</td>
                    <td className="table-td text-right text-slate-700">{(sr.valyuta_hisob || 0).toLocaleString()}</td>
                    <td className="table-td text-right text-red-500">{sr.chiqim.toLocaleString()}</td>
                    <td className="table-td text-right font-bold text-emerald-600 bg-emerald-50">{sr.qoldiq.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-between mt-4 pt-4 border-t border-slate-100 gap-4">
              <span className="text-[13px] text-slate-600 font-medium">
                Jami <span className="text-slate-900">{shiftReports.length}</span> ta yozuvdan <span className="text-slate-900">{(shiftPage - 1) * itemsPerPage + 1}</span> - <span className="text-slate-900">{Math.min(shiftPage * itemsPerPage, shiftReports.length)}</span> ko'rsatilmoqda
              </span>
              <div className="flex gap-2">
                <button
                  onClick={() => setShiftPage(p => Math.max(1, p - 1))}
                  disabled={shiftPage === 1}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 disabled:opacity-50 hover:bg-slate-50 transition-colors text-sm font-medium"
                >
                  Oldingi
                </button>
                <div className="flex gap-1 items-center mx-1 sm:mx-2">
                  {[...Array(totalPages)].map((_, i) => (
                    <button
                      key={i + 1}
                      onClick={() => setShiftPage(i + 1)}
                      className={`w-8 h-8 rounded-lg text-sm font-medium transition-colors ${shiftPage === i + 1 ? 'bg-primary-500 text-white shadow-sm' : 'bg-white text-slate-700 hover:bg-slate-50 hover:text-primary-600 border border-slate-200'}`}
                    >
                      {i + 1}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setShiftPage(p => Math.min(totalPages, p + 1))}
                  disabled={shiftPage === totalPages}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 disabled:opacity-50 hover:bg-slate-50 transition-colors text-sm font-medium"
                >
                  Keyingi
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Branch Stats Table (owner, supervisor, director) */}
      {['owner', 'supervisor', 'director'].includes(user?.role) && data?.branchStats && (
        <div className="card mt-6">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Building2 size={20} className="text-primary-500" /> Filiallar bo'yicha {isCustomRange ? `${rangeTag} hisoboti` : 'oylik hisobot'}
            </h3>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-th text-left">Filial</th>
                  <th className="table-th text-right cursor-pointer group select-none" onClick={() => handleSort('totalIncome')}>
                    <div className="flex items-center justify-end gap-1">Jami tushum {renderSortIcon('totalIncome')}</div>
                  </th>
                  <th className="table-th text-right cursor-pointer group select-none" onClick={() => handleSort('additionalServices')}>
                    <div className="flex items-center justify-end gap-1">Qo'sh. xizmatlar {renderSortIcon('additionalServices')}</div>
                  </th>
                  <th className="table-th text-right cursor-pointer group select-none" onClick={() => handleSort('terminal')}>
                    <div className="flex items-center justify-end gap-1">Terminal {renderSortIcon('terminal')}</div>
                  </th>
                  <th className="table-th text-right cursor-pointer group select-none" onClick={() => handleSort('qrcode')}>
                    <div className="flex items-center justify-end gap-1">QrCode {renderSortIcon('qrcode')}</div>
                  </th>
                  <th className="table-th text-right cursor-pointer group select-none" onClick={() => handleSort('transfer')}>
                    <div className="flex items-center justify-end gap-1">Kartadan kartaga {renderSortIcon('transfer')}</div>
                  </th>
                  <th className="table-th text-right cursor-pointer group select-none" onClick={() => handleSort('perechisleniya')}>
                    <div className="flex items-center justify-end gap-1">Perechisleniya {renderSortIcon('perechisleniya')}</div>
                  </th>
                  <th className="table-th text-right cursor-pointer group select-none" onClick={() => handleSort('valyuta_hisob')}>
                    <div className="flex items-center justify-end gap-1">Valyuta hisob {renderSortIcon('valyuta_hisob')}</div>
                  </th>
                  <th className="table-th text-right text-red-500 cursor-pointer group select-none" onClick={() => handleSort('totalExpenses')}>
                    <div className="flex items-center justify-end gap-1">Xarajatlar {renderSortIcon('totalExpenses')}</div>
                  </th>
                  <th className="table-th text-right text-indigo-600 cursor-pointer group select-none" onClick={() => handleSort('inkassatsiyaAmount')}>
                    <div className="flex items-center justify-end gap-1">Inkassatsiya {renderSortIcon('inkassatsiyaAmount')}</div>
                  </th>
                  <th className="table-th text-right font-bold text-emerald-600 cursor-pointer group select-none" onClick={() => handleSort('balance')}>
                    <div className="flex items-center justify-end gap-1">Kassa qoldig'i (Ostatka) {renderSortIcon('balance')}</div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedBranchStats.map((bs, idx) => (
                  <tr key={bs.branch.id} className="table-row hover:bg-slate-50 transition-colors">
                    <td className="table-td font-medium text-slate-800">
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-md bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center text-[11px] font-bold">
                          {idx + 1}
                        </span>
                        {bs.branch.name}
                      </div>
                    </td>
                    <td className="table-td text-right font-bold text-slate-900">
                      {(bs.totalIncome || 0).toLocaleString()} <span className="text-xs font-normal text-slate-500">so'm</span>
                    </td>
                    <td className="table-td text-right text-slate-600">
                      {(bs.additionalServices || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right text-slate-600">
                      {(bs.terminal || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right text-slate-600">
                      {(bs.qrcode || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right text-slate-600">
                      {(bs.transfer || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right text-slate-600">
                      {(bs.perechisleniya || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right text-slate-600">
                      {(bs.valyuta_hisob || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right font-medium text-red-500">
                      {(bs.totalExpenses || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right font-medium text-indigo-600">
                      {(bs.inkassatsiyaAmount || 0).toLocaleString()}
                    </td>
                    <td className="table-td text-right font-bold text-emerald-600 bg-emerald-50/50">
                      {(bs.balance || 0).toLocaleString()} <span className="text-xs font-normal text-emerald-600/70">so'm</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Doimiy (takroriy) mijozlar salmog'i — faqat Owner uchun */}
      {isOwner && data?.guestLoyalty && (
        <div className="card mt-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
            <div>
              <h3 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
                <Users size={20} className="text-primary-500" /> Doimiy mijozlar salmog'i
                <span className="relative group inline-flex items-center">
                  <button
                    type="button"
                    className="text-slate-400 hover:text-primary-500 focus:text-primary-500 transition-colors p-0.5 rounded-full"
                    aria-label="Hisoblash qoidasi"
                  >
                    <Info size={16} />
                  </button>
                  <div className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute left-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 z-30 w-72 sm:w-80 p-3.5 rounded-xl bg-slate-900 text-slate-100 text-xs leading-relaxed shadow-xl border border-slate-700 font-normal">
                    <p className="font-bold text-white mb-1.5">Qanday hisoblanadi?</p>
                    <ul className="space-y-1 text-slate-300 list-disc pl-4">
                      <li>Faqat <b>tanlangan davr</b> ({isCustomRange ? rangeTag : `${months[month - 1]} ${year}`}) ichidagi tashriflar sanaladi (oylik ijarachilarsiz).</li>
                      <li><b>Doimiy (takroriy):</b> avval istalgan filialda kamida 1 marta kelgan mehmon (pasport / ID bo'yicha).</li>
                      <li><b>Yangi:</b> tizimda birinchi marta kelgan mehmon.</li>
                      <li>Oylik ijarachilar va bekor qilingan bronlar kiritilmaydi.</li>
                    </ul>
                  </div>
                </span>
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Ijarachilar hisobga olinmagan · {isCustomRange ? rangeTag : `${months[month - 1]} ${year}`}
              </p>
            </div>
            <div className="text-xs font-semibold text-slate-500">
              Jami tashriflar: <span className="text-slate-900 font-bold">{(data.guestLoyalty.totalVisits || 0).toLocaleString()} ta</span>
            </div>
          </div>

          {data.guestLoyalty.totalVisits === 0 ? (
            <div className="text-center py-6 text-sm text-slate-500">
              Tanlangan davr uchun kunlik mehmonlar ma'lumoti topilmadi
            </div>
          ) : (
            <div className="space-y-5">
              {/* 3 ta asosiy ko'rsatkich */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 rounded-xl border border-emerald-200/80 bg-emerald-50/60">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                      <UserCheck size={15} /> Doimiy (takroriy)
                    </span>
                    <span className="text-xs font-bold text-emerald-700 bg-white px-2 py-0.5 rounded-md border border-emerald-200/70">
                      {(data.guestLoyalty.repeatVisits || 0).toLocaleString()} ta
                    </span>
                  </div>
                  <p className="text-2xl font-extrabold text-emerald-700">{data.guestLoyalty.repeatPct}%</p>
                </div>

                <div className="p-4 rounded-xl border border-blue-200/80 bg-blue-50/60">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-blue-700 flex items-center gap-1.5">
                      <UserPlus size={15} /> Yangi mehmonlar
                    </span>
                    <span className="text-xs font-bold text-blue-700 bg-white px-2 py-0.5 rounded-md border border-blue-200/70">
                      {(data.guestLoyalty.newVisits || 0).toLocaleString()} ta
                    </span>
                  </div>
                  <p className="text-2xl font-extrabold text-blue-700">{data.guestLoyalty.newPct}%</p>
                </div>

                <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/70">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-slate-600 flex items-center gap-1.5">
                      <Users size={15} /> Jami tashriflar
                    </span>
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900">
                    {(data.guestLoyalty.totalVisits || 0).toLocaleString()} <span className="text-xs font-medium text-slate-500">ta</span>
                  </p>
                </div>
              </div>

              {/* 100% nisbat chiziqchasi */}
              <div>
                <div className="w-full h-3 rounded-full bg-blue-500/85 overflow-hidden flex">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, data.guestLoyalty.repeatPct || 0))}%` }}
                    title={`Doimiy: ${data.guestLoyalty.repeatPct}%`}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-semibold mt-1.5">
                  <span className="text-emerald-700 flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                    Doimiy: {data.guestLoyalty.repeatPct}% ({(data.guestLoyalty.repeatVisits || 0).toLocaleString()})
                  </span>
                  <span className="text-blue-700 flex items-center gap-1.5">
                    Yangi: {data.guestLoyalty.newPct}% ({(data.guestLoyalty.newVisits || 0).toLocaleString()})
                    <span className="w-2.5 h-2.5 rounded-full bg-blue-500 inline-block" />
                  </span>
                </div>
              </div>

              {/* Filiallar kesimida — default yopilgan accordion */}
              {!selectedBranch && data.guestLoyalty.byBranch?.length > 1 && (
                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setLoyaltyBranchesExpanded((prev) => !prev)}
                    className="w-full flex items-center justify-between py-2 px-3 rounded-xl bg-slate-50 hover:bg-slate-100/80 transition-colors text-xs font-semibold text-slate-700"
                  >
                    <span className="flex items-center gap-2">
                      <Building2 size={14} className="text-primary-500" />
                      Filiallar kesimida ({data.guestLoyalty.byBranch.length} ta filial)
                    </span>
                    <ChevronRight
                      size={16}
                      className={`text-slate-400 transition-transform duration-200 ${loyaltyBranchesExpanded ? 'rotate-90' : ''}`}
                    />
                  </button>

                  {loyaltyBranchesExpanded && (
                    <div className="overflow-x-auto mt-3">
                      <table className="w-full text-sm">
                        <thead>
                          <tr>
                            <th className="table-th">Filial</th>
                            <th className="table-th text-right">Jami</th>
                            <th className="table-th text-right">Doimiy</th>
                            <th className="table-th text-right">Yangi</th>
                            <th
                              className="table-th text-right cursor-pointer group select-none"
                              onClick={() => handleLoyaltySort('repeatPct')}
                            >
                              <div className="flex items-center justify-end gap-1">
                                Doimiy ulushi {renderLoyaltySortIcon('repeatPct')}
                              </div>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {sortedLoyaltyBranches.map((br) => (
                            <tr key={br.branchId} className="table-row">
                              <td className="table-td font-medium text-slate-800">{br.branchName}</td>
                              <td className="table-td text-right text-slate-600 font-medium">{br.totalVisits.toLocaleString()}</td>
                              <td className="table-td text-right font-semibold text-emerald-600">{br.repeatVisits.toLocaleString()}</td>
                              <td className="table-td text-right font-medium text-blue-600">{br.newVisits.toLocaleString()}</td>
                              <td className="table-td text-right">
                                <div className="inline-flex items-center gap-2.5 justify-end">
                                  <div className="w-20 h-1.5 rounded-full bg-blue-100 overflow-hidden hidden sm:block">
                                    <div
                                      className="h-full bg-emerald-500 rounded-full"
                                      style={{ width: `${Math.min(100, br.repeatPct)}%` }}
                                    />
                                  </div>
                                  <span className="font-bold text-emerald-700 min-w-[44px] text-right">{br.repeatPct}%</span>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Top 5 Admins */}
      {['owner', 'supervisor', 'director'].includes(user?.role) && data?.topAdmins?.length > 0 && (
        <div className="card mt-6">
          <h3 className="text-lg font-bold text-slate-900 tracking-tight mb-6 flex items-center gap-2">
            <TrendingUp size={20} className="text-primary-500" /> Eng ko'p savdo qilgan admin
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-th">Admin</th>
                  <th className="table-th">Filial</th>
                  <th className="table-th text-center">Smenalar soni</th>
                  <th className="table-th text-right">Jami tushum</th>
                </tr>
              </thead>
              <tbody>
                {data.topAdmins.map((ta, idx) => (
                  <tr key={ta.admin?.id || idx} className="table-row">
                    <td className="table-td font-medium text-slate-800">
                      <div className="flex items-center gap-3">
                        <span className="w-6 h-6 rounded-md bg-slate-100 border border-slate-200 text-slate-600 flex items-center justify-center text-[11px] font-bold">
                          {idx + 1}
                        </span>
                        {ta.admin?.name}
                      </div>
                    </td>
                    <td className="table-td text-slate-600">{ta.admin?.branch?.name || '—'}</td>
                    <td className="table-td text-center font-medium text-slate-700">{ta.shiftCount} ta</td>
                    <td className="table-td text-right">
                      <span className="font-bold text-emerald-600">{ta.totalIncome?.toLocaleString()}</span>
                      <span className="text-xs font-medium text-slate-600 ml-1.5">so'm</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Monthly Shifts */}
      {user?.role === 'admin' && data?.monthlyShifts?.length > 0 && (
        <div className="card">
          <div className="flex items-center justify-between mb-6">
            <h3 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
              <Clock size={20} className="text-primary-500" /> Oylik smenalar hisoboti
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr>
                  <th className="table-th">Admin</th>
                  <th className="table-th">Smena turi</th>
                  <th className="table-th">Boshlanish</th>
                  <th className="table-th">Tugash</th>
                  <th className="table-th text-right">Tushum</th>
                  <th className="table-th text-center">Bronlar</th>
                </tr>
              </thead>
              <tbody>
                {data.monthlyShifts.slice(0, 10).map((shift) => (
                  <tr key={shift.id} className="table-row">
                    <td className="table-td font-medium text-slate-800">{shift.admin?.name}</td>
                    <td className="table-td">
                      <span className={`px-2.5 py-1 rounded-md text-[11px] font-bold uppercase tracking-wider ${shift.shiftType === 'morning'
                        ? 'bg-yellow-50 text-yellow-600 border border-yellow-200'
                        : 'bg-blue-50 text-blue-600 border border-blue-200'
                        }`}>
                        {shift.shiftType === 'morning' ? 'Kunduzgi' : 'Tungi'}
                      </span>
                    </td>
                    <td className="table-td text-slate-600 font-medium text-xs">{format(new Date(shift.startTime), 'dd.MM, HH:mm')}</td>
                    <td className="table-td text-slate-600 font-medium text-xs">
                      {shift.endTime ? format(new Date(shift.endTime), 'dd.MM, HH:mm') : '—'}
                    </td>
                    <td className="table-td text-right font-bold text-emerald-600">
                      {shift.totalIncome.toLocaleString()}
                    </td>
                    <td className="table-td text-center text-slate-600 font-medium">{shift.totalBookings}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
