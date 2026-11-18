// Marketing (SMM) agent: Instagram @family_hotels_uz ma'lumotini o'qiydi va AI tahlil beradi.
// 1-bosqich faqat O'QIYDI: hech narsa joylamaydi, hech narsani o'zgartirmaydi.
const GRAPH = 'https://graph.facebook.com/v26.0';
const TASHKENT_OFFSET_MS = 5 * 60 * 60 * 1000;
const OVERVIEW_TTL_MS = 5 * 60 * 1000;
const WEEKDAYS = ['Yakshanba', 'Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba'];

const igId = () => process.env.META_IG_USER_ID;
const token = () => process.env.META_MARKETING_PAGE_TOKEN;
const isConfigured = () => !!(igId() && token());

async function graphGet(path, params = {}) {
  const url = `${GRAPH}/${path}?${new URLSearchParams({ ...params, access_token: token() })}`;
  // Meta bilan aloqa vaqtincha uzilsa (tarmoq), o'qish so'rovini bir marta qayta urinamiz; baribir bo'lmasa 500 emas, tushunarli 502 beramiz
  let res;
  for (let attempt = 1; ; attempt += 1) {
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(20000) });
      break;
    } catch (e) {
      if (attempt >= 2) {
        const err = new Error('Instagram (Meta) bilan aloqa vaqtincha uzildi. Bir daqiqadan keyin “Yangilash” ni bosing.');
        err.status = 502;
        throw err;
      }
      await new Promise(r => setTimeout(r, 800));
    }
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = body?.error?.message || `Meta API ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  return body;
}

// Qo'shimcha ko'rsatkichlar yetmasa ham sahifa ochilsin
const safe = async (fn) => { try { return await fn(); } catch (e) { return null; } };

const sumValues = (values = []) => values.reduce((s, v) => s + (Number(v.value) || 0), 0);
const toSeries = (values = []) => values.map(v => ({ date: String(v.end_time).slice(0, 10), value: Number(v.value) || 0 }));

async function fetchInsights(days) {
  const until = Math.floor(Date.now() / 1000);
  const since = until - days * 86400;
  const [reach, followers, totals] = await Promise.all([
    safe(() => graphGet(`${igId()}/insights`, { metric: 'reach', period: 'day', since, until })),
    safe(() => graphGet(`${igId()}/insights`, { metric: 'follower_count', period: 'day', since, until })),
    safe(() => graphGet(`${igId()}/insights`, { metric: 'profile_views,accounts_engaged', period: 'day', metric_type: 'total_value', since, until })),
  ]);
  const reachValues = reach?.data?.[0]?.values || [];
  const followerValues = followers?.data?.[0]?.values || [];
  const totalOf = (name) => totals?.data?.find(m => m.name === name)?.total_value?.value ?? null;
  return {
    reach: reach ? { total: sumValues(reachValues), series: toSeries(reachValues) } : null,
    followerChange: followers ? { total: sumValues(followerValues), series: toSeries(followerValues) } : null,
    profileViews: totalOf('profile_views'),
    accountsEngaged: totalOf('accounts_engaged'),
  };
}

function normalizePost(m) {
  const likes = Number(m.like_count) || 0;
  const comments = Number(m.comments_count) || 0;
  return {
    id: m.id,
    caption: (m.caption || '').slice(0, 280),
    type: m.media_type,
    permalink: m.permalink,
    image: m.thumbnail_url || m.media_url || null,
    timestamp: m.timestamp,
    likes,
    comments,
    engagement: likes + comments,
  };
}

function summarize(posts) {
  const avg = (arr) => (arr.length ? Math.round(arr.reduce((s, p) => s + p.engagement, 0) / arr.length) : 0);
  const byType = {};
  const byWeekday = {};
  for (const p of posts) {
    (byType[p.type] ||= []).push(p);
    const day = new Date(new Date(p.timestamp).getTime() + TASHKENT_OFFSET_MS).getUTCDay();
    (byWeekday[WEEKDAYS[day]] ||= []).push(p);
  }
  const stat = (groups) => Object.fromEntries(Object.entries(groups).map(([k, arr]) => [k, { posts: arr.length, avgEngagement: avg(arr) }]));
  const sorted = [...posts].sort((a, b) => b.engagement - a.engagement);
  return {
    postsAnalyzed: posts.length,
    avgEngagement: avg(posts),
    byType: stat(byType),
    byWeekday: stat(byWeekday),
    topPostIds: sorted.slice(0, 3).map(p => p.id),
    weakPostIds: sorted.slice(-3).map(p => p.id),
  };
}

let overviewCache = null;

async function getOverview({ force = false, days = 28 } = {}) {
  if (!isConfigured()) {
    const err = new Error('Instagram ulanmagan: META_MARKETING_PAGE_TOKEN yoki META_IG_USER_ID yo‘q');
    err.status = 503;
    throw err;
  }
  if (!force && overviewCache && Date.now() - overviewCache.at < OVERVIEW_TTL_MS) return overviewCache.data;

  const [profile, media, insights] = await Promise.all([
    graphGet(igId(), { fields: 'username,name,followers_count,follows_count,media_count,profile_picture_url' }),
    graphGet(`${igId()}/media`, { fields: 'id,caption,media_type,permalink,thumbnail_url,media_url,timestamp,like_count,comments_count', limit: 30 }),
    fetchInsights(days),
  ]);
  const posts = (media.data || []).map(normalizePost);
  const data = { profile, days, insights, posts, summary: summarize(posts), fetchedAt: new Date().toISOString() };
  overviewCache = { at: Date.now(), data };
  return data;
}

// ---------------------------------------------------------------- AI
// Model almashtirish: MARKETING_AI_MODELS (vergul bilan) — bitta joy. Hozir Google Gemini (bepul tarif, sinov uchun).
// Keyinroq Claude'ga o'tkazish kerak bo'lsa, faqat askAI() ichi almashtiriladi.
const AI_MODELS = () => (process.env.MARKETING_AI_MODELS || 'gemini-flash-lite-latest,gemini-3.1-flash-lite').split(',').map(s => s.trim()).filter(Boolean);
const DAILY_LIMIT = () => parseInt(process.env.MARKETING_AI_DAILY_LIMIT || '20', 10);

const usage = { day: '', count: 0 };
function takeAiQuota() {
  const today = new Date(Date.now() + TASHKENT_OFFSET_MS).toISOString().slice(0, 10);
  if (usage.day !== today) { usage.day = today; usage.count = 0; }
  if (usage.count >= DAILY_LIMIT()) {
    const err = new Error(`Bugungi AI tahlil limiti tugadi (${DAILY_LIMIT()} ta). Ertaga qayta urinib ko‘ring.`);
    err.status = 429;
    throw err;
  }
  usage.count += 1;
  return { used: usage.count, limit: DAILY_LIMIT() };
}

async function askAI({ system, prompt, maxTokens = 4096 }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) {
    const err = new Error('GEMINI_API_KEY sozlanmagan');
    err.status = 503;
    throw err;
  }
  let lastError;
  for (const model of AI_MODELS()) {
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.6, maxOutputTokens: maxTokens, responseMimeType: 'application/json' },
        }),
        signal: AbortSignal.timeout(60000),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error?.message || `Gemini ${res.status}`);
      const text = body?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
      if (!text) throw new Error('AI bo‘sh javob qaytardi');
      return { text, model };
    } catch (e) {
      lastError = e;
    }
  }
  const err = new Error(`AI javob bermadi: ${lastError?.message || 'noma‘lum xato'}`);
  err.status = 502;
  throw err;
}

const SYSTEM_PROMPT = `Sen "Family Hotel" mehmonxonalar tarmog'ining (Toshkent, Samarqand, Buxoro, 10 ta filial, byudjetli va o'rta sinf, kunlik va oylik turar joy) tajribali SMM mutaxassisisan.
Instagram @family_hotels_uz hisobining statistikasini tahlil qilib, marketologga aniq, amaliy tavsiyalar berasan.
Qoidalar:
- Faqat o'zbek tilida (lotin yozuvida), sodda va qisqa yoz.
- Faqat berilgan raqamlarga tayan. Ma'lumot kam bo'lsa, buni ochiq ayt va o'ylab topma.
- Narx, chegirma yoki va'da (aksiya) o'ylab topma, ularni marketolog qo'shadi.
Javobni FAQAT shu JSON ko'rinishida ber:
{"summary":"2-3 gap umumiy xulosa","whatWorks":["..."],"whatDoesnt":["..."],"bestTimes":"qaysi kun/vaqtda joylash kerak va nega","ideas":[{"title":"g'oya nomi","format":"Reels|Karusel|Rasm|Stories","captionDraft":"tayyor matn qoralamasi","why":"nega ishlaydi"}],"warnings":["ma'lumot yetishmasligi kabi ogohlantirishlar"]}
"ideas" da aynan 5 ta g'oya bo'lsin.`;

function buildPrompt(o) {
  const posts = o.posts.slice(0, 20).map((p, i) => `${i + 1}. [${p.type}] ${p.timestamp.slice(0, 10)} | like ${p.likes}, komment ${p.comments} | "${p.caption.replace(/\s+/g, ' ').slice(0, 160)}"`).join('\n');
  return `Hisob: @${o.profile.username}, obunachilar ${o.profile.followers_count}, jami postlar ${o.profile.media_count}.
