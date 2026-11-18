import { useState, useEffect, useMemo, useRef } from 'react';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import { Loader2, X, AlertTriangle, ExternalLink, Upload, Image as ImageIcon } from 'lucide-react';

const money = (n) => (n === null || n === undefined ? '—' : `$${Number(n).toFixed(2)}`);
const KIND = { dm: 'DM', lead: 'Lid', click: 'Klik', engagement: 'Faollik', reach: '' };
const GENDERS = [['all', 'Hammasi'], ['female', 'Ayollar'], ['male', 'Erkaklar']];
const MAX_VIDEO_MB = 50;
const MAX_COVER_MB = 5;
const MAX_MESSAGE = 2200;
const multipart = { headers: { 'Content-Type': 'multipart/form-data' } };
const GOALS = {
  dm: { label: 'Direct’ga xabar', hint: 'Odamlar Instagram Direct’ga yozadi. Mehmonga aylanganini ROI kartasida ko‘rasiz.', review: 'Instagram Direct’ga xabar yozish' },
  reach: { label: 'Qamrov', hint: 'Reklama imkon qadar ko‘p odamga ko‘rsatiladi. Yozganlar va mehmonlar soni o‘lchanmaydi.', review: 'Ko‘proq odamga ko‘rsatish (qamrov)' },
  traffic: { label: 'Saytga o‘tish', hint: 'Odamlar “Batafsil” tugmasi orqali havolaga o‘tadi. Saytdagi harakatlari va mehmonlar soni o‘lchanmaydi.', review: 'Saytga o‘tish' },
  leads: { label: 'Lid forma', hint: 'Odamlar Instagram ichida ism va telefonini qoldiradi, lid CRM ga tushadi. Mehmonga aylanganini ROI kartasida ko‘rasiz.', review: 'Lid forma orqali telefon yig‘ish' },
  video: { label: 'Video ko‘rish', hint: 'Videoni oxirigacha ko‘radigan odamlarga ko‘rsatiladi. Faqat yangi video bilan ishlaydi. Yozganlar va mehmonlar soni o‘lchanmaydi.', review: 'Video ko‘rishlar', source: 'video' },
  engagement: { label: 'Faollik', hint: 'Layk va komment yozadigan odamlarga ko‘rsatiladi. Faqat tayyor post bilan ishlaydi. Yozganlar va mehmonlar soni o‘lchanmaydi.', review: 'Postga faollik', source: 'post' },
};
const isLink = (s) => { try { return ['http:', 'https:'].includes(new URL(s.trim()).protocol); } catch (e) { return false; } };

// Video muqovasi uchun 1-soniyadagi kadrni brauzerda JPG qiladi. Brauzer videoni o'qiy olmasa null qaytadi.
function captureFrame(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let timer;
    const finish = (blob) => { clearTimeout(timer); URL.revokeObjectURL(url); resolve(blob); };
    timer = setTimeout(() => finish(null), 15000);
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.onerror = () => finish(null);
    v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 0) / 2); };
    v.onseeked = () => {
      if (!v.videoWidth) return finish(null);
      const scale = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(v.videoWidth * scale);
      canvas.height = Math.round(v.videoHeight * scale);
      canvas.getContext('2d').drawImage(v, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => finish(blob), 'image/jpeg', 0.9);
    };
    v.src = url;
  });
}

