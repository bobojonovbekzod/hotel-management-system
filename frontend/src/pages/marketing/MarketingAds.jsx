import { useState, useEffect, useCallback, useRef, Fragment } from 'react';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import MarketingBreakdown from './MarketingBreakdown';
import MarketingBoost from './MarketingBoost';
import MarketingRoi from './MarketingRoi';
import { Trash2, RefreshCw, Loader2, Sparkles, AlertTriangle, AlertCircle, Info, Pause, Play, Copy, Pencil, ChevronRight, ChevronDown, FlaskConical, X, ShieldCheck, ShieldOff, Wallet, History, Megaphone, Plus, Download } from 'lucide-react';

const RANGES = [[7, '7 kun'], [14, '14 kun'], [30, '30 kun'], [90, '90 kun']];
const ACCOUNTS = [['new', 'Yangi targetolog'], ['old', 'Eski targetolog']];
const money = (n) => (n === null || n === undefined ? '—' : `$${Number(n).toFixed(2)}`);
const int = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('ru-RU').format(Math.round(n)));
const KIND = { dm: 'DM', lead: 'Lid', click: 'Klik', engagement: 'Faollik', video: 'ko‘rish', reach: '—' };

const STATUS = {
  ACTIVE: ['Faol', 'bg-emerald-50 text-emerald-700 border-emerald-200'],
  PAUSED: ['To‘xtatilgan', 'bg-slate-100 text-slate-600 border-slate-200'],
  CAMPAIGN_PAUSED: ['Kampaniya to‘xtagan', 'bg-slate-100 text-slate-500 border-slate-200'],
  ADSET_PAUSED: ['To‘plam to‘xtagan', 'bg-slate-100 text-slate-500 border-slate-200'],
  PENDING_REVIEW: ['Tekshiruvda', 'bg-amber-50 text-amber-700 border-amber-200'],
  IN_PROCESS: ['Jarayonda', 'bg-amber-50 text-amber-700 border-amber-200'],
  DISAPPROVED: ['Rad etilgan', 'bg-rose-50 text-rose-700 border-rose-200'],
  WITH_ISSUES: ['Muammoli', 'bg-rose-50 text-rose-700 border-rose-200'],
};
const SEVERITY = {
  high: ['bg-rose-50 border-rose-200 text-rose-800', AlertTriangle],
  medium: ['bg-amber-50 border-amber-200 text-amber-800', AlertCircle],
  info: ['bg-sky-50 border-sky-200 text-sky-800', Info],
};
const ACTION_TITLES = { status: 'Holat', budget: 'Byudjet', duplicate: 'Nusxa', test_ad: 'Test reklama', boost: 'Post-reklama', create_campaign: 'Yangi kampaniya', launch: 'Kampaniya yoqildi', delete_campaign: 'Kampaniya o‘chirildi', lead_form: 'Lid forma', comment_reply: 'Komment javobi', comment_hide: 'Komment yashirildi', comment_unhide: 'Komment ko‘rsatildi', comment_delete: 'Komment o‘chirildi' };

const Badge = ({ status }) => {
  const [label, cls] = STATUS[status] || [status, 'bg-slate-100 text-slate-600 border-slate-200'];
  return <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border whitespace-nowrap ${cls}`}>{label}</span>;
};

// Tooltip chetdan chiqib ketmasligi uchun: chap ustundagi kartada chapga, o'ng ustundagi kartada o'ngga ochiladi
const tipSide = (i) => `${i % 2 === 1 ? 'right-0' : 'left-0'} ${i % 4 === 3 ? 'lg:right-0 lg:left-auto' : 'lg:left-0 lg:right-auto'}`;

function Kpi({ label, value, sub, tone = 'text-slate-900', hint, index = 0 }) {
  return (
    <div className="card !p-3.5 group relative !overflow-visible outline-none cursor-help" tabIndex={hint ? 0 : undefined}>
      <div className="flex items-center justify-between gap-1 text-[11px] font-medium text-slate-500">
        <span>{label}</span>
        {hint && <Info className="w-3 h-3 text-slate-300 group-hover:text-slate-500 group-focus:text-slate-500" />}
      </div>
      <div className={`mt-1 text-xl font-bold ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] text-slate-500 mt-0.5">{sub}</div>}
      {hint && (
        <div role="tooltip" className={`pointer-events-none absolute z-30 top-full mt-1.5 w-60 rounded-lg bg-slate-900 text-white text-xs font-normal leading-relaxed p-2.5 shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus:opacity-100 group-focus:visible transition-opacity ${tipSide(index)}`}>
          {hint}
        </div>
      )}
    </div>
  );
}

