import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import {
  MessageSquare,
  Send,
  Settings,
  AlertCircle,
  RefreshCw,
  Users,
  Phone,
  Building2,
  FileText,
  Plus,
  Loader2,
  ShieldCheck,
  Clock,
  Check,
  Wallet,
  Cake,
  UserCheck,
  Gift,
  BellRing,
} from 'lucide-react';

const fmt = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('ru-RU').format(n));

const GUEST_PRESETS = [
  {
    title: 'Mehmonxonaga taklif / Chegirma',
    text: "Hurmatli mijoz! Family Hotel mehmonxonalar tarmog'ida siz uchun maxsus chegirmalar amal qilmoqda. Band qilish: +998 55 055 58 58, +998 33 707 05 55",
  },
  {
    title: 'Bayram tabrigi',
    text: "Hurmatli mijoz! Family Hotel mehmonxonalar tarmog'i sizni bayram bilan samimiy tabriklaydi! Murojaat uchun: +998 55 055 58 58, +998 33 707 05 55",
  },
  {
    title: 'Yangi filial / Xizmat yangiligi',
    text: "Hurmatli mijoz! Family Hotel mehmonxonalar tarmog'ida yangi qulayliklar yaratildi. Tashrifingizni kutamiz! Tel: +998 55 055 58 58, +998 33 707 05 55",
  },
];

const STAFF_PRESETS = [
  {
    title: "🎂 Tug'ilgan kun tabrigi ({name})",
    text: "Hurmatli {name}! Family Hotel jamoasi sizni tug'ilgan kuningiz bilan samimiy tabriklaydi! Sizga mustahkam sog'lik, oilaviy baxt va ishlaringizda ulkan zafarlar tilaymiz!",
  },
  {
    title: '🎉 Bayram tabrigi ({name})',
    text: "Hurmatli {name}! Family Hotel rahbariyati sizni bayram bilan samimiy tabriklaydi! Fidokorona mehnatingiz uchun rahmat, ishlaringizga rivoj tilaymiz!",
  },
  {
    title: "📢 Yig'ilish / E'lon",
    text: "Hurmatli {name}! Family Hotel ({branch}) xodimlari uchun muhim e'lon: bugun soat 15:00 da umumiy yig'ilish bo'lib o'tadi. Vaqtida qatnashishingiz so'raladi.",
  },
];

const ROLE_LABELS = {
  admin: 'Admin',
  director: 'Direktor',
  cleaner: 'Tozalik xodimi',
  operator: 'Call Operator',
  hr: 'HR',
  marketer: 'Marketolog',
  supervisor: 'Nazoratchi',
  investor: 'Investor',
  owner: 'Owner',
};