Oxirgi ${o.days} kun: qamrov ${o.insights.reach?.total ?? 'noma\'lum'}, yangi obunachilar (sof) ${o.insights.followerChange?.total ?? 'noma\'lum'}, profilga kirishlar ${o.insights.profileViews ?? 'noma\'lum'}, faol hisoblar ${o.insights.accountsEngaged ?? 'noma\'lum'}.
Postlar tahlil qilingan: ${o.summary.postsAnalyzed}, o'rtacha faollik (like+komment) ${o.summary.avgEngagement}.
Turlar bo'yicha: ${JSON.stringify(o.summary.byType)}
Hafta kunlari bo'yicha: ${JSON.stringify(o.summary.byWeekday)}
Oxirgi postlar:
${posts}`;
}

function parseJson(text) {
  const cleaned = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  return JSON.parse(cleaned);
}

let analysisCache = null;
const getCachedAnalysis = () => analysisCache;

async function generateAnalysis() {
  const overview = await getOverview();
  const quota = takeAiQuota();
  const { text, model } = await askAI({ system: SYSTEM_PROMPT, prompt: buildPrompt(overview) });
  let analysis;
  try {
    analysis = parseJson(text);
  } catch (e) {
    const err = new Error('AI javobini o‘qib bo‘lmadi, qayta urinib ko‘ring');
    err.status = 502;
    throw err;
  }
  analysisCache = { analysis, model, generatedAt: new Date().toISOString(), quota };
  console.log(`[MARKETING] AI tahlil yaratildi (${model}), bugun ${quota.used}/${quota.limit}`);
  return analysisCache;
}

const getQuota = () => ({ used: usage.count, limit: DAILY_LIMIT() });

// ---------------------------------------------------------------- Post matni (AI)
const CAPTION_SYSTEM_PROMPT = `Sen "Family Hotel" mehmonxonalar tarmog'ining (Toshkent, Samarqand, Buxoro) Instagram uchun matn yozuvchisisan.
Qoidalar:
- Faqat o'zbek tilida (lotin yozuvida), sodda, iliq va tushunarli yoz. Ko'pi bilan 600 belgi, 1-3 ta emoji.
- Faqat topshiriqda berilgan ma'lumotga tayan. Telefon raqam, narx, chegirma, manzil va va'dalarni O'YLAB TOPMA: ular topshiriqda bo'lmasa, yozma.
- Oxirida mehmonni harakatga chorla (masalan, "Bron qilish uchun Directga yozing").
Javobni FAQAT shu JSON ko'rinishida ber: {"caption":"post matni","hashtags":["#...", "..."]}
Hashtaglar 5-8 ta, o'zbek va ingliz aralash, mehmonxona va shahar mavzusida.`;