function Modal({ children, onClose }) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-start md:items-center justify-center overflow-y-auto p-3 md:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md relative">
        <button className="absolute top-3 right-3 p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" onClick={onClose}><X className="w-5 h-5" /></button>
        {children}
      </div>
    </div>
  );
}

function DailyChart({ daily }) {
  const max = Math.max(1, ...daily.map(d => d.spend));
  return (
    <div>
      <div className="flex items-end gap-[2px] h-32">
        {daily.map(d => (
          <div key={d.date} className="flex-1 h-full flex items-end" title={`${d.date}: ${money(d.spend)} · DM ${d.dm} · lid ${d.lead}`}>
            <div className={`w-full rounded-t ${d.spend === 0 ? 'bg-rose-300' : 'bg-sky-500'}`} style={{ height: d.spend === 0 ? '3px' : `${Math.max(4, (d.spend / max) * 100)}%` }} />
          </div>
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-slate-400 mt-1"><span>{daily[0]?.date}</span><span>qizil: sarf 0 kun</span><span>{daily[daily.length - 1]?.date}</span></div>
    </div>
  );
}

export default function MarketingAds() {
  const [days, setDays] = useState(30);
  // Eski targetolog hisobi faqat ko'rish uchun: server bu hisobda boshqarish tugmalarini o'chirib qaytaradi
  const [account, setAccount] = useState('new');
  const isOld = account === 'old';
  const overviewReq = useRef(0);
  const breakdownReq = useRef(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState({});
  // Standart holatda hammasi ko'rinadi: yangi yaratilgan kampaniya to'xtatilgan bo'ladi va hali sarfi yo'q
  const [onlyActive, setOnlyActive] = useState(false);
  const [analysis, setAnalysis] = useState(null);
  const [quota, setQuota] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [breakdown, setBreakdown] = useState({ kind: 'age_gender', rows: null });
  const [log, setLog] = useState(null);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async (refresh = false) => {
    const req = ++overviewReq.current;
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/marketing/ads/overview?days=${days}&account=${account}${refresh ? '&refresh=1' : ''}`);
      if (req === overviewReq.current) setData(res.data.data);
    } catch (e) {
      if (req === overviewReq.current) setError(e.response?.data?.message || 'Reklama ma‘lumotini olib bo‘lmadi');
    } finally {
      if (req === overviewReq.current) setLoading(false);
    }
  }, [days, account]);

  const loadBreakdown = useCallback(async (kind) => {
    const req = ++breakdownReq.current;
    setBreakdown({ kind, rows: null });
    try {
      const res = await api.get(`/marketing/ads/breakdown?kind=${kind}&days=${days}&account=${account}`);
      if (req === breakdownReq.current) setBreakdown({ kind, rows: res.data.data.rows });
    } catch (e) {
      if (req === breakdownReq.current) setBreakdown({ kind, rows: [] });
    }
  }, [days, account]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { loadBreakdown(breakdown.kind); }, [days, account]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api.get('/marketing/ads/analysis').then(res => { setAnalysis(res.data.data); setQuota(res.data.quota); }).catch(() => {});
  }, []);

  const writeOn = !!data?.limits?.writeEnabled;
  // Hisobda to'lov muammosi bo'lsa Meta har qanday o'zgartirishni (to'xtatishni ham) rad etadi
  const blocked = !!data?.limits?.writeBlocked;
  const canWrite = writeOn && !blocked;
  const blockedTip = 'To‘lov muammosi tufayli Meta bu tizim orqali o‘zgartirishga ruxsat bermayapti';

  const runAnalysis = async () => {
    setAnalyzing(true);
    try {
      const res = await api.post('/marketing/ads/analysis', { days });
      setAnalysis(res.data.data);
      setQuota(res.data.quota);
      toast.success('Tahlil tayyor');
    } catch (e) {
      toast.error(e.response?.data?.message || 'Tahlil yaratib bo‘lmadi');
    } finally {
      setAnalyzing(false);
    }
  };

  // Excel: joriy ko'rinish + ROI va karta to'lovlari. Mijozlarning ismi va telefoni faylga kirmaydi
  const downloadReport = async () => {
    setExporting(true);
    try {
      let rate = '';
      try { rate = localStorage.getItem('roi_usd_rate') || ''; } catch (e) { /* kerak emas */ }
      const query = `days=${days}&account=${account}`;
      // Excel kutubxonasi katta: faqat tugma bosilganda yuklanadi
      const { downloadAdsReport } = await import('./adsReportExcel');
      const [roi, billing] = await Promise.all([
        api.get(`/marketing/ads/roi?${query}${rate ? `&rate=${encodeURIComponent(rate)}` : ''}`),
        api.get(`/marketing/ads/billing?${query}`),
      ]);
      const label = ACCOUNTS.find(([key]) => key === account)[1];
      downloadAdsReport({ label, overview: data, roi: roi.data.data, billing: billing.data.data, statusLabel: (s) => STATUS[s]?.[0] || s });
      toast.success('Hisobot yuklab olindi');
    } catch (e) {
      toast.error(e.response?.data?.message || 'Hisobotni yaratib bo‘lmadi');
    } finally {
      setExporting(false);
    }
  };

  const loadLog = async () => {
    try { setLog((await api.get('/marketing/ads/actions')).data.data); } catch (e) { toast.error('Jurnalni olib bo‘lmadi'); }
  };

  // Bitta amalni serverga yuboradi (confirm: true bilan), muvaffaqiyatli bo'lsa ma'lumotni yangilaydi
  const execute = async (endpoint, body, okMessage) => {
    setBusy(true);
    try {
      await api.post(`/marketing/ads/actions/${endpoint}`, { ...body, confirm: true });
      toast.success(okMessage);
      setModal(null);
      await load(true);
      if (log) loadLog();
    } catch (e) {
      toast.error(e.response?.data?.message || 'Amal bajarilmadi', { duration: 7000 });
    } finally {
      setBusy(false);
    }
  };

  const askStatus = (level, node, status) => setModal({
    kind: 'confirm',
    title: status === 'PAUSED' ? 'To‘xtatasizmi?' : 'Yoqasizmi?',
    lines: [`${level === 'campaign' ? 'Kampaniya' : level === 'adset' ? 'Reklama to‘plami' : 'Reklama'}: ${node.name}`, status === 'PAUSED' ? 'Reklama ko‘rsatilishi va pul sarflashi to‘xtaydi.' : 'Reklama yana ko‘rsatila boshlaydi va pul sarflaydi.'],
    danger: status === 'ACTIVE',
    action: () => execute('status', { level, id: node.id, status }, status === 'PAUSED' ? 'To‘xtatildi' : 'Yoqildi'),
  });

  const askDelete = (node) => setModal({
    kind: 'confirm',
    title: 'Kampaniyani o‘chirasizmi?',
    lines: [`Kampaniya: ${node.name}`, 'Kampaniya, to‘plamlari va reklamalari o‘chiriladi. Buni qaytarib bo‘lmaydi.', 'Sarfi bor yoki yoqilgan kampaniya o‘chirilmaydi.'],
    action: () => execute('delete-campaign', { id: node.id }, 'Kampaniya o‘chirildi'),
  });
  const askBudget = (level, node) => setModal({ kind: 'budget', level, node, value: node.dailyBudget });
  const askDuplicate = (node, dailyBudget) => setModal({
    kind: 'confirm',
    title: 'Nusxa yaratasizmi?',
    lines: [`To‘plam: ${node.name}`, `Nusxa TO‘XTATILGAN holatda yaratiladi, kunlik byudjeti ${money(dailyBudget ?? node.dailyBudget)}.`, 'Uni yoqish alohida tasdiq talab qiladi.'],
    action: () => execute('duplicate', { level: 'adset', id: node.id, dailyBudget: dailyBudget ?? node.dailyBudget }, 'Nusxa yaratildi (to‘xtatilgan)'),
  });
  const askTestAd = (ad, preset = {}) => setModal({ kind: 'testad', ad, headline: preset.headline || '', primaryText: preset.primaryText || '' });

  const applyProposal = (p) => {
    if (p.type === 'pause') return askStatus(p.level, { id: p.id, name: p.name }, 'PAUSED');
    if (p.type === 'budget') return setModal({ kind: 'confirm', title: 'Byudjetni o‘zgartirasizmi?', lines: [`To‘plam: ${p.name}`, `Kunlik byudjet: ${money(p.from)} → ${money(p.to)}`, p.reason], action: () => execute('budget', { level: 'adset', id: p.id, dailyBudget: p.to }, 'Byudjet o‘zgardi') });
    if (p.type === 'duplicate') return askDuplicate({ id: p.id, name: p.name }, p.dailyBudget);
    if (p.type === 'test_ad') return askTestAd({ id: p.baseAdId, name: p.baseName }, p);
    return null;
  };

  const toggle = (id) => setOpen(o => ({ ...o, [id]: !o[id] }));
  const chooseAccount = (key) => {
    if (key === account) return;
    setData(null);
    setOpen({});
    setAccount(key);
  };
  const t = data?.totals;
  const campaigns = (data?.campaigns || []).filter(c => !onlyActive || c.status === 'ACTIVE' || c.spend > 0);

  const Row = ({ node, level, depth }) => {
    const hasChildren = level !== 'ad';
    const children = level === 'campaign' ? node.adsets : level === 'adset' ? node.ads : [];
    const isOpen = !!open[node.id];
    const canToggle = writeOn && ['ACTIVE', 'PAUSED', 'CAMPAIGN_PAUSED', 'ADSET_PAUSED'].includes(node.status);
    const paused = ['PAUSED'].includes(node.status);
    const tip = (t) => (blocked ? blockedTip : t);
    const dis = 'disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent';
    return (
      <Fragment>
        <tr className={`border-t border-slate-100 ${depth === 0 ? 'bg-white' : depth === 1 ? 'bg-slate-50/60' : 'bg-slate-50'}`}>
          <td className="py-2 pr-2" style={{ paddingLeft: 8 + depth * 18 }}>
            <div className="flex items-center gap-1.5 min-w-[180px]">
              {hasChildren && children.length > 0 ? (
                <button className="text-slate-400 hover:text-slate-700" onClick={() => toggle(node.id)}>{isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</button>
              ) : <span className="w-4" />}
              {node.thumbnail && <img src={node.thumbnail} alt="" className="w-7 h-7 rounded object-cover" loading="lazy" />}
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-slate-800 truncate max-w-[260px]" title={node.name}>{node.name}</div>
                {level === 'adset' && <div className="text-[10px] text-slate-400 truncate max-w-[260px]">{node.targeting}</div>}
                {hasChildren && children.length > 0 && (
                  <div className="text-[10px] text-slate-500">
                    {children.filter(c => c.status === 'ACTIVE').length} faol {level === 'campaign' ? 'to‘plam' : 'reklama'} · jami {children.length}
                  </div>
                )}
              </div>
            </div>
          </td>
          <td className="px-2"><Badge status={node.status} /></td>
          <td className="px-2 text-xs text-slate-600 whitespace-nowrap">{node.dailyBudget ? `${money(node.dailyBudget)}/kun` : level === 'adset' ? 'kampaniya' : ''}</td>
          <td className="px-2 text-xs font-semibold text-slate-800 whitespace-nowrap">{money(node.spend)}</td>
          <td className="px-2 text-xs text-slate-700 whitespace-nowrap">{node.kind && node.kind !== 'reach' ? `${int(node.results)} ${KIND[node.kind]}` : node.reach > 0 ? `${int(node.reach)} qamrov` : '—'}</td>
          <td className="px-2 text-xs text-slate-700 whitespace-nowrap">{money(node.costPerResult)}</td>
          <td className="px-2 text-xs text-slate-600 whitespace-nowrap">{node.ctr ? `${node.ctr}%` : '—'}</td>
          <td className={`px-2 text-xs whitespace-nowrap ${node.frequency > 3 ? 'text-rose-600 font-semibold' : 'text-slate-600'}`}>{node.frequency || '—'}</td>
          <td className="px-2 py-1">
            <div className="flex items-center gap-1 justify-end">
              {canToggle && (paused || node.status !== 'ACTIVE'
                ? <button title={tip('Yoqish')} disabled={blocked} className={`p-1.5 rounded-lg hover:bg-emerald-50 text-emerald-700 ${dis}`} onClick={() => askStatus(level, node, 'ACTIVE')}><Play className="w-3.5 h-3.5" /></button>
                : <button title={tip('To‘xtatish')} disabled={blocked} className={`p-1.5 rounded-lg hover:bg-amber-50 text-amber-700 ${dis}`} onClick={() => askStatus(level, node, 'PAUSED')}><Pause className="w-3.5 h-3.5" /></button>)}
              {writeOn && node.dailyBudget && level !== 'ad' && <button title={tip('Byudjet')} disabled={blocked} className={`p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 ${dis}`} onClick={() => askBudget(level, node)}><Pencil className="w-3.5 h-3.5" /></button>}
              {writeOn && level === 'adset' && <button title={tip('Nusxa (to‘xtatilgan)')} disabled={blocked} className={`p-1.5 rounded-lg hover:bg-slate-100 text-slate-600 ${dis}`} onClick={() => askDuplicate(node)}><Copy className="w-3.5 h-3.5" /></button>}
              {writeOn && level === 'campaign' && node.status !== 'ACTIVE' && <button title={tip('O‘chirish')} disabled={blocked} className={`p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 ${dis}`} onClick={() => askDelete(node)}><Trash2 className="w-3.5 h-3.5" /></button>}
              {writeOn && level === 'ad' && <button title={tip('Yangi matn bilan test')} disabled={blocked} className={`p-1.5 rounded-lg hover:bg-violet-50 text-violet-600 ${dis}`} onClick={() => askTestAd(node)}><FlaskConical className="w-3.5 h-3.5" /></button>}
            </div>
          </td>
        </tr>
        {isOpen && children.map(ch => <Row key={ch.id} node={ch} level={level === 'campaign' ? 'adset' : 'ad'} depth={depth + 1} />)}
      </Fragment>
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex gap-1 bg-slate-100 rounded-xl p-1 w-fit max-w-full">
        {ACCOUNTS.map(([key, label]) => (
          <button key={key} onClick={() => chooseAccount(key)} className={`px-4 py-2 text-sm font-semibold rounded-lg whitespace-nowrap ${account === key ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>{label}</button>
        ))}
      </div>
      {isOld && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">Oldingi targetolog hisobi faqat ko‘rish uchun. Bu yerdan unga hech narsa o‘zgartirilmaydi.</div>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
          {RANGES.map(([d, label]) => (
            <button key={d} onClick={() => setDays(d)} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${days === d ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>{label}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {writeOn && <button className="btn-primary" onClick={() => setModal({ kind: 'boost', mode: 'new' })}><Plus className="w-4 h-4" /> Yangi kampaniya</button>}
          {writeOn && <button className="btn-secondary" onClick={() => setModal({ kind: 'boost', mode: 'boost' })}><Megaphone className="w-4 h-4" /> Postni reklama qilish</button>}
          <button className="btn-secondary" onClick={downloadReport} disabled={loading || !data || exporting}>{exporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Excel</button>
          <button className="btn-secondary" onClick={() => load(true)} disabled={loading}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Yangilash</button>
        </div>
      </div>
      {modal?.kind === 'boost' && <MarketingBoost mode={modal.mode} onClose={() => setModal(null)} onDone={() => { setModal(null); setOnlyActive(false); load(true); if (log) loadLog(); }} />}

      {error && <div className="card border-rose-200 bg-rose-50 text-sm text-rose-700">{error}</div>}
      {loading && !data && <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-slate-400" /></div>}

      {data && (
        <>
          {data.alerts.length > 0 && (
            <div className="space-y-2">
              {data.alerts.map((a, i) => {
                const [cls, Icon] = SEVERITY[a.severity] || SEVERITY.info;
                return (
                  <div key={i} className={`rounded-xl border p-3 flex gap-2.5 text-sm ${cls}`}>
                    <Icon className="w-4 h-4 mt-0.5 shrink-0" />
                    <div><div className="font-semibold">{a.title}</div><div className="text-xs opacity-90 mt-0.5">{a.detail}</div></div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="card !p-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div className="flex items-center gap-2"><Wallet className="w-4 h-4 text-slate-400" /><span className="text-slate-500">Hisob:</span> <b className={data.account.healthy ? 'text-emerald-700' : 'text-rose-600'}>{data.account.statusText}</b></div>
            {data.account.balanceDue > 0 && <div><span className="text-slate-500">To‘lanmagan:</span> <b className="text-rose-600">{money(data.account.balanceDue)}</b></div>}
            {data.account.paymentMethod && <div><span className="text-slate-500">Karta:</span> <b>{data.account.paymentMethod}</b></div>}
            <div><span className="text-slate-500">Faol kunlik byudjet:</span> <b>{money(data.limits.activeDailyTotal)}</b> <span className="text-slate-400">/ chegara {money(data.limits.maxAccountDaily)}</span></div>
            <div className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full border ${canWrite ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : blocked && writeOn ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
              {canWrite ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldOff className="w-3.5 h-3.5" />} {canWrite ? 'Boshqarish yoqilgan (tasdiq bilan)' : blocked && writeOn ? 'Boshqarish vaqtincha o‘chirilgan' : 'Faqat ko‘rish'}
            </div>
            {blocked && writeOn && (
              <div className="basis-full text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5 leading-relaxed">
                <b>Nega tugmalar o‘chiq?</b> Hisobda to‘lanmagan qarz bor. Meta bunday hisobda bu tizim orqali reklamani to‘xtatish, byudjetni o‘zgartirish yoki yangisini yaratishga ruxsat bermayapti. Reklamani to‘xtatish shart bo‘lsa, Meta Reklama menejerida (Ads Manager) qo‘lda to‘xtating. Qarz to‘langach bu tugmalar o‘zi ishlaydi: Business Manager → Hisoblar va to‘lov.
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi index={0} hint="Tanlangan davrda reklamaga sarflangan jami pul." label="Sarf" value={money(t.spend)} sub={`${data.range.since} — ${data.range.until}`} />
            <Kpi index={1} hint="Reklamani ko‘rib, sizga Instagramda xabar (DM) yozgan va suhbat boshlagan odamlar soni. Pastda: bitta suhbat qancha turgani." label="DM suhbatlar" value={int(t.dm.results)} sub={t.dm.cost ? `1 tasi ${money(t.dm.cost)}` : 'natija yo‘q'} tone="text-sky-700" />
            <Kpi index={2} hint="Reklamadagi forma orqali ismi va telefon raqamini qoldirgan odamlar soni. Pastda: bitta lid narxi." label="Lidlar" value={int(t.lead.results)} sub={t.lead.cost ? `1 tasi ${money(t.lead.cost)}` : 'natija yo‘q'} tone="text-emerald-700" />
            <Kpi index={3} hint="Reklamani kamida bir marta ko‘rgan noyob odamlar soni (bir odam bir marta sanaladi). Chastota: har bir odamga o‘rtacha necha marta ko‘rsatilgani. 3 dan oshsa, reklama charchaydi." label="Qamrov" value={int(t.reach)} sub={`chastota ${t.frequency || '—'}`} />
            <Kpi index={4} hint="Reklamadagi havola yoki tugmaga bosilgan marta. CTR: ko‘rsatuvlarning necha foizi klikka aylangani, odatda 1% dan yuqori yaxshi hisoblanadi." label="Klik" value={int(t.clicks)} sub={`CTR ${t.ctr}%`} />
            <Kpi index={5} hint="Bitta klik o‘rtacha qancha turgani (sarf ÷ klik). Past bo‘lsa, yaxshi." label="CPC" value={money(t.cpc)} sub="bir klik narxi" />
            <Kpi index={6} hint="Reklama 1000 marta ko‘rsatilishi qancha turishi. Past bo‘lsa, ko‘rsatish arzon." label="CPM" value={money(t.cpm)} sub="1000 ko‘rsatuv narxi" />
            <Kpi index={7} hint="Reklama ekranda necha marta paydo bo‘lgani. Bir odam bir necha marta ko‘rishi mumkin, shuning uchun bu raqam qamrovdan katta." label="Ko‘rsatuvlar" value={int(t.impressions)} />
          </div>

          <MarketingRoi key={account} days={days} account={account} />

          <div className="card">
            <h3 className="text-sm font-bold text-slate-900 mb-3">Kunlik sarf</h3>
            <DailyChart daily={data.daily} />
          </div>

          {!isOld && <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Sparkles className="w-5 h-5 text-violet-500" /> AI targetolog</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {analysis ? `Oxirgi tahlil: ${new Date(analysis.generatedAt).toLocaleString('uz-UZ')}` : 'Hali tahlil qilinmagan'}{quota && ` • bugun ${quota.used}/${quota.limit}`}
                </p>
              </div>
              <button className="btn-primary" onClick={runAnalysis} disabled={analyzing}>
                {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} {analyzing ? 'Tahlil qilinmoqda...' : analysis ? 'Qayta tahlil' : 'Tahlil qilish'}
              </button>
            </div>
            {analysis && (
              <div className="mt-4 space-y-4">
                <p className="text-sm text-slate-700 leading-relaxed">{analysis.analysis.summary}</p>
                <div className="grid md:grid-cols-2 gap-3">
                  {analysis.analysis.winners.length > 0 && <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3"><div className="text-xs font-semibold text-emerald-800 mb-1.5">Yaxshi ishlayotganlar</div><ul className="text-sm text-emerald-900 list-disc pl-4 space-y-1">{analysis.analysis.winners.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
                  {analysis.analysis.losers.length > 0 && <div className="rounded-xl bg-amber-50 border border-amber-200 p-3"><div className="text-xs font-semibold text-amber-800 mb-1.5">Muammoli joylar</div><ul className="text-sm text-amber-900 list-disc pl-4 space-y-1">{analysis.analysis.losers.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
                </div>
                {analysis.analysis.insights.length > 0 && <ul className="text-sm text-slate-700 list-disc pl-5 space-y-1">{analysis.analysis.insights.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                {analysis.analysis.actions.length > 0 && (
                  <div>
                    <div className="text-sm font-semibold text-slate-900 mb-2">Tavsiya etilgan amallar</div>
                    <div className="space-y-2">
                      {analysis.analysis.actions.map((p, i) => (
                        <div key={i} className="rounded-xl border border-slate-200 p-3 flex flex-wrap items-center gap-3 justify-between">
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-semibold text-slate-800">
                              {p.type === 'pause' && `To‘xtatish: ${p.name}`}
                              {p.type === 'budget' && `Byudjet: ${p.name} — ${money(p.from)} → ${money(p.to)}`}
                              {p.type === 'duplicate' && `Nusxa (kengaytirish): ${p.name} — ${money(p.dailyBudget)}/kun`}
                              {p.type === 'test_ad' && `Yangi matn bilan test: ${p.baseName}`}
                            </div>
                            {p.type === 'test_ad' && <div className="text-xs text-slate-600 mt-1 whitespace-pre-line">{p.headline && <b>{p.headline}. </b>}{p.primaryText}</div>}
                            <div className="text-xs text-slate-500 mt-1">{p.reason}</div>
                          </div>
                          <button className="btn-secondary !py-1.5 !text-xs" onClick={() => applyProposal(p)} disabled={!canWrite} title={!writeOn ? 'Boshqarish o‘chirilgan' : blocked ? blockedTip : ''}>Qo‘llash</button>
                        </div>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400 mt-2">Hech narsa o‘zi bajarilmaydi: "Qo‘llash" tasdiqlash oynasini ochadi.</p>
                  </div>
                )}
                {analysis.analysis.warnings.length > 0 && <div className="text-xs text-slate-500">⚠️ {analysis.analysis.warnings.join(' • ')}</div>}
                <div className="text-[11px] text-slate-400">Model: {analysis.model}. Bu AI tavsiyasi, qaror sizniki.</div>
              </div>
            )}
          </div>}

          <div className="card !p-0 overflow-hidden">
            <div className="p-4 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-lg font-bold text-slate-900">Kampaniyalar</h3>
              <label className="text-xs text-slate-600 flex items-center gap-2"><input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} /> Faqat faol yoki sarfi bor</label>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="text-[11px] text-slate-500 bg-slate-50">
                  <tr><th className="py-2 pl-3">Nomi</th><th className="px-2">Holat</th><th className="px-2">Byudjet</th><th className="px-2">Sarf</th><th className="px-2">Natija</th><th className="px-2">Narxi</th><th className="px-2">CTR</th><th className="px-2">Chastota</th><th className="px-2" /></tr>
                </thead>
                <tbody>
                  {campaigns.map(c => <Row key={c.id} node={c} level="campaign" depth={0} />)}
                  {campaigns.length === 0 && <tr><td colSpan={9} className="p-6 text-center text-sm text-slate-500">Kampaniya topilmadi</td></tr>}
                </tbody>
              </table>
            </div>
          </div>

          <MarketingBreakdown kind={breakdown.kind} rows={breakdown.rows} onKind={loadBreakdown} />

          {!isOld && <div className="card">
            <button className="flex items-center gap-2 text-sm font-semibold text-slate-700" onClick={() => (log ? setLog(null) : loadLog())}><History className="w-4 h-4" /> Amallar jurnali {log ? '▲' : '▼'}</button>
            {log && (
              <div className="mt-3 space-y-1.5 max-h-80 overflow-y-auto">
                {log.length === 0 && <div className="text-sm text-slate-500">Hali amal bajarilmagan</div>}
                {log.map(r => (
                  <div key={r.id} className="text-xs flex flex-wrap gap-x-3 gap-y-0.5 border-b border-slate-100 pb-1.5">
                    <span className="text-slate-400">{new Date(r.createdAt).toLocaleString('uz-UZ')}</span>
                    <b className="text-slate-700">{ACTION_TITLES[r.action] || r.action}</b>
                    <span className="text-slate-600">{r.targetName || r.targetId}</span>
                    <span className={r.ok ? 'text-emerald-700' : 'text-rose-600'}>{r.ok ? JSON.stringify(r.afterData) : r.error}</span>
                    <span className="text-slate-400">{r.userName}</span>
                  </div>
                ))}
              </div>
            )}
          </div>}
        </>
      )}

      {modal?.kind === 'confirm' && (
        <Modal onClose={() => !busy && setModal(null)}>
          <div className="p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">{modal.title}</h3>
            {modal.danger && <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">Bu pul sarflashga olib keladi.</div>}
            <div className="text-sm text-slate-700 space-y-1">{modal.lines.filter(Boolean).map((l, i) => <div key={i}>{l}</div>)}</div>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setModal(null)} disabled={busy}>Ortga</button>
              <button className="btn-primary" onClick={modal.action} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Ha, tasdiqlayman</button>
            </div>
          </div>
        </Modal>
      )}

      {modal?.kind === 'budget' && (() => {
        const old = modal.node.dailyBudget;
        const val = parseFloat(modal.value);
        const pct = old && val ? Math.round(((val - old) / old) * 100) : 0;
        const limits = data.limits;
        const tooHigh = val > old * (1 + limits.maxIncreasePct / 100) + 0.001 || val > limits.maxAdsetDaily;
        return (
          <Modal onClose={() => !busy && setModal(null)}>
            <div className="p-6 space-y-4">
              <h3 className="text-lg font-bold text-slate-900">Kunlik byudjet</h3>
              <div className="text-sm text-slate-700">{modal.node.name}</div>
              <div>
                <div className="label">Yangi kunlik byudjet ($)</div>
                <input type="number" step="0.5" min="1" className="input-field" value={modal.value ?? ''} onChange={(e) => setModal({ ...modal, value: e.target.value })} />
                <div className={`text-xs mt-1.5 ${tooHigh ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                  Hozir {money(old)} → {val ? money(val) : '—'} ({pct >= 0 ? '+' : ''}{pct}%). Bir qadamda ko‘pi bilan +{limits.maxIncreasePct}%, eng ko‘pi {money(limits.maxAdsetDaily)}.
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button className="btn-secondary" onClick={() => setModal(null)} disabled={busy}>Ortga</button>
                <button className="btn-primary" disabled={busy || !val || val === old || tooHigh} onClick={() => execute('budget', { level: modal.level, id: modal.node.id, dailyBudget: val }, 'Byudjet o‘zgardi')}>
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} Tasdiqlash
                </button>
              </div>
            </div>
          </Modal>
        );
      })()}

      {modal?.kind === 'testad' && (
        <Modal onClose={() => !busy && setModal(null)}>
          <div className="p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2"><FlaskConical className="w-5 h-5 text-violet-500" /> Yangi matn bilan test</h3>
            <div className="text-sm text-slate-700">Asos: <b>{modal.ad.name}</b>. Yangi reklama o‘sha to‘plamda <b>to‘xtatilgan holatda</b> yaratiladi.</div>
            <div><div className="label">Sarlavha (ixtiyoriy)</div><input className="input-field" value={modal.headline} onChange={(e) => setModal({ ...modal, headline: e.target.value })} maxLength={100} /></div>
            <div><div className="label">Reklama matni</div><textarea className="input-field !h-auto py-2.5" rows={5} value={modal.primaryText} onChange={(e) => setModal({ ...modal, primaryText: e.target.value })} maxLength={1500} /></div>
            <p className="text-[11px] text-amber-700">Telefon raqam, narx yoki aksiya yozilgan bo‘lsa, to‘g‘riligini tekshiring.</p>
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setModal(null)} disabled={busy}>Ortga</button>
              <button className="btn-primary" disabled={busy || modal.primaryText.trim().length < 10} onClick={() => execute('test-ad', { baseAdId: modal.ad.id, headline: modal.headline, primaryText: modal.primaryText }, 'Test reklama yaratildi (to‘xtatilgan)')}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Yaratish
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
