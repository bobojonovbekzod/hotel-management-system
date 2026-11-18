import { useState, useEffect, useCallback, useRef } from 'react';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import { Plus, Loader2, Trash2, Upload, Images, Sparkles, X, ExternalLink, AlertTriangle, Clock, Film, Image as ImageIcon, Send, GalleryHorizontal, CircleDashed, List, CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

const STATUS = {
  draft: { label: 'Qoralama', cls: 'bg-slate-100 text-slate-600 border-slate-200' },
  scheduled: { label: 'Navbatda', cls: 'bg-sky-50 text-sky-700 border-sky-200' },
  publishing: { label: 'Joylanmoqda...', cls: 'bg-amber-50 text-amber-700 border-amber-200' },
  published: { label: 'Joylandi', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  failed: { label: 'Xato', cls: 'bg-rose-50 text-rose-700 border-rose-200' },
  needs_check: { label: 'Tekshirish kerak', cls: 'bg-orange-50 text-orange-700 border-orange-200' },
};
const EDITABLE = ['draft', 'failed'];
const FORMATS = {
  IMAGE: { label: 'Rasm', hint: 'Bitta rasm va matn.' },
  REELS: { label: 'Reels', hint: 'Tik (9:16) video, 50 MB gacha.' },
  CAROUSEL: { label: 'Karusel', hint: '2 tadan 10 tagacha rasm yoki video, bitta matn bilan.' },
  STORIES: { label: 'Stories', hint: 'Bitta rasm yoki video. Instagram Stories\'ga matn qo\'shmaydi, 24 soatdan keyin yo\'qoladi.' },
};
const MAX_CAROUSEL = 10;
const isVideo = (u) => /\.(mp4|mov)$/i.test(u || '');
const MAX_CAPTION = 2200;
const PHONE_RE = /(?:\+?998[\s-]?)?\(?\d{2}\)?[\s-]?\d{3}[\s-]?\d{2}[\s-]?\d{2}/g;

const MAX_SIDE = 2048;

// Instagram faqat JPEG qabul qiladi: PNG/WebP/HEIC kabi rasmlarni brauzerning o'zida JPG'ga o'giramiz.
// Instagram nisbati 4:5 dan 1.91:1 gacha bo'lgan rasmlarni qabul qiladi.
async function prepareImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch (e) {
    throw new Error('Bu rasm turini o‘qib bo‘lmadi. Iltimos, JPG qilib yuklang');
  }
  const ratio = bitmap.width / bitmap.height;
  const warn = ratio < 0.8 || ratio > 1.91;
  if (file.type === 'image/jpeg') { bitmap.close?.(); return { file, warn }; }
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // shaffof PNG qora bo'lib qolmasin
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Rasmni JPG ga o‘girib bo‘lmadi');
  return { file: new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }), warn };
}

