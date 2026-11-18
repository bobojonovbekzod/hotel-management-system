import { useState, useEffect, useCallback } from 'react';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import MarketingPosts from './MarketingPosts';
import MarketingAds from './MarketingAds';
import MarketingComments from './MarketingComments';
import { Megaphone, RefreshCw, Users, Eye, TrendingUp, Heart, MessageCircle, Sparkles, Loader2, ExternalLink, Lightbulb, CalendarClock } from 'lucide-react';

const TYPE_LABELS = { IMAGE: 'Rasm', VIDEO: 'Video / Reels', CAROUSEL_ALBUM: 'Karusel' };
const fmt = (n) => (n === null || n === undefined ? '—' : new Intl.NumberFormat('ru-RU').format(n));

// Tooltip chetdan chiqib ketmasligi uchun: chap ustundagi kartada chapga, o'ng ustundagi kartada o'ngga ochiladi
const tipSide = (i) => `${i % 2 === 1 ? 'right-0' : 'left-0'} ${i % 4 === 3 ? 'lg:right-0 lg:left-auto' : 'lg:left-0 lg:right-auto'}`;

function Stat({ icon: Icon, label, value, sub, tone = 'text-slate-900', hint, index = 0 }) {
  return (
    <div className="card !p-4 group relative !overflow-visible outline-none cursor-help" tabIndex={hint ? 0 : undefined}>
      <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
        <Icon className="w-4 h-4" /> {label}
      </div>
      <div className={`mt-2 text-2xl font-bold ${tone}`}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-slate-500">{sub}</div>}
      {hint && (
        <div role="tooltip" className={`pointer-events-none absolute z-30 top-full mt-1.5 w-60 rounded-lg bg-slate-900 text-white text-xs font-normal leading-relaxed p-2.5 shadow-lg opacity-0 invisible group-hover:opacity-100 group-hover:visible group-focus:opacity-100 group-focus:visible transition-opacity ${tipSide(index)}`}>
          {hint}
        </div>
      )}
    </div>
  );
}

function PostCard({ post, badge }) {
  return (
    <a href={post.permalink} target="_blank" rel="noreferrer" className="card !p-0 flex flex-col group hover:shadow-md transition-shadow">
      <div className="aspect-square bg-slate-100 overflow-hidden">
        {post.image ? (
          <img src={post.image} alt="" loading="lazy" className="w-full h-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-slate-300"><Megaphone className="w-10 h-10" /></div>
        )}
      </div>
      <div className="p-3 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-slate-500">
          <span>{TYPE_LABELS[post.type] || post.type}</span>
          <span>{post.timestamp?.slice(0, 10)}</span>
        </div>
        <p className="text-xs text-slate-700 line-clamp-2 min-h-[2rem]">{post.caption || 'Matnsiz post'}</p>
        <div className="flex items-center gap-3 text-xs font-semibold text-slate-700">
          <span className="flex items-center gap-1"><Heart className="w-3.5 h-3.5 text-rose-500" /> {fmt(post.likes)}</span>
          <span className="flex items-center gap-1"><MessageCircle className="w-3.5 h-3.5 text-sky-500" /> {fmt(post.comments)}</span>
          {badge && <span className="ml-auto text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">{badge}</span>}
        </div>
      </div>
    </a>
  );
}

