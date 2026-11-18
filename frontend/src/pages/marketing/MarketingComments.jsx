import { useState, useEffect, useCallback } from 'react';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import { Loader2, RefreshCw, EyeOff, Eye, Trash2, ExternalLink, Send, X, AlertTriangle, Heart, CheckCircle2 } from 'lucide-react';

const PHONE_RE = /(?:\+?998[\s-]?)?\(?\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/;
const FILTERS = [['unanswered', 'Javobsiz'], ['all', 'Hammasi'], ['hidden', 'Yashirilgan']];
const fmt = (d) => new Date(d).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function CommentCard({ c, onChanged }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState('');

  const run = async (name, fn, okMsg) => {
    setBusy(name);
    try { await fn(); if (okMsg) toast.success(okMsg); await onChanged(); } catch (e) { toast.error(e.response?.data?.message || 'Amal bajarilmadi', { duration: 6000 }); } finally { setBusy(''); }
  };

  const send = () => run('reply', async () => {
    await api.post(`/marketing/comments/${c.id}/reply`, { message: text.trim() });
    setText(''); setOpen(false); setConfirming(false);
  }, 'Javob yuborildi');
  const hide = () => run('hide', () => api.post(`/marketing/comments/${c.id}/hide`, { hidden: !c.hidden }), c.hidden ? 'Komment yana ko‘rinadi' : 'Komment yashirildi');
  const remove = () => {
    if (!window.confirm('Komment Instagramdan butunlay o‘chiriladi va qaytarib bo‘lmaydi. Davom etasizmi?')) return;
    run('delete', () => api.delete(`/marketing/comments/${c.id}`, { data: { confirm: true } }), 'Komment o‘chirildi');
  };
  const phone = PHONE_RE.test(text);

  return (
    <div className={`card !p-3 flex gap-3 ${c.hidden ? 'opacity-60' : ''}`}>
      {c.post.image && <img src={c.post.image} alt="" className="w-14 h-14 rounded-lg object-cover shrink-0" loading="lazy" />}
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
          <b className="text-slate-800 text-sm">@{c.username}</b>
          <span>{fmt(c.timestamp)}</span>
          {c.likeCount > 0 && <span className="inline-flex items-center gap-0.5"><Heart className="w-3 h-3" /> {c.likeCount}</span>}
          {c.answered && <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCircle2 className="w-3 h-3" /> javob berilgan</span>}
          {c.hidden && <span className="px-1.5 rounded bg-slate-100 text-slate-600">yashirilgan</span>}
        </div>
        <p className="text-sm text-slate-800 whitespace-pre-wrap break-words">{c.text}</p>
        <div className="text-[11px] text-slate-400 truncate">Post: {c.post.caption || '(matnsiz)'}{c.post.permalink && <> · <a className="text-primary-600 hover:underline inline-flex items-center gap-0.5" href={c.post.permalink} target="_blank" rel="noreferrer">ochish <ExternalLink className="w-3 h-3" /></a></>}</div>

        {c.replies.length > 0 && (
          <div className="border-l-2 border-slate-200 pl-3 space-y-1 mt-1">
            {c.replies.map((r) => (
              <div key={r.id} className="text-xs text-slate-600"><b className={r.mine ? 'text-primary-700' : ''}>@{r.username}</b> {r.text}</div>
            ))}
          </div>
        )}

        {open && (
          <div className="space-y-2 pt-1">
            <textarea className="input-field !h-auto py-2" rows={3} maxLength={2200} value={text} onChange={(e) => { setText(e.target.value); setConfirming(false); }} placeholder={`@${c.username} ga javob yozing`} autoFocus />
            {phone && <div className="flex gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2 text-xs text-amber-800"><AlertTriangle className="w-4 h-4 shrink-0" /> Javobda telefon raqam bor. To‘g‘ri filial raqami ekanini tekshiring.</div>}
            {confirming && <div className="rounded-lg bg-rose-50 border border-rose-200 p-2 text-xs text-rose-800">Javob hammaga ko‘rinadi va keyin tahrirlab bo‘lmaydi (faqat o‘chirish mumkin). Yuborilsinmi?</div>}
            <div className="flex gap-2">
              {!confirming
                ? <button className="btn-primary" disabled={!text.trim() || !!busy} onClick={() => setConfirming(true)}><Send className="w-4 h-4" /> Yuborish</button>
                : <button className="btn-primary" disabled={!!busy} onClick={send}>{busy === 'reply' && <Loader2 className="w-4 h-4 animate-spin" />} Ha, yuborilsin</button>}
              <button className="btn-secondary" onClick={() => { setOpen(false); setConfirming(false); }} disabled={!!busy}><X className="w-4 h-4" /> Bekor</button>
            </div>
          </div>
        )}

        {!open && (
          <div className="flex flex-wrap gap-3 text-xs font-medium pt-0.5">
            <button className="text-primary-600 hover:underline" onClick={() => setOpen(true)}>Javob yozish</button>
            <button className="text-slate-600 hover:underline inline-flex items-center gap-1" onClick={hide} disabled={!!busy}>{c.hidden ? <><Eye className="w-3 h-3" /> Ko‘rsatish</> : <><EyeOff className="w-3 h-3" /> Yashirish</>}</button>
            <button className="text-rose-600 hover:underline inline-flex items-center gap-1" onClick={remove} disabled={!!busy}><Trash2 className="w-3 h-3" /> O‘chirish</button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function MarketingComments({ onCount }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('unanswered');

  const load = useCallback(async (refresh = false) => {
    if (refresh || !data) setLoading(true);
    setError('');
    try {
      const res = await api.get(`/marketing/comments${refresh ? '?refresh=1' : ''}`);
      setData(res.data.data);
      onCount?.(res.data.data.counts.unanswered);
    } catch (e) {
      setError(e.response?.data?.message || 'Kommentlarni olib bo‘lmadi');
    } finally { setLoading(false); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { load(); }, [load]);

  const items = (data?.items || []).filter((c) => (filter === 'unanswered' ? !c.answered && !c.hidden : filter === 'hidden' ? c.hidden : true));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1 bg-slate-100 rounded-xl p-1">
          {FILTERS.map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1.5 text-xs font-semibold rounded-lg ${filter === k ? 'bg-white shadow text-slate-900' : 'text-slate-500'}`}>
              {l}{data ? ` (${k === 'unanswered' ? data.counts.unanswered : k === 'hidden' ? data.counts.hidden : data.counts.total})` : ''}
            </button>
          ))}
        </div>
        <button className="btn-secondary" onClick={() => load(true)} disabled={loading}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Yangilash</button>
      </div>
      <p className="text-xs text-slate-500">Oxirgi {data?.postsChecked || 30} ta postdagi kommentlar. Javobni siz yozasiz: AI ishtirok etmaydi. Yangi kommentlarni ko‘rish uchun “Yangilash” ni bosing.</p>

      {error && <div className="card border-rose-200 bg-rose-50 text-sm text-rose-700">{error}</div>}
      {loading && !data && <div className="flex justify-center py-12"><Loader2 className="w-7 h-7 animate-spin text-slate-400" /></div>}
      {data && items.length === 0 && <div className="card text-center text-sm text-slate-500 py-10">{filter === 'unanswered' ? 'Javobsiz komment yo‘q. Hammasiga javob berilgan.' : 'Komment topilmadi'}</div>}
      <div className="grid gap-3">
        {items.map((c) => <CommentCard key={c.id} c={c} onChanged={() => load(true)} />)}
      </div>
    </div>
  );
}
