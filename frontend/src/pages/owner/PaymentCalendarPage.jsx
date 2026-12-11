import { useState, useEffect, useMemo } from 'react';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Check,
  RotateCcw,
  Pencil,
  Trash2,
  X,
  Loader2,
  CalendarDays,
  CalendarClock,
  CheckCircle2,
  Clock,
  AlertTriangle,
  List,
  Landmark,
  Copy,
} from 'lucide-react';
import ModalPortal from '../../components/common/ModalPortal';
import { formatNumberInput, parseNumberInput } from '../../lib/formatters';

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr',
];

const WEEKDAYS_UZ = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const MAX_CELL_ITEMS = 2;

function getCurrentMonthKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonthKey(monthKey, delta) {
  const [y, m] = monthKey.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function formatMoney(amount, currency = 'UZS') {
  const n = Math.round(Number(amount || 0));
  const str = n.toLocaleString('ru-RU');
  return currency === 'USD' ? `$${str}` : `${str} so'm`;
}

function getRemainingText(item) {
  if (!item.isPartial || !(item.amount > 0)) return null;
  const rate = Number(item.usdRate) || 0;
  const cash = Number(item.paidCash) || 0;
  const tr = Number(item.paidTransfer) || 0;
  const cashCur = item.paidCashCurrency || item.currency || 'UZS';
  const trCur = item.paidTransferCurrency || item.currency || 'UZS';

  if (item.currency === 'USD') {
    let paidInUsd = 0;
    if (cash > 0) {
      if (cashCur === 'USD') paidInUsd += cash;
      else if (rate > 0) paidInUsd += cash / rate;
      else return null;
    }
    if (tr > 0) {
      if (trCur === 'USD') paidInUsd += tr;
      else if (rate > 0) paidInUsd += tr / rate;
      else return null;
    }
    const rem = Math.max(0, item.amount - paidInUsd);
    if (rem <= 0) return null;
    const isWhole = Math.abs(rem - Math.round(rem)) < 0.005;
    const formatted = isWhole
      ? Math.round(rem).toLocaleString('ru-RU')
      : rem.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return `Qoldiq: $${formatted}`;
  } else {
    let paidInUzs = 0;
    if (cash > 0) {
      if (cashCur !== 'USD') paidInUzs += cash;
      else if (rate > 0) paidInUzs += cash * rate;
      else return null;
    }
    if (tr > 0) {
      if (trCur !== 'USD') paidInUzs += tr;
      else if (rate > 0) paidInUzs += tr * rate;
      else return null;
    }
    const rem = Math.max(0, Math.round(item.amount - paidInUzs));
    if (rem <= 0) return null;
    return `Qoldiq: ${rem.toLocaleString('ru-RU')} so'm`;
  }
}

function getStatusMeta(item) {
  if (item.isPaid) {
    return {
      label: "To'langan",
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60',
      chipClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60 line-through opacity-80',
    };
  }
  if (item.isPartial) {
    return {
      label: "Qisman to'langan",
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60',
      chipClass: 'bg-blue-50 text-blue-800 border-blue-300 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60 font-medium',
    };
  }
  if (item.daysLeft < 0) {
    return {
      label: `${Math.abs(item.daysLeft)} kun kechikdi`,
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60',
      chipClass: 'bg-rose-50 text-rose-800 border-rose-300 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60 font-medium',
    };
  }
  if (item.daysLeft === 0) {
    return {
      label: "Bugun to'lang",
      badgeClass: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/60',
      chipClass: 'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-950/80 dark:text-rose-200 dark:border-rose-700 font-semibold',
    };
  }
  if (item.daysLeft <= 3) {
    return {
      label: `${item.daysLeft} kun qoldi`,
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60',
      chipClass: 'bg-amber-50 text-amber-900 border-amber-300 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/60',
    };
  }
  return {
    label: `${item.daysLeft} kun qoldi`,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
    chipClass: 'bg-slate-50 text-slate-800 border-slate-200 dark:bg-slate-800/80 dark:text-slate-200 dark:border-slate-700',
  };
}

const EMPTY_FORM = {
  title: '',
  amount: '',
  currency: 'UZS',
  dayOfMonth: '1',
  remindTime: '09:00',
  branchId: '',
  category: '',
  payerCompany: '',
  hasBankDetails: false,
  bankName: '',
  bankAccount: '',
  bankMfo: '',
  bankInn: '',
  notes: '',
};

export default function PaymentCalendarPage() {
  const [monthKey, setMonthKey] = useState(getCurrentMonthKey);
  const [viewMode, setViewMode] = useState('table'); // 'table' | 'calendar'
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [filterStatus, setFilterStatus] = useState('all'); // 'all' | 'unpaid' | 'paid'
  const [togglingId, setTogglingId] = useState(null);

  // Modals
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [selectedDayNum, setSelectedDayNum] = useState(null);
  const [requisitesItem, setRequisitesItem] = useState(null);
  const [payModalItem, setPayModalItem] = useState(null);
  const [payForm, setPayForm] = useState({
    paidCash: '',
    paidCashCurrency: 'UZS',
    paidTransfer: '',
    paidTransferCurrency: 'UZS',
    usdRate: '',
    paymentStatus: 'paid',
    manualStatus: false,
  });
  const [savingPay, setSavingPay] = useState(false);
  const [savingForm, setSavingForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);

  // Inline add category inside modal
  const [showNewCatInput, setShowNewCatInput] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [savingCat, setSavingCat] = useState(false);
  const [localCategories, setLocalCategories] = useState([]);

  const fetchCalendar = async (targetMonth = monthKey) => {
    setLoading(true);
    try {
      const res = await api.get('/payment-calendar', { params: { month: targetMonth } });
      if (res.data?.success) {
        setData(res.data.data);
        setLocalCategories(res.data.data.categories || []);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "To'lov kalendarini yuklashda xatolik");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCalendar(monthKey);
  }, [monthKey]);

  const [yearNum, monthNum] = useMemo(() => monthKey.split('-').map(Number), [monthKey]);
  const monthLabel = `${MONTHS_UZ[monthNum - 1]} ${yearNum}`;
  const isCurrentMonth = monthKey === getCurrentMonthKey();

  const calendarCells = useMemo(() => {
    const totalDays = data?.daysInMonth || new Date(yearNum, monthNum, 0).getDate();
    const firstWeekday = new Date(Date.UTC(yearNum, monthNum - 1, 1)).getUTCDay();
    const leadingBlanks = (firstWeekday + 6) % 7;

    const byDay = new Map();
    for (const item of data?.items || []) {
      const d = item.effectiveDay;
      if (!byDay.has(d)) byDay.set(d, []);
      byDay.get(d).push(item);
    }

    const cells = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push({ empty: true, key: `b-${i}` });
    for (let day = 1; day <= totalDays; day++) {
      const dateStr = `${yearNum}-${String(monthNum).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      cells.push({
        empty: false,
        key: dateStr,
        day,
        dateStr,
        isToday: dateStr === data?.today,
        items: byDay.get(day) || [],
      });
    }
    const remainder = cells.length % 7;
    if (remainder !== 0) {
      for (let i = 0; i < 7 - remainder; i++) cells.push({ empty: true, key: `e-${i}` });
    }
    return cells;
  }, [data, yearNum, monthNum]);

  const filteredItems = useMemo(() => {
    const list = data?.items || [];
    if (filterStatus === 'paid') return list.filter((i) => i.isPaid);
    if (filterStatus === 'partial') return list.filter((i) => i.isPartial);
    if (filterStatus === 'unpaid') return list.filter((i) => !i.isPaid);
    return list;
  }, [data, filterStatus]);

  const selectedDayItems = useMemo(() => {
    if (!selectedDayNum) return [];
    return (data?.items || []).filter((i) => i.effectiveDay === selectedDayNum);
  }, [data, selectedDayNum]);

  const openAddModal = (presetDay = 1) => {
    setEditingItem(null);
    setShowNewCatInput(false);
    setNewCatName('');
    setForm({ ...EMPTY_FORM, dayOfMonth: String(presetDay) });
    setShowFormModal(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setShowNewCatInput(false);
    setNewCatName('');
    setForm({
      title: item.title || '',
      amount: item.amount ? formatNumberInput(item.amount) : '',
      currency: item.currency || 'UZS',
      dayOfMonth: String(item.dayOfMonth || 1),
      remindTime: item.remindTime || '09:00',
      branchId: item.branchId ? String(item.branchId) : '',
      category: item.category || '',
      payerCompany: item.payerCompany || '',
      hasBankDetails: Boolean(item.hasBankDetails),
      bankName: item.bankName || '',
      bankAccount: item.bankAccount || '',
      bankMfo: item.bankMfo || '',
      bankInn: item.bankInn || '',
      notes: item.notes || '',
    });
    setShowFormModal(true);
  };

  const handleAddCategory = async () => {
    const name = newCatName.trim();
    if (!name) return;
    setSavingCat(true);
    try {
      const res = await api.post('/payment-calendar/categories', { name });
      if (res.data?.success) {
        setLocalCategories((prev) => (prev.includes(name) ? prev : [...prev, name]));
        setForm((prev) => ({ ...prev, category: name }));
        setNewCatName('');
        setShowNewCatInput(false);
        toast.success(`"${name}" kategoriyasi qo'shildi`);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || "Kategoriya qo'shishda xatolik");
    } finally {
      setSavingCat(false);
    }
  };

  const handleSaveForm = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error("To'lov nomini kiriting");
      return;
    }
    const dayNum = parseInt(form.dayOfMonth, 10);
    if (!dayNum || dayNum < 1 || dayNum > 31) {
      toast.error("Oyning kuni 1 dan 31 gacha bo'lishi kerak");
      return;
    }

    setSavingForm(true);
    try {
      const payload = {
        title: form.title.trim(),
        amount: Number(parseNumberInput(form.amount)) || 0,
        currency: form.currency,
        dayOfMonth: dayNum,
        remindTime: form.remindTime || '09:00',
        branchId: form.branchId ? parseInt(form.branchId, 10) : null,
        category: form.category.trim() || null,
        payerCompany: form.payerCompany.trim() || null,
        hasBankDetails: Boolean(form.hasBankDetails),
        bankName: form.hasBankDetails ? form.bankName.trim() || null : null,
        bankAccount: form.hasBankDetails ? form.bankAccount.trim() || null : null,
        bankMfo: form.hasBankDetails ? form.bankMfo.trim() || null : null,
        bankInn: form.hasBankDetails ? form.bankInn.trim() || null : null,
        notes: form.notes.trim() || null,
      };
      if (editingItem) {
        await api.put(`/payment-calendar/${editingItem.id}`, payload);
        toast.success("To'lov yangilandi");
      } else {
        await api.post('/payment-calendar', payload);
        toast.success("To'lov kalendarga qo'shildi");
      }
      setShowFormModal(false);
      fetchCalendar(monthKey);
      window.dispatchEvent(new Event('payment-calendar-updated'));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Saqlashda xatolik');
    } finally {
      setSavingForm(false);
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`"${item.title}" to'lovini o'chirishni tasdiqlaysizmi?`)) return;
    try {
      await api.delete(`/payment-calendar/${item.id}`);
      toast.success("To'lov o'chirildi");
      fetchCalendar(monthKey);
      window.dispatchEvent(new Event('payment-calendar-updated'));
    } catch (err) {
      toast.error(err.response?.data?.message || "O'chirishda xatolik");
    }
  };

  const openPayModal = (item) => {
    setPayModalItem(item);
    const savedRate = item.usdRate || Number(localStorage.getItem('payment_cal_usd_rate') || 0);
    setPayForm({
      paidCash: item.paidCash > 0 ? formatNumberInput(item.paidCash) : '',
      paidCashCurrency: item.paidCash > 0 ? (item.paidCashCurrency || item.currency || 'UZS') : (item.currency || 'UZS'),
      paidTransfer: item.paidTransfer > 0 ? formatNumberInput(item.paidTransfer) : '',
      paidTransferCurrency: item.paidTransfer > 0 ? (item.paidTransferCurrency || 'UZS') : 'UZS',
      usdRate: savedRate > 0 ? formatNumberInput(savedRate) : '',
      paymentStatus: item.isPartial ? 'partial' : 'paid',
      manualStatus: false,
    });
  };

  const updatePayField = (field, rawVal) => {
    const formatted = formatNumberInput(rawVal);
    setPayForm((prev) => {
      const next = { ...prev, [field]: formatted };
      if (!prev.manualStatus && payModalItem) {
        const c = Number(parseNumberInput(next.paidCash)) || 0;
        const t = Number(parseNumberInput(next.paidTransfer)) || 0;
        const planned = Number(payModalItem.amount) || 0;
        const sameCur =
          (c === 0 || next.paidCashCurrency === payModalItem.currency) &&
          (t === 0 || next.paidTransferCurrency === payModalItem.currency);
        if (planned > 0 && sameCur) {
          const sum = c + t;
          next.paymentStatus = sum > 0 && sum < planned ? 'partial' : 'paid';
        } else {
          next.paymentStatus = (c > 0) !== (t > 0) ? 'partial' : 'paid';
        }
      }
      return next;
    });
  };

  const handleSavePay = async (e) => {
    e.preventDefault();
    if (!payModalItem) return;
    setSavingPay(true);
    try {
      const paidCash = Number(parseNumberInput(payForm.paidCash)) || 0;
      const paidTransfer = Number(parseNumberInput(payForm.paidTransfer)) || 0;
      const usdRate = Number(parseNumberInput(payForm.usdRate)) || 0;
      if (usdRate > 0) {
        localStorage.setItem('payment_cal_usd_rate', String(usdRate));
      }
      await api.post(`/payment-calendar/${payModalItem.id}/toggle-paid`, {
        monthKey,
        paymentStatus: payForm.paymentStatus,
        isPaid: payForm.paymentStatus === 'paid',
        paidCash,
        paidCashCurrency: payForm.paidCashCurrency,
        paidTransfer,
        paidTransferCurrency: payForm.paidTransferCurrency,
        usdRate: usdRate > 0 ? usdRate : null,
      });
      toast.success(
        payForm.paymentStatus === 'paid'
          ? `"${payModalItem.title}" to'liq to'langan deb belgilandi`
          : `"${payModalItem.title}" qisman to'langan deb saqlandi`
      );
      setPayModalItem(null);
      fetchCalendar(monthKey);
      window.dispatchEvent(new Event('payment-calendar-updated'));
    } catch (err) {
      toast.error(err.response?.data?.message || "To'lovni saqlashda xatolik");
    } finally {
      setSavingPay(false);
    }
  };

  const handleResetPaid = async (item) => {
    setTogglingId(item.id);
    try {
      await api.post(`/payment-calendar/${item.id}/toggle-paid`, {
        monthKey,
        paymentStatus: 'unpaid',
        isPaid: false,
        paidCash: 0,
        paidTransfer: 0,
      });
      toast.success("To'lov holati bekor qilindi");
      fetchCalendar(monthKey);
      window.dispatchEvent(new Event('payment-calendar-updated'));
    } catch (err) {
      toast.error(err.response?.data?.message || "Holatni o'zgartirishda xatolik");
    } finally {
      setTogglingId(null);
    }
  };

  const copyText = (text, label) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).then(() => toast.success(`${label} nusxalandi`));
  };

  const summary = data?.summary || {
    totalCount: 0,
    paidCount: 0,
    unpaidCount: 0,
    overdueCount: 0,
    totalUzs: 0,
    paidUzs: 0,
    unpaidUzs: 0,
    totalUsd: 0,
    paidUsd: 0,
    unpaidUsd: 0,
  };

  return (
    <div className="space-y-5 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900">To'lov kalendari</h1>

        <div className="flex flex-wrap items-center gap-2">
          {/* View mode toggle: Jadval / Kalendar */}
          <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-medium">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <List size={14} />
              Jadval
            </button>
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 rounded-lg inline-flex items-center gap-1.5 transition-colors ${
                viewMode === 'calendar'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <CalendarDays size={14} />
              Kalendar
            </button>
          </div>

          {/* Month Switcher */}
          <div className="flex items-center bg-white border border-slate-200 rounded-xl px-1 py-1">
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              title="Oldingi oy"
            >
              <ChevronLeft size={18} />
            </button>
            <span className="px-3 text-sm font-semibold text-slate-800 min-w-[130px] text-center">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
              className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100"
              title="Keyingi oy"
            >
              <ChevronRight size={18} />
            </button>
          </div>

          {!isCurrentMonth && (
            <button
              type="button"
              onClick={() => setMonthKey(getCurrentMonthKey())}
              className="px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50"
            >
              Bugun
            </button>
          )}

          <button
            type="button"
            onClick={() => openAddModal(1)}
            className="btn-primary text-sm py-2 px-3.5"
          >
            <Plus size={16} />
            <span>To'lov qo'shish</span>
          </button>
        </div>
      </div>

      {/* 4 Summary Cards — Dashboard gradient uslubida (Light & Dark mode) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div
          className="rounded-2xl p-4 text-white transition-transform duration-200 hover:-translate-y-0.5"
          style={{
            background: 'linear-gradient(135deg, #2563eb 0%, #3b82f6 100%)',
            boxShadow: '0 8px 24px rgba(37, 99, 235, 0.25)',
          }}
        >
          <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center mb-2.5">
            <CalendarClock size={18} className="text-white" />
          </div>
          <div className="text-2xl font-bold text-white leading-tight">{summary.totalCount}</div>
          <div className="text-xs font-medium text-white/90 mt-0.5">Oylik majburiy to'lovlar</div>
          {(summary.totalUzs > 0 || summary.totalUsd > 0) && (
            <div className="text-xs font-semibold text-white/95 mt-1.5">
              {summary.totalUzs > 0 ? formatMoney(summary.totalUzs, 'UZS') : ''}
              {summary.totalUzs > 0 && summary.totalUsd > 0 ? ' · ' : ''}
              {summary.totalUsd > 0 ? formatMoney(summary.totalUsd, 'USD') : ''}
            </div>
          )}
        </div>

        <div
          className="rounded-2xl p-4 text-white transition-transform duration-200 hover:-translate-y-0.5"
          style={{
            background: 'linear-gradient(135deg, #059669 0%, #10b981 100%)',
            boxShadow: '0 8px 24px rgba(16, 185, 129, 0.25)',
          }}
        >
          <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center mb-2.5">
            <CheckCircle2 size={18} className="text-white" />
          </div>
          <div className="text-2xl font-bold text-white leading-tight">{summary.paidCount}</div>
          <div className="text-xs font-medium text-white/90 mt-0.5">Bajarilgan to'lovlar</div>
          {(summary.paidUzs > 0 || summary.paidUsd > 0) && (
            <div className="text-xs font-semibold text-white/95 mt-1.5">
              {summary.paidUzs > 0 ? formatMoney(summary.paidUzs, 'UZS') : ''}
              {summary.paidUzs > 0 && summary.paidUsd > 0 ? ' · ' : ''}
              {summary.paidUsd > 0 ? formatMoney(summary.paidUsd, 'USD') : ''}
            </div>
          )}
        </div>

        <div
          className="rounded-2xl p-4 text-white transition-transform duration-200 hover:-translate-y-0.5"
          style={{
            background: 'linear-gradient(135deg, #d97706 0%, #f59e0b 100%)',
            boxShadow: '0 8px 24px rgba(245, 158, 11, 0.25)',
          }}
        >
          <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center mb-2.5">
            <Clock size={18} className="text-white" />
          </div>
          <div className="text-2xl font-bold text-white leading-tight">{summary.unpaidCount}</div>
          <div className="text-xs font-medium text-white/90 mt-0.5">Kutilayotgan to'lovlar</div>
          {(summary.unpaidUzs > 0 || summary.unpaidUsd > 0) && (
            <div className="text-xs font-semibold text-white/95 mt-1.5">
              {summary.unpaidUzs > 0 ? formatMoney(summary.unpaidUzs, 'UZS') : ''}
              {summary.unpaidUzs > 0 && summary.unpaidUsd > 0 ? ' · ' : ''}
              {summary.unpaidUsd > 0 ? formatMoney(summary.unpaidUsd, 'USD') : ''}
            </div>
          )}
        </div>

        <div
          className="rounded-2xl p-4 text-white transition-transform duration-200 hover:-translate-y-0.5"
          style={{
            background: 'linear-gradient(135deg, #eb3349 0%, #f45c43 100%)',
            boxShadow: '0 8px 24px rgba(235, 51, 73, 0.25)',
          }}
        >
          <div className="w-8 h-8 rounded-xl bg-white/20 flex items-center justify-center mb-2.5">
            <AlertTriangle size={18} className="text-white" />
          </div>
          <div className="text-2xl font-bold text-white leading-tight">{summary.overdueCount}</div>
          <div className="text-xs font-medium text-white/90 mt-0.5">Kechikkan to'lovlar</div>
          {(summary.overdueUzs > 0 || summary.overdueUsd > 0) && (
            <div className="text-xs font-semibold text-white/95 mt-1.5">
              {summary.overdueUzs > 0 ? formatMoney(summary.overdueUzs, 'UZS') : ''}
              {summary.overdueUzs > 0 && summary.overdueUsd > 0 ? ' · ' : ''}
              {summary.overdueUsd > 0 ? formatMoney(summary.overdueUsd, 'USD') : ''}
            </div>
          )}
        </div>
      </div>

      {/* Main Content: Calendar OR Table */}
      {viewMode === 'calendar' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50">
            {WEEKDAYS_UZ.map((wd) => (
              <div key={wd} className="py-2 text-center text-xs font-semibold text-slate-600">
                {wd}
              </div>
            ))}
          </div>

          {loading && !data ? (
            <div className="py-16 flex items-center justify-center text-slate-400">
              <Loader2 className="animate-spin mr-2" size={20} /> Yuklanmoqda...
            </div>
          ) : (
            <div className="grid grid-cols-7 divide-x divide-y divide-slate-200">
              {calendarCells.map((cell) => {
                if (cell.empty) {
                  return <div key={cell.key} className="min-h-[96px] bg-slate-50/50" />;
                }

                return (
                  <div
                    key={cell.key}
                    className={`min-h-[96px] p-1.5 flex flex-col group ${
                      cell.isToday ? 'bg-teal-50/40 dark:bg-teal-950/30' : 'bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span
                        className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${
                          cell.isToday ? 'bg-teal-600 text-white' : 'text-slate-700'
                        }`}
                      >
                        {cell.day}
                      </span>
                      <button
                        type="button"
                        onClick={() => openAddModal(cell.day)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-opacity"
                        title={`${cell.day}-kuniga to'lov qo'shish`}
                      >
                        <Plus size={14} />
                      </button>
                    </div>

                    <div className="space-y-1 flex-1">
                      {cell.items.slice(0, MAX_CELL_ITEMS).map((item) => {
                        const meta = getStatusMeta(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setSelectedDayNum(cell.day)}
                            title={`${item.title}${item.amount > 0 ? ` — ${formatMoney(item.amount, item.currency)}` : ''} (${meta.label})`}
                            className={`w-full text-left px-1.5 py-1 rounded border text-[11px] leading-tight truncate flex items-center gap-1 transition-colors hover:brightness-95 ${meta.chipClass}`}
                          >
                            {item.isPaid && <Check size={11} className="shrink-0" />}
                            <span className="truncate">{item.title}</span>
                          </button>
                        );
                      })}
                      {cell.items.length > MAX_CELL_ITEMS && (
                        <button
                          type="button"
                          onClick={() => setSelectedDayNum(cell.day)}
                          className="w-full text-left px-1.5 py-0.5 text-[11px] font-medium text-teal-700 hover:bg-teal-50 rounded transition-colors"
                        >
                          + yana {cell.items.length - MAX_CELL_ITEMS} ta
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">
              {monthLabel} to'lovlari
            </h2>
            <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-xs">
              {[
                { id: 'all', label: `Barchasi (${summary.totalCount})` },
                { id: 'unpaid', label: `Kutilayotgan (${summary.unpaidCount})` },
                ...(summary.partialCount > 0 ? [{ id: 'partial', label: `Qisman (${summary.partialCount})` }] : []),
                { id: 'paid', label: `Bajarilgan (${summary.paidCount})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterStatus(tab.id)}
                  className={`px-2.5 py-1 rounded-md font-medium transition-colors ${
                    filterStatus === tab.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {loading && !data ? (
            <div className="py-14 flex items-center justify-center text-slate-400">
              <Loader2 className="animate-spin mr-2" size={20} /> Yuklanmoqda...
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="py-12 text-center text-slate-500">
              <CalendarDays size={28} className="mx-auto mb-2 text-slate-300" />
              <p className="text-sm">
                {summary.totalCount === 0
                  ? "Hali hech qanday oylik to'lov kiritilmagan."
                  : "Bu filtr bo'yicha to'lov yo'q."}
              </p>
              {summary.totalCount === 0 && (
                <button
                  type="button"
                  onClick={() => openAddModal(1)}
                  className="mt-3 text-sm font-medium text-teal-700 hover:underline"
                >
                  + Birinchi to'lovni qo'shish
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2.5 w-24">Kun</th>
                    <th className="text-left font-semibold px-4 py-2.5">To'lov nomi</th>
                    <th className="text-left font-semibold px-4 py-2.5">Firma / Rekvizit</th>
                    <th className="text-right font-semibold px-4 py-2.5">Summa</th>
                    <th className="text-left font-semibold px-4 py-2.5">Holat</th>
                    <th className="text-right font-semibold px-4 py-2.5 w-52">Amal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((item) => {
                    const meta = getStatusMeta(item);
                    const busy = togglingId === item.id;
                    const hasReqs = item.hasBankDetails && (item.bankName || item.bankAccount || item.bankMfo || item.bankInn);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center justify-center px-2.5 py-1 rounded-lg bg-slate-100 text-slate-800 font-semibold text-xs">
                            {item.dayOfMonth}-kun
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className={`font-medium ${item.isPaid ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                            {item.title}
                          </div>
                          {(item.category || item.branchName || item.notes) && (
                            <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-2">
                              {item.category && <span>{item.category}</span>}
                              {item.branchName && <span>· {item.branchName}</span>}
                              {item.notes && <span>· {item.notes}</span>}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {item.payerCompany && (
                            <div className="font-medium text-slate-700">{item.payerCompany}</div>
                          )}
                          {hasReqs ? (
                            <button
                              type="button"
                              onClick={() => setRequisitesItem(item)}
                              className="mt-0.5 inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 hover:underline font-medium"
                            >
                              <Landmark size={13} />
                              Rekvizitlarni ko'rish
                            </button>
                          ) : !item.payerCompany ? (
                            <span className="text-slate-400">—</span>
                          ) : null}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                          <div>
                            {item.amount > 0 ? formatMoney(item.amount, item.currency) : <span className="text-slate-400 font-normal">—</span>}
                          </div>
                          {(item.paidCash > 0 || item.paidTransfer > 0) && (
                            <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                              {item.paidCash > 0 && <span>Naqd: {formatMoney(item.paidCash, item.paidCashCurrency || item.currency)}</span>}
                              {item.paidCash > 0 && item.paidTransfer > 0 && <span> · </span>}
                              {item.paidTransfer > 0 && <span>Perech.: {formatMoney(item.paidTransfer, item.paidTransferCurrency || item.currency)}</span>}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-md border ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                          {(() => {
                            const remText = getRemainingText(item);
                            return remText ? (
                              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 mt-1">
                                {remText}
                              </div>
                            ) : null;
                          })()}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {item.isPaid ? (
                              <button
                                type="button"
                                onClick={() => handleResetPaid(item)}
                                disabled={busy}
                                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100 inline-flex items-center gap-1"
                                title="To'langanlikni bekor qilish"
                              >
                                <RotateCcw size={13} />
                                Bekor qilish
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openPayModal(item)}
                                disabled={busy}
                                className={`px-3 py-1.5 text-xs font-semibold rounded-lg text-white inline-flex items-center gap-1 ${
                                  item.isPartial
                                    ? 'bg-blue-600 hover:bg-blue-700'
                                    : 'bg-emerald-600 hover:bg-emerald-700'
                                }`}
                              >
                                <Check size={14} />
                                {item.isPartial ? "To'ldirish" : "To'ladim"}
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                              title="Tahrirlash"
                            >
                              <Pencil size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDelete(item)}
                              className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600"
                              title="O'chirish"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Payment Modal */}
      {showFormModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg shadow-xl max-h-[90vh] flex flex-col">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
                <h3 className="font-semibold text-slate-900">
                  {editingItem ? "To'lovni tahrirlash" : "Yangi oylik to'lov"}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveForm} className="p-5 space-y-4 overflow-y-auto">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">To'lov nomi *</label>
                  <input
                    type="text"
                    required
                    placeholder="Masalan: Arenda to'lovlari, Xodimlar maoshi"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Summa (ixtiyoriy)</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      placeholder="0"
                      value={form.amount}
                      onChange={(e) => setForm({ ...form, amount: formatNumberInput(e.target.value) })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Valyuta</label>
                    <select
                      value={form.currency}
                      onChange={(e) => setForm({ ...form, currency: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500 bg-white"
                    >
                      <option value="UZS">UZS</option>
                      <option value="USD">USD</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Har oyning kuni (1-31) *</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      required
                      value={form.dayOfMonth}
                      onChange={(e) => setForm({ ...form, dayOfMonth: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Eslatma vaqti</label>
                    <input
                      type="time"
                      value={form.remindTime}
                      onChange={(e) => setForm({ ...form, remindTime: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                    />
                  </div>
                </div>

                {/* Category Dropdown + inline "+" */}
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kategoriya</label>
                  <div className="flex gap-2">
                    <select
                      value={form.category}
                      onChange={(e) => setForm({ ...form, category: e.target.value })}
                      className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500 bg-white"
                    >
                      <option value="">Tanlang (ixtiyoriy)</option>
                      {localCategories.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setShowNewCatInput((v) => !v)}
                      className="px-3 py-2 rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 flex items-center justify-center"
                      title="Yangi kategoriya qo'shish"
                    >
                      <Plus size={16} />
                    </button>
                  </div>

                  {showNewCatInput && (
                    <div className="flex gap-2 mt-2">
                      <input
                        type="text"
                        placeholder="Yangi kategoriya nomi..."
                        value={newCatName}
                        onChange={(e) => setNewCatName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddCategory();
                          }
                        }}
                        className="flex-1 px-3 py-1.5 text-sm border border-teal-400 rounded-xl focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddCategory}
                        disabled={savingCat || !newCatName.trim()}
                        className="px-3 py-1.5 text-xs font-semibold rounded-xl bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-50"
                      >
                        {savingCat ? '...' : "Qo'shish"}
                      </button>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Filial (ixtiyoriy)</label>
                    <select
                      value={form.branchId}
                      onChange={(e) => setForm({ ...form, branchId: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500 bg-white"
                    >
                      <option value="">Umumiy</option>
                      {(data?.branches || []).map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Qaysi firma orqali to'lanadi</label>
                    <input
                      type="text"
                      placeholder="Masalan: Family Capital MChJ"
                      value={form.payerCompany}
                      onChange={(e) => setForm({ ...form, payerCompany: e.target.value })}
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                    />
                  </div>
                </div>

                {/* Optional Bank Requisites */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.hasBankDetails}
                      onChange={(e) => setForm({ ...form, hasBankDetails: e.target.checked })}
                      className="w-4 h-4 accent-teal-600"
                    />
                    <span className="text-sm font-medium text-slate-800">Bank rekvizitlarini kiritish</span>
                  </label>

                  {form.hasBankDetails && (
                    <div className="grid grid-cols-2 gap-2.5 pt-1">
                      <div className="col-span-2">
                        <label className="block text-xs text-slate-600 mb-1">Bank nomi</label>
                        <input
                          type="text"
                          placeholder="Masalan: Sanoat Qurilish Banki"
                          value={form.bankName}
                          onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-500"
                        />
                      </div>
                      <div className="col-span-2">
                        <label className="block text-xs text-slate-600 mb-1">Hisob raqam (H/R)</label>
                        <input
                          type="text"
                          placeholder="2020 8000 ..."
                          value={form.bankAccount}
                          onChange={(e) => setForm({ ...form, bankAccount: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-500 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">MFO</label>
                        <input
                          type="text"
                          placeholder="00440"
                          value={form.bankMfo}
                          onChange={(e) => setForm({ ...form, bankMfo: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-500 font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">INN (STIR)</label>
                        <input
                          type="text"
                          placeholder="300123456"
                          value={form.bankInn}
                          onChange={(e) => setForm({ ...form, bankInn: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-500 font-mono"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Izoh (ixtiyoriy)</label>
                  <input
                    type="text"
                    placeholder="Masalan: Shartnoma raqami yoki qo'shimcha ma'lumot"
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowFormModal(false)}
                    className="btn-secondary text-sm py-2"
                  >
                    Bekor qilish
                  </button>
                  <button type="submit" disabled={savingForm} className="btn-primary text-sm py-2">
                    {savingForm && <Loader2 size={15} className="animate-spin" />}
                    Saqlash
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Bank Requisites Modal */}
      {requisitesItem && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900 truncate pr-2">{requisitesItem.title} — Rekvizitlar</h3>
                <button
                  type="button"
                  onClick={() => setRequisitesItem(null)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="p-5 space-y-3 text-sm">
                {[
                  { label: "To'lovchi firma", value: requisitesItem.payerCompany },
                  { label: 'Bank nomi', value: requisitesItem.bankName },
                  { label: 'Hisob raqam (H/R)', value: requisitesItem.bankAccount, mono: true },
                  { label: 'MFO', value: requisitesItem.bankMfo, mono: true },
                  { label: 'INN (STIR)', value: requisitesItem.bankInn, mono: true },
                  { label: 'Izoh', value: requisitesItem.notes },
                ]
                  .filter((row) => row.value)
                  .map((row) => (
                    <div key={row.label} className="flex items-center justify-between gap-3 py-1.5 border-b border-slate-100 last:border-0">
                      <div className="min-w-0">
                        <div className="text-xs text-slate-500">{row.label}</div>
                        <div className={`font-medium text-slate-900 break-all ${row.mono ? 'font-mono' : ''}`}>
                          {row.value}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyText(row.value, row.label)}
                        className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 shrink-0"
                        title="Nusxalash"
                      >
                        <Copy size={15} />
                      </button>
                    </div>
                  ))}
              </div>
              <div className="px-5 py-3 border-t border-slate-200 flex justify-end bg-slate-50 rounded-b-2xl">
                <button
                  type="button"
                  onClick={() => setRequisitesItem(null)}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  Yopish
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Day Payments Modal (when clicking a day in Calendar view) */}
      {selectedDayNum !== null && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">
                  {selectedDayNum}-{MONTHS_UZ[monthNum - 1]} to'lovlari ({selectedDayItems.length} ta)
                </h3>
                <button
                  type="button"
                  onClick={() => setSelectedDayNum(null)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-4 max-h-[60vh] overflow-y-auto divide-y divide-slate-100">
                {selectedDayItems.map((item) => {
                  const meta = getStatusMeta(item);
                  const busy = togglingId === item.id;
                  const hasReqs = item.hasBankDetails && (item.bankName || item.bankAccount || item.bankMfo || item.bankInn);
                  return (
                    <div key={item.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className={`text-sm font-medium truncate ${item.isPaid ? 'text-slate-400 line-through' : 'text-slate-900'}`}>
                          {item.title}
                        </div>
                        <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                          {item.amount > 0 && (
                            <span className="font-semibold text-slate-700">{formatMoney(item.amount, item.currency)}</span>
                          )}
                          <span className={`px-1.5 py-0.5 rounded border text-[11px] ${meta.badgeClass}`}>{meta.label}</span>
                          {hasReqs && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedDayNum(null);
                                setRequisitesItem(item);
                              }}
                              className="text-teal-700 hover:underline font-medium"
                            >
                              Rekvizit
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            if (item.isPaid) {
                              handleResetPaid(item);
                            } else {
                              setSelectedDayNum(null);
                              openPayModal(item);
                            }
                          }}
                          disabled={busy}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-lg inline-flex items-center gap-1 ${
                            item.isPaid
                              ? 'border border-slate-200 text-slate-600 hover:bg-slate-100'
                              : item.isPartial
                              ? 'bg-blue-600 text-white hover:bg-blue-700'
                              : 'bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                        >
                          {item.isPaid ? <RotateCcw size={13} /> : <Check size={13} />}
                          {item.isPaid ? 'Bekor' : item.isPartial ? "To'ldirish" : "To'ladim"}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDayNum(null);
                            openEditModal(item);
                          }}
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                          title="Tahrirlash"
                        >
                          <Pencil size={14} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="px-5 py-3 border-t border-slate-200 flex justify-between items-center bg-slate-50 rounded-b-2xl">
                <button
                  type="button"
                  onClick={() => {
                    const day = selectedDayNum;
                    setSelectedDayNum(null);
                    openAddModal(day);
                  }}
                  className="text-xs font-semibold text-teal-700 hover:underline inline-flex items-center gap-1"
                >
                  <Plus size={14} /> Shu kunga to'lov qo'shish
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedDayNum(null)}
                  className="btn-secondary text-xs py-1.5 px-3"
                >
                  Yopish
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Pay Modal (Naqd + Perechisleniya + Qisman/To'liq) */}
      {payModalItem && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <div className="min-w-0 pr-2">
                  <h3 className="font-semibold text-slate-900 truncate">{payModalItem.title}</h3>
                  {payModalItem.amount > 0 && (
                    <p className="text-xs text-slate-500 mt-0.5">
                      Reja: <span className="font-semibold text-slate-700">{formatMoney(payModalItem.amount, payModalItem.currency)}</span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPayModalItem(null)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSavePay} className="p-5 space-y-4">
                {(() => {
                  const rate = Number(parseNumberInput(payForm.usdRate)) || 0;
                  const cashAmt = Number(parseNumberInput(payForm.paidCash)) || 0;
                  const trAmt = Number(parseNumberInput(payForm.paidTransfer)) || 0;
                  const cashUsdEq = payForm.paidCashCurrency === 'UZS' && cashAmt > 0 && rate > 0 ? cashAmt / rate : null;
                  const trUsdEq = payForm.paidTransferCurrency === 'UZS' && trAmt > 0 && rate > 0 ? trAmt / rate : null;

                  let sumUzs = 0;
                  let sumUsd = 0;
                  if (payForm.paidCashCurrency === 'USD') sumUsd += cashAmt;
                  else sumUzs += cashAmt;
                  if (payForm.paidTransferCurrency === 'USD') sumUsd += trAmt;
                  else sumUzs += trAmt;

                  const parts = [];
                  if (sumUzs > 0) parts.push(formatMoney(sumUzs, 'UZS'));
                  if (sumUsd > 0) parts.push(formatMoney(sumUsd, 'USD'));
                  const summaryStr = parts.length ? parts.join(' + ') : formatMoney(0, payModalItem.currency);
                  const totalInUsd = rate > 0 && sumUzs > 0 ? sumUsd + sumUzs / rate : null;
                  const remainingUsd =
                    payModalItem.currency === 'USD' && payModalItem.amount > 0 && totalInUsd !== null
                      ? Math.max(0, payModalItem.amount - totalInUsd)
                      : null;

                  const fmtUsd = (v) => `$${v.toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

                  return (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          $ kursi (1 $ = so'm)
                        </label>
                        <input
                          type="text"
                          inputMode="numeric"
                          placeholder="Masalan: 12 800"
                          value={payForm.usdRate}
                          onChange={(e) => setPayForm((p) => ({ ...p, usdRate: formatNumberInput(e.target.value) }))}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                        />
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Naqd</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={payForm.paidCash}
                              onChange={(e) => updatePayField('paidCash', e.target.value)}
                              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                            />
                            <select
                              value={payForm.paidCashCurrency}
                              onChange={(e) => setPayForm((p) => ({ ...p, paidCashCurrency: e.target.value }))}
                              className="w-24 px-2.5 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-teal-500 font-medium"
                            >
                              <option value="UZS">so'm</option>
                              <option value="USD">$</option>
                            </select>
                          </div>
                          {cashUsdEq !== null && (
                            <div className="text-xs font-medium text-teal-700 dark:text-teal-400 mt-1">
                              ≈ {fmtUsd(cashUsdEq)}
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-700 mb-1">Perechisleniya</label>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              inputMode="numeric"
                              placeholder="0"
                              value={payForm.paidTransfer}
                              onChange={(e) => updatePayField('paidTransfer', e.target.value)}
                              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                            />
                            <select
                              value={payForm.paidTransferCurrency}
                              onChange={(e) => setPayForm((p) => ({ ...p, paidTransferCurrency: e.target.value }))}
                              className="w-24 px-2.5 py-2 text-sm border border-slate-300 rounded-xl bg-white focus:outline-none focus:border-teal-500 font-medium"
                            >
                              <option value="UZS">so'm</option>
                              <option value="USD">$</option>
                            </select>
                          </div>
                          {trUsdEq !== null && (
                            <div className="text-xs font-medium text-teal-700 dark:text-teal-400 mt-1">
                              ≈ {fmtUsd(trUsdEq)}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-600">
                            Jami kiritildi: <strong className="text-slate-900">{summaryStr}</strong>
                          </span>
                        </div>
                        {totalInUsd !== null && (
                          <div className="flex items-center justify-between gap-2 pt-0.5 border-t border-slate-200/70">
                            <span className="text-teal-700 dark:text-teal-400 font-semibold">
                              $ ekvivalenti: ≈ {fmtUsd(totalInUsd)}
                            </span>
                            {remainingUsd !== null && remainingUsd > 0 && (
                              <span className="text-amber-700 dark:text-amber-400 font-medium">
                                Qoldiq: {fmtUsd(remainingUsd)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  );
                })()}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">To'lov holati</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPayForm((p) => ({ ...p, paymentStatus: 'partial', manualStatus: true }))}
                      className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                        payForm.paymentStatus === 'partial'
                          ? 'bg-blue-50 border-blue-400 text-blue-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      Qisman to'langan
                    </button>
                    <button
                      type="button"
                      onClick={() => setPayForm((p) => ({ ...p, paymentStatus: 'paid', manualStatus: true }))}
                      className={`py-2 px-3 rounded-xl border text-xs font-semibold transition-colors ${
                        payForm.paymentStatus === 'paid'
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      To'liq to'langan
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  {payModalItem.isPartial ? (
                    <button
                      type="button"
                      onClick={() => {
                        const target = payModalItem;
                        setPayModalItem(null);
                        handleResetPaid(target);
                      }}
                      className="text-xs font-medium text-red-600 hover:underline"
                    >
                      To'lovni bekor qilish
                    </button>
                  ) : (
                    <span />
                  )}

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setPayModalItem(null)}
                      className="btn-secondary text-sm py-2"
                    >
                      Yopish
                    </button>
                    <button type="submit" disabled={savingPay} className="btn-primary text-sm py-2">
                      {savingPay && <Loader2 size={15} className="animate-spin" />}
                      Saqlash
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
