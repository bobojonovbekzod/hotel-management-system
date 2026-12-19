import React, { useState, useEffect, useRef } from 'react';
import { 
  BarChart3, 
  TrendingUp, 
  Clock, 
  PhoneCall, 
  CheckCheck, 
  Target, 
  Flame, 
  Layers, 
  CircleDot, 
  Award, 
  Zap, 
  Sparkles, 
  Calendar, 
  Kanban, 
  History, 
  ArrowRight,
  Headset,
  PhoneOff,
  Building2,
  Grid
} from 'lucide-react';
import { Link } from 'react-router-dom';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import { io } from 'socket.io-client';
import { useSip } from '../../contexts/SipContext';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell } from 'recharts';

const MONTH_OPTIONS = [
  { value: '0', label: 'Yanvar' },
  { value: '1', label: 'Fevral' },
  { value: '2', label: 'Mart' },
  { value: '3', label: 'Aprel' },
  { value: '4', label: 'May' },
  { value: '5', label: 'Iyun' },
  { value: '6', label: 'Iyul' },
  { value: '7', label: 'Avgust' },
  { value: '8', label: 'Sentabr' },
  { value: '9', label: 'Oktabr' },
  { value: '10', label: 'Noyabr' },
  { value: '11', label: 'Dekabr' }
];

const formatDateInput = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

const cleanPhoneForDial = (phone) => {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (digits.startsWith('998') && digits.length === 12) return digits.slice(3);
  if (digits.length === 9) return digits;
  if (digits.length > 9 && digits.startsWith('8')) return digits.slice(1);
  return digits || String(phone).replace(/[\s+()-]/g, '');
};

