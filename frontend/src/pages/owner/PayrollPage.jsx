import { useState, useEffect } from 'react';
import api from '../../lib/api';
import { useAuth } from '../../contexts/AuthContext';
import toast from 'react-hot-toast';
import { 
  Download, Printer, Filter, Wallet, CheckCircle, Search, 
  TrendingUp, TrendingDown, DollarSign, X, Trash2, Loader2,
  Users, Award, Building2, BedDouble, HelpCircle, Info, Sparkles, RefreshCw,
  ArrowUp, ArrowDown, ArrowUpDown
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { formatNumberInput, parseNumberInput } from '../../lib/formatters';

export default function PayrollPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('staff'); // 'staff' | 'director_kpi'
  const [branches, setBranches] = useState([]);
  const [filterBranch, setFilterBranch] = useState('');

  const currentMonth = new Date().toISOString().slice(0, 7); // 'YYYY-MM'
  const [filterMonth, setFilterMonth] = useState(currentMonth);

  // Staff Payroll state
  const [report, setReport] = useState([]);
  const [dailyWorkers, setDailyWorkers] = useState({ total: 0, count: 0 });
  const [loading, setLoading] = useState(true);

  // Director KPI state
  const [kpiData, setKpiData] = useState(null);
  const [kpiLoading, setKpiLoading] = useState(false);
  const [kpiBranchFilter, setKpiBranchFilter] = useState('');
  const [kpiSortConfig, setKpiSortConfig] = useState({ key: null, direction: 'desc' });

  const handleKpiSort = (key) => {
    setKpiSortConfig((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc'
    }));
  };

  const renderKpiSortIcon = (key) => {
    if (kpiSortConfig.key !== key) {
      return <ArrowUpDown size={14} className="text-slate-400 opacity-50 group-hover:opacity-100 transition-opacity shrink-0" />;
    }
    return kpiSortConfig.direction === 'asc'
      ? <ArrowUp size={14} className="text-indigo-600 shrink-0" />
      : <ArrowDown size={14} className="text-indigo-600 shrink-0" />;
  };

  const getSortedKpiBranches = (branchesList = []) => {
    if (!kpiSortConfig.key) return branchesList;
    const { key, direction } = kpiSortConfig;
    const dir = direction === 'asc' ? 1 : -1;
    return [...branchesList].sort((a, b) => {
      if (key === 'branchName') {
        return (a.branch?.name || '').localeCompare(b.branch?.name || '') * dir;
      }
      const getVal = (item) => {
        if (key === 'totalPaidRevenue') return item.metrics.totalPaidRevenue ?? item.metrics.totalRoomRevenue ?? 0;
        return item.metrics[key] ?? 0;
      };
      return (getVal(a) - getVal(b)) * dir;
    });
  };

  const [showFinanceModal, setShowFinanceModal] = useState(false);
  const [financeUser, setFinanceUser] = useState(null);

  useEffect(() => {
    fetchBranches();
  }, [user]);

  useEffect(() => {
    if (activeTab === 'staff') {
      fetchPayroll();
    } else {
      fetchDirectorKpi();
    }
  }, [filterBranch, filterMonth, activeTab, kpiBranchFilter]);

  const fetchBranches = async () => {
    if (user?.role === 'owner' || user?.role === 'director') {
      try {
        const res = await api.get('/branches');
        const bList = res.data.data || [];
        setBranches(bList);
        if (user?.role === 'director' && user?.branchId) {
          setFilterBranch(String(user.branchId));
          setKpiBranchFilter(String(user.branchId));
        } else if (bList.length > 0 && !filterBranch) {
          setFilterBranch(String(bList[0].id));
        }
      } catch (err) {
        console.error(err);
      }
    }
  };

  const fetchPayroll = async () => {
    if (!filterBranch && user?.role === 'owner') {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get(`/payroll`, {
        params: { branchId: filterBranch, month: filterMonth }
      });
      setReport(res.data.data || []);
      setDailyWorkers(res.data.dailyWorkers || { total: 0, count: 0 });
    } catch (err) {
      toast.error('Oylik hisobotini yuklashda xatolik');
    } finally {
      setLoading(false);
    }
  };

  const fetchDirectorKpi = async () => {
    setKpiLoading(true);
    try {
      const res = await api.get('/payroll/director-kpi', {
        params: {
          month: filterMonth,
          branchId: user?.role === 'director' ? user.branchId : (kpiBranchFilter || undefined)
        }
      });
      setKpiData(res.data.data);
    } catch (err) {
      console.error(err);
      toast.error("Direktorlar KPI ma'lumotlarini yuklashda xatolik");
    } finally {
      setKpiLoading(false);
    }
  };

  const openFinanceModal = (userObj) => {
    setFinanceUser(userObj);
    setShowFinanceModal(true);
  };

  const closeFinanceModal = (shouldRefresh) => {
    setShowFinanceModal(false);
    setFinanceUser(null);
    if (shouldRefresh) {
      if (activeTab === 'staff') fetchPayroll();
      else fetchDirectorKpi();
    }
  };

  const exportExcel = () => {
    if (!report || report.length === 0) return toast.error('Ma\'lumot yo\'q');

    const dataToExport = report.map((item, idx) => ({
      "T/r": idx + 1,
      "F.I.O": item.user.name,
      "Lavozim": item.user.role,
      "Kunduzgi smena": item.stats.dayShifts,
      "Tungi smena": item.stats.nightShifts,
      "Sutkalik smena": item.stats.dailyShifts || 0,
      "Kassa tushumi (so'm)": item.stats.totalShiftIncome,
      "KPI (%)": item.user.kpiPercentage || 0,
      "Asosiy oylik (so'm)": item.stats.baseSalary,
      "KPI daromadi (so'm)": item.stats.kpiEarnings,
      "Bonuslar (so'm)": item.stats.totalBonuses,
      "Avans (so'm)": item.stats.totalAdvances,
      "Avans olingan sana": item.stats.advanceDates && item.stats.advanceDates.length > 0 ? item.stats.advanceDates.join(', ') : '',
      "Ushlanmalar (so'm)": item.stats.totalAdvances + item.stats.totalPenalties,
      "Berilgan maosh (so'm)": item.stats.totalPaid,
      "Qoldiq (so'm)": item.stats.totalPayable,
      "Jami hisoblangan oylik (so'm)": item.stats.totalEarned
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wscols = [
      { wch: 5 }, { wch: 30 }, { wch: 15 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 10 },
      { wch: 20 }, { wch: 20 }, { wch: 15 }, { wch: 15 }, { wch: 20 }, { wch: 15 }, { wch: 20 }, { wch: 20 }, { wch: 30 }
    ];
    ws['!cols'] = wscols;

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Oylik Hisobot");
    XLSX.writeFile(wb, `Oylik_Hisobot_${filterMonth}.xlsx`);
  };

  const exportKpiExcel = () => {
    if (!kpiData || !kpiData.branches || kpiData.branches.length === 0) {
      return toast.error("Eksport qilish uchun ma'lumot yo'q");
    }

    const dataToExport = kpiData.branches.map((item, idx) => ({
      "T/r": idx + 1,
      "Filial": item.branch.name,
      "Direktor": item.branch.directors?.map(d => d.name).join(', ') || "Biriktirilmagan",
      "Xonalar soni": item.metrics.totalRooms,
      "Baholangan kun": item.metrics.daysEvaluated,
      "Mavjud sig'im (xona-kun)": item.metrics.capacityRoomNights,
      "Sotilgan xonalar (ta)": item.metrics.soldRoomNights,
      "Kunlik o'rtacha sotuv (ta)": item.metrics.avgDailySoldRooms,
      "Bandlik (Zagruzka %)": `${item.metrics.occupancyRate}%`,
      "ADR (O'rtacha narx, so'm)": item.metrics.adr,
      "Jami tushum (Kassa, so'm)": item.metrics.totalPaidRevenue || item.metrics.totalRoomRevenue,
      "RevPAR (1 xonaga to'g'ri kelgan daromad, so'm)": item.metrics.revPar
    }));

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Direktorlar KPI (RevPAR)");
    XLSX.writeFile(wb, `Direktorlar_KPI_RevPAR_${filterMonth}.xlsx`);
  };

  const handlePrint = () => {
    window.print();
  };

  const totalShiftIncomeSum = report.reduce((sum, item) => sum + (item.stats.totalShiftIncome || 0), 0);
  const totalBaseSalarySum = report.reduce((sum, item) => sum + (item.stats.baseSalary || 0), 0);
  const totalKpiEarningsSum = report.reduce((sum, item) => sum + (item.stats.kpiEarnings || 0), 0);
  const totalBonusesSum = report.reduce((sum, item) => sum + (item.stats.totalBonuses || 0), 0);
  const totalPenaltiesSum = report.reduce((sum, item) => sum + (item.stats.totalPenalties || 0), 0);
  const totalAdvancesSum = report.reduce((sum, item) => sum + (item.stats.totalAdvances || 0), 0);
  const totalPayableSum = report.reduce((sum, item) => sum + (item.stats.totalPayable || 0), 0);
  const totalEarnedSum = report.reduce((sum, item) => sum + (item.stats.totalEarned || 0), 0);
  
  const [year, monthNum] = filterMonth.split('-');
  const months = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentabr', 'Oktabr', 'Noyabr', 'Dekabr'];
  const monthName = months[parseInt(monthNum, 10) - 1];
  const branchName = branches.find(b => String(b.id) === String(filterBranch))?.name || 'Barcha filiallar';

  return (
    <div className="p-4 sm:p-8 space-y-6">

      {/* Print View Only (Staff Payroll) */}
      <div className="hidden print:block print-area p-8 text-black bg-white min-h-screen font-sans">
        <h1 className="text-2xl font-bold mb-1 uppercase text-center text-[#2f5597] tracking-wide">
          FAMILY HOTELS ({branchName})
        </h1>
        <div className="w-full flex justify-center mb-6">
          <p className="text-center font-bold text-[#4472c4] italic border-b border-[#8faadc] inline-block px-10 pb-1 uppercase text-sm">
            oylik maoshni olganligi to'g'risida blank
          </p>
        </div>

        <div className="mb-4 space-y-4 ml-10">
          <div className="flex items-center gap-2 font-semibold text-lg border-b border-black inline-block pr-10 pb-1">
            <span role="img" aria-label="calendar">📅</span> Oy: <span className="underline decoration-dotted">{monthName}. {year} uchun</span>
          </div>
        </div>

        <table className="w-full border-collapse mb-10 text-sm mt-6 mx-auto" style={{ maxWidth: '95%' }}>
          <thead>
            <tr className="bg-white">
              <th className="border border-black p-2 font-bold w-10 text-center">№</th>
              <th className="border border-black p-2 font-bold text-center">Xodimning<br/>F.I.Sh.</th>
              <th className="border border-black p-2 font-bold text-center">Lavozimi</th>
              <th className="border border-black p-2 font-bold text-center">Avans<br/>Summa<br/>(so'm)</th>
              <th className="border border-black p-2 font-bold text-center">Olingan<br/>sana</th>
              <th className="border border-black p-2 font-bold text-center">Xodim<br/>imzosi</th>
              <th className="border border-black p-2 font-bold text-center">Ostatok<br/>oylik<br/>summa</th>
              <th className="border border-black p-2 font-bold text-center">Olingan<br/>sana</th>
              <th className="border border-black p-2 font-bold text-center w-24">Xodim<br/>imzosi</th>
            </tr>
          </thead>
          <tbody>
            {report.map((item, idx) => (
              <tr key={item.user.id}>
                <td className="border border-black p-2 text-center font-medium">{idx + 1}</td>
                <td className="border border-black p-2 font-semibold text-center">{item.user.name}</td>
                <td className="border border-black p-2 text-center capitalize font-medium">{item.user.role}</td>
                <td className="border border-black p-2 text-right font-medium pr-4">{item.stats.totalAdvances ? item.stats.totalAdvances.toLocaleString('ru-RU') : ''}</td>
                <td className="border border-black p-2 text-center text-xs font-medium">
                  {item.stats.advanceDates && item.stats.advanceDates.length > 0 ? item.stats.advanceDates.join(', ') : ''}
                </td>
                <td className="border border-black p-2"></td>
                <td className="border border-black p-2 text-right font-semibold text-sm pr-4">{item.stats.totalPayable ? item.stats.totalPayable.toLocaleString('ru-RU') : ''}</td>
                <td className="border border-black p-2 text-center text-xs font-medium">
                  {item.stats.salaryPaymentDates && item.stats.salaryPaymentDates.length > 0 ? item.stats.salaryPaymentDates.join(', ') : ''}
                </td>
                <td className="border border-black p-2"></td>
              </tr>
            ))}
            <tr className="bg-white font-bold text-sm">
              <td colSpan="3" className="border border-black p-2 text-right pr-4">Jami:</td>
              <td className="border border-black p-2 text-right pr-4">{totalAdvancesSum ? totalAdvancesSum.toLocaleString('ru-RU') : ''}</td>
              <td colSpan="2" className="border border-black p-2"></td>
              <td className="border border-black p-2 text-right pr-4">{totalPayableSum ? totalPayableSum.toLocaleString('ru-RU') : ''}</td>
              <td colSpan="2" className="border border-black p-2"></td>
            </tr>
          </tbody>
        </table>

        <div className="mt-8 space-y-6 text-lg font-medium ml-10">
          <div className="flex items-center gap-2">
            <span role="img" aria-label="pin" className="text-xl">📌</span> Oylik maoshni berish uchun mas'ul shaxs:
          </div>
          <div className="flex items-center gap-2 ml-8">
            <span className="underline decoration-black underline-offset-4">F.I.Sh.:</span> <div className="border-b border-black flex-1 max-w-sm ml-2"></div>
          </div>
          <div className="flex items-center gap-2 ml-8">
            <span className="underline decoration-black underline-offset-4">Lavozimi:</span> <div className="border-b border-black flex-1 max-w-sm ml-2"></div>
          </div>
          <div className="flex items-center gap-2 ml-8">
            <span className="underline decoration-black underline-offset-4">Imzo:</span> <div className="border-b border-black flex-1 max-w-sm ml-2"></div>
          </div>
        </div>
      </div>

      {/* Screen View */}
      <div className="print:hidden space-y-6">
        
        {/* Top Header */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight flex items-center gap-3">
              <Wallet className="text-emerald-500" size={32} /> 
              {activeTab === 'staff' ? 'Oylik maosh' : 'Direktorlar KPI'}
            </h1>
            <p className="text-slate-600 mt-1">
              {activeTab === 'staff' 
                ? "Xodimlarning oylik maoshlari va jarimalarni boshqarish" 
                : "Filial direktorlari unumdorligini RevPAR, Bandlik va ADR ko'rsatkichlari bo'yicha tahlil qilish"}
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {activeTab === 'staff' && user?.role === 'owner' && (
              <>
                <button onClick={exportExcel} className="btn-secondary flex items-center gap-2">
                  <Download size={18} /> <span className="hidden sm:inline">Excel</span>
                </button>
                <button onClick={handlePrint} className="btn-secondary flex items-center gap-2">
                  <Printer size={18} /> <span className="hidden sm:inline">Chop etish</span>
                </button>
              </>
            )}

            {activeTab === 'director_kpi' && user?.role === 'owner' && (
              <>
                <button onClick={exportKpiExcel} className="btn-secondary flex items-center gap-2">
                  <Download size={18} /> <span className="hidden sm:inline">KPI Excel</span>
                </button>
                <button 
                  onClick={fetchDirectorKpi} 
                  className="btn-secondary flex items-center gap-2 text-slate-700 hover:text-slate-900"
                  title="Qayta yuklash"
                >
                  <RefreshCw size={18} className={kpiLoading ? 'animate-spin text-emerald-500' : ''} />
                  <span className="hidden sm:inline">Yangilash</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Tab Navigation (FAQAT Owner uchun) */}
        {user?.role === 'owner' && (
          <div className="flex items-center gap-2 p-1.5 bg-slate-100/90 border border-slate-200 rounded-2xl w-fit shadow-inner">
            <button
              type="button"
              onClick={() => setActiveTab('staff')}
              className={`flex items-center gap-2.5 px-5 py-2.5 rounded-xl font-semibold text-sm transition-all duration-200 ${
                activeTab === 'staff'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Users size={18} className={activeTab === 'staff' ? 'text-indigo-600' : 'text-slate-400'} />
              <span>Xodimlar oyligi</span>
              <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
                activeTab === 'staff' ? 'bg-indigo-50 text-indigo-700' : 'bg-slate-200 text-slate-600'
              }`}>
                {report?.length || 0}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('director_kpi')}
              className={`flex items-center gap-2.5 px-5 py-2.5 rounded-xl font-semibold text-sm transition-all duration-200 ${
                activeTab === 'director_kpi'
                  ? 'bg-white text-slate-900 shadow-sm border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Award size={18} className={activeTab === 'director_kpi' ? 'text-emerald-600' : 'text-slate-400'} />
              <span>Direktorlar KPI</span>
            </button>
          </div>
        )}

        {/* TAB 1: XODIMLAR OYLIGI */}
        {activeTab === 'staff' && (
          <div className="space-y-6">
            {/* Filters */}
            <div className="bg-white shadow-sm border border-slate-200 rounded-2xl p-4 flex flex-wrap gap-4 items-center">
              <div className="flex items-center gap-2 text-slate-800">
                <Filter size={18} className="text-emerald-500" />
                <span className="font-semibold text-sm">Filtrlar:</span>
              </div>

              {(user?.role === 'owner' || user?.role === 'director') && (
                <select
                  className="input-field max-w-[220px]"
                  value={filterBranch}
                  onChange={e => setFilterBranch(e.target.value)}
                >
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              )}

              <div className="flex items-center relative">
                <input
                  type="month"
                  className="input-field cursor-pointer font-medium text-slate-800"
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  onClick={(e) => e.target.showPicker && e.target.showPicker()}
                />
              </div>

              <div className="ml-auto text-xs text-slate-500 font-medium hidden sm:block">
                Oy: <strong className="text-slate-800">{monthName} {year}</strong>
              </div>
            </div>

            {/* Staff Report Table */}
            <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl">
              <div className="overflow-x-auto custom-scrollbar">
                {loading ? (
                  <div className="p-16 text-center flex flex-col items-center text-slate-600">
                    <div className="w-10 h-10 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin mb-4" />
                    <p className="font-medium text-sm">Oylik hisobot hisoblanmoqda...</p>
                  </div>
                ) : report.length === 0 ? (
                  <div className="p-16 text-center text-slate-500">
                    <Search size={48} className="mx-auto mb-4 opacity-20" />
                    <p className="text-base font-medium">Bu oy uchun xodimlar ma'lumoti topilmadi</p>
                  </div>
                ) : (
                  <table className="w-full">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="table-th text-left">Xodim</th>
                        <th className="table-th text-center">Ish kunlari / Smenalar</th>
                        <th className="table-th text-right">Kassa Tushumi</th>
                        <th className="table-th text-right border-l border-slate-200 bg-indigo-50/50 text-indigo-700">Asosiy Oylik</th>
                        <th className="table-th text-right border-l border-slate-200 bg-indigo-50/50 text-indigo-700">KPI Daromadi</th>
                        <th className="table-th text-right border-l border-slate-200 bg-emerald-50/50 text-emerald-700">Bonus</th>
                        <th className="table-th text-right border-l border-slate-200 bg-red-50/50 text-red-700">Jarima</th>
                        <th className="table-th text-right border-l border-slate-200 bg-orange-50/50 text-orange-700">Avans</th>
                        <th className="table-th text-right border-l border-slate-200 bg-emerald-100/50 text-emerald-800 font-bold">Qoldiq</th>
                        <th className="table-th text-right border-l border-slate-200 bg-blue-100/50 text-blue-800 font-bold">Jami hisoblangan oylik</th>
                        <th className="table-th text-center border-l border-slate-200">Boshqaruv</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {report.map((item) => (
                        <tr key={item.user.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="table-td">
                            <div className="flex flex-col max-w-[200px]">
                              <span className="font-bold text-slate-900">{item.user.name}</span>
                              <span className="text-[10px] text-slate-500 uppercase tracking-wider font-semibold mt-0.5">{item.user.role}</span>
                            </div>
                          </td>
                          <td className="table-td text-center">
                            <div className="flex flex-col gap-1 text-xs items-center">
                              {item.stats.attendances > 0 && (
                                <span className="text-blue-600 font-medium" title="Davomat">🟢 {item.stats.attendances} kun kelgan</span>
                              )}
                              
                              {item.stats.cleanedRoomsCount > 0 && (
                                <span className="text-purple-600 font-medium" title="Tozalangan xonalar">🧽 {item.stats.cleanedRoomsCount} ta xona</span>
                              )}

                              {(item.stats.dayShifts > 0 || item.stats.nightShifts > 0 || item.stats.dailyShifts > 0) && (
                                <div className="flex gap-2 justify-center flex-wrap">
                                  {item.stats.dayShifts > 0 && <span className="text-amber-600 font-medium" title="Kunduzgi smena">☀️ {item.stats.dayShifts}</span>}
                                  {item.stats.nightShifts > 0 && <span className="text-indigo-600 font-medium" title="Tungi smena">🌙 {item.stats.nightShifts}</span>}
                                  {item.stats.dailyShifts > 0 && <span className="text-emerald-600 font-medium" title="Sutkalik smena">🕒 {item.stats.dailyShifts} sutka</span>}
                                </div>
                              )}

                              {!item.stats.attendances && !item.stats.cleanedRoomsCount && !item.stats.dayShifts && !item.stats.nightShifts && !item.stats.dailyShifts && (
                                <span className="text-slate-400 text-xs">{item.user.salaryType === 'static' ? 'Statik oylik' : '—'}</span>
                              )}
                            </div>
                          </td>
                          <td className="table-td text-right font-mono text-sm text-slate-800">
                            {item.stats.totalShiftIncome > 0 ? item.stats.totalShiftIncome.toLocaleString() : '-'}
                          </td>

                          <td className="table-td text-right border-l border-slate-200">
                            <div className="flex flex-col items-end">
                              <span className="text-sm font-bold text-indigo-900">
                                {item.stats.baseSalary.toLocaleString()}
                              </span>
                              {item.user.appliedFixedSalary && (
                                <span className="text-[9px] text-slate-500 max-w-[120px] text-right mt-0.5" title={`Filial tushumi bo'yicha maxsus fiksa oylik belgilangan`}>
                                  (Maxsus Fiksa)
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="table-td text-right border-l border-slate-200">
                            {item.stats.kpiEarnings > 0 ? (
                              <div className="flex flex-col items-end">
                                <span className="text-sm font-semibold text-emerald-600">
                                  {item.stats.kpiEarnings.toLocaleString()}
                                </span>
                                {item.user.appliedKpiThreshold ? (
                                  <span className="text-[9px] text-slate-500 max-w-[120px] text-right mt-0.5" title={`Filialning umumiy kassasi: ${item.user.branchTotalIncomeForKpi?.toLocaleString()} so'm\nBelgilangan KPI qadam: ${item.user.appliedKpiThreshold?.toLocaleString()} so'm = ${item.user.kpiPercentage}%`}>
                                    (Tushum {item.user.branchTotalIncomeForKpi >= 1000000 ? (item.user.branchTotalIncomeForKpi/1000000).toFixed(1)+'M' : item.user.branchTotalIncomeForKpi} ➔ {item.user.kpiPercentage}%)
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-500 mt-0.5">({item.user.kpiPercentage}%)</span>
                                )}
                              </div>
                            ) : (
                              <div className="flex flex-col items-end">
                                <span className="text-slate-400 text-sm">—</span>
                                {item.user.appliedFixedSalary ? (
                                  <span className="text-[9px] text-slate-500 max-w-[120px] text-right mt-0.5">
                                    (Maxsus fiksa qo'llanildi)
                                  </span>
                                ) : item.user.appliedKpiThreshold === null && item.user.branchTotalIncomeForKpi > 0 && item.user.role === 'admin' && (
                                  <span className="text-[9px] text-slate-500 max-w-[120px] text-right mt-0.5">
                                    (KPI rejasiga yetilmadi)
                                  </span>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="table-td text-right border-l border-slate-200">
                            {item.stats.totalBonuses > 0 ? (
                              <span className="text-sm font-semibold text-emerald-600">
                                +{item.stats.totalBonuses.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-sm">—</span>
                            )}
                          </td>

                          <td className="table-td text-right border-l border-slate-200">
                            {item.stats.totalPenalties > 0 ? (
                              <span className="text-sm font-semibold text-red-600">
                                -{item.stats.totalPenalties.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-sm">—</span>
                            )}
                          </td>

                          <td className="table-td text-right border-l border-slate-200">
                            {item.stats.totalAdvances > 0 ? (
                              <span className="text-sm font-semibold text-orange-600">
                                -{item.stats.totalAdvances.toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-slate-400 text-sm">—</span>
                            )}
                          </td>

                          <td className="table-td text-right border-l border-slate-200 bg-emerald-50/40">
                            <span className="text-base font-bold text-emerald-700">
                              {item.stats.totalPayable.toLocaleString()}
                            </span>
                          </td>

                          <td className="table-td text-right border-l border-slate-200 bg-blue-50/40">
                            <span className="text-base font-bold text-blue-700">
                              {(item.stats.totalEarned || 0).toLocaleString()}
                            </span>
                          </td>

                          <td className="table-td text-center border-l border-slate-200">
                            <button
                              onClick={() => openFinanceModal(item.user)}
                              title="Moliya"
                              className="p-2 text-indigo-600 hover:text-white bg-indigo-50 hover:bg-indigo-600 rounded-xl transition-colors flex items-center justify-center mx-auto shadow-sm"
                            >
                              <DollarSign size={18} />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {/* Statik qator: Kunlik ishchilar (Xarajatlar bo'limidan) */}
                      <tr className="bg-amber-50/40 hover:bg-amber-50/70 transition-colors">
                        <td className="table-td">
                          <div className="flex flex-col max-w-[200px]">
                            <span className="font-bold text-slate-900">Kunlik ishchilar</span>
                            <span className="text-[10px] text-amber-700 uppercase tracking-wider font-semibold mt-0.5">Xarajatlardan</span>
                          </div>
                        </td>
                        <td className="table-td text-center">
                          <span className="text-xs font-medium text-amber-700">
                            {dailyWorkers.count > 0 ? `${dailyWorkers.count} ta to'lov` : '—'}
                          </span>
                        </td>
                        <td className="table-td text-right text-slate-400 text-sm">—</td>
                        <td className="table-td text-right border-l border-slate-200 text-slate-400 text-sm">—</td>
                        <td className="table-td text-right border-l border-slate-200 text-slate-400 text-sm">—</td>
                        <td className="table-td text-right border-l border-slate-200 text-slate-400 text-sm">—</td>
                        <td className="table-td text-right border-l border-slate-200 text-slate-400 text-sm">—</td>
                        <td className="table-td text-right border-l border-slate-200 text-slate-400 text-sm">—</td>
                        <td className="table-td text-right border-l border-slate-200 bg-emerald-50/40 text-slate-400 text-sm">—</td>
                        <td className="table-td text-right border-l border-slate-200 bg-blue-50/40">
                          <span className="text-base font-bold text-blue-700">
                            {(dailyWorkers.total || 0).toLocaleString()}
                          </span>
                        </td>
                        <td className="table-td text-center border-l border-slate-200 text-slate-400 text-sm">—</td>
                      </tr>
                    </tbody>
                    <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-300">
                      <tr>
                        <td className="table-td text-left font-bold text-slate-900">
                          Jami ({report.length} xodim):
                        </td>
                        <td className="table-td text-center text-slate-500">—</td>
                        <td className="table-td text-right font-mono text-sm text-slate-900">
                          {totalShiftIncomeSum > 0 ? totalShiftIncomeSum.toLocaleString() : '0'}
                        </td>
                        <td className="table-td text-right border-l border-slate-200 text-indigo-900 font-bold">
                          {totalBaseSalarySum.toLocaleString()}
                        </td>
                        <td className="table-td text-right border-l border-slate-200 text-emerald-800 font-bold">
                          {totalKpiEarningsSum.toLocaleString()}
                        </td>
                        <td className="table-td text-right border-l border-slate-200 text-emerald-800 font-bold">
                          {totalBonusesSum.toLocaleString()}
                        </td>
                        <td className="table-td text-right border-l border-slate-200 text-red-800 font-bold">
                          {totalPenaltiesSum.toLocaleString()}
                        </td>
                        <td className="table-td text-right border-l border-slate-200 text-orange-800 font-bold">
                          {totalAdvancesSum.toLocaleString()}
                        </td>
                        <td className="table-td text-right border-l border-slate-200 bg-emerald-100/60 text-emerald-900 font-bold text-base">
                          {totalPayableSum.toLocaleString()}
                        </td>
                        <td className="table-td text-right border-l border-slate-200 bg-blue-100/60 text-blue-900 font-bold text-base">
                          {totalEarnedSum.toLocaleString()}
                        </td>
                        <td className="table-td text-center border-l border-slate-200">—</td>
                      </tr>
                      <tr className="bg-blue-50/70 border-t border-slate-300">
                        <td colSpan={9} className="table-td text-left text-xs sm:text-sm font-bold text-slate-900">
                          Xodimlar: {totalEarnedSum.toLocaleString()} + Kunlik ishchilar: {(dailyWorkers.total || 0).toLocaleString()}:
                        </td>
                        <td className="table-td text-right border-l border-slate-200 bg-blue-200/70 text-blue-950 font-extrabold text-base">
                          {(totalEarnedSum + (dailyWorkers.total || 0)).toLocaleString()}
                        </td>
                        <td className="table-td text-center border-l border-slate-200">—</td>
                      </tr>
                    </tfoot>
                  </table>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DIREKTORLAR KPI & RevPAR TAHLILI (1-BOSQICH) */}
        {activeTab === 'director_kpi' && (
          <div className="space-y-6">
            
            {/* Filters & Controls */}
            <div className="bg-white shadow-sm border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2 text-slate-800">
                <Filter size={18} className="text-emerald-500" />
                <span className="font-semibold text-sm">Filtr:</span>
              </div>

              {user?.role === 'owner' && (
                <select
                  className="input-field max-w-[240px]"
                  value={kpiBranchFilter}
                  onChange={e => setKpiBranchFilter(e.target.value)}
                >
                  <option value="">Barcha filiallar (Kompaniya)</option>
                  {branches.map(b => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              )}

              <div className="flex items-center relative">
                <input
                  type="month"
                  className="input-field cursor-pointer font-medium text-slate-800"
                  value={filterMonth}
                  onChange={(e) => setFilterMonth(e.target.value)}
                  onClick={(e) => e.target.showPicker && e.target.showPicker()}
                />
              </div>

              {kpiData && (
                <div className="flex items-center gap-2 text-xs font-semibold px-3.5 py-2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl">
                  <span>📅 Baholangan davr:</span>
                  <strong className="text-emerald-900">{kpiData.daysEvaluated} / {kpiData.daysInMonth} kun</strong>
                  {kpiData.isCurrentMonth && <span className="text-[10px] bg-emerald-200/80 px-1.5 py-0.5 rounded text-emerald-900 font-bold">(Joriy oy)</span>}
                </div>
              )}
            </div>

            {/* KPI Detailed Branches Table & Mobile Responsive View */}
            {kpiLoading ? (
              <div className="p-12 text-center flex flex-col items-center text-slate-600 bg-white border border-slate-200 rounded-2xl shadow-sm">
                <div className="w-10 h-10 border-4 border-emerald-500/30 border-t-emerald-500 rounded-full animate-spin mb-4" />
                <p className="font-medium text-sm">Direktorlar KPI va RevPAR ko'rsatkichlari hisoblanmoqda...</p>
              </div>
            ) : kpiData && (
              <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-xl">
                <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                      <Building2 className="text-indigo-600" size={20} />
                      Filiallar bo'yicha KPI ko'rsatkichlari jadvali
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Har bir filial uchun bandlik, ADR va RevPAR hisob-kitobi
                    </p>
                  </div>

                  <span className="text-xs font-semibold px-3 py-1 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg">
                    Ko'rsatkichlar soni: {kpiData.branches.length} ta filial
                  </span>
                </div>

                {/* Desktop & Laptop Table (7 Compact Columns - No Horizontal Scroll) */}
                <div className="hidden sm:block overflow-hidden">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-100/80 border-b border-slate-200 text-xs font-bold text-slate-700 uppercase tracking-wider">
                        <th onClick={() => handleKpiSort('branchName')} className="py-3.5 px-4 text-left cursor-pointer select-none group hover:bg-slate-200/60 transition-colors">
                          <div className="flex items-center gap-1.5">
                            <span>Filial & Mas'ul Direktor</span>
                            {renderKpiSortIcon('branchName')}
                          </div>
                        </th>
                        <th onClick={() => handleKpiSort('totalRooms')} className="py-3.5 px-3 text-center cursor-pointer select-none group hover:bg-slate-200/60 transition-colors">
                          <div className="flex items-center justify-center gap-1.5">
                            <span>Sig'im (Xonalar)</span>
                            {renderKpiSortIcon('totalRooms')}
                          </div>
                        </th>
                        <th onClick={() => handleKpiSort('soldRoomNights')} className="py-3.5 px-3 text-center cursor-pointer select-none group hover:bg-slate-200/60 transition-colors">
                          <div className="flex items-center justify-center gap-1.5">
                            <span>Sotilgan Xonalar</span>
                            {renderKpiSortIcon('soldRoomNights')}
                          </div>
                        </th>
                        <th onClick={() => handleKpiSort('occupancyRate')} className="py-3.5 px-3 text-center bg-emerald-50/70 text-emerald-900 cursor-pointer select-none group hover:bg-emerald-100/70 transition-colors">
                          <div className="flex items-center justify-center gap-1.5">
                            <span>Bandlik</span>
                            {renderKpiSortIcon('occupancyRate')}
                          </div>
                        </th>
                        <th onClick={() => handleKpiSort('adr')} className="py-3.5 px-3 text-right bg-sky-50/70 text-sky-900 cursor-pointer select-none group hover:bg-sky-100/70 transition-colors">
                          <div className="flex items-center justify-end gap-1.5">
                            <span>O'rtacha Narx (ADR)</span>
                            {renderKpiSortIcon('adr')}
                          </div>
                        </th>
                        <th onClick={() => handleKpiSort('totalPaidRevenue')} className="py-3.5 px-3 text-right bg-amber-50/70 text-amber-900 cursor-pointer select-none group hover:bg-amber-100/70 transition-colors">
                          <div className="flex items-center justify-end gap-1.5">
                            <span>Jami Tushum</span>
                            {renderKpiSortIcon('totalPaidRevenue')}
                          </div>
                        </th>
                        <th onClick={() => handleKpiSort('revPar')} className="py-3.5 px-4 text-right bg-indigo-100/80 text-indigo-950 font-extrabold border-l-2 border-indigo-300 cursor-pointer select-none group hover:bg-indigo-200/70 transition-colors">
                          <div className="flex items-center justify-end gap-1.5">
                            <span>RevPAR (Daromad/xona)</span>
                            {renderKpiSortIcon('revPar')}
                          </div>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {getSortedKpiBranches(kpiData.branches).map((item) => {
                        const m = item.metrics;
                        const hasDirector = item.branch.directors && item.branch.directors.length > 0;
                        
                        let occColor = 'text-emerald-700 bg-emerald-50 border-emerald-200';
                        let barColor = 'bg-emerald-500';
                        if (m.occupancyRate < 50) {
                          occColor = 'text-red-700 bg-red-50 border-red-200';
                          barColor = 'bg-red-500';
                        } else if (m.occupancyRate < 70) {
                          occColor = 'text-amber-700 bg-amber-50 border-amber-200';
                          barColor = 'bg-amber-500';
                        }

                        return (
                          <tr key={item.branch.id} className="hover:bg-slate-50/80 transition-colors">
                            
                            {/* Filial & Direktor */}
                            <td className="py-3 px-4">
                              <div className="flex flex-col">
                                <span className="font-bold text-slate-900 text-sm sm:text-base flex items-center gap-1.5">
                                  <Building2 size={16} className="text-indigo-500 shrink-0" />
                                  {item.branch.name}
                                </span>
                                <div className="mt-1">
                                  {hasDirector ? (
                                    item.branch.directors.map(d => (
                                      <span key={d.id} className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md">
                                        👤 {d.name}
                                      </span>
                                    ))
                                  ) : (
                                    <span className="text-[11px] text-slate-400 italic">
                                      Direktor biriktirilmagan
                                    </span>
                                  )}
                                </div>
                              </div>
                            </td>

                            {/* Xonalar Soni & Mavjud Sig'im (Bitta ustunda ixcham) */}
                            <td className="py-3 px-3 text-center">
                              <div className="flex flex-col items-center">
                                <span className="font-bold text-slate-900 text-sm">{m.totalRooms} ta xona</span>
                                <span className="text-[11px] text-slate-500 font-mono font-medium">{m.capacityRoomNights} xona-kun</span>
                              </div>
                            </td>

                            {/* Sotilgan Xonalar (Fakt) */}
                            <td className="py-3 px-3 text-center">
                              <div className="flex flex-col items-center">
                                <span className="font-bold text-slate-900 font-mono text-sm">
                                  {m.soldRoomNights} ta
                                </span>
                                <span className="text-[11px] text-slate-500 font-medium">
                                  ~{m.avgDailySoldRooms} ta/kun
                                </span>
                              </div>
                            </td>

                            {/* Bandlik (Zagruzka %) */}
                            <td className="py-3 px-3 text-center bg-emerald-50/20">
                              <div className="flex flex-col items-center max-w-[100px] mx-auto">
                                <span className={`text-xs font-bold px-2 py-0.5 rounded-full border mb-1 ${occColor}`}>
                                  {m.occupancyRate}%
                                </span>
                                <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
                                  <div 
                                    className={`h-full rounded-full ${barColor}`} 
                                    style={{ width: `${Math.min(100, m.occupancyRate)}%` }}
                                  />
                                </div>
                              </div>
                            </td>

                            {/* O'rtacha Narx (ADR) */}
                            <td className="py-3 px-3 text-right font-mono font-bold text-slate-900 bg-sky-50/20">
                              {m.adr.toLocaleString()} <span className="text-[10px] font-normal text-slate-500">so'm</span>
                            </td>

                            {/* Jami Tushum (Kassa) */}
                            <td className="py-3 px-3 text-right font-mono font-bold text-amber-700 bg-amber-50/20">
                              {(m.totalPaidRevenue ?? m.totalRoomRevenue).toLocaleString()} <span className="text-[10px] font-normal text-slate-500">so'm</span>
                            </td>

                            {/* RevPAR (Highlight) */}
                            <td className="py-3 px-4 text-right border-l-2 border-indigo-200 bg-indigo-50/60">
                              <div className="flex flex-col items-end">
                                <span className="text-base font-black text-indigo-950 tracking-tight font-mono">
                                  {m.revPar.toLocaleString()} <span className="text-xs font-semibold text-indigo-700">so'm</span>
                                </span>
                                <span className="text-[9px] text-indigo-500 font-medium">
                                  (1 xona / kunlik daromad)
                                </span>
                              </div>
                            </td>

                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-slate-100 font-bold border-t-2 border-slate-300 text-sm">
                      <tr>
                        <td className="py-3.5 px-4 text-left font-bold text-slate-900">
                          Kompaniya bo'yicha Jami:
                        </td>
                        <td className="py-3.5 px-3 text-center">
                          <div className="flex flex-col items-center">
                            <span className="text-slate-900 font-bold">{kpiData.summary.totalRooms} ta xona</span>
                            <span className="text-[11px] text-slate-600 font-mono font-medium">{kpiData.summary.capacityRoomNights} xona-kun</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-3 text-center font-mono text-slate-900 font-bold">
                          {kpiData.summary.soldRoomNights} ta
                        </td>
                        <td className="py-3.5 px-3 text-center bg-emerald-100/50 text-emerald-900 font-extrabold">
                          {kpiData.summary.occupancyRate}%
                        </td>
                        <td className="py-3.5 px-3 text-right bg-sky-100/50 text-sky-900 font-mono font-bold">
                          {kpiData.summary.adr.toLocaleString()} so'm
                        </td>
                        <td className="py-3.5 px-3 text-right bg-amber-100/50 text-amber-900 font-mono font-bold">
                          {(kpiData.summary.totalPaidRevenue ?? kpiData.summary.totalRoomRevenue).toLocaleString()} so'm
                        </td>
                        <td className="py-3.5 px-4 text-right border-l-2 border-indigo-300 bg-indigo-100/90 text-indigo-950 font-black text-base font-mono">
                          {kpiData.summary.revPar.toLocaleString()} so'm
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Mobile & Small Screen Cards Layout (Zero Horizontal Scroll on Phones) */}
                <div className="sm:hidden space-y-3.5 p-3.5 bg-slate-50/50">
                  {kpiData.branches.map((item) => {
                    const m = item.metrics;
                    const hasDirector = item.branch.directors && item.branch.directors.length > 0;
                    
                    let occBadgeColor = 'text-emerald-700 bg-emerald-50 border-emerald-200';
                    let barColor = 'bg-emerald-500';
                    if (m.occupancyRate < 50) {
                      occBadgeColor = 'text-red-700 bg-red-50 border-red-200';
                      barColor = 'bg-red-500';
                    } else if (m.occupancyRate < 70) {
                      occBadgeColor = 'text-amber-700 bg-amber-50 border-amber-200';
                      barColor = 'bg-amber-500';
                    }

                    return (
                      <div key={item.branch.id} className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm space-y-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <h3 className="font-bold text-slate-900 text-base flex items-center gap-1.5">
                              <Building2 size={18} className="text-indigo-600 shrink-0" />
                              {item.branch.name}
                            </h3>
                            <div className="mt-1">
                              {hasDirector ? (
                                item.branch.directors.map(d => (
                                  <span key={d.id} className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-md">
                                    👤 {d.name}
                                  </span>
                                ))
                              ) : (
                                <span className="text-[11px] text-slate-400 italic">Direktor biriktirilmagan</span>
                              )}
                            </div>
                          </div>
                          
                          <div className="text-right bg-indigo-50/80 px-3 py-1.5 rounded-xl border border-indigo-200 shrink-0">
                            <span className="text-[10px] uppercase font-bold text-indigo-600 block">RevPAR</span>
                            <div className="text-base font-black text-indigo-950 font-mono">
                              {m.revPar.toLocaleString()} <span className="text-[10px] font-semibold text-indigo-700">so'm</span>
                            </div>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <span className="text-slate-500 text-[11px] block">Sig'im:</span>
                            <span className="font-bold text-slate-900 text-xs">{m.totalRooms} ta ({m.capacityRoomNights} x-k)</span>
                          </div>
                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <span className="text-slate-500 text-[11px] block">Sotilgan xonalar:</span>
                            <span className="font-bold text-slate-900 text-xs">{m.soldRoomNights} ta (~{m.avgDailySoldRooms}/kun)</span>
                          </div>
                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <span className="text-slate-500 text-[11px] block">Bandlik:</span>
                            <span className={`inline-block font-bold text-xs px-2 py-0.5 rounded-full border mt-0.5 ${occBadgeColor}`}>
                              {m.occupancyRate}%
                            </span>
                          </div>
                          <div className="bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                            <span className="text-slate-500 text-[11px] block">O'rtacha Narx (ADR):</span>
                            <span className="font-bold text-slate-900 text-xs font-mono">{m.adr.toLocaleString()} so'm</span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between px-3 py-2 bg-amber-50 rounded-xl border border-amber-200 text-xs">
                          <span className="font-semibold text-amber-900">Jami Tushum:</span>
                          <span className="font-bold text-amber-900 font-mono text-sm">{(m.totalPaidRevenue ?? m.totalRoomRevenue).toLocaleString()} so'm</span>
                        </div>
                      </div>
                    );
                  })}

                  {/* Summary Card for Mobile */}
                  <div className="bg-indigo-900 text-white rounded-2xl p-4 shadow-md space-y-2">
                    <div className="text-xs uppercase font-bold text-indigo-200 tracking-wider">Kompaniya bo'yicha Jami:</div>
                    <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                      <div>
                        <span className="text-indigo-300 text-[11px]">Jami Sig'im:</span>
                        <div className="font-bold">{kpiData.summary.totalRooms} ta ({kpiData.summary.capacityRoomNights} x-k)</div>
                      </div>
                      <div>
                        <span className="text-indigo-300 text-[11px]">Sotilgan xonalar:</span>
                        <div className="font-bold">{kpiData.summary.soldRoomNights} ta</div>
                      </div>
                      <div>
                        <span className="text-indigo-300 text-[11px]">O'rtacha Bandlik:</span>
                        <div className="font-bold text-emerald-400">{kpiData.summary.occupancyRate}%</div>
                      </div>
                      <div>
                        <span className="text-indigo-300 text-[11px]">O'rtacha ADR:</span>
                        <div className="font-bold">{kpiData.summary.adr.toLocaleString()} so'm</div>
                      </div>
                    </div>
                    <div className="pt-2 border-t border-indigo-700/60 flex items-center justify-between text-xs">
                      <span className="text-indigo-200">Jami Tushum:</span>
                      <span className="font-bold text-amber-300 font-mono text-sm">{(kpiData.summary.totalPaidRevenue ?? kpiData.summary.totalRoomRevenue).toLocaleString()} so'm</span>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-indigo-200 font-bold">O'rtacha RevPAR:</span>
                      <span className="font-black text-white font-mono text-base">{kpiData.summary.revPar.toLocaleString()} so'm</span>
                    </div>
                  </div>
                </div>

              </div>
            )}

          </div>
        )}

      </div>

      {/* Finance Action Modal (Staff tab) */}
      {showFinanceModal && financeUser && (
        <FinanceActionModal
          user={financeUser}
          month={filterMonth}
          onClose={closeFinanceModal}
          currentUser={user}
        />
      )}
    </div>
  );
}

export function FinanceActionModal({ user, month, onClose, currentUser }) {
  const [txType, setTxType] = useState('penalty');
  const [txAmount, setTxAmount] = useState('');
  const [txDesc, setTxDesc] = useState('');
  const [txDate, setTxDate] = useState(() => {
    if (month) {
      const todayStr = new Date().toISOString().slice(0, 7);
      if (month === todayStr) {
        return new Date().toISOString().slice(0, 10);
      }
      return `${month}-28`;
    }
    return new Date().toISOString().slice(0, 10);
  });
  const [submitting, setSubmitting] = useState(false);
  const [history, setHistory] = useState([]);

  useEffect(() => {
    fetchHistory();
  }, [user.id, month]);

  const fetchHistory = async () => {
    try {
      const res = await api.get(`/payroll/${user.id}`);
      const txs = res.data.data.transactions || [];
      if (month) {
        const monthFiltered = txs.filter(t => t.date && t.date.startsWith(month));
        setHistory(monthFiltered.length > 0 ? monthFiltered : txs);
      } else {
        setHistory(txs);
      }
    } catch (e) {
      // ignore
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const parsedAmount = parseFloat(parseNumberInput(txAmount));
    if (!parsedAmount || parsedAmount <= 0) return toast.error('Summani kiriting');

    setSubmitting(true);
    try {
      await api.post('/payroll', {
        userId: user.id,
        type: txType,
        amount: parsedAmount,
        description: txDesc.trim(),
        month,
        date: txDate
      });

      toast.success('Saqlandi');
      onClose(true); // close and refresh
    } catch (err) {
      toast.error(err.response?.data?.message || 'Xatolik yuz berdi');
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Ushbu amaliyotni o\'chirishni xohlaysizmi?')) return;
    setSubmitting(true);
    try {
      await api.delete(`/payroll/${id}`);
      toast.success('Amaliyot o\'chirildi');
      fetchHistory();
      onClose(true); 
    } catch (err) {
      toast.error(err.response?.data?.message || 'O\'chirishda xatolik yuz berdi');
      setSubmitting(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={(e) => e.target === e.currentTarget && onClose(false)}>
      <div className="modal-content w-full max-w-xl p-0 bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[92vh]">
        <div className="flex justify-between items-center p-5 border-b border-slate-200 bg-white shadow-sm shrink-0">
          <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Wallet className="text-indigo-600" /> {user.name} - Moliya
          </h2>
          <button onClick={() => onClose(false)} className="p-2 text-slate-600 hover:text-slate-900 transition-colors bg-slate-100 rounded-lg hover:bg-slate-200">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 overflow-y-auto custom-scrollbar flex-1 space-y-6">
          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="label font-semibold text-slate-800">Amaliyot turini tanlang</label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setTxType('penalty')}
                  className={`py-3 rounded-xl text-sm font-bold transition-all border flex flex-col items-center justify-center gap-1 ${
                    txType === 'penalty'
                      ? 'bg-red-500/20 border-red-500 text-red-600 shadow-md'
                      : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <TrendingDown size={20} />
                  <span>Jarima (- )</span>
                </button>

                <button
                  type="button"
                  onClick={() => setTxType('advance')}
                  className={`py-3 rounded-xl text-sm font-bold transition-all border flex flex-col items-center justify-center gap-1 ${
                    txType === 'advance'
                      ? 'bg-orange-500/20 border-orange-500 text-orange-600 shadow-md'
                      : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  <Wallet size={20} />
                  <span>Avans (- )</span>
                </button>

                {['owner', 'director'].includes(currentUser?.role) && (
                  <>
                    <button
                      type="button"
                      onClick={() => setTxType('bonus')}
                      className={`py-3 rounded-xl text-sm font-bold transition-all border flex flex-col items-center justify-center gap-1 ${
                        txType === 'bonus'
                          ? 'bg-emerald-500/20 border-emerald-500 text-emerald-600 shadow-md'
                          : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <TrendingUp size={20} />
                      <span>Bonus (+ )</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTxType('salary_payment')}
                      className={`py-3 rounded-xl text-sm font-bold transition-all border flex flex-col items-center justify-center gap-1 ${
                        txType === 'salary_payment'
                          ? 'bg-indigo-500/20 border-indigo-500 text-indigo-600 shadow-md'
                          : 'bg-slate-100 border-slate-300 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      <CheckCircle size={20} />
                      <span>Oylik to'lash</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="label font-semibold text-slate-800">Summa (so'm)</label>
                <input type="text" inputMode="decimal" className="input-field text-lg font-bold text-slate-900 bg-slate-100" placeholder="Masalan: 100 000" value={formatNumberInput(txAmount)} onChange={e => setTxAmount(parseNumberInput(e.target.value))} required />
              </div>

              <div>
                <label className="label font-semibold text-slate-800">Operatsiya sanasi</label>
                <input
                  type="date"
                  className="input-field font-semibold text-slate-900 cursor-pointer"
                  value={txDate}
                  onChange={e => setTxDate(e.target.value)}
                  required
                />
              </div>
            </div>

            <div>
              <label className="label font-semibold text-slate-800">{txType === 'penalty' ? 'Jarima sababi (ixtiyoriy)' : 'Izoh (ixtiyoriy)'}</label>
              <textarea
                className="input-field min-h-[80px]"
                placeholder={txType === 'penalty' ? 'Masalan: smenaga 30 daqiqa kechikdi' : 'Sababi...'}
                value={txDesc}
                onChange={e => setTxDesc(e.target.value)}
                maxLength={500}
              ></textarea>
            </div>

            <div className="flex gap-3 pt-2">
              <button type="button" onClick={() => onClose(false)} className="btn-secondary flex-1">Bekor qilish</button>
              <button type="submit" disabled={submitting} className="btn-primary flex-1 justify-center bg-indigo-600 hover:bg-indigo-500 shadow-lg shadow-indigo-500/30 text-white font-bold">
                {submitting ? <Loader2 className="w-5 h-5 animate-spin mx-auto" /> : 'Tasdiqlash va Saqlash'}
              </button>
            </div>
          </form>

          {history.length > 0 && (
            <div className="mt-6 pt-6 border-t border-slate-200">
              <div className="flex items-center justify-between mb-3">
                <p className="text-xs uppercase text-slate-600 font-bold tracking-wider">
                  So'nggi operatsiyalar ({history.length} ta)
                </p>
                {month && (
                  <span className="text-[11px] text-slate-500 font-medium">
                    {month} oyi
                  </span>
                )}
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto custom-scrollbar pr-1">
                {history.map(tx => (
                  <div key={tx.id} className="flex justify-between items-center bg-slate-50 p-3 rounded-lg border border-slate-300">
                    <div className="flex-1 min-w-0 pr-3">
                      <div className="flex items-center flex-wrap gap-1.5 mb-1">
                        <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${tx.type === 'penalty' ? 'text-red-600 bg-red-500/10 border border-red-200' :
                          tx.type === 'advance' ? 'text-orange-600 bg-orange-500/10 border border-orange-200' :
                            tx.type === 'bonus' ? 'text-emerald-600 bg-emerald-500/10 border border-emerald-200' :
                              tx.type === 'salary_payment' ? 'text-indigo-600 bg-indigo-500/10 border border-indigo-200' :
                                'text-slate-600 bg-slate-500/10 border border-slate-200'
                          }`}>
                          {tx.type === 'penalty' ? 'Jarima' : tx.type === 'advance' ? 'Avans' : tx.type === 'bonus' ? 'Bonus' : tx.type === 'salary_payment' ? 'Oylik' : tx.type}
                        </span>
                        <span className="text-slate-500 text-xs font-medium">{new Date(tx.date).toLocaleDateString('ru-RU')}</span>
                        {tx.admin?.name && (
                          <span className="text-[11px] font-medium text-slate-700 bg-slate-200/70 px-2 py-0.5 rounded-md flex items-center gap-1" title={`Kiritgan mas'ul shaxs: ${tx.admin.name}`}>
                            <span className="text-slate-500">👤</span>
                            <span className="font-semibold text-slate-800">{tx.admin.name}</span>
                          </span>
                        )}
                      </div>
                      {tx.description ? (
                        tx.type === 'penalty' ? (
                          <p className="text-xs text-red-800 bg-red-50 border border-red-100 rounded-md px-2 py-1 mt-1 whitespace-pre-wrap break-words">
                            <span className="font-bold">Sababi:</span> {tx.description}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-600 italic whitespace-pre-wrap break-words">{tx.description}</p>
                        )
                      ) : null}
                    </div>
                    <span className="font-mono text-sm font-bold text-slate-900 mr-3 shrink-0">{tx.amount.toLocaleString()}</span>
                    {(currentUser?.role === 'owner' || currentUser?.role === 'director') && (
                      <button 
                        type="button" 
                        onClick={() => handleDelete(tx.id)} 
                        disabled={submitting} 
                        className="text-slate-600 hover:text-red-500 p-1.5 hover:bg-red-500/10 rounded-md transition-colors" 
                        title="O'chirish"
                      >
                         <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
