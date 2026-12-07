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
  Bell,
  Send,
  X,
  Loader2,
  CalendarDays,
} from 'lucide-react';
import ModalPortal from '../../components/common/ModalPortal';
import { formatNumberInput, parseNumberInput } from '../../lib/formatters';

const MONTHS_UZ = [
  'Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun',
  'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr',
];

const WEEKDAYS_UZ = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];

const CATEGORY_PRESETS = ['Ijara', 'Kommunal', 'Soliq', 'Kredit', 'Internet / Aloqa', 'Boshqa'];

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

function getStatusMeta(item) {
  if (item.isPaid) {
    return {
      label: "To'langan",
      badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      chipClass: 'bg-emerald-50 text-emerald-800 border-emerald-200 line-through opacity-80',
    };
  }
  if (item.daysLeft < 0) {
    return {
      label: `${Math.abs(item.daysLeft)} kun kechikdi`,
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      chipClass: 'bg-red-50 text-red-800 border-red-300 font-medium',
    };
  }
  if (item.daysLeft === 0) {
    return {
      label: "Bugun to'lang",
      badgeClass: 'bg-red-50 text-red-700 border-red-200',
      chipClass: 'bg-red-100 text-red-900 border-red-300 font-semibold',
    };
  }
  if (item.daysLeft <= 3) {
    return {
      label: `${item.daysLeft} kun qoldi`,
      badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
      chipClass: 'bg-amber-50 text-amber-900 border-amber-300',
    };
  }
  return {
    label: `${item.daysLeft} kun qoldi`,
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    chipClass: 'bg-slate-50 text-slate-800 border-slate-200',
  };
}