export default function OperatorStatsPage() {
  const now = new Date();
  const currentYear = now.getFullYear();
  const yearOptions = Array.from(new Set([2025, currentYear - 1, currentYear])).sort((a, b) => b - a);

  const [kpiTimePeriod, setKpiTimePeriod] = useState('month'); // 'today', 'week', 'month', 'all', 'custom'
  const [selectedMonth, setSelectedMonth] = useState(String(now.getMonth()));
  const [selectedYear, setSelectedYear] = useState(currentYear);
  const [startDate, setStartDate] = useState(() => formatDateInput(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [endDate, setEndDate] = useState(() => formatDateInput(now));
  const [loading, setLoading] = useState(true);

  // Use Global SIP Context
  const {
    sipRegistered,
    softphoneOpen,
    setSoftphoneOpen,
    dialNumber,
    setDialNumber,
    inCall,
    callTimer,
    makeCall,
    endCall,
    sendDTMF,
    formatTimer
  } = useSip();

  // Stats State
  const [stats, setStats] = useState({
    totalCalls: 0,
    talkTime: '0 daq',
    bookedDeals: 0,
    revenue: 0,
    convRate: '0%',
    noAnswer: 0,
    totalLeads: 0,
    targetRevenue: 25000000,
    targetProgress: 0,
    sourceBreakdown: [],
    branchBreakdown: [],
    dailyBreakdown: [],
    dailyAverage: null,
    monthlyLeads: []
  });

  const [dailyViewMode, setDailyViewMode] = useState('chart');

  // Fetch KPI Stats
  const fetchStats = async (showLoader = false) => {
    try {
      if (showLoader) setLoading(true);
      const params = { period: kpiTimePeriod, year: selectedYear };
      if (kpiTimePeriod === 'month') {
        params.month = selectedMonth;
      } else if (kpiTimePeriod === 'custom') {
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;
      }
      const res = await api.get('/leads/stats', { params });
      if (res.data?.success) {
        setStats(res.data.data);
      }
    } catch (err) {
      console.error('Error fetching stats:', err);
    } finally {
      if (showLoader) setLoading(false);
    }
  };

  const fetchStatsRef = useRef(fetchStats);
  fetchStatsRef.current = fetchStats;

  useEffect(() => {
    if (kpiTimePeriod === 'custom' && (!startDate || !endDate)) return;
    fetchStats(true);
  }, [kpiTimePeriod, selectedMonth, selectedYear, startDate, endDate]);

  // Real-time socket (always uses latest filter params via ref)
  useEffect(() => {
    const socket = io(window.location.origin, { transports: ['websocket', 'polling'] });
    socket.on('new_lead_received', () => {
      fetchStatsRef.current(false);
    });
    socket.on('lead_updated', () => {
      fetchStatsRef.current(false);
    });
    return () => socket.disconnect();
  }, []);

  const activePeriodLabel = (() => {
    if (kpiTimePeriod === 'today') return 'Bugungi';
    if (kpiTimePeriod === 'week') return 'Joriy haftadagi';
    if (kpiTimePeriod === 'all') return "Barcha vaqt bo'yicha";
    if (kpiTimePeriod === 'custom') return `${startDate} — ${endDate} oralig'idagi`;
    const mName = MONTH_OPTIONS.find(m => m.value === String(selectedMonth))?.label || '';
    return `${mName} ${selectedYear} oyidagi`;
  })();

  const handleStartCall = (targetPhone = null) => {
    const rawNumber = targetPhone || dialNumber || '';
    const cleanedDigits = cleanPhoneForDial(rawNumber);
    const numberToCall = cleanedDigits || rawNumber.replace(/[\s+()-]/g, '');
    if (numberToCall) {
      makeCall(numberToCall);
    } else {
      setSoftphoneOpen(true);
    }
  };

  return (
    <div className="min-h-screen bg-[#f1f5f9] text-slate-800 flex flex-col font-sans pb-16">

      {/* TOP HEADER */}
      <div className="bg-white/95 backdrop-blur-md border-b border-slate-200 px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 sticky top-0 z-20 shadow-xs">
        <div>
          <h1 className="text-xl font-black text-slate-900 flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 shadow-2xs">
              <BarChart3 className="w-5 h-5" />
            </div>
            Operator KPI & Statistika
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">Sotuvlar, muloqot vaqti va samaradorlik ko'rsatkichlaringizning jonli tahlili</p>
        </div>

        {/* Time Filter Buttons */}
        <div className="flex flex-wrap items-center gap-2.5">
          {kpiTimePeriod === 'month' && (
            <div className="flex items-center gap-1.5">
              <select
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-white border border-slate-200 text-slate-700 text-xs font-bold rounded-xl px-3 py-2 shadow-2xs focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {MONTH_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>{m.label}</option>
                ))}
              </select>

              <select
                value={selectedYear}
                onChange={(e) => setSelectedYear(Number(e.target.value))}
                className="bg-white border border-slate-200 text-slate-700 text-xs font-bold rounded-xl px-2.5 py-2 shadow-2xs focus:outline-none focus:border-blue-500 cursor-pointer"
              >
                {yearOptions.map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </select>
            </div>
          )}

          {kpiTimePeriod === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="bg-white border border-slate-200 text-slate-700 font-bold rounded-xl px-2.5 py-1.5 shadow-2xs focus:outline-none focus:border-blue-500"
              />
              <span className="text-slate-400 font-bold">—</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="bg-white border border-slate-200 text-slate-700 font-bold rounded-xl px-2.5 py-1.5 shadow-2xs focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <div className="flex flex-wrap bg-slate-100 p-1 rounded-2xl border border-slate-200 text-xs font-bold gap-1 shadow-2xs">
            {[
              { key: 'today', label: 'Bugun' },
              { key: 'week', label: 'Haftalik' },
              { key: 'month', label: 'Oylik' },
              { key: 'all', label: 'Barchasi' },
              { key: 'custom', label: 'Kalendar' }
            ].map((tab) => (
              <button
                key={tab.key}
                onClick={() => setKpiTimePeriod(tab.key)}
                className={`px-3.5 py-2 rounded-xl transition-all ${kpiTimePeriod === tab.key ? 'bg-white text-blue-600 shadow-sm font-black' : 'text-slate-600 hover:text-slate-900'}`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className={`px-3 py-2 rounded-xl text-xs font-bold border flex items-center gap-2 shadow-2xs ${
            sipRegistered ? 'bg-emerald-50 text-emerald-700 border-emerald-300' : 'bg-amber-50 text-amber-700 border-amber-300'
          }`}>
            <span className={`w-2 h-2 rounded-full ${sipRegistered ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'}`} />
            Uztelecom: {sipRegistered ? 'Online' : 'Connecting...'}
          </div>
        </div>
      </div>

      {/* MAIN STATS CONTENT */}
      {loading ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-16">
          <div className="relative flex items-center justify-center">
            <div className="w-12 h-12 border-4 border-blue-500/20 border-t-blue-600 rounded-full animate-spin shadow-md" />
            <BarChart3 className="w-5 h-5 text-blue-600 absolute inset-0 m-auto animate-pulse" />
          </div>
          <div className="text-center space-y-0.5">
            <p className="text-sm font-black text-slate-800 dark:text-slate-100">Statistika va KPI yuklanmoqda...</p>
            <p className="text-xs text-slate-400">Hisobotlar va konversiyalar hisoblanmoqda</p>
          </div>
        </div>
      ) : (
        <div className="p-6 max-w-7xl mx-auto w-full space-y-6">
          {/* 3 KPI CARDS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-2">
          
          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500 mb-1">Jami Qo'ng'iroqlar</p>
              <h3 className="text-2xl font-bold text-slate-900">{stats.totalCalls} <span className="text-sm font-normal text-slate-500">ta</span></h3>
            </div>
            <div className="w-12 h-12 bg-blue-50 rounded-full flex items-center justify-center text-blue-600">
              <PhoneCall className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500 mb-1">Muloqot Vaqti</p>
              <h3 className="text-2xl font-bold text-slate-900">{stats.talkTime}</h3>
            </div>
            <div className="w-12 h-12 bg-purple-50 rounded-full flex items-center justify-center text-purple-600">
              <Clock className="w-6 h-6" />
            </div>
          </div>

          <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-100 flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-slate-500 mb-1">Yopilgan Sotuvlar</p>
              <h3 className="text-2xl font-bold text-emerald-600">{(stats.revenue || 0).toLocaleString()} <span className="text-sm font-normal text-slate-500">so'm</span></h3>
              <p className="text-xs text-slate-400 mt-1">{stats.bookedDeals} ta bitim</p>
            </div>
            <div className="w-12 h-12 bg-emerald-50 rounded-full flex items-center justify-center text-emerald-600">
              <CheckCheck className="w-6 h-6" />
            </div>
          </div>

        </div>

        {/* SOURCE & BRANCH BREAKDOWN */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          
          {/* SOURCE BREAKDOWN */}
          <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                <Layers className="w-5 h-5 text-purple-500" /> Lidlar Manbasi
              </h3>
              <span className="text-xs text-slate-600 font-bold bg-slate-100 px-3 py-1 rounded-lg border border-slate-200">
                Jami: <strong className="text-slate-900 font-extrabold">{stats.totalLeads}</strong> ta lid
              </span>
            </div>

            <div className="space-y-3 text-xs">
              {stats.sourceBreakdown && stats.sourceBreakdown.length > 0 ? (
                stats.sourceBreakdown.map((src, idx) => (
                  <div key={idx} className="p-3 bg-slate-50/80 border border-slate-200/80 rounded-xl space-y-1.5">
                    <div className="flex justify-between font-bold text-xs">
                      <span className="text-slate-700 flex items-center gap-2 truncate">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${idx === 0 ? 'bg-pink-500' : idx === 1 ? 'bg-blue-500' : 'bg-emerald-500'}`} />
                        <span className="truncate">{src.name}</span>
                      </span>
                      <span className="text-slate-900 font-extrabold shrink-0 ml-2">{src.count} ta ({src.percent}%)</span>
                    </div>
                    <div className="w-full h-2 bg-white rounded-full overflow-hidden border border-slate-200">
                      <div 
                        className={`h-full ${idx === 0 ? 'bg-gradient-to-r from-pink-500 to-rose-500' : idx === 1 ? 'bg-gradient-to-r from-blue-500 to-indigo-500' : 'bg-gradient-to-r from-emerald-500 to-teal-500'} rounded-full`} 
                        style={{ width: `${Math.max(4, src.percent)}%` }} 
                      />
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-4 text-slate-400 text-xs italic flex items-center gap-2">
                  <CircleDot className="w-4 h-4 text-slate-400" />
                  Manbalar bo'yicha ma'lumotlar to'planmoqda...
                </div>
              )}
            </div>
          </div>

          {/* BRANCH SALES BREAKDOWN */}
          <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-800 flex items-center gap-2">
                <Building2 className="w-5 h-5 text-emerald-600" /> Filiallar Kesimida Sotuvlar
              </h3>
              <span className="text-xs text-slate-600 font-bold bg-slate-100 px-3 py-1 rounded-lg border border-slate-200">
                Jami sotuv: <strong className="text-emerald-700 font-extrabold">{stats.totalSoldLeads ?? stats.bookedDeals ?? 0}</strong> ta lid
              </span>
            </div>

            <div className="space-y-3 text-xs max-h-72 overflow-y-auto custom-scrollbar pr-1">
              {stats.branchBreakdown && stats.branchBreakdown.length > 0 ? (
                stats.branchBreakdown.map((br, idx) => (
                  <div key={idx} className="p-3 bg-slate-50/80 border border-slate-200/80 rounded-xl space-y-1.5">
                    <div className="flex justify-between font-bold text-xs">
                      <span className="text-slate-700 flex items-center gap-2 truncate">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                          br.name === 'Filial belgilanmagan' 
                            ? 'bg-amber-400' 
                            : idx === 0 ? 'bg-emerald-500' : idx === 1 ? 'bg-blue-500' : idx === 2 ? 'bg-purple-500' : 'bg-slate-400'
                        }`} />
                        <span className={`truncate ${br.name === 'Filial belgilanmagan' ? 'text-amber-700 italic font-semibold' : ''}`}>
                          {br.name}
                        </span>
                      </span>
                      <span className="text-slate-900 font-extrabold shrink-0 ml-2">
                        {br.count} ta ({br.percent}%)
                        {br.revenue > 0 && (
                          <span className="text-emerald-600 font-bold ml-1.5 hidden sm:inline">
                            · {br.revenue.toLocaleString()} so'm
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="w-full h-2 bg-white rounded-full overflow-hidden border border-slate-200">
                      <div 
                        className={`h-full ${
                          br.name === 'Filial belgilanmagan'
                            ? 'bg-gradient-to-r from-amber-400 to-amber-500'
                            : idx === 0 ? 'bg-gradient-to-r from-emerald-500 to-teal-500' : idx === 1 ? 'bg-gradient-to-r from-blue-500 to-indigo-500' : 'bg-gradient-to-r from-purple-500 to-violet-500'
                        } rounded-full`} 
                        style={{ width: `${Math.max(4, br.percent)}%` }} 
                      />
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-slate-400 text-xs italic flex flex-col items-center justify-center gap-2">
                  <Building2 className="w-8 h-8 text-slate-300" />
                  <span>Tanlangan davrda sotuv bo'lgan lidlar mavjud emas</span>
                </div>
              )}
            </div>
          </div>

        </div>

        {/* DAILY LEADS BY SOURCE BREAKDOWN (Kunbay Lidlar Dinamikasi) */}
        {stats.dailyBreakdown && stats.dailyBreakdown.length > 0 && (
          <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm space-y-5">
            {/* Header with Title and Mode Switcher */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
              <div>
                <h3 className="font-bold text-slate-900 text-base flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-indigo-600" />
                  Kunlik Lidlar Dinamikasi (Manbalar kesimida)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {activePeriodLabel} har bir kun bo'yicha Instagram AI, Instagram Ads va Operator lidlari taqsimoti
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold gap-1 shadow-2xs">
                  <button
                    type="button"
                    onClick={() => setDailyViewMode('chart')}
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                      dailyViewMode === 'chart' ? 'bg-white text-indigo-600 shadow-sm font-black' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <BarChart3 className="w-3.5 h-3.5" />
                    Grafik
                  </button>
                  <button
                    type="button"
                    onClick={() => setDailyViewMode('table')}
                    className={`px-3 py-1.5 rounded-lg transition-all flex items-center gap-1.5 ${
                      dailyViewMode === 'table' ? 'bg-white text-indigo-600 shadow-sm font-black' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Grid className="w-3.5 h-3.5" />
                    Jadval
                  </button>
                </div>
              </div>
            </div>

            {/* DAILY AVERAGES PILL CARDS (Oydagi kunlar soniga bo'lingan o'rtacha ko'rsatkichlar) */}
            {stats.dailyAverage && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-indigo-50/70 border border-indigo-100 rounded-xl p-3">
                  <p className="text-[11px] font-bold text-indigo-600/80 uppercase tracking-wider">O'rtacha Kunlik</p>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-xl font-black text-indigo-950">{stats.dailyAverage.totalAvg}</span>
                    <span className="text-xs font-semibold text-indigo-600">ta / kun</span>
                  </div>
                  <p className="text-[10px] text-indigo-500/80 mt-1 font-medium">Jami {stats.totalLeads} ta lid ({stats.dailyAverage.daysElapsed} kunda)</p>
                </div>

                <div className="bg-blue-50/70 border border-blue-100 rounded-xl p-3">
                  <p className="text-[11px] font-bold text-blue-600/80 uppercase tracking-wider flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-blue-500" /> Instagram Ads
                  </p>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-xl font-black text-blue-950">{stats.dailyAverage.metaAdsAvg}</span>
                    <span className="text-xs font-semibold text-blue-600">ta / kun</span>
                  </div>
                  <p className="text-[10px] text-blue-500/80 mt-1 font-medium">Meta Direct reklamasi</p>
                </div>

                <div className="bg-purple-50/70 border border-purple-100 rounded-xl p-3">
                  <p className="text-[11px] font-bold text-purple-600/80 uppercase tracking-wider flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-purple-500" /> Instagram AI
                  </p>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-xl font-black text-purple-950">{stats.dailyAverage.aiAvg}</span>
                    <span className="text-xs font-semibold text-purple-600">ta / kun</span>
                  </div>
                  <p className="text-[10px] text-purple-500/80 mt-1 font-medium">AI Bot suhbatlari</p>
                </div>

                <div className="bg-emerald-50/70 border border-emerald-100 rounded-xl p-3">
                  <p className="text-[11px] font-bold text-emerald-600/80 uppercase tracking-wider flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-500" /> Qo'lda (Operator)
                  </p>
                  <div className="flex items-baseline gap-1.5 mt-0.5">
                    <span className="text-xl font-black text-emerald-950">{stats.dailyAverage.operatorAvg}</span>
                    <span className="text-xs font-semibold text-emerald-600">ta / kun</span>
                  </div>
                  <p className="text-[10px] text-emerald-500/80 mt-1 font-medium">Operator yaratgan lidlar</p>
                </div>
              </div>
            )}

            {/* CHART VIEW */}
            {dailyViewMode === 'chart' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-end gap-4 text-xs font-bold text-slate-600 pr-2">
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-blue-500" /> Instagram Ads
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-purple-500" /> Instagram AI
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-emerald-500" /> Operator
                  </span>
                </div>

                <div className="h-72 w-full min-w-0 pt-2">
                  <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                    <BarChart 
                      data={stats.dailyBreakdown} 
                      margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                      <XAxis 
                        dataKey="day" 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: '#64748b', fontSize: 11, fontWeight: 700 }} 
                        dy={6}
                      />
                      <YAxis 
                        axisLine={false} 
                        tickLine={false} 
                        tick={{ fill: '#94a3b8', fontSize: 11 }} 
                      />
                      <Tooltip 
                        cursor={{ fill: '#f8fafc' }}
                        content={({ active, payload }) => {
                          if (active && payload && payload.length) {
                            const data = payload[0].payload;
                            return (
                              <div className="bg-slate-900 text-white rounded-xl p-3 shadow-xl text-xs space-y-1.5 border border-slate-800">
                                <div className="font-bold text-slate-300 border-b border-slate-800 pb-1 flex justify-between gap-4">
                                  <span>{data.date}</span>
                                  <span className="text-white font-extrabold">{data.total} ta lid</span>
                                </div>
                                <div className="space-y-1 pt-0.5 text-[11px]">
                                  <div className="flex justify-between gap-4 text-blue-300 font-semibold">
                                    <span>Instagram Ads:</span>
                                    <span className="font-black text-white">{data.metaAds} ta</span>
                                  </div>
                                  <div className="flex justify-between gap-4 text-purple-300 font-semibold">
                                    <span>Instagram AI:</span>
                                    <span className="font-black text-white">{data.ai} ta</span>
                                  </div>
                                  <div className="flex justify-between gap-4 text-emerald-300 font-semibold">
                                    <span>Operator:</span>
                                    <span className="font-black text-white">{data.operator} ta</span>
                                  </div>
                                </div>
                              </div>
                            );
                          }
                          return null;
                        }}
                      />
                      <Bar dataKey="metaAds" name="Instagram Ads" stackId="leads" fill="#3b82f6" />
                      <Bar dataKey="ai" name="Instagram AI" stackId="leads" fill="#a855f7" />
                      <Bar dataKey="operator" name="Operator" stackId="leads" fill="#10b981" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            ) : (
              /* TABLE VIEW */
              <div className="overflow-x-auto border border-slate-200/80 rounded-xl">
                <table className="w-full text-left text-xs text-slate-600">
                  <thead className="bg-slate-50 text-[11px] font-black uppercase tracking-wider text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-4">Sana</th>
                      <th className="py-2.5 px-4 text-blue-700">Instagram Ads (Meta Direct)</th>
                      <th className="py-2.5 px-4 text-purple-700">Instagram AI</th>
                      <th className="py-2.5 px-4 text-emerald-700">Operator</th>
                      <th className="py-2.5 px-4 text-right">Jami Lidlar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {stats.dailyBreakdown.filter(d => d.total > 0).map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-4 font-bold text-slate-900 flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-slate-300" />
                          {row.date}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-blue-600">{row.metaAds > 0 ? `${row.metaAds} ta` : '-'}</td>
                        <td className="py-2.5 px-4 font-semibold text-purple-600">{row.ai > 0 ? `${row.ai} ta` : '-'}</td>
                        <td className="py-2.5 px-4 font-semibold text-emerald-600">{row.operator > 0 ? `${row.operator} ta` : '-'}</td>
                        <td className="py-2.5 px-4 text-right">
                          <span className={`inline-block font-black px-2 py-0.5 rounded-lg text-xs ${
                            row.total >= 40 
                              ? 'bg-rose-100 text-rose-700 font-extrabold' 
                              : row.total >= 20 
                              ? 'bg-blue-100 text-blue-700' 
                              : 'bg-slate-100 text-slate-800'
                          }`}>
                            {row.total} ta
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* MONTHLY LEADS CHART */}
        {stats.monthlyLeads && stats.monthlyLeads.length > 0 && (
          <div className="bg-white p-6 rounded-xl border border-slate-100 shadow-sm mt-6">
            <h3 className="font-semibold text-slate-800 flex items-center gap-2 mb-6">
              <BarChart3 className="w-5 h-5 text-blue-500" /> Oylik Lidlar Dinamikasi ({selectedYear})
            </h3>
            <div className="h-64 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
                <BarChart data={stats.monthlyLeads} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis 
                    dataKey="month" 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#64748b', fontSize: 12, fontWeight: 600 }} 
                    dy={10}
                  />
                  <YAxis 
                    axisLine={false} 
                    tickLine={false} 
                    tick={{ fill: '#94a3b8', fontSize: 12 }} 
                  />
                  <Tooltip 
                    cursor={{ fill: '#f8fafc' }}
                    contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)', fontWeight: 'bold', fontSize: '12px' }}
                  />
                  <Bar
                    dataKey="count"
                    name="Lidlar soni"
                    radius={[6, 6, 0, 0]}
                    className="cursor-pointer"
                    onClick={(_, index) => {
                      if (index !== undefined && index !== null) {
                        setKpiTimePeriod('month');
                        setSelectedMonth(String(index));
                      }
                    }}
                  >
                    {stats.monthlyLeads.map((entry, index) => (
                      <Cell
                        key={`cell-${index}`}
                        fill={kpiTimePeriod === 'month' && String(index) === String(selectedMonth) ? '#3b82f6' : '#94a3b8'}
                      />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}


      </div>
      )}



      {/* BOTTOM FLOATING DIALING BAR */}
      <div className="bg-white/95 backdrop-blur-md border-t border-slate-200 px-6 py-2.5 flex items-center justify-between gap-4 fixed bottom-0 left-0 lg:left-64 right-0 z-30 shadow-lg">
        <div className="flex items-center gap-3 flex-1 max-w-xl">
          <input
            type="text"
            placeholder="Telefon raqam terish..."
            value={dialNumber}
            onChange={(e) => setDialNumber(e.target.value)}
            className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-4 py-2 text-xs text-slate-900 font-mono font-bold placeholder:text-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition-all"
          />
          <button
            onClick={() => setSoftphoneOpen(!softphoneOpen)}
            className={`p-2 border rounded-xl transition-all ${
              softphoneOpen ? 'bg-blue-600 text-white border-blue-600 shadow' : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
            }`}
            title="Keypad Grid"
          >
            <Grid className="w-4 h-4" />
          </button>
        </div>

        {inCall ? (
          <button
            onClick={endCall}
            className="px-5 py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs rounded-xl shadow flex items-center gap-2 active:scale-95 transition-all"
          >
            <PhoneOff className="w-4 h-4" /> Tugatish ({Math.floor(callTimer / 60)}:{(callTimer % 60).toString().padStart(2, '0')})
          </button>
        ) : (
          <button
            onClick={() => handleStartCall()}
            className="px-6 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs rounded-xl shadow-md flex items-center gap-2 active:scale-95 transition-all"
          >
            <PhoneCall className="w-4 h-4" /> Qo'ng'iroq (Uztelecom)
          </button>
        )}
      </div>

    </div>
  );
}