async function generateCaption({ brief, format }) {
  const quota = takeAiQuota();
  const { text, model } = await askAI({
    system: CAPTION_SYSTEM_PROMPT,
    prompt: `Format: ${format === 'REELS' ? 'Reels (video)' : 'Rasm'}\nTopshiriq: ${brief}`,
  });
  let parsed;
  try {
    parsed = parseJson(text);
  } catch (e) {
    const err = new Error('AI javobini o‘qib bo‘lmadi, qayta urinib ko‘ring');
    err.status = 502;
    throw err;
  }
  const tags = (parsed.hashtags || []).map(t => String(t).trim()).filter(Boolean).map(t => (t.startsWith('#') ? t : `#${t.replace(/\s+/g, '')}`)).slice(0, 10);
  const caption = [String(parsed.caption || '').trim(), tags.join(' ')].filter(Boolean).join('\n\n');
  console.log(`[MARKETING] AI matn yaratildi (${model}), bugun ${quota.used}/${quota.limit}`);
  return { caption, model, quota };
}

// ---------------------------------------------------------------- Instagramga joylash
// Diqqat: API orqali joylangan postni API orqali o'chirib bo'lmaydi. Bu funksiyani faqat tasdiqlangan post uchun chaqiring.
const PUBLIC_BASE = () => (process.env.PUBLIC_BASE_URL || 'https://hotelbase.uz').replace(/\/$/, '');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function graphPost(path, params) {
  const body = new URLSearchParams({ ...params, access_token: token() });
  let res;
  try {
    res = await fetch(`${GRAPH}/${path}`, { method: 'POST', body, signal: AbortSignal.timeout(60000) });
  } catch (e) {
    const err = new Error(`Instagram bilan aloqa uzildi: ${e.message}`);
    err.uncertain = true; // so'rov yetib borgan-bormaganini bilmaymiz
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.error?.error_user_msg || data?.error?.message || `Meta API ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function waitForContainer(id, timeoutMs) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const st = await graphGet(id, { fields: 'status_code,status' });
    if (st.status_code === 'FINISHED') return;
    if (st.status_code === 'ERROR' || st.status_code === 'EXPIRED') {
      throw new Error(`Instagram faylni qabul qilmadi: ${st.status || st.status_code}`);
    }
    await sleep(4000);
  }
  throw new Error('Instagram faylni vaqtida qayta ishlab bo‘lmadi');
}

const abs = (u) => (/^https?:/.test(u) ? u : PUBLIC_BASE() + u);
const isVideoUrl = (u) => /\.(mp4|mov)$/i.test(u || '');

async function publishToInstagram(post) {
  if (!isConfigured()) throw new Error('Instagram ulanmagan');
  if (!post.mediaUrl) throw new Error('Post uchun fayl biriktirilmagan');
  const mediaUrl = abs(post.mediaUrl);
  const params = {};
  let waitMs = 60 * 1000;
  if (post.format === 'CAROUSEL') {
    let items = [];
    try { items = JSON.parse(post.mediaUrls || '[]'); } catch (e) { /* bo'sh */ }
    if (items.length < 2 || items.length > 10) throw new Error('Karusel uchun 2–10 ta fayl kerak');
    // Har bir element alohida konteyner; xato bo'lsa hali hech narsa joylanmagan bo'ladi
    const ids = [];
    for (const u of items) {
      const child = await graphPost(`${igId()}/media`, isVideoUrl(u)
        ? { media_type: 'VIDEO', video_url: abs(u), is_carousel_item: 'true' }
        : { image_url: abs(u), is_carousel_item: 'true' });
      await waitForContainer(child.id, isVideoUrl(u) ? 6 * 60 * 1000 : 60 * 1000);
      ids.push(child.id);
    }
    params.media_type = 'CAROUSEL';
    params.children = ids.join(',');
    params.caption = post.caption;
  } else if (post.format === 'STORIES') {
    params.media_type = 'STORIES';
    if (isVideoUrl(post.mediaUrl)) { params.video_url = mediaUrl; waitMs = 6 * 60 * 1000; } else params.image_url = mediaUrl;
  } else if (post.format === 'REELS') {
    params.caption = post.caption;
    params.media_type = 'REELS';
    params.video_url = mediaUrl;
    params.share_to_feed = 'true';
    waitMs = 6 * 60 * 1000;
  } else {
    params.caption = post.caption;
    params.image_url = mediaUrl;
  }
  const container = await graphPost(`${igId()}/media`, params);
  await waitForContainer(container.id, waitMs);
  const published = await graphPost(`${igId()}/media_publish`, { creation_id: container.id });
  const info = await safe(() => graphGet(published.id, { fields: 'permalink' }));
  overviewCache = null; // statistikada yangi post ko'rinsin
  return { igMediaId: published.id, permalink: info?.permalink || null };
}

const POST_DAILY_LIMIT = () => parseInt(process.env.MARKETING_POST_DAILY_LIMIT || '3', 10);

module.exports = {
  isConfigured, getOverview, generateAnalysis, getCachedAnalysis, getQuota, generateCaption, publishToInstagram, POST_DAILY_LIMIT, askAI, takeAiQuota,
  _internal: { summarize, normalizePost, parseJson },
};