export default function PaymentCalendarPage() {
  const [monthKey, setMonthKey] = useState(getCurrentMonthKey);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState(null);
  const [filterStatus, setFilterStatus] = useState('all'); // 'all' | 'unpaid' | 'paid'
  const [togglingId, setTogglingId] = useState(null);

  // Add/Edit modal
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [savingForm, setSavingForm] = useState(false);
  const [form, setForm] = useState({
    title: '',
    amount: '',
    currency: 'UZS',
    dayOfMonth: '1',
    branchId: '',
    category: '',
    notes: '',
  });

  // Reminder settings modal
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingReminder, setTestingReminder] = useState(false);
  const [settingsForm, setSettingsForm] = useState({
    enabled: true,
    telegramEnabled: true,
    telegramBotToken: '',
    telegramChatId: '',
    smsEnabled: false,
    smsPhone: '',
    remindTime: '09:00',
  });

  const fetchCalendar = async (targetMonth = monthKey) => {
    setLoading(true);
    try {
      const res = await api.get('/payment-calendar', { params: { month: targetMonth } });
      if (res.data?.success) {
        setData(res.data.data);
        if (res.data.data.settings) {
          setSettingsForm({
            enabled: res.data.data.settings.enabled,
            telegramEnabled: res.data.data.settings.telegramEnabled,
            telegramBotToken: res.data.data.settings.telegramBotToken || '',
            telegramChatId: res.data.data.settings.telegramChatId || '',
            smsEnabled: res.data.data.settings.smsEnabled,
            smsPhone: res.data.data.settings.smsPhone || '',
            remindTime: res.data.data.settings.remindTime || '09:00',
          });
        }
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

  // Build calendar cells (Monday-first)
  const calendarCells = useMemo(() => {
    const totalDays = data?.daysInMonth || new Date(yearNum, monthNum, 0).getDate();
    const firstWeekday = new Date(Date.UTC(yearNum, monthNum - 1, 1)).getUTCDay(); // 0=Sun..6=Sat
    const leadingBlanks = (firstWeekday + 6) % 7; // Mon=0..Sun=6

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
    if (filterStatus === 'unpaid') return list.filter((i) => !i.isPaid);
    return list;
  }, [data, filterStatus]);

  const openAddModal = (presetDay = 1) => {
    setEditingItem(null);
    setForm({
      title: '',
      amount: '',
      currency: 'UZS',
      dayOfMonth: String(presetDay),
      branchId: '',
      category: '',
      notes: '',
    });
    setShowFormModal(true);
  };

  const openEditModal = (item) => {
    setEditingItem(item);
    setForm({
      title: item.title || '',
      amount: item.amount ? formatNumberInput(item.amount) : '',
      currency: item.currency || 'UZS',
      dayOfMonth: String(item.dayOfMonth || 1),
      branchId: item.branchId ? String(item.branchId) : '',
      category: item.category || '',
      notes: item.notes || '',
    });
    setShowFormModal(true);
  };

  const handleSaveForm = async (e) => {
    e.preventDefault();
    if (!form.title.trim()) {
      toast.error("To'lov nomini kiriting");
      return;
    }
    const dayNum = parseInt(form.dayOfMonth, 10);
    if (!dayNum || dayNum < 1 || dayNum > 31) {
      toast.error('Oyning kuni 1 dan 31 gacha bo\'lishi kerak');
      return;
    }

    setSavingForm(true);
    try {
      const payload = {
        title: form.title.trim(),
        amount: Number(parseNumberInput(form.amount)) || 0,
        currency: form.currency,
        dayOfMonth: dayNum,
        branchId: form.branchId ? parseInt(form.branchId, 10) : null,
        category: form.category.trim() || null,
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
    } catch (err) {
      toast.error(err.response?.data?.message || "O'chirishda xatolik");
    }
  };

  const handleTogglePaid = async (item) => {
    setTogglingId(item.id);
    try {
      const nextPaid = !item.isPaid;
      await api.post(`/payment-calendar/${item.id}/toggle-paid`, {
        monthKey,
        isPaid: nextPaid,
      });
      toast.success(nextPaid ? `"${item.title}" to'langan deb belgilandi` : "To'lov holati bekor qilindi");
      fetchCalendar(monthKey);
    } catch (err) {
      toast.error(err.response?.data?.message || "Holatni o'zgartirishda xatolik");
    } finally {
      setTogglingId(null);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await api.put('/payment-calendar/settings', settingsForm);
      toast.success('Eslatma sozlamalari saqlandi');
      setShowSettingsModal(false);
      fetchCalendar(monthKey);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Sozlamalarni saqlashda xatolik');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestReminder = async () => {
    setTestingReminder(true);
    try {
      // Avval joriy formani saqlab, keyin test yuboramiz
      await api.put('/payment-calendar/settings', settingsForm);
      const res = await api.post('/payment-calendar/test-reminder');
      if (res.data?.success) {
        toast.success(res.data.message || 'Test xabar yuborildi!');
      } else {
        toast.error(res.data?.message || 'Test xabar yuborilmadi');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Test xabar yuborishda xatolik');
    } finally {
      setTestingReminder(false);
    }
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
        <div>
          <h1 className="text-xl font-bold text-slate-900">To'lov kalendari</h1>
          <p className="text-sm text-slate-500">
            Har oylik majburiy to'lovlar va avtomatik eslatmalar (3 kun, 1 kun, to'lov kuni)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
            onClick={() => setShowSettingsModal(true)}
            className="px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-xl text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
          >
            <Bell size={16} />
            <span>Eslatma</span>
          </button>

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

      {/* Summary Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Jami oylik ({summary.totalCount} ta)</div>
          <div className="text-lg font-bold text-slate-900 mt-1">{formatMoney(summary.totalUzs, 'UZS')}</div>
          {summary.totalUsd > 0 && (
            <div className="text-xs font-medium text-slate-600 mt-0.5">+ {formatMoney(summary.totalUsd, 'USD')}</div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">To'langan ({summary.paidCount} ta)</div>
          <div className="text-lg font-bold text-emerald-700 mt-1">{formatMoney(summary.paidUzs, 'UZS')}</div>
          {summary.paidUsd > 0 && (
            <div className="text-xs font-medium text-emerald-700 mt-0.5">+ {formatMoney(summary.paidUsd, 'USD')}</div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="text-xs text-slate-500">Qolgan ({summary.unpaidCount} ta)</div>
          <div className="text-lg font-bold text-slate-900 mt-1">{formatMoney(summary.unpaidUzs, 'UZS')}</div>
          {summary.unpaidUsd > 0 && (
            <div className="text-xs font-medium text-slate-600 mt-0.5">+ {formatMoney(summary.unpaidUsd, 'USD')}</div>
          )}
        </div>

        <div className={`border rounded-xl p-4 ${summary.overdueCount > 0 ? 'bg-red-50/70 border-red-200' : 'bg-white border-slate-200'}`}>
          <div className="text-xs text-slate-500">Muddati o'tgan</div>
          <div className={`text-lg font-bold mt-1 ${summary.overdueCount > 0 ? 'text-red-700' : 'text-slate-900'}`}>
            {summary.overdueCount} ta
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            {summary.overdueCount > 0 ? "To'lanmaguncha har kuni eslatiladi" : "Kechikkan to'lov yo'q"}
          </div>
        </div>
      </div>

      {/* Calendar Grid */}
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
                return <div key={cell.key} className="min-h-[92px] bg-slate-50/50" />;
              }

              return (
                <div
                  key={cell.key}
                  className={`min-h-[92px] p-1.5 flex flex-col group ${
                    cell.isToday ? 'bg-teal-50/40' : 'bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1">
                    <span
                      className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full ${
                        cell.isToday
                          ? 'bg-teal-600 text-white'
                          : 'text-slate-700'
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
                    {cell.items.map((item) => {
                      const meta = getStatusMeta(item);
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleTogglePaid(item)}
                          disabled={togglingId === item.id}
                          title={`${item.title} — ${formatMoney(item.amount, item.currency)} (${meta.label}). Bosib holatni o'zgartiring`}
                          className={`w-full text-left px-1.5 py-1 rounded border text-[11px] leading-tight truncate flex items-center gap-1 transition-colors hover:brightness-95 ${meta.chipClass}`}
                        >
                          {item.isPaid && <Check size={11} className="shrink-0" />}
                          <span className="truncate">{item.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Payments List Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            {monthLabel} to'lovlari ro'yxati
          </h2>
          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg text-xs">
            {[
              { id: 'all', label: `Barchasi (${summary.totalCount})` },
              { id: 'unpaid', label: `To'lanmagan (${summary.unpaidCount})` },
              { id: 'paid', label: `To'langan (${summary.paidCount})` },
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

        {filteredItems.length === 0 ? (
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
                  <th className="text-right font-semibold px-4 py-2.5">Summa</th>
                  <th className="text-left font-semibold px-4 py-2.5">Holat</th>
                  <th className="text-right font-semibold px-4 py-2.5 w-52">Amal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item) => {
                  const meta = getStatusMeta(item);
                  const busy = togglingId === item.id;
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 font-medium text-slate-700 whitespace-nowrap">
                        Har oy {item.dayOfMonth}-kun
                      </td>
                      <td className="px-4 py-3">
                        <div className={`font-medium ${item.isPaid ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                          {item.title}
                        </div>
                        {(item.branchName || item.category || item.notes) && (
                          <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-2">
                            {item.category && <span>{item.category}</span>}
                            {item.branchName && <span>· {item.branchName}</span>}
                            {item.notes && <span>· {item.notes}</span>}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-900 whitespace-nowrap">
                        {formatMoney(item.amount, item.currency)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`inline-block px-2 py-0.5 text-xs font-medium rounded-md border ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {item.isPaid ? (
                            <button
                              type="button"
                              onClick={() => handleTogglePaid(item)}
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
                              onClick={() => handleTogglePaid(item)}
                              disabled={busy}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 inline-flex items-center gap-1"
                            >
                              <Check size={14} />
                              To'ladim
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

      {/* Add / Edit Payment Modal */}
      {showFormModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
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

              <form onSubmit={handleSaveForm} className="p-5 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">To'lov nomi *</label>
                  <input
                    type="text"
                    required
                    placeholder="Masalan: Bino ijarasi, Elektr energiya"
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">Summa</label>
                    <input
                      type="text"
                      inputMode="decimal"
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
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Kategoriya (ixtiyoriy)</label>
                  <div className="flex flex-wrap gap-1.5 mb-1.5">
                    {CATEGORY_PRESETS.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setForm({ ...form, category: form.category === cat ? '' : cat })}
                        className={`px-2 py-0.5 text-xs rounded-md border ${
                          form.category === cat
                            ? 'bg-teal-50 border-teal-400 text-teal-800 font-medium'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Izoh (ixtiyoriy)</label>
                  <input
                    type="text"
                    placeholder="Masalan: Karta raqam yoki shartnoma"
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

      {/* Reminder Settings Modal */}
      {showSettingsModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-md shadow-xl">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
                <h3 className="font-semibold text-slate-900">Eslatma sozlamalari</h3>
                <button
                  type="button"
                  onClick={() => setShowSettingsModal(false)}
                  className="p-1 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleSaveSettings} className="p-5 space-y-4">
                <p className="text-xs text-slate-500">
                  To'lanmagan har bir to'lov uchun 3 kun qolganda, 1 kun qolganda, to'lov kuni va muddati o'tsa har kuni xabar boradi ("To'ladim" bosilmaguncha).
                </p>

                <div className="flex items-center justify-between py-2 border-b border-slate-100">
                  <span className="text-sm font-medium text-slate-800">Avtomatik eslatmalar</span>
                  <input
                    type="checkbox"
                    checked={settingsForm.enabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, enabled: e.target.checked })}
                    className="w-4 h-4 accent-teal-600"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Eslatma yuborish vaqti (Toshkent)
                  </label>
                  <input
                    type="time"
                    value={settingsForm.remindTime}
                    onChange={(e) => setSettingsForm({ ...settingsForm, remindTime: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-xl focus:outline-none focus:border-teal-500"
                  />
                </div>

                {/* Telegram section */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-medium text-slate-800">Telegram bot orqali</span>
                    <input
                      type="checkbox"
                      checked={settingsForm.telegramEnabled}
                      onChange={(e) => setSettingsForm({ ...settingsForm, telegramEnabled: e.target.checked })}
                      className="w-4 h-4 accent-teal-600"
                    />
                  </label>
                  {settingsForm.telegramEnabled && (
                    <>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Bot Token (bo'sh qolsa .env dan oladi)</label>
                        <input
                          type="text"
                          placeholder="123456:ABC-DEF..."
                          value={settingsForm.telegramBotToken}
                          onChange={(e) => setSettingsForm({ ...settingsForm, telegramBotToken: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-600 mb-1">Telegram Chat ID (shaxsiy ID yoki guruh ID)</label>
                        <input
                          type="text"
                          placeholder="Masalan: 123456789 yoki -100..."
                          value={settingsForm.telegramChatId}
                          onChange={(e) => setSettingsForm({ ...settingsForm, telegramChatId: e.target.value })}
                          className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-500"
                        />
                      </div>
                    </>
                  )}
                </div>

                {/* SMS section */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <label className="flex items-center justify-between cursor-pointer">
                    <span className="text-sm font-medium text-slate-800">SMS (Eskiz) orqali</span>
                    <input
                      type="checkbox"
                      checked={settingsForm.smsEnabled}
                      onChange={(e) => setSettingsForm({ ...settingsForm, smsEnabled: e.target.checked })}
                      className="w-4 h-4 accent-teal-600"
                    />
                  </label>
                  {settingsForm.smsEnabled && (
                    <div>
                      <label className="block text-xs text-slate-600 mb-1">Telefon raqam (+998...)</label>
                      <input
                        type="text"
                        placeholder="+998901234567"
                        value={settingsForm.smsPhone}
                        onChange={(e) => setSettingsForm({ ...settingsForm, smsPhone: e.target.value })}
                        className="w-full px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-teal-500"
                      />
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2">
                  <button
                    type="button"
                    onClick={handleTestReminder}
                    disabled={testingReminder}
                    className="px-3 py-2 text-xs font-medium rounded-xl border border-slate-300 text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1.5"
                  >
                    {testingReminder ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                    Test xabar yuborish
                  </button>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSettingsModal(false)}
                      className="btn-secondary text-sm py-2"
                    >
                      Yopish
                    </button>
                    <button type="submit" disabled={savingSettings} className="btn-primary text-sm py-2">
                      {savingSettings && <Loader2 size={15} className="animate-spin" />}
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