// Mavjud Instagram postini reklamaga aylantiradi. Hammasi TO'XTATILGAN holatda yaratiladi; yoqish alohida tasdiq bilan.
// mode="new": namunasiz, noldan Instagram Direct kampaniyasi (bo'sh hisob uchun ham ishlaydi).
export default function MarketingBoost({ mode = 'boost', onClose, onDone }) {
  const isNew = mode === 'new';
  const [opts, setOpts] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState('form');
  const [created, setCreated] = useState(null);
  const [launched, setLaunched] = useState(false);
  const close = () => { if (!busy) (created ? onDone() : onClose()); };
  const [form, setForm] = useState({ postId: '', templateId: '', all: true, regions: [], ageMin: 18, ageMax: 65, gender: 'all', budget: 3, days: 7 });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const [goal, setGoal] = useState('dm');
  const [link, setLink] = useState('');
  const [source, setSource] = useState('post');
  const fixedSource = isNew ? GOALS[goal].source : null;
  const useVideo = isNew && (fixedSource || source) === 'video';
  const [leadFormId, setLeadFormId] = useState('');
  const [leadForms, setLeadForms] = useState([]);
  const [newFormName, setNewFormName] = useState('');
  const [formBusy, setFormBusy] = useState(false);
  // status: uploading → processing → ready (yoki error)
  const [video, setVideo] = useState(null);
  const [cover, setCover] = useState(null);
  const [message, setMessage] = useState('');
  const videoInput = useRef(null);
  const coverInput = useRef(null);
  const uploadSeq = useRef(0);

  useEffect(() => () => { if (video?.previewUrl) URL.revokeObjectURL(video.previewUrl); }, [video?.previewUrl]);
  useEffect(() => () => { if (cover?.url) URL.revokeObjectURL(cover.url); }, [cover?.url]);

  // Meta videoni qayta ishlab bo'lguncha holatini so'rab turamiz
  useEffect(() => {
    if (video?.status !== 'processing' || !video.videoId) return undefined;
    const t = setInterval(async () => {
      const res = await api.get(`/marketing/ads/video/${video.videoId}/status`).catch(() => null);
      const status = res?.data?.data?.status;
      if (status === 'ready' || status === 'error') setVideo((v) => (v?.videoId === video.videoId ? { ...v, status } : v));
    }, 4000);
    return () => clearInterval(t);
  }, [video?.status, video?.videoId]);

  const createForm = async () => {
    setFormBusy(true);
    try {
      const res = await api.post('/marketing/ads/actions/lead-form', { confirm: true, name: newFormName.trim() });
      const { formId, name } = res.data.data.after;
      setLeadForms((list) => [{ id: formId, name }, ...list]);
      setLeadFormId(formId);
      setNewFormName('');
      toast.success('Lid forma yaratildi');
    } catch (e) {
      toast.error(e.response?.data?.message || 'Forma yaratilmadi', { duration: 9000 });
    } finally { setFormBusy(false); }
  };

  const pickCover = (file) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) { toast.error('Muqova JPG yoki PNG rasm bo‘lishi kerak'); return; }
    if (file.size > MAX_COVER_MB * 1024 * 1024) { toast.error(`Muqova ${MAX_COVER_MB} MB dan katta`); return; }
    setCover({ blob: file, url: URL.createObjectURL(file) });
  };

  const pickVideo = async (file) => {
    if (!file) return;
    if (!['video/mp4', 'video/quicktime'].includes(file.type)) { toast.error('Faqat MP4 yoki MOV video yuklash mumkin'); return; }
    if (file.size > MAX_VIDEO_MB * 1024 * 1024) { toast.error(`Video ${MAX_VIDEO_MB} MB dan katta`); return; }
    const seq = ++uploadSeq.current;
    setVideo({ name: file.name, previewUrl: URL.createObjectURL(file), status: 'uploading', percent: 0, videoId: null });
    setCover(null);
    captureFrame(file).then((blob) => {
      if (seq === uploadSeq.current && blob) setCover((c) => c || { blob, url: URL.createObjectURL(blob) });
    });
    try {
      const data = new FormData();
      data.append('file', file);
      const res = await api.post('/marketing/ads/video', data, {
        ...multipart,
        timeout: 0,
        onUploadProgress: (e) => {
          if (seq === uploadSeq.current && e.total) setVideo((v) => ({ ...v, percent: Math.round((e.loaded / e.total) * 100) }));
        },
      });
      if (seq === uploadSeq.current) setVideo((v) => ({ ...v, status: 'processing', videoId: res.data.data.videoId }));
    } catch (e) {
      if (seq !== uploadSeq.current) return;
      setVideo((v) => ({ ...v, status: 'error' }));
      toast.error(e.response?.status === 413 ? `Video ${MAX_VIDEO_MB} MB dan katta` : (e.response?.data?.message || 'Videoni yuklab bo‘lmadi'), { duration: 9000 });
    }
  };

  useEffect(() => {
    api.get('/marketing/ads/boost/options')
      .then((res) => {
        const d = res.data.data;
        setOpts(d);
        setLeadForms(d.leadForms || []);
        setLeadFormId(d.leadForms?.[0]?.id || '');
        // Namuna: DM natijasi bor, eng arzon faol to'plam
        const good = d.templates.filter((t) => t.status === 'ACTIVE' && t.kind === 'dm' && t.results >= 3 && t.costPerResult).sort((a, b) => a.costPerResult - b.costPerResult)[0];
        const any = d.templates.find((t) => t.status === 'ACTIVE') || d.templates[0];
        set({ templateId: (good || any)?.id || '', budget: Math.min(3, d.limits.maxAdsetDaily) });
      })
      .catch((e) => setError(e.response?.data?.message || 'Ma‘lumotni olib bo‘lmadi'));
  }, []);

  const post = opts?.posts.find((p) => p.id === form.postId);
  const tpl = opts?.templates.find((t) => t.id === form.templateId);
  const budget = parseFloat(form.budget);
  const days = parseInt(form.days, 10);
  const regionNames = useMemo(() => (form.all ? 'Butun O‘zbekiston' : (opts?.regions || []).filter((r) => form.regions.includes(r.id)).map((r) => r.uz).join(', ')), [form.all, form.regions, opts]);

  const problems = [];
  if (useVideo) {
    if (!video || video.status === 'error') problems.push('video yuklang');
    else if (video.status !== 'ready') problems.push('video tayyor bo‘lishini kuting');
    if (!cover) problems.push('muqova rasmi');
    if (!message.trim()) problems.push('reklama matni');
    if (message.length > MAX_MESSAGE) problems.push(`matn ${MAX_MESSAGE} belgigacha`);
  } else if (!form.postId) problems.push('post tanlang');
  if (!isNew && !form.templateId) problems.push('namuna to‘plam tanlang');
  if (!form.all && form.regions.length === 0) problems.push('hudud tanlang');
  if (isNew && goal === 'traffic' && !isLink(link)) problems.push('sayt havolasi (https:// bilan)');
  if (isNew && goal === 'leads' && opts?.leadTosAccepted === false) problems.push('Meta lid forma shartlarini qabul qilish');
  if (isNew && goal === 'leads' && !leadFormId) problems.push('lid forma');
  const minBudget = isNew ? 2 : 1; // Direct suhbat to'plami uchun Meta kamida $2 talab qiladi
  if (!(budget >= minBudget && budget <= (opts?.limits.maxAdsetDaily || 10))) problems.push(`byudjet $${minBudget}–$${opts?.limits.maxAdsetDaily}`);
  if (!(days >= 1 && days <= 60)) problems.push('davomiylik 1–60 kun');
  if (!(form.ageMin >= 18 && form.ageMax <= 65 && form.ageMin <= form.ageMax)) problems.push('yosh 18–65');
  const blockedMsg = opts && (!opts.limits.writeEnabled ? 'Reklamani boshqarish serverda o‘chirilgan.' : !opts.account.healthy ? `Reklama hisobida to‘lov muammosi bor (${opts.account.statusText}). Avval Business Manager → Billing da qarzni to‘lang.` : '');

  const submit = async () => {
    setBusy(true);
    try {
      const body = {
        confirm: true, allUzbekistan: form.all, regions: form.regions,
        ageMin: form.ageMin, ageMax: form.ageMax, gender: form.gender, dailyBudget: budget, days,
      };
      if (useVideo) {
        const data = new FormData();
        data.append('file', cover.blob, 'cover.jpg');
        const uploaded = await api.post('/marketing/ads/cover', data, multipart);
        Object.assign(body, { videoId: video.videoId, imageHash: uploaded.data.data.imageHash, message: message.trim(), name: message.trim().split('\n')[0].slice(0, 40) });
      } else {
        Object.assign(body, { igMediaId: form.postId, name: (post?.caption || '').split('\n')[0].slice(0, 40) });
      }
      if (isNew) {
        const res = await api.post('/marketing/ads/actions/create-campaign', { ...body, goal, ...(goal === 'traffic' ? { link: link.trim() } : {}), ...(goal === 'leads' ? { leadFormId } : {}) });
        setCreated(res.data.data.after);
        setStep('done');
      } else {
        await api.post('/marketing/ads/actions/boost', { ...body, templateAdsetId: form.templateId });
        toast.success('Reklama yaratildi (to‘xtatilgan holatda)', { duration: 6000 });
        onDone();
      }
    } catch (e) {
      toast.error(e.response?.data?.message || 'Reklama yaratilmadi', { duration: 9000 });
    } finally { setBusy(false); }
  };

  const launch = async () => {
    setBusy(true);
    try {
      await api.post('/marketing/ads/actions/launch', { confirm: true, campaignId: created.campaignId, adsetId: created.adsetId, adId: created.adId });
      setLaunched(true);
      toast.success('Reklama yoqildi. Meta tekshiruvidan keyin ko‘rsatila boshlaydi.', { duration: 7000 });
    } catch (e) {
      toast.error(e.response?.data?.message || 'Reklama yoqilmadi', { duration: 9000 });
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 !mt-0 z-50 bg-slate-900/50 flex items-start md:items-center justify-center p-3 md:p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-3xl max-h-full flex flex-col overflow-hidden relative">
        <button className="absolute top-3 right-3 z-20 p-1.5 rounded-lg bg-white/90 text-slate-400 hover:bg-slate-100" onClick={close}><X className="w-5 h-5" /></button>
        <div className="p-5 md:p-6 space-y-5 overflow-y-auto min-h-0">
          <h3 className="text-lg font-bold text-slate-900">{isNew ? 'Yangi kampaniya' : 'Postni reklama qilish'}</h3>
          {isNew && step === 'form' && <p className="text-xs text-slate-500 -mt-3">Reklama faqat Instagram’da ko‘rsatiladi.</p>}
          {error && <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-700">{error}</div>}
          {!opts && !error && <div className="flex justify-center py-10"><Loader2 className="w-7 h-7 animate-spin text-slate-400" /></div>}
          {blockedMsg && <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800 flex gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {blockedMsg} Yaratish tugmasi o‘chiq turadi.</div>}

          {opts && step === 'form' && (
            <>
              {isNew && (
                <div>
                  <div className="label">1. Maqsad</div>
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(GOALS).map(([k, g]) => (
                      <button key={k} type="button" onClick={() => setGoal(k)} className={`px-3 py-1.5 rounded-lg border text-sm font-medium ${goal === k ? 'bg-primary-600 text-white border-primary-600' : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'}`}>{g.label}</button>
                    ))}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1.5">{GOALS[goal].hint}</p>
                  {goal === 'traffic' && (
                    <div className="mt-2">
                      <div className="text-xs text-slate-600 mb-1">Sayt havolasi</div>
                      <input type="url" className="input-field" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://..." maxLength={1000} />
                    </div>
                  )}
                  {goal === 'leads' && (
                    <div className="mt-2 space-y-2">
                      {opts.leadTosAccepted === false && (
                        <div className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-xs text-amber-800">Avval Meta lid forma shartlarini qabul qilish kerak: <a className="underline font-medium" href="https://www.facebook.com/ads/leadgen/tos" target="_blank" rel="noreferrer">shartlarni ochish</a>. Sahifa administratori qabul qiladi.</div>
                      )}
                      <div>
                        <div className="text-xs text-slate-600 mb-1">Lid forma</div>
                        <select className="input-field" value={leadFormId} onChange={(e) => setLeadFormId(e.target.value)}>
                          <option value="">Formani tanlang</option>
                          {leadForms.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                        </select>
                      </div>
                      <div>
                        <div className="text-xs text-slate-600 mb-1">Yoki yangi forma (ism va telefon so‘raydi, ruscha chiqadi)</div>
                        <div className="flex gap-2">
                          <input className="input-field" value={newFormName} onChange={(e) => setNewFormName(e.target.value)} placeholder="Forma nomi, masalan: Samarqand kuz" maxLength={60} />
                          <button type="button" className="btn-secondary shrink-0" disabled={formBusy || newFormName.trim().length < 2} onClick={createForm}>{formBusy && <Loader2 className="w-4 h-4 animate-spin" />} Yaratish</button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isNew && (
                <div>
                  <div className="label">2. Reklamada nima ko‘rsatiladi?</div>
                  {!fixedSource && <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden text-sm">
                    {[['post', 'Tayyor post'], ['video', 'Yangi video yuklash']].map(([k, l]) => (
                      <button key={k} type="button" onClick={() => setSource(k)} className={`px-3 py-1.5 font-medium ${source === k ? 'bg-primary-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'}`}>{l}</button>
                    ))}
                  </div>}
                  {fixedSource && <p className="text-xs text-slate-600">{fixedSource === 'video' ? 'Yangi video' : 'Tayyor post'}</p>}
                </div>
              )}

              {useVideo && (
                <div className="space-y-3 !mt-3">
                  <p className="text-xs text-slate-500">Video faqat reklamada ko‘rinadi, sahifangizga post bo‘lib chiqmaydi. MP4 yoki MOV, {MAX_VIDEO_MB} MB gacha. Tik (9:16) video tavsiya etiladi.</p>
                  <input ref={videoInput} type="file" accept="video/mp4,video/quicktime" className="hidden" onChange={(e) => { pickVideo(e.target.files?.[0]); e.target.value = ''; }} />
                  <input ref={coverInput} type="file" accept="image/jpeg,image/png" className="hidden" onChange={(e) => { pickCover(e.target.files?.[0]); e.target.value = ''; }} />
                  <div className="flex flex-wrap gap-4">
                    <div className="w-36">
                      <div className="text-xs text-slate-600 mb-1">Video</div>
                      {video ? <video src={video.previewUrl} className="w-36 h-52 rounded-lg bg-black object-contain" muted playsInline controls preload="metadata" /> : <div className="w-36 h-52 rounded-lg bg-slate-100" />}
                      <button type="button" className="btn-secondary w-full mt-2" onClick={() => videoInput.current?.click()}><Upload className="w-4 h-4" /> {video ? 'Almashtirish' : 'Yuklash'}</button>
                    </div>
                    <div className="w-36">
                      <div className="text-xs text-slate-600 mb-1">Muqova</div>
                      {cover ? <img src={cover.url} alt="" className="w-36 h-52 rounded-lg bg-slate-100 object-cover" /> : <div className="w-36 h-52 rounded-lg bg-slate-100 flex items-center justify-center text-slate-300"><ImageIcon className="w-7 h-7" /></div>}
                      <button type="button" className="btn-secondary w-full mt-2" onClick={() => coverInput.current?.click()} disabled={!video}><ImageIcon className="w-4 h-4" /> {cover ? 'Almashtirish' : 'Tanlash'}</button>
                    </div>
                  </div>
                  {video && (
                    <div className={`text-xs flex items-center gap-1.5 ${video.status === 'error' ? 'text-rose-600' : video.status === 'ready' ? 'text-emerald-700' : 'text-slate-600'}`}>
                      {['uploading', 'processing'].includes(video.status) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      {video.status === 'uploading' && `Yuklanmoqda: ${video.percent}%`}
                      {video.status === 'processing' && 'Meta videoni tayyorlamoqda, bir necha daqiqa olishi mumkin...'}
                      {video.status === 'ready' && 'Video tayyor'}
                      {video.status === 'error' && 'Video qabul qilinmadi. Boshqa video yuklang.'}
                    </div>
                  )}
                  {video && !cover && <p className="text-xs text-amber-700">Videodan kadr olib bo‘lmadi. Muqova uchun rasm tanlang.</p>}
                  <div>
                    <div className="text-xs text-slate-600 mb-1">Reklama matni</div>
                    <textarea className="input-field !h-auto py-2.5 leading-relaxed" rows={4} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Reklamada video ostida chiqadigan matn" />
                    <div className={`text-[11px] mt-1 text-right ${message.length > MAX_MESSAGE ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>{message.length}/{MAX_MESSAGE}</div>
                  </div>
                </div>
              )}

              {!useVideo && <div className={isNew ? '!mt-3' : ''}>
                {!isNew && <div className="label">1. Qaysi post? <span className="font-normal text-slate-500">(Instagramdagi oxirgi postlar)</span></div>}
                <div className="grid grid-cols-3 sm:grid-cols-5 md:grid-cols-6 gap-2 max-h-56 overflow-y-auto pr-1">
                  {opts.posts.map((p) => (
                    <button key={p.id} type="button" onClick={() => set({ postId: p.id })} title={p.caption}
                      className={`relative aspect-square rounded-lg overflow-hidden border-2 ${form.postId === p.id ? 'border-primary-600 ring-2 ring-primary-300' : 'border-transparent hover:border-slate-300'}`}>
                      {p.image ? <img src={p.image} alt="" loading="lazy" className="w-full h-full object-cover" /> : <div className="w-full h-full bg-slate-100 text-[10px] text-slate-400 p-1">{p.caption.slice(0, 40)}</div>}
                    </button>
                  ))}
                  {opts.posts.length === 0 && <div className="col-span-full text-sm text-slate-500">Postlar topilmadi</div>}
                </div>
                {post && <div className="mt-2 text-xs text-slate-600 line-clamp-2">{post.caption}</div>}
              </div>}

              {!isNew && (
                <div>
                  <div className="label">2. Namuna: qaysi to‘plam sozlamalaridan nusxa olamiz?</div>
                  {opts.templates.length === 0 ? (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-sm text-amber-800">Hisobda hali to‘plam yo‘q, nusxa olib bo‘lmaydi. Oynani yoping va “Yangi kampaniya” tugmasini bosing.</div>
                  ) : (
                    <select className="input-field" value={form.templateId} onChange={(e) => set({ templateId: e.target.value })}>
                      {opts.templates.map((t) => (
                        <option key={t.id} value={t.id}>{t.status === 'ACTIVE' ? '● ' : '○ '}{t.name} {t.costPerResult ? `· ${money(t.costPerResult)}/${KIND[t.kind] || 'natija'}` : ''}</option>
                      ))}
                    </select>
                  )}
                  <p className="text-[11px] text-slate-500 mt-1">Reklama maqsadi (masalan, DM suhbat) shu to‘plamdan olinadi. Eng arzon DM bergan faol to‘plam avtomatik tanlanadi. {tpl?.targeting && <>Hozirgi auditoriyasi: <b>{tpl.targeting}</b>.</>}</p>
                </div>
              )}

              <div>
                <div className="label">3. Kimga ko‘rsatamiz?</div>
                <label className="flex items-center gap-2 text-sm mb-2"><input type="checkbox" checked={form.all} onChange={(e) => set({ all: e.target.checked })} /> Butun O‘zbekiston</label>
                {!form.all && (
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-x-4 gap-y-1.5 mb-3">
                    {opts.regions.map((r) => (
                      <label key={r.id} className="flex items-center gap-2 text-sm text-slate-700" title={`Meta'da: ${r.metaName}`}>
                        <input type="checkbox" checked={form.regions.includes(r.id)} onChange={(e) => set({ regions: e.target.checked ? [...form.regions, r.id] : form.regions.filter((x) => x !== r.id) })} />
                        {r.uz} {r.branch && <span className="text-[10px] px-1.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">filial bor</span>}
                      </label>
                    ))}
                    {opts.regions.length === 0 && <div className="text-sm text-amber-700 col-span-full">Hududlar ro‘yxatini Meta’dan olib bo‘lmadi. Hozircha faqat “Butun O‘zbekiston”.</div>}
                  </div>
                )}
                <div className="grid grid-cols-3 gap-3">
                  <div><div className="text-xs text-slate-600 mb-1">Yosh (dan)</div><input type="number" min="18" max="65" className="input-field" value={form.ageMin} onChange={(e) => set({ ageMin: parseInt(e.target.value, 10) || 18 })} /></div>
                  <div><div className="text-xs text-slate-600 mb-1">Yosh (gacha)</div><input type="number" min="18" max="65" className="input-field" value={form.ageMax} onChange={(e) => set({ ageMax: parseInt(e.target.value, 10) || 65 })} /></div>
                  <div><div className="text-xs text-slate-600 mb-1">Jins</div>
                    <select className="input-field" value={form.gender} onChange={(e) => set({ gender: e.target.value })}>{GENDERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
                </div>
              </div>

              <div>
                <div className="label">4. Byudjet va muddat</div>
                <div className="grid grid-cols-2 gap-3">
                  <div><div className="text-xs text-slate-600 mb-1">Kunlik byudjet ($, ko‘pi bilan {opts.limits.maxAdsetDaily})</div><input type="number" step="0.5" min={minBudget} className="input-field" value={form.budget} onChange={(e) => set({ budget: e.target.value })} /></div>
                  <div><div className="text-xs text-slate-600 mb-1">Necha kun (1–60)</div><input type="number" min="1" max="60" className="input-field" value={form.days} onChange={(e) => set({ days: e.target.value })} /></div>
                </div>
                {budget > 0 && days > 0 && <div className="text-xs text-slate-600 mt-2">Jami taxminan: <b>{money(budget * days)}</b> ({money(budget)} × {days} kun)</div>}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="text-xs text-slate-500">{problems.length ? <>Kerak: <b>{problems.join(', ')}</b></> : 'Hammasi tayyor'}</div>
                <button className="btn-primary" disabled={problems.length > 0 || !!blockedMsg} onClick={() => setStep('review')}>Ko‘rib chiqish</button>
              </div>
            </>
          )}

          {opts && step === 'review' && (
            <>
              <div className="rounded-xl bg-sky-50 border border-sky-200 p-3 text-sm text-sky-900">Reklama <b>to‘xtatilgan holatda</b> yaratiladi va hali pul sarflamaydi. {isNew ? 'Keyingi qadamda yoqish yoki keyinroqqa qoldirishni tanlaysiz.' : 'Yoqishni keyin kampaniyalar jadvalidan, alohida tasdiq bilan qilasiz.'}</div>
              <div className="flex gap-3">
                {useVideo ? <img src={cover?.url} alt="" className="w-24 h-24 rounded-lg object-cover shrink-0" /> : post?.image && <img src={post.image} alt="" className="w-24 h-24 rounded-lg object-cover shrink-0" />}
                <div className="text-sm text-slate-700 space-y-1 min-w-0">
                  <div className="line-clamp-3">{useVideo ? message : post?.caption}</div>
                  {useVideo && <div className="text-xs text-slate-500">Yangi video: {video?.name}. Sahifaga post bo‘lib chiqmaydi.</div>}
                  {!useVideo && post?.permalink && <a href={post.permalink} target="_blank" rel="noreferrer" className="text-xs text-primary-600 inline-flex items-center gap-1">Instagramda ko‘rish <ExternalLink className="w-3 h-3" /></a>}
                </div>
              </div>
              <ul className="text-sm text-slate-800 space-y-1 list-disc pl-5">
                <li>{isNew ? <>Maqsad: <b>{GOALS[goal].review}</b></> : <>Namuna: <b>{tpl?.name}</b></>}</li>
                {isNew && goal === 'traffic' && <li className="break-all">Havola: <b>{link.trim()}</b></li>}
                {isNew && goal === 'leads' && <li>Lid forma: <b>{leadForms.find((f) => f.id === leadFormId)?.name}</b></li>}
                <li>Hudud: <b>{regionNames}</b></li>
                <li>Yosh: <b>{form.ageMin}–{form.ageMax}</b>, jins: <b>{GENDERS.find(([k]) => k === form.gender)[1]}</b></li>
                <li>Kunlik byudjet: <b>{money(budget)}</b>, muddat: <b>{days} kun</b>, jami taxminan <b>{money(budget * days)}</b></li>
              </ul>
              <div className="flex justify-end gap-2">
                <button className="btn-secondary" onClick={() => setStep('form')} disabled={busy}>Ortga</button>
                <button className="btn-primary" onClick={submit} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Ha, to‘xtatilgan holatda yarat</button>
              </div>
            </>
          )}

          {step === 'done' && created && !launched && (
            <>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">Kampaniya yaratildi. Hozircha <b>o‘chiq</b> va pul sarflamayapti.</div>
              <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-sm text-rose-800">Yoqsangiz, kuniga <b>{money(created.dailyBudget)}</b> gacha, {created.days} kunda jami taxminan <b>{money(created.dailyBudget * created.days)}</b> sarflanadi.</div>
              <div className="flex justify-end gap-2">
                <button className="btn-secondary" onClick={close} disabled={busy}>Keyinroq</button>
                <button className="btn-primary" onClick={launch} disabled={busy}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Ha, yoqaman</button>
              </div>
            </>
          )}

          {launched && (
            <>
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-sm text-emerald-900">Kampaniya yoqildi. Avval Meta tekshiruvidan o‘tadi, keyin ko‘rsatila boshlaydi.</div>
              <div className="flex justify-end"><button className="btn-primary" onClick={close}>Yopish</button></div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