const fmtDate = (d) => (d ? new Date(d).toLocaleString('uz-UZ', { timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const hashtagCount = (t) => (t.match(/#[^\s#]+/g) || []).length;
const findPhones = (t) => [...new Set((t.match(PHONE_RE) || []).map(s => s.trim()))];

// Telefon raqamlarni sariq bilan belgilab ko'rsatadi: AI eski postlardan raqam olib qo'yishi mumkin
function renderCaption(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(PHONE_RE)) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(<mark key={m.index} className="bg-amber-200 rounded px-0.5">{m[0]}</mark>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function Media({ post, className = '' }) {
  if (!post.mediaUrl) {
    return <div className={`bg-slate-100 flex items-center justify-center text-slate-300 ${className}`}>{post.format === 'REELS' ? <Film className="w-8 h-8" /> : <ImageIcon className="w-8 h-8" />}</div>;
  }
  return isVideo(post.mediaUrl)
    ? <video src={post.mediaUrl} className={`object-cover bg-black ${className}`} muted playsInline controls preload="metadata" />
    : <img src={post.mediaUrl} alt="" className={`object-cover ${className}`} />;
}

function Modal({ children, onClose, wide }) {
  return (
    <div className="fixed inset-0 !mt-0 z-50 bg-slate-900/50 flex items-start md:items-center justify-center p-3 md:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      {/* Modal ekrandan oshmaydi: balandligi yetmasa ichi aylanadi, yopish tugmasi joyida qoladi */}
      <div className={`bg-white rounded-2xl shadow-xl w-full ${wide ? 'max-w-4xl' : 'max-w-md'} max-h-full flex flex-col overflow-hidden relative`}>
        <button className="absolute top-3 right-3 z-20 p-1.5 rounded-lg bg-white/90 text-slate-400 hover:bg-slate-100" onClick={onClose}><X className="w-5 h-5" /></button>
        <div className="overflow-y-auto min-h-0">{children}</div>
      </div>
    </div>
  );
}

function Editor({ initial, onClose, onChanged }) {
  const [post, setPost] = useState(initial);
  const [caption, setCaption] = useState(initial.caption || '');
  const [brief, setBrief] = useState('');
  const [busy, setBusy] = useState('');
  const [mode, setMode] = useState('now');
  const [when, setWhen] = useState('');
  const [library, setLibrary] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const fileRef = useRef(null);

  const phones = findPhones(caption);
  const missing = [];
  const items = post.format === 'CAROUSEL' ? (post.mediaUrls || []) : [];
  if (post.format !== 'STORIES' && !caption.trim()) missing.push('matn');
  if (post.format === 'CAROUSEL' ? items.length < 2 : !post.mediaUrl) missing.push(post.format === 'CAROUSEL' ? `kamida 2 ta fayl (hozir ${items.length})` : 'rasm yoki video');
  if (mode === 'later' && !when) missing.push('joylash vaqti');
  const tags = hashtagCount(caption);
  const tooLong = caption.length > MAX_CAPTION || tags > 30;

  const apply = (p) => { setPost(p); onChanged(); };

  const save = async (silent = false) => {
    const res = await api.put(`/marketing/posts/${post.id}`, { caption, format: post.format });
    apply(res.data.data);
    if (!silent) toast.success('Saqlandi');
    return res.data.data;
  };

  const run = async (name, fn) => {
    setBusy(name);
    try { await fn(); } catch (e) { toast.error(e.response?.status === 413 ? 'Fayl juda katta (50 MB gacha)' : (e.response?.data?.message || 'Xatolik yuz berdi')); } finally { setBusy(''); }
  };

  const changeFormat = (format) => run('format', async () => {
    if (format === post.format) return;
    const res = await api.put(`/marketing/posts/${post.id}`, { caption, format });
    apply(res.data.data);
  });

  const removeFile = (url) => run('remove', async () => {
    const res = await api.post(`/marketing/posts/${post.id}/media-remove`, { url });
    apply(res.data.data);
  });

  const upload = (file) => run('upload', async () => {
    if (!file) return;
    let toSend = file;
    if (file.type.startsWith('image/')) {
      const prepared = await prepareImage(file).catch((e) => { toast.error(e.message); return null; });
      if (!prepared) return;
      toSend = prepared.file;
      if (prepared.warn) toast('Rasm nisbati Instagram talabiga mos kelmasligi mumkin (4:5 dan 1.91:1 gacha)', { icon: '⚠️', duration: 6000 });
    }
    const form = new FormData();
    form.append('file', toSend);
    // api standart holatda JSON yuboradi, fayl uchun multipart ko'rsatilishi shart
    const res = await api.post(`/marketing/posts/${post.id}/media`, form, { headers: { 'Content-Type': 'multipart/form-data' } });
    apply(res.data.data);
    toast.success('Fayl yuklandi');
  });

  const openLibrary = () => run('library', async () => {
    const res = await api.get('/marketing/library');
    setLibrary(res.data.data);
  });

  const pickLibrary = (path) => run('pick', async () => {
    const res = await api.post(`/marketing/posts/${post.id}/media-from-library`, { path });
    apply(res.data.data);
    setLibrary(null);
  });

  const writeWithAI = () => run('ai', async () => {
    if (caption.trim() && !window.confirm('Hozirgi matn AI yozgan matn bilan almashtiriladi. Davom etasizmi?')) return;
    const res = await api.post('/marketing/ai-caption', { brief, format: post.format });
    setCaption(res.data.data.caption);
    toast.success('AI matn yozdi. Raqam va ma‘lumotlarni tekshiring');
  });

  const approve = () => run('approve', async () => {
    await save(true);
    const body = mode === 'now' ? { now: true } : { scheduledAt: new Date(when).toISOString() };
    const res = await api.post(`/marketing/posts/${post.id}/approve`, body);
    toast.success(mode === 'now' ? 'Tasdiqlandi. Bir daqiqa ichida joylanadi' : 'Tasdiqlandi va rejalashtirildi');
    onChanged();
    onClose(res.data.data);
  });

  return (
    <Modal wide onClose={() => onClose()}>
      <div className="p-5 md:p-6">
        <h2 className="text-lg font-bold text-slate-900 mb-4">Post qoralamasi {post.ideaTitle && <span className="text-sm font-normal text-slate-500">· {post.ideaTitle}</span>}</h2>
        {post.status === 'failed' && post.error && (
          <div className="mb-4 rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">Oldingi urinish xato berdi: {post.error}</div>
        )}
        <div className="grid md:grid-cols-2 gap-6">
          <div className="space-y-4">
            <div>
              <div className="label">Turi</div>
              <div className="flex flex-wrap gap-2 mb-3">
                {Object.entries(FORMATS).map(([k, f]) => (
                  <button key={k} type="button" disabled={!!busy || (!!post.mediaUrl && k !== post.format)} onClick={() => changeFormat(k)}
                    className={`px-3 py-1.5 rounded-lg border text-sm font-medium disabled:opacity-40 ${post.format === k ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>{f.label}</button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 -mt-1 mb-3">{FORMATS[post.format]?.hint}{post.mediaUrl ? ' Turni o\'zgartirish uchun avval fayllarni olib tashlang.' : ''}</p>
              <div className="label">{post.format === 'CAROUSEL' ? `Fayllar (${items.length}/${MAX_CAROUSEL})` : 'Rasm yoki video'}</div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn-secondary" onClick={() => fileRef.current?.click()} disabled={!!busy}>
                  {busy === 'upload' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />} Fayl yuklash
                </button>
                <button type="button" className="btn-secondary" onClick={openLibrary} disabled={!!busy}>
                  {busy === 'library' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Images className="w-4 h-4" />} Filial fotolari
                </button>
                <input ref={fileRef} type="file" accept="image/*,video/mp4,video/quicktime" className="hidden" onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
              <p className="text-[11px] text-slate-500 mt-1.5">Rasm (PNG/WebP ham bo‘ladi, JPG ga o‘giriladi) yoki MP4/MOV video, 50 MB gacha.{post.format === 'STORIES' && ' Stories uchun 9:16 (tik) tavsiya etiladi.'}</p>
              {post.format === 'CAROUSEL' && items.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2">
                  {items.map((u, i) => (
                    <div key={u} className="relative w-16 h-16 rounded-lg overflow-hidden border border-slate-200">
                      {isVideo(u) ? <video src={u} className="w-full h-full object-cover bg-black" muted preload="metadata" /> : <img src={u} alt="" className="w-full h-full object-cover" />}
                      <span className="absolute bottom-0 left-0 bg-black/60 text-white text-[10px] px-1 rounded-tr">{i + 1}</span>
                      <button type="button" className="absolute top-0 right-0 bg-black/60 text-white p-0.5 rounded-bl" onClick={() => removeFile(u)} disabled={!!busy}><X className="w-3 h-3" /></button>
                    </div>
                  ))}
                </div>
              )}
              {post.format !== 'CAROUSEL' && post.mediaUrl && (
                <button type="button" className="mt-2 text-xs text-rose-600 hover:underline" onClick={() => removeFile(post.mediaUrl)} disabled={!!busy}>Faylni olib tashlash</button>
              )}
            </div>

            <div>
              <div className="label">Post matni{post.format === 'STORIES' && ' (Stories uchun kerak emas)'}</div>
              <textarea className="input-field !h-auto py-3 leading-relaxed" rows={9} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Post matnini yozing yoki pastdagi AI yordamidan foydalaning" />
              <div className={`text-[11px] mt-1 flex justify-between ${tooLong ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                <span>{tags}/30 hashtag</span><span>{caption.length}/{MAX_CAPTION}</span>
              </div>
              {phones.length > 0 && (
                <div className="mt-2 flex gap-2 rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>Matnda telefon raqam bor: <b>{phones.join(', ')}</b>. To‘g‘ri filial raqami ekanini tekshiring.</span>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-violet-200 bg-violet-50/50 p-3 space-y-2">
              <div className="text-xs font-semibold text-violet-800 flex items-center gap-1.5"><Sparkles className="w-3.5 h-3.5" /> AI bilan matn yozish</div>
              <input className="input-field" value={brief} onChange={(e) => setBrief(e.target.value)} placeholder="Masalan: Samarqand filiali, hafta oxiri uchun qulay xonalar" maxLength={600} />
              <button type="button" className="btn-secondary" onClick={writeWithAI} disabled={!!busy || brief.trim().length < 5}>
                {busy === 'ai' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />} Matn yozdirish
              </button>
            </div>

            <div>
              <div className="label">Qachon joylansin</div>
              <div className="flex flex-wrap gap-4 text-sm text-slate-700">
                <label className="flex items-center gap-2"><input type="radio" checked={mode === 'now'} onChange={() => setMode('now')} /> Tasdiqlagandan keyin darhol</label>
                <label className="flex items-center gap-2"><input type="radio" checked={mode === 'later'} onChange={() => setMode('later')} /> Rejalashtirish</label>
              </div>
              {mode === 'later' && (
                <input type="datetime-local" className="input-field mt-2" value={when} onChange={(e) => setWhen(e.target.value)} />
              )}
            </div>
          </div>

          <div>
            <div className="label">Instagramda shunday ko‘rinadi</div>
            {/* Stories 9:16 bo'lgani uchun kengligi ekran balandligiga qarab kichrayadi */}
            <div className={`rounded-2xl border border-slate-200 overflow-hidden mx-auto ${post.format === 'STORIES' ? 'max-w-[min(100%,calc(60vh*9/16))]' : 'max-w-sm'}`}>
              <div className="flex items-center gap-2 p-3">
                <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-amber-400 via-pink-500 to-violet-600" />
                <span className="text-sm font-semibold text-slate-900">family_hotels_uz</span>
              </div>
              <Media post={post} className={`w-full ${post.format === 'STORIES' ? 'aspect-[9/16]' : 'aspect-square'}`} />
              {post.format === 'CAROUSEL' && items.length > 1 && <div className="text-center text-[11px] text-slate-500 py-1">1 / {items.length} · suring</div>}
              <div className="p-3 text-sm text-slate-800 whitespace-pre-wrap break-words max-h-64 overflow-y-auto">
                <b>family_hotels_uz</b> {caption ? renderCaption(caption) : <span className="text-slate-400">Matn hali yo‘q</span>}
              </div>
            </div>
          </div>
        </div>

        <div className="sticky bottom-0 z-10 bg-white -mx-5 md:-mx-6 -mb-5 md:-mb-6 mt-6 px-5 md:px-6 py-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100">
          <div className="text-xs text-slate-500">
            {missing.length > 0 ? <>Tasdiqlash uchun kerak: <b>{missing.join(', ')}</b></> : tooLong ? 'Matn yoki hashtag chegaradan oshgan' : 'Hammasi tayyor'}
          </div>
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => run('save', () => save())} disabled={!!busy}>{busy === 'save' && <Loader2 className="w-4 h-4 animate-spin" />} Saqlash</button>
            <button className="btn-primary" onClick={() => setConfirming(true)} disabled={!!busy || missing.length > 0 || tooLong}>
              <Send className="w-4 h-4" /> Tasdiqlash va joylash
            </button>
          </div>
        </div>
      </div>

      {library && (
        <Modal wide onClose={() => setLibrary(null)}>
          <div className="p-5 md:p-6">
            <h3 className="font-bold text-slate-900 mb-3">Filial fotolari</h3>
            {library.length === 0 && <p className="text-sm text-slate-500">Rasm topilmadi</p>}
            <div className="space-y-5">
              {library.map(b => (
                <div key={b.key}>
                  <div className="text-xs font-semibold text-slate-600 mb-2 uppercase tracking-wide">{b.key.replace(/_/g, ' ')}</div>
                  <div className="grid grid-cols-3 md:grid-cols-5 gap-2">
                    {b.photos.map(p => (
                      <button key={p} type="button" className="aspect-square rounded-lg overflow-hidden border border-slate-200 hover:ring-2 hover:ring-primary-500" onClick={() => pickLibrary(p)}>
                        <img src={p} alt="" loading="lazy" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {confirming && (
        <Modal onClose={() => setConfirming(false)}>
          <div className="p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Postni tasdiqlaysizmi?</h3>
            <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">
              Bu post Instagramda <b>hammaga ko‘rinadi</b> va bu tizimdan <b>o‘chirib bo‘lmaydi</b>. Xato chiqsa, uni faqat Instagram ilovasidan o‘chirasiz.
            </div>
            <div className="flex gap-3">
              <div className="w-20 h-20 rounded-lg overflow-hidden shrink-0"><Media post={post} className="w-20 h-20" /></div>
              <div className="text-sm text-slate-700 min-w-0">
                <div className="line-clamp-3">{caption || FORMATS[post.format]?.label}</div>
                <div className="mt-1 text-xs text-slate-500 flex items-center gap-1"><Clock className="w-3 h-3" /> {mode === 'now' ? 'Darhol (1 daqiqa ichida)' : fmtDate(new Date(when))}</div>
              </div>
            </div>
            {phones.length > 0 && <div className="text-xs text-amber-700">⚠️ Telefon raqam tekshirildimi? {phones.join(', ')}</div>}
            <div className="flex justify-end gap-2">
              <button className="btn-secondary" onClick={() => setConfirming(false)}>Ortga</button>
              <button className="btn-primary" onClick={() => { setConfirming(false); approve(); }} disabled={!!busy}>Ha, tasdiqlayman</button>
            </div>
          </div>
        </Modal>
      )}
    </Modal>
  );
}

const CAL_CLS = {
  draft: 'bg-slate-100 text-slate-700', scheduled: 'bg-sky-100 text-sky-800', publishing: 'bg-amber-100 text-amber-800',
  published: 'bg-emerald-100 text-emerald-800', failed: 'bg-rose-100 text-rose-800', needs_check: 'bg-orange-100 text-orange-800',
};
const MONTHS = ['Yanvar', 'Fevral', 'Mart', 'Aprel', 'May', 'Iyun', 'Iyul', 'Avgust', 'Sentyabr', 'Oktyabr', 'Noyabr', 'Dekabr'];
const WEEKDAYS = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];
const TZ_MS = 5 * 3600 * 1000;
const dayKey = (d) => new Date(new Date(d).getTime() + TZ_MS).toISOString().slice(0, 10);

// Oylik kalendar: joylangan va rejalashtirilgan postlar o'z kunida, qoralamalar yaratilgan kunida ko'rinadi
function CalendarView({ posts, monthOffset, setMonthOffset, onOpen }) {
  const base = new Date(Date.now() + TZ_MS);
  const first = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + monthOffset, 1));
  const daysInMonth = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const byDay = {};
  posts.forEach((p) => {
    const when = p.publishedAt || p.scheduledAt || p.createdAt;
    (byDay[dayKey(when)] ||= []).push(p);
  });
  const title = `${MONTHS[first.getUTCMonth()]} ${first.getUTCFullYear()}`;
  const today = dayKey(new Date());
  const cells = [...Array(lead).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  return (
    <div className="card !p-3 space-y-2">
      <div className="flex items-center justify-between">
        <button className="p-1.5 rounded-lg hover:bg-slate-100" onClick={() => setMonthOffset(monthOffset - 1)}><ChevronLeft className="w-4 h-4" /></button>
        <div className="font-semibold text-slate-800 capitalize">{title}</div>
        <button className="p-1.5 rounded-lg hover:bg-slate-100" onClick={() => setMonthOffset(monthOffset + 1)}><ChevronRight className="w-4 h-4" /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-slate-500">{WEEKDAYS.map((w) => <div key={w}>{w}</div>)}</div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((d, i) => {
          if (!d) return <div key={`e${i}`} />;
          const key = `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
          const list = byDay[key] || [];
          return (
            <div key={key} className={`min-h-[64px] md:min-h-[88px] rounded-lg border p-1 ${key === today ? 'border-primary-400 bg-primary-50/40' : 'border-slate-100'}`}>
              <div className="text-[11px] text-slate-500">{d}</div>
              <div className="space-y-0.5 mt-0.5">
                {list.slice(0, 3).map((p) => (
                  <button key={p.id} type="button" onClick={() => (EDITABLE.includes(p.status) ? onOpen(p) : p.permalink && window.open(p.permalink, '_blank'))}
                    className={`block w-full truncate text-left text-[10px] md:text-[11px] rounded px-1 py-0.5 ${CAL_CLS[p.status] || CAL_CLS.draft}`} title={p.caption}>
                    {FORMATS[p.format]?.label || 'Post'} · {p.caption || '—'}
                  </button>
                ))}
                {list.length > 3 && <div className="text-[10px] text-slate-400">+{list.length - 3} ta</div>}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap gap-3 text-[11px] text-slate-500 pt-1">
        {Object.entries(STATUS).map(([k, v]) => <span key={k} className="inline-flex items-center gap-1"><span className={`w-2.5 h-2.5 rounded ${CAL_CLS[k].split(' ')[0]}`} /> {v.label}</span>)}
      </div>
    </div>
  );
}

export default function MarketingPosts({ openId, onOpened }) {
  const [posts, setPosts] = useState([]);
  const [limits, setLimits] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null);
  const [view, setView] = useState('list');
  const [monthOffset, setMonthOffset] = useState(0);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const res = await api.get('/marketing/posts');
      setPosts(res.data.data);
      setLimits(res.data.limits);
      return res.data.data;
    } catch (e) {
      if (!quiet) toast.error(e.response?.data?.message || 'Postlarni olib bo‘lmadi');
      return [];
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!openId) return;
    load(true).then(list => { const p = list.find(x => x.id === openId); if (p) setEditing(p); onOpened?.(); });
  }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Navbatdagi/joylanayotgan postlar holatini o'zi yangilab turadi
  useEffect(() => {
    if (!posts.some(p => ['scheduled', 'publishing'].includes(p.status))) return undefined;
    const t = setInterval(() => load(true), 20000);
    return () => clearInterval(t);
  }, [posts, load]);

  const create = async () => {
    try {
      const res = await api.post('/marketing/posts', { format: 'IMAGE', caption: '' });
      await load(true);
      setEditing(res.data.data);
    } catch (e) { toast.error(e.response?.data?.message || 'Qoralama yaratib bo‘lmadi'); }
  };

  const remove = async (p) => {
    if (!window.confirm('Bu qoralama o‘chirilsinmi?')) return;
    try { await api.delete(`/marketing/posts/${p.id}`); load(true); } catch (e) { toast.error(e.response?.data?.message || 'O‘chirib bo‘lmadi'); }
  };

  const cancel = async (p) => {
    if (!window.confirm('Post navbatdan olinib, qoralamaga qaytariladi. Davom etasizmi?')) return;
    try { await api.post(`/marketing/posts/${p.id}/cancel`); toast.success('Qoralamaga qaytarildi'); load(true); } catch (e) { toast.error(e.response?.data?.message || 'Bekor qilib bo‘lmadi'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500">
          Post faqat siz tasdiqlagandan keyin joylanadi{limits ? `. Kuniga ko‘pi bilan ${limits.postsPerDay} ta.` : '.'}
        </p>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-xs">
            <button className={`px-2.5 py-1.5 inline-flex items-center gap-1 ${view === 'list' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`} onClick={() => setView('list')}><List className="w-3.5 h-3.5" /> Ro‘yxat</button>
            <button className={`px-2.5 py-1.5 inline-flex items-center gap-1 ${view === 'calendar' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600'}`} onClick={() => setView('calendar')}><CalendarDays className="w-3.5 h-3.5" /> Kalendar</button>
          </div>
          <button className="btn-primary" onClick={create}><Plus className="w-4 h-4" /> Yangi post</button>
        </div>
      </div>

      {loading && <div className="flex justify-center py-12"><Loader2 className="w-7 h-7 animate-spin text-slate-400" /></div>}
      {!loading && posts.length === 0 && view === 'list' && (
        <div className="card text-center text-sm text-slate-500 py-10">Hali postlar yo‘q. "Yangi post" ni bosing yoki Statistika bo‘limidagi AI g‘oyadan qoralama yarating.</div>
      )}

      {view === 'calendar' && !loading && <CalendarView posts={posts} monthOffset={monthOffset} setMonthOffset={setMonthOffset} onOpen={setEditing} />}

      <div className={`grid gap-3 ${view === 'calendar' ? 'hidden' : ''}`}>
        {posts.map(p => {
          const st = STATUS[p.status] || STATUS.draft;
          return (
            <div key={p.id} className="card !p-3 flex gap-3">
              <div className="w-20 h-20 md:w-24 md:h-24 rounded-lg overflow-hidden shrink-0"><Media post={p} className="w-full h-full" /></div>
              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${st.cls}`}>{st.label}</span>
                  <span className="text-[11px] text-slate-500">{FORMATS[p.format]?.label || 'Rasm'}{p.format === 'CAROUSEL' && ` · ${(p.mediaUrls || []).length} ta`}</span>
                  {p.source === 'ai' && <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 border border-violet-200">AI g‘oya</span>}
                </div>
                <p className="text-sm text-slate-700 line-clamp-2">{p.caption || <span className="text-slate-400">Matn yo‘q</span>}</p>
                <div className="text-[11px] text-slate-500">
                  {p.status === 'scheduled' && <>Joylanadi: {fmtDate(p.scheduledAt)} · tasdiqladi: {p.approvedByName}</>}
                  {p.status === 'published' && <>Joylandi: {fmtDate(p.publishedAt)} · tasdiqladi: {p.approvedByName}</>}
                  {p.status === 'draft' && <>Yaratdi: {p.createdByName}</>}
                  {['failed', 'needs_check'].includes(p.status) && <span className="text-rose-600">{p.error}</span>}
                </div>
                <div className="flex flex-wrap gap-3 pt-0.5 text-xs font-medium">
                  {EDITABLE.includes(p.status) && <button className="text-primary-600 hover:underline" onClick={() => setEditing(p)}>Ochish</button>}
                  {p.status === 'scheduled' && <button className="text-amber-700 hover:underline" onClick={() => cancel(p)}>Navbatdan olish</button>}
                  {p.permalink && <a className="text-emerald-700 hover:underline inline-flex items-center gap-1" href={p.permalink} target="_blank" rel="noreferrer">Instagramda ko‘rish <ExternalLink className="w-3 h-3" /></a>}
                  {['draft', 'failed', 'needs_check'].includes(p.status) && <button className="text-rose-600 hover:underline inline-flex items-center gap-1" onClick={() => remove(p)}><Trash2 className="w-3 h-3" /> O‘chirish</button>}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {editing && <Editor initial={editing} onChanged={() => load(true)} onClose={() => { setEditing(null); load(true); }} />}
    </div>
  );
}