export default function MarketingPage() {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [quota, setQuota] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [tab, setTab] = useState('stats');
  const [unanswered, setUnanswered] = useState(0);
  const [openPostId, setOpenPostId] = useState(null);

  const load = useCallback(async (refresh = false) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/marketing/overview${refresh ? '?refresh=1' : ''}`);
      setOverview(res.data.data);
    } catch (e) {
      setError(e.response?.data?.message || 'Instagram ma‘lumotini olib bo‘lmadi');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    api.get('/marketing/analysis').then(res => { setAnalysis(res.data.data); setQuota(res.data.quota); }).catch(() => {});
  }, [load]);

  const runAnalysis = async () => {
    setAnalyzing(true);
    try {
      const res = await api.post('/marketing/analysis');
      setAnalysis(res.data.data);
      setQuota(res.data.quota);
      toast.success('AI tahlil tayyor');
    } catch (e) {
      toast.error(e.response?.data?.message || 'AI tahlil yaratib bo‘lmadi');
    } finally {
      setAnalyzing(false);
    }
  };

  const makeDraft = async (idea) => {
    try {
      const res = await api.post('/marketing/posts', {
        format: /reels|video/i.test(idea.format || '') ? 'REELS' : 'IMAGE',
        caption: idea.captionDraft || '',
        source: 'ai',
        ideaTitle: idea.title,
      });
      setOpenPostId(res.data.data.id);
      setTab('posts');
      toast.success('Qoralama yaratildi. Rasm yoki video biriktiring');
    } catch (e) {
      toast.error(e.response?.data?.message || 'Qoralama yaratib bo‘lmadi');
    }
  };

  const copy = (text) => {
    navigator.clipboard?.writeText(text).then(() => toast.success('Nusxa olindi')).catch(() => toast.error('Nusxa olib bo‘lmadi'));
  };

  const ai = analysis?.analysis;
  const posts = overview?.posts || [];
  const top = overview ? posts.filter(p => overview.summary.topPostIds.includes(p.id)) : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Megaphone className="w-6 h-6 text-pink-500" /> Marketing
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            {overview ? `@${overview.profile.username} — oxirgi ${overview.days} kun` : 'Instagram statistikasi va AI tavsiyalar'}
          </p>
        </div>
        {tab === 'stats' && (
          <button className="btn-secondary" onClick={() => load(true)} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Yangilash
          </button>
        )}
      </div>

      <div className="flex gap-1 border-b border-slate-200">
        {[['stats', 'Statistika'], ['posts', 'Postlar'], ['comments', 'Kommentlar'], ['ads', 'Target']].map(([key, label]) => (
          <button key={key} onClick={() => setTab(key)}
            className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px transition-colors ${tab === key ? 'border-primary-500 text-primary-600' : 'border-transparent text-slate-500 hover:text-slate-700'}`}>
            {label}{key === 'comments' && unanswered > 0 && <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700">{unanswered}</span>}
          </button>
        ))}
      </div>

      {tab === 'posts' && <MarketingPosts openId={openPostId} onOpened={() => setOpenPostId(null)} />}

      {tab === 'comments' && <MarketingComments onCount={setUnanswered} />}

      {tab === 'ads' && <MarketingAds />}

      {tab === 'stats' && error && (
        <div className="card border-rose-200 bg-rose-50 text-sm text-rose-700">{error}</div>
      )}

      {tab === 'stats' && loading && !overview && (
        <div className="flex justify-center py-16"><Loader2 className="w-8 h-8 animate-spin text-slate-400" /></div>
      )}

      {tab === 'stats' && overview && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat index={0} hint="@family_hotels_uz sahifasiga obuna bo‘lganlar soni. Pastda: tanlangan davrdagi sof o‘zgarish (yangi obunachilar minus chiqib ketganlar)." icon={Users} label="Obunachilar" value={fmt(overview.profile.followers_count)}
              sub={overview.insights.followerChange ? `${overview.insights.followerChange.total >= 0 ? '+' : ''}${fmt(overview.insights.followerChange.total)} (sof, ${overview.days} kun)` : null}
              tone={overview.insights.followerChange?.total < 0 ? 'text-rose-600' : 'text-slate-900'} />
            <Stat index={1} hint="Oxirgi 28 kunda postlaringiz va profilingizni ko‘rgan noyob odamlar soni (bir odam bir marta sanaladi)." icon={Eye} label="Qamrov" value={fmt(overview.insights.reach?.total)} sub="noyob hisoblar" />
            <Stat index={2} hint="Odamlar profilingiz sahifasini necha marta ochgani. Pastda: shu davrda like, komment yoki saqlash bilan faol bo‘lgan hisoblar soni." icon={TrendingUp} label="Profilga kirishlar" value={fmt(overview.insights.profileViews)} sub={overview.insights.accountsEngaged != null ? `${fmt(overview.insights.accountsEngaged)} faol hisob` : null} />
            <Stat index={3} hint="Bitta postga o‘rtacha like va komment soni (oxirgi 30 ta post bo‘yicha). Yuqori bo‘lsa, postlar odamlarga yoqayotgan." icon={Heart} label="O'rtacha faollik" value={fmt(overview.summary.avgEngagement)} sub={`like + komment, ${overview.summary.postsAnalyzed} ta post`} />
          </div>

          <div className="card">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2"><Sparkles className="w-5 h-5 text-violet-500" /> AI tavsiyalar</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {analysis ? `Oxirgi tahlil: ${new Date(analysis.generatedAt).toLocaleString('uz-UZ')}` : 'Hali tahlil qilinmagan'}
                  {quota && ` • bugun ${quota.used}/${quota.limit}`}
                </p>
              </div>
              <button className="btn-primary" onClick={runAnalysis} disabled={analyzing}>
                {analyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {analyzing ? 'Tahlil qilinmoqda...' : ai ? 'Qayta tahlil qilish' : 'Tahlil qilish'}
              </button>
            </div>

            {ai && (
              <div className="mt-5 space-y-5">
                <p className="text-sm text-slate-700 leading-relaxed">{ai.summary}</p>
                <div className="grid md:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-4">
                    <div className="text-sm font-semibold text-emerald-800 mb-2">Nima ishlayapti</div>
                    <ul className="space-y-1.5 text-sm text-emerald-900 list-disc pl-4">{(ai.whatWorks || []).map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </div>
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-4">
                    <div className="text-sm font-semibold text-amber-800 mb-2">Nima ishlamayapti</div>
                    <ul className="space-y-1.5 text-sm text-amber-900 list-disc pl-4">{(ai.whatDoesnt || []).map((t, i) => <li key={i}>{t}</li>)}</ul>
                  </div>
                </div>
                {ai.bestTimes && (
                  <div className="flex gap-2 text-sm text-slate-700"><CalendarClock className="w-4 h-4 mt-0.5 text-sky-500 shrink-0" /><span><b>Joylash vaqti:</b> {ai.bestTimes}</span></div>
                )}
                <div>
                  <div className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5"><Lightbulb className="w-4 h-4 text-amber-500" /> Post g'oyalari</div>
                  <div className="grid md:grid-cols-2 gap-3">
                    {(ai.ideas || []).map((idea, i) => (
                      <div key={i} className="rounded-xl border border-slate-200 p-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-sm text-slate-900">{idea.title}</div>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 whitespace-nowrap">{idea.format}</span>
                        </div>
                        <p className="text-xs text-slate-600 whitespace-pre-line">{idea.captionDraft}</p>
                        <p className="text-[11px] text-slate-500 italic">{idea.why}</p>
                        <div className="flex gap-4">
                          <button className="text-xs font-semibold text-primary-600 hover:underline" onClick={() => makeDraft(idea)}>Qoralama yaratish</button>
                          <button className="text-xs font-medium text-slate-500 hover:underline" onClick={() => copy(idea.captionDraft)}>Nusxalash</button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                {(ai.warnings || []).length > 0 && (
                  <div className="text-xs text-slate-500">⚠️ {(ai.warnings || []).join(' • ')}</div>
                )}
                <div className="text-[11px] text-slate-400">Bu faqat tavsiya: hech narsa avtomatik joylanmaydi. Model: {analysis.model}</div>
              </div>
            )}
          </div>

          {top.length > 0 && (
            <div>
              <h2 className="text-lg font-bold text-slate-900 mb-3">Eng yaxshi postlar</h2>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-3">{top.map(p => <PostCard key={p.id} post={p} badge="TOP" />)}</div>
            </div>
          )}

          <div>
            <h2 className="text-lg font-bold text-slate-900 mb-3 flex items-center gap-2">Oxirgi postlar
              <a href={`https://instagram.com/${overview.profile.username}`} target="_blank" rel="noreferrer" className="text-xs font-normal text-slate-500 hover:underline flex items-center gap-1">Instagramda ochish <ExternalLink className="w-3 h-3" /></a>
            </h2>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">{posts.slice(0, 15).map(p => <PostCard key={p.id} post={p} />)}</div>
          </div>
        </>
      )}
    </div>
  );
}