export default function MarketingSms() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [templates, setTemplates] = useState([]);
  const [loadingTemplates, setLoadingTemplates] = useState(false);

  // Sub-mode: 'guests' (Mehmonlar) vs 'staff' (Faol xodimlar & Tug'ilgan kun)
  const [modeTab, setModeTab] = useState('guests');

  // Eskiz config modal / panel
  const [showConfig, setShowConfig] = useState(false);
  const [cfgForm, setCfgForm] = useState({ email: '', secretKey: '', from: '4546' });
  const [savingCfg, setSavingCfg] = useState(false);

  // Guest Send SMS state
  const [selectedBranches, setSelectedBranches] = useState(['all']);
  const [message, setMessage] = useState('');
  const smsTextareaRef = useRef(null);
  const [testPhone, setTestPhone] = useState('');
  const [sendingBatch, setSendingBatch] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  // Staff Send SMS & Birthday state
  const [staffBranches, setStaffBranches] = useState(['all']);
  const [staffRoles, setStaffRoles] = useState(['all']);
  const [staffMessage, setStaffMessage] = useState(STAFF_PRESETS[0].text);
  const [sendingStaffSms, setSendingStaffSms] = useState(false);
  const [sendingIndividualId, setSendingIndividualId] = useState(null);

  const [autoBirthdayEnabled, setAutoBirthdayEnabled] = useState(true);
  const [birthdayTemplate, setBirthdayTemplate] = useState(STAFF_PRESETS[0].text);
  const [savingBirthdayCfg, setSavingBirthdayCfg] = useState(false);

  // Moderation submit state
  const [newTemplateText, setNewTemplateText] = useState('');
  const [submittingTemplate, setSubmittingTemplate] = useState(false);

  // Oddiy ' apostrofga aylantirish (GSM-7 standartida 160 ta belgi 1 ta SMS bo'lishi uchun)
  const normalizeSmsText = (txt) => (txt || '').replace(/[‘’`ʻʼ]/g, "'");

  const loadTemplates = useCallback(async () => {
    setLoadingTemplates(true);
    try {
      const res = await api.get('/marketing/sms/templates');
      setTemplates(Array.isArray(res.data.data) ? res.data.data : []);
    } catch (e) {
      // silent if not connected yet
    } finally {
      setLoadingTemplates(false);
    }
  }, []);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/marketing/sms/overview');
      const d = res.data.data;
      setData(d);
      setCfgForm({
        email: d.account?.email || '',
        secretKey: d.account?.hasSecretKey ? '••••••••' : '',
        from: d.account?.from || '4546',
      });
      if (d.staff) {
        setAutoBirthdayEnabled(Boolean(d.staff.autoBirthdayEnabled));
        setBirthdayTemplate(d.staff.birthdayTemplate || STAFF_PRESETS[0].text);
      }
      if (d.account?.connected) {
        loadTemplates();
      }
    } catch (e) {
      toast.error(e.response?.data?.message || 'SMS ma’lumotlarini yuklashda xatolik');
    } finally {
      setLoading(false);
    }
  }, [loadTemplates]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const handleSaveConfig = async (e) => {
    e.preventDefault();
    if (savingCfg) return;
    setSavingCfg(true);
    try {
      const res = await api.post('/marketing/sms/config', cfgForm);
      toast.success(res.data.message || 'Eskiz.uz sozlamalari saqlandi');
      setShowConfig(false);
      loadOverview();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Sozlamalarni saqlashda xatolik');
    } finally {
      setSavingCfg(false);
    }
  };

  const handleSaveBirthdayConfig = async (nextAuto = autoBirthdayEnabled, nextTpl = birthdayTemplate) => {
    if (savingBirthdayCfg) return;
    setSavingBirthdayCfg(true);
    try {
      const res = await api.post('/marketing/sms/staff/birthday-config', {
        autoBirthdayEnabled: nextAuto,
        birthdayTemplate: normalizeSmsText(nextTpl),
      });
      toast.success(res.data.message || 'Tug‘ilgan kun sozlamalari saqlandi!');
      loadOverview();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Sozlamalarni saqlashda xatolik');
    } finally {
      setSavingBirthdayCfg(false);
    }
  };

  const handleSubmitTemplate = async (e) => {
    e.preventDefault();
    if (!newTemplateText.trim() || submittingTemplate) return;
    setSubmittingTemplate(true);
    try {
      const res = await api.post('/marketing/sms/templates', { template: normalizeSmsText(newTemplateText.trim()) });
      toast.success(res.data.message || 'Shablon Eskiz moderatsiyasiga yuborildi!');
      setNewTemplateText('');
      loadTemplates();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Moderatsiyaga yuborishda xatolik');
    } finally {
      setSubmittingTemplate(false);
    }
  };

  const toggleBranch = (id) => {
    if (id === 'all') {
      setSelectedBranches(['all']);
      return;
    }
    setSelectedBranches((prev) => {
      const withoutAll = prev.filter((x) => x !== 'all');
      if (withoutAll.includes(id)) {
        const next = withoutAll.filter((x) => x !== id);
        return next.length === 0 ? ['all'] : next;
      } else {
        return [...withoutAll, id];
      }
    });
  };

  const toggleStaffBranch = (id) => {
    if (id === 'all') {
      setStaffBranches(['all']);
      return;
    }
    setStaffBranches((prev) => {
      const withoutAll = prev.filter((x) => x !== 'all');
      if (withoutAll.includes(id)) {
        const next = withoutAll.filter((x) => x !== id);
        return next.length === 0 ? ['all'] : next;
      } else {
        return [...withoutAll, id];
      }
    });
  };

  const toggleStaffRole = (role) => {
    if (role === 'all') {
      setStaffRoles(['all']);
      return;
    }
    setStaffRoles((prev) => {
      const withoutAll = prev.filter((x) => x !== 'all');
      if (withoutAll.includes(role)) {
        const next = withoutAll.filter((x) => x !== role);
        return next.length === 0 ? ['all'] : next;
      } else {
        return [...withoutAll, role];
      }
    });
  };

  const recipientCount = useMemo(() => {
    if (!data) return 0;
    if (selectedBranches.includes('all')) {
      return data.totals?.validPhones || 0;
    }
    return (data.branches || [])
      .filter((b) => selectedBranches.includes(b.branchId))
      .reduce((acc, b) => acc + (b.validPhones || 0), 0);
  }, [data, selectedBranches]);

  const calcSmsParts = (txt) => {
    if (!txt) return 1;
    const clean = normalizeSmsText(txt);
    const isCyrillicOrSpecial = /[^\u0000-\u007f]/.test(clean);
    const singleLimit = isCyrillicOrSpecial ? 70 : 160;
    const multiLimit = isCyrillicOrSpecial ? 67 : 153;
    if (clean.length <= singleLimit) return 1;
    return Math.ceil(clean.length / multiLimit);
  };

  const smsParts = useMemo(() => calcSmsParts(message), [message]);
  const staffSmsParts = useMemo(() => calcSmsParts(staffMessage), [staffMessage]);

  const filteredActiveStaff = useMemo(() => {
    const list = data?.staff?.list || [];
    return list.filter((u) => {
      const branchOk = staffBranches.includes('all') || staffBranches.includes(u.branchId);
      const roleOk = staffRoles.includes('all') || staffRoles.includes(u.role);
      return branchOk && roleOk;
    });
  }, [data, staffBranches, staffRoles]);

  const filteredStaffWithValidPhone = useMemo(() => {
    const seen = new Set();
    return filteredActiveStaff.filter((u) => {
      if (!u.validPhone || seen.has(u.validPhone)) return false;
      seen.add(u.validPhone);
      return true;
    });
  }, [filteredActiveStaff]);

  const handleSendTest = async () => {
    if (!testPhone.trim()) {
      toast.error('Test uchun telefon raqam kiriting (masalan: +998901234567)');
      return;
    }
    if (!message.trim()) {
      toast.error('SMS matnini kiriting');
      return;
    }
    setSendingTest(true);
    try {
      const res = await api.post('/marketing/sms/send', {
        mode: 'test',
        testPhone: testPhone.trim(),
        message: normalizeSmsText(message.trim()),
      });
      toast.success(res.data.message || 'Test SMS yuborildi!');
      loadOverview();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Test SMS yuborishda xatolik');
    } finally {
      setSendingTest(false);
    }
  };

  const handleSendBatch = async () => {
    if (!message.trim()) {
      toast.error('SMS matnini kiriting');
      return;
    }
    if (recipientCount === 0) {
      toast.error('Tanlangan filiallarda yaroqli telefon raqamlar mavjud emas');
      return;
    }
    if (!window.confirm(`Haqiqatan ham ${fmt(recipientCount)} ta mijozga ushbu SMS xabarnomani yubormoqchimisiz?`)) {
      return;
    }
    setSendingBatch(true);
    try {
      const res = await api.post('/marketing/sms/send', {
        mode: 'batch',
        branchIds: selectedBranches,
        message: normalizeSmsText(message.trim()),
      });
      toast.success(res.data.message || 'Ommaviy SMS yuborildi!');
      loadOverview();
    } catch (e) {
      toast.error(e.response?.data?.message || 'SMS rassilka yuborishda xatolik');
    } finally {
      setSendingBatch(false);
    }
  };

  const handleSendStaffBatch = async () => {
    if (!staffMessage.trim()) {
      toast.error('Xodimlar uchun SMS matnini kiriting');
      return;
    }
    if (filteredStaffWithValidPhone.length === 0) {
      toast.error('Tanlangan faol xodimlarda yaroqli telefon raqam topilmadi');
      return;
    }
    if (
      !window.confirm(
        `Haqiqatan ham ${filteredStaffWithValidPhone.length} nafar faol xodimga SMS yubormoqchimisiz?`
      )
    ) {
      return;
    }
    setSendingStaffSms(true);
    try {
      const res = await api.post('/marketing/sms/staff/send', {
        branchIds: staffBranches,
        roles: staffRoles,
        message: normalizeSmsText(staffMessage.trim()),
      });
      toast.success(res.data.message || 'Xodimlarga SMS yuborildi!');
      loadOverview();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Xodimlarga SMS yuborishda xatolik');
    } finally {
      setSendingStaffSms(false);
    }
  };

  const handleSendSingleBirthdayCongrats = async (staffMember) => {
    if (!staffMember.validPhone) {
      toast.error(`${staffMember.name} uchun telefon raqam kiritilmagan!`);
      return;
    }
    setSendingIndividualId(staffMember.id);
    try {
      const res = await api.post('/marketing/sms/staff/send', {
        userIds: [staffMember.id],
        message: normalizeSmsText(birthdayTemplate || STAFF_PRESETS[0].text),
        isBirthdayCongrats: true,
      });
      toast.success(res.data.message || `${staffMember.name} ga tabrik SMS yuborildi! 🎂`);
      loadOverview();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Tabrik SMS yuborishda xatolik');
    } finally {
      setSendingIndividualId(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex justify-center py-16">
        <Loader2 className="w-8 h-8 animate-spin text-slate-400" />
      </div>
    );
  }

  const acc = data?.account || {};
  const totals = data?.totals || {};
  const branches = data?.branches || [];
  const staffData = data?.staff || {};
  const history = data?.history || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <MessageSquare className="w-6 h-6 text-indigo-600" /> SMS xabarnoma va rassilka (Eskiz.uz)
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Mehmonlar bazasiga hamda faol filial xodimlariga (tug‘ilgan kun va e’lonlar) SMS yuborish
          </p>
        </div>
        <button className="btn-secondary" onClick={loadOverview} disabled={loading}>
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Yangilash
        </button>
      </div>

      {/* Top Status & KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="card !p-4 flex flex-col justify-between border-l-4 border-l-indigo-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Users className="w-4 h-4 text-indigo-500" /> Mehmonlar SMS bazasi
            </span>
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
              {totals.validPercent}%
            </span>
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">{fmt(totals.validPhones)} ta</div>
          <div className="mt-1 text-xs text-slate-500">Jami {fmt(totals.uniqueGuests)} nafar unique mehmondan</div>
        </div>

        <div className="card !p-4 flex flex-col justify-between border-l-4 border-l-pink-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Cake className="w-4 h-4 text-pink-500" /> Faol xodimlar
            </span>
            {staffData.todayBirthdaysCount > 0 && (
              <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 animate-pulse">
                🎂 Bugun: {staffData.todayBirthdaysCount} ta
              </span>
            )}
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {fmt(staffData.validPhonesCount || 0)} <span className="text-sm font-normal text-slate-500">/ {fmt(staffData.totalActive || 0)} nafar</span>
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Tug‘ilgan sanasi bor: <b>{fmt(staffData.withBirthDateCount || 0)} nafar</b>
          </div>
        </div>

        <div className="card !p-4 flex flex-col justify-between border-l-4 border-l-sky-500">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500 flex items-center gap-1.5">
              <Wallet className="w-4 h-4 text-sky-500" /> Eskiz.uz balansi
            </span>
            {acc.connected ? (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 flex items-center gap-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Ulangan
              </span>
            ) : (
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">
                Ulanmagan
              </span>
            )}
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {acc.connected && acc.balance !== null ? `${fmt(acc.balance)} so‘m` : '—'}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Sender ID (Alfanom): <b className="text-slate-700">{acc.from || '4546'}</b>
          </div>
        </div>

        <div className="card !p-4 flex flex-col justify-between bg-slate-900 text-white">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" /> Eskiz.uz API shlyuz
            </span>
          </div>
          <div className="mt-2 text-sm font-medium text-slate-200 truncate">
            {acc.email || 'Yuridik shaxs shartnomasi kutilmoqda'}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowConfig((v) => !v)}
              className="w-full py-1.5 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-white flex items-center justify-center gap-1.5 transition-colors"
            >
              <Settings className="w-3.5 h-3.5" />
              {acc.configured ? 'API sozlamalar' : 'Eskiz API ni ulash'}
            </button>
          </div>
        </div>
      </div>

      {/* Eskiz API Settings Collapsible Card */}
      {showConfig && (
        <div className="card border-2 border-indigo-500/30 bg-indigo-50/30">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Settings className="w-5 h-5 text-indigo-600" /> Eskiz.uz SMS API sozlamalari (notify.eskiz.uz)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                my.eskiz.uz kabinetingizda yuridik shaxs shartnomasi imzolangach, «Настройки API» bo‘limidagi Email va Secret Key ni shu yerga kiriting.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveConfig} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Eskiz email (login) <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                value={cfgForm.email}
                onChange={(e) => setCfgForm({ ...cfgForm, email: e.target.value })}
                placeholder="masalan: info@hotelbase.uz"
                className="input-field"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Secret key (Секретный ключ API) <span className="text-red-500">*</span>
              </label>
              <input
                type="password"
                value={cfgForm.secretKey}
                onChange={(e) => setCfgForm({ ...cfgForm, secretKey: e.target.value })}
                placeholder="40 belgili maxfiy kod"
                className="input-field font-mono"
                required
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Sender ID (kimdan borishi)
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={cfgForm.from}
                  onChange={(e) => setCfgForm({ ...cfgForm, from: e.target.value })}
                  placeholder="4546"
                  className="input-field"
                />
                <button
                  type="submit"
                  disabled={savingCfg}
                  className="btn-primary shrink-0 min-w-[130px] justify-center"
                >
                  {savingCfg ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Saqlanmoqda...
                    </>
                  ) : (
                    'Saqlash va ulash'
                  )}
                </button>
              </div>
            </div>
          </form>

          {acc.error && (
            <div className="mt-3 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>Eskiz javobi: {acc.error}</span>
            </div>
          )}
        </div>
      )}

      {/* Mode Switcher: 1. Mehmonlarga SMS rassilka | 2. Faol xodimlar va tug'ilgan kun */}
      <div className="flex flex-wrap gap-2 bg-slate-100 p-1.5 rounded-2xl w-fit border border-slate-200">
        <button
          type="button"
          onClick={() => setModeTab('guests')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            modeTab === 'guests'
              ? 'bg-white text-indigo-600 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Users className="w-4 h-4" />
          Mehmonlarga SMS rassilka ({fmt(totals.validPhones)})
        </button>

        <button
          type="button"
          onClick={() => setModeTab('staff')}
          className={`px-4 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
            modeTab === 'staff'
              ? 'bg-white text-pink-600 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <Cake className="w-4 h-4" />
          Faol xodimlar va tug‘ilgan kun ({fmt(staffData.validPhonesCount || 0)})
          {staffData.todayBirthdaysCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-pink-100 text-pink-700">
              🎂 {staffData.todayBirthdaysCount}
            </span>
          )}
        </button>
      </div>

      {modeTab === 'guests' ? (
        /* ==================== MEHMONLARGA SMS RASSILKA ==================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: SMS Rassilka Yuborish (7 cols) */}
          <div className="lg:col-span-7 space-y-6">
            <div className="card space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <Send className="w-5 h-5 text-primary-600" /> Mehmonlarga ommaviy SMS yuborish
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Filiallarni tanlang va tasdiqlangan shablon matni asosida mijozlarga SMS jo‘nating
                  </p>
                </div>
                <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                  Qabul qiluvchilar: {fmt(recipientCount)} ta raqam
                </span>
              </div>

              {/* 1. Filial tanlash */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  1. Qaysi filial mijozlariga yuborilsin?
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleBranch('all')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                      selectedBranches.includes('all')
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {selectedBranches.includes('all') && <Check className="w-3.5 h-3.5" />}
                    Barcha filiallar ({fmt(totals.validPhones)})
                  </button>

                  {branches
                    .filter((b) => b.uniqueGuests > 0)
                    .map((b) => {
                      const active = selectedBranches.includes(b.branchId);
                      return (
                        <button
                          key={b.branchId}
                          type="button"
                          onClick={() => toggleBranch(b.branchId)}
                          className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                            active
                              ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          {active && <Check className="w-3.5 h-3.5" />}
                          <span>{b.branchName}</span>
                          <span
                            className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                              active ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {fmt(b.validPhones)}
                          </span>
                        </button>
                      );
                    })}
                </div>
              </div>

              {/* 2. Tayyor shablonlar */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">
                    2. Tayyor namuna yoki Eskiz shablonini tanlang
                  </label>
                </div>
                <div className="flex flex-wrap gap-2">
                  {GUEST_PRESETS.map((tpl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setMessage(tpl.text)}
                      className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-indigo-50 hover:text-indigo-700 text-slate-700 font-medium border border-slate-200 transition-colors"
                    >
                      + {tpl.title}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. SMS matni */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">
                    3. SMS xabar matni <span className="text-red-500">*</span>
                  </label>
                  <span className="text-xs text-slate-500">
                    <b>{message.length}</b> ta belgi • <b>{smsParts}</b> ta SMS
                  </span>
                </div>
                <textarea
                  ref={smsTextareaRef}
                  rows={6}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Eskiz.uz moderatsiyasidan o‘tgan SMS matnini shu yerga yozing yoki yuqoridagi shablonlardan tanlang..."
                  className="input-field !h-auto min-h-[150px] py-3 text-sm leading-relaxed resize-y"
                />
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <span>
                    Jami yuboriladigan SMS hajmi: <b>{fmt(recipientCount * smsParts)} ta SMS</b>
                  </span>
                </div>
              </div>

              {/* 4. Test yuborish va Ommaviy yuborish */}
              <div className="pt-3 border-t border-slate-200 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2 flex-1">
                  <input
                    type="text"
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    placeholder="Test raqam: +99890..."
                    className="input-field text-xs py-2"
                  />
                  <button
                    type="button"
                    onClick={handleSendTest}
                    disabled={sendingTest || !acc.configured}
                    className="btn-secondary text-xs py-2 px-3 shrink-0 disabled:opacity-50"
                    title={!acc.configured ? 'Avval Eskiz API ni ulang' : ''}
                  >
                    {sendingTest ? <Loader2 className="w-4 h-4 animate-spin" /> : <Phone className="w-3.5 h-3.5" />}
                    Test SMS
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleSendBatch}
                  disabled={sendingBatch || !acc.configured || recipientCount === 0}
                  className="btn-primary justify-center min-w-[210px] disabled:opacity-50"
                  title={!acc.configured ? 'Avval Eskiz API ni ulang' : ''}
                >
                  {sendingBatch ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Yuborilmoqda...
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" /> {fmt(recipientCount)} ta raqamga yuborish
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Eskiz Mening Matnlarim (Moderatsiya shablonlari) */}
            <div className="card space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <FileText className="w-5 h-5 text-indigo-600" /> Eskiz.uz «Mening matnlarim» (Shablonlar moderatsiyasi)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Yangi SMS matnini Eskiz saytiga kirmasdan, to‘g‘ridan-to‘g‘ri shu yerdan mobil kompaniyalar moderatsiyasiga yuboring
                  </p>
                </div>
                {acc.connected && (
                  <button
                    type="button"
                    onClick={loadTemplates}
                    disabled={loadingTemplates}
                    className="btn-secondary text-xs py-1.5 px-2.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loadingTemplates ? 'animate-spin' : ''}`} />
                  </button>
                )}
              </div>

              <form onSubmit={handleSubmitTemplate} className="space-y-2.5">
                <textarea
                  rows={4}
                  value={newTemplateText}
                  onChange={(e) => setNewTemplateText(e.target.value)}
                  placeholder="Moderatsiyaga yuborish uchun yangi SMS shablon matnini shu yerga to‘liq kiriting..."
                  className="input-field !h-auto min-h-[100px] py-2.5 text-sm leading-relaxed resize-y"
                />
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={submittingTemplate || !acc.connected || !newTemplateText.trim()}
                    className="btn-primary text-xs py-2 px-4 shrink-0 disabled:opacity-50"
                  >
                    {submittingTemplate ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                    Moderatsiyaga yuborish
                  </button>
                </div>
              </form>

              {templates.length > 0 ? (
                <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                  {templates.map((t, i) => {
                    const txt = t.original_text || t.template || t.text || '';
                    const st = (t.status || '').toLowerCase();
                    const isApproved =
                      st !== 'moderation' &&
                      (st.includes('service') || st.includes('reklama') || st.includes('approved') || st.includes('completed') || st.includes('active'));
                    return (
                      <div
                        key={t.id || i}
                        onClick={() => {
                          setMessage(txt);
                          toast.success('Shablon yuqoridagi «3. SMS xabar matni» oynasiga ko‘chirildi!');
                          setTimeout(() => {
                            smsTextareaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                            smsTextareaRef.current?.focus();
                          }, 50);
                        }}
                        className="p-3 rounded-xl border border-slate-200 hover:border-indigo-300 bg-slate-50/70 hover:bg-indigo-50/30 cursor-pointer transition-colors flex items-start justify-between gap-3"
                      >
                        <p className="text-xs text-slate-800 leading-relaxed">{txt}</p>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            isApproved ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {isApproved ? `✓ ${t.status}` : (t.status || 'Tekshiruvda')}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-slate-500 bg-slate-50 rounded-xl p-3 border border-slate-200">
                  {acc.connected
                    ? 'Hozircha Eskiz kabinetingizda shablonlar ro‘yxati bo‘sh.'
                    : 'Eskiz.uz API ulangandan so‘ng tasdiqlangan shablonlaringiz shu yerda avtomatik ko‘rinadi.'}
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Branch Phone Stats Table & Send History (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            <div className="card !p-0 overflow-hidden">
              <div className="p-4 border-b border-slate-200 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-indigo-600" /> Filiallar bo‘yicha mehmonlar SMS bazasi
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Har bir filialdagi unique mehmonlar va yaroqli raqamlar
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold uppercase text-slate-500">
                      <th className="py-2.5 px-4">Filial</th>
                      <th className="py-2.5 px-3 text-right">Unique mehmon</th>
                      <th className="py-2.5 px-3 text-right">SMS raqamlar</th>
                      <th className="py-2.5 px-4 text-right">Ulushi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {branches
                      .filter((b) => b.uniqueGuests > 0)
                      .sort((a, b) => b.validPhones - a.validPhones)
                      .map((b) => (
                        <tr key={b.branchId} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 font-semibold text-slate-800">{b.branchName}</td>
                          <td className="py-2.5 px-3 text-right text-slate-600">{fmt(b.uniqueGuests)}</td>
                          <td className="py-2.5 px-3 text-right font-bold text-emerald-600">{fmt(b.validPhones)} ta</td>
                          <td className="py-2.5 px-4 text-right">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                b.validPercent >= 50
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : b.validPercent >= 25
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {b.validPercent}%
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-900 text-white text-xs font-bold">
                      <td className="py-3 px-4">JAMI (Dublikatlarsiz)</td>
                      <td className="py-3 px-3 text-right">{fmt(totals.uniqueGuests)}</td>
                      <td className="py-3 px-3 text-right text-emerald-400">{fmt(totals.validPhones)} ta</td>
                      <td className="py-3 px-4 text-right">{totals.validPercent}%</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>

            {/* Yuborilgan SMS rassilkalar tarixi */}
            <div className="card space-y-3">
              <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-500" /> Yuborilgan SMS rassilkalar tarixi
              </h3>
              {history.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  Hozircha SMS rassilka yuborilmagan
                </p>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {history.map((h) => (
                    <div key={h.id} className="p-3 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-slate-800">{h.branchLabel}</span>
                        <span className="text-[11px] font-bold text-emerald-600">
                          {fmt(h.sentCount)} ta SMS
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 line-clamp-2">{h.message}</p>
                      <div className="flex items-center justify-between text-[10px] text-slate-400 pt-1">
                        <span>{new Date(h.createdAt).toLocaleString('uz-UZ')}</span>
                        <span>{h.userName}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* ==================== FAOL XODIMLAR & TUG'ILGAN KUN ==================== */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Avtomatik Tug'ilgan kun Tabrigi + Xodimlarga Xabar Yuborish (7 cols) */}
          <div className="lg:col-span-7 space-y-6">
            {/* 1-Karta: Avtomatik Tug'ilgan Kun SMS Tabrigi */}
            <div className="card border-2 border-pink-500/20 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-pink-100 text-pink-600 flex items-center justify-center shrink-0">
                    <Cake className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                      Avtomatik tug‘ilgan kun tabrigi (faol xodimlar uchun)
                    </h2>
                    <p className="text-xs text-slate-500">
                      Har kuni ertalab soat 09:00 da tug‘ilgan kuni bo‘lgan faol xodimlarga avtomatik SMS tabrik yuboriladi
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    const next = !autoBirthdayEnabled;
                    setAutoBirthdayEnabled(next);
                    handleSaveBirthdayConfig(next, birthdayTemplate);
                  }}
                  disabled={savingBirthdayCfg}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-2 ${
                    autoBirthdayEnabled
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-slate-100 text-slate-600 border-slate-300'
                  }`}
                >
                  <BellRing className="w-3.5 h-3.5" />
                  {autoBirthdayEnabled ? 'Avto-tabrik: YOQILGAN' : 'Avto-tabrik: O‘CHIRILGAN'}
                </button>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">
                    Avtomatik tug‘ilgan kun tabrigi matni (<code className="text-pink-600">{'{name}'}</code> — xodim ismi bilan almashadi)
                  </label>
                  <span className="text-xs text-slate-500">
                    <b>{birthdayTemplate.length}</b> ta belgi • <b>{calcSmsParts(birthdayTemplate)}</b> ta SMS
                  </span>
                </div>
                <textarea
                  rows={4}
                  value={birthdayTemplate}
                  onChange={(e) => setBirthdayTemplate(e.target.value)}
                  className="input-field !h-auto min-h-[110px] py-2.5 text-sm leading-relaxed resize-y"
                />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Misol: <i>{birthdayTemplate.replace(/\{name\}|\{ism\}/gi, 'Sardor Roxataliyev')}</i>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSaveBirthdayConfig(autoBirthdayEnabled, birthdayTemplate)}
                    disabled={savingBirthdayCfg}
                    className="btn-primary text-xs py-2 px-4 shrink-0"
                  >
                    {savingBirthdayCfg ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Shablonni saqlash'}
                  </button>
                </div>
              </div>
            </div>

            {/* 2-Karta: Faol xodimlarga qo'lda SMS yuborish (Filial va lavozim bo'yicha) */}
            <div className="card space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                    <UserCheck className="w-5 h-5 text-indigo-600" /> Faol filial xodimlariga SMS yuborish
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tanlangan filial yoki lavozimdagi faol xodimlarga tabrik, yig‘ilish yoki e’lon yuborish
                  </p>
                </div>
                <span className="text-xs font-bold px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200">
                  Faol xodimlar: {fmt(filteredStaffWithValidPhone.length)} nafar
                </span>
              </div>

              {/* 1. Filial tanlash */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  1. Filialni tanlang
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleStaffBranch('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                      staffBranches.includes('all')
                        ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {staffBranches.includes('all') && <Check className="w-3.5 h-3.5" />}
                    Barcha filiallar
                  </button>
                  {branches.map((b) => {
                    const active = staffBranches.includes(b.branchId);
                    return (
                      <button
                        key={b.branchId}
                        type="button"
                        onClick={() => toggleStaffBranch(b.branchId)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                          active
                            ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>{b.branchName}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Lavozim tanlash */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  2. Lavozimni tanlang
                </label>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleStaffRole('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 ${
                      staffRoles.includes('all')
                        ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {staffRoles.includes('all') && <Check className="w-3.5 h-3.5" />}
                    Barcha lavozimlar
                  </button>
                  {['admin', 'director', 'cleaner', 'operator', 'hr', 'marketer'].map((r) => {
                    const active = staffRoles.includes(r);
                    return (
                      <button
                        key={r}
                        type="button"
                        onClick={() => toggleStaffRole(r)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-all flex items-center gap-1.5 ${
                          active
                            ? 'bg-pink-600 text-white border-pink-600 shadow-sm'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                        <span>{ROLE_LABELS[r] || r}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. Tayyor shablonlar */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  3. Xodimlar uchun namuna shablonlar (<code className="text-indigo-600">{'{name}'}</code> — xodim ismi, <code className="text-indigo-600">{'{branch}'}</code> — filiali)
                </label>
                <div className="flex flex-wrap gap-2">
                  {STAFF_PRESETS.map((tpl, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setStaffMessage(tpl.text)}
                      className="text-xs px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-pink-50 hover:text-pink-700 text-slate-700 font-medium border border-slate-200 transition-colors"
                    >
                      + {tpl.title}
                    </button>
                  ))}
                </div>
              </div>

              {/* 4. SMS matni */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">
                    4. SMS xabar matni <span className="text-red-500">*</span>
                  </label>
                  <span className="text-xs text-slate-500">
                    <b>{staffMessage.length}</b> ta belgi • <b>{staffSmsParts}</b> ta SMS
                  </span>
                </div>
                <textarea
                  rows={5}
                  value={staffMessage}
                  onChange={(e) => setStaffMessage(e.target.value)}
                  className="input-field !h-auto min-h-[140px] py-3 text-sm leading-relaxed resize-y"
                />
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
                  <span>
                    Jami yuboriladigan SMS hajmi: <b>{fmt(filteredStaffWithValidPhone.length * staffSmsParts)} ta SMS</b>
                  </span>
                </div>
              </div>

              <div className="flex justify-end pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={handleSendStaffBatch}
                  disabled={sendingStaffSms || !acc.configured || filteredStaffWithValidPhone.length === 0}
                  className="btn-primary justify-center min-w-[220px] disabled:opacity-50"
                  title={!acc.configured ? 'Avval Eskiz API ni ulang' : ''}
                >
                  {sendingStaffSms ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" /> Yuborilmoqda...
                    </>
                  ) : (
                    <>
                      <Send className="w-4 h-4" /> {fmt(filteredStaffWithValidPhone.length)} nafar xodimga yuborish
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Tug'ilgan kunlar taqvimi va Faol xodimlar ro'yxati (5 cols) */}
          <div className="lg:col-span-5 space-y-6">
            {/* Yaqinlashayotgan tug'ilgan kunlar */}
            <div className="card !p-0 overflow-hidden">
              <div className="p-4 border-b border-slate-200 bg-gradient-to-r from-pink-50 to-indigo-50 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
                    <Gift className="w-4 h-4 text-pink-600" /> Xodimlar tug‘ilgan kunlari taqvimi
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Faol xodimlarning tug‘ilgan sanalari va bir klikda tabrik yuborish
                  </p>
                </div>
              </div>

              <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
                {(staffData.upcomingBirthdays || []).length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-400">
                    Xodimlar profilida tug‘ilgan sana hali kiritilmagan (HR &rarr; Xodimlar bo‘limidan kiritiladi)
                  </div>
                ) : (
                  (staffData.upcomingBirthdays || []).map((u) => (
                    <div
                      key={u.id}
                      className={`p-3.5 flex items-center justify-between gap-3 ${
                        u.isBirthdayToday ? 'bg-pink-50/70' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 truncate">{u.name}</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-semibold">
                            {ROLE_LABELS[u.role] || u.role}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                          <span>{u.branchName}</span>
                          <span>•</span>
                          <span className={u.validPhone ? 'text-slate-700 font-medium' : 'text-rose-500'}>
                            {u.validPhone || 'Raqam yo‘q'}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="text-xs font-bold text-slate-800">{u.nextBirthdayStr}</div>
                          <div
                            className={`text-[10px] font-bold ${
                              u.isBirthdayToday
                                ? 'text-pink-600'
                                : u.daysUntilBirthday <= 7
                                ? 'text-amber-600'
                                : 'text-slate-400'
                            }`}
                          >
                            {u.isBirthdayToday
                              ? '🎂 BUGUN!'
                              : `${u.daysUntilBirthday} kun qoldi`}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleSendSingleBirthdayCongrats(u)}
                          disabled={sendingIndividualId === u.id || !u.validPhone || !acc.configured}
                          title={!acc.configured ? 'Avval Eskiz API ni ulang' : 'Tug‘ilgan kun tabrigini hozir yuborish'}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 transition-colors disabled:opacity-40 ${
                            u.birthdaySmsSentThisYear
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-pink-600 hover:bg-pink-700 text-white'
                          }`}
                        >
                          {sendingIndividualId === u.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : u.birthdaySmsSentThisYear ? (
                            <>
                              <Check className="w-3.5 h-3.5" /> Tabriklandi
                            </>
                          ) : (
                            <>
                              <Cake className="w-3.5 h-3.5" /> Tabriklash
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
