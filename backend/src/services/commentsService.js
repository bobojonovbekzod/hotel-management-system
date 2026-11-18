// Instagram kommentlari: ro'yxat, javob yozish, yashirish, o'chirish. AI ishtirok etmaydi: javobni marketolog yozadi.
const graph = require('./metaGraph');
const marketing = require('./marketingService');

const CACHE_TTL_MS = 2 * 60 * 1000;
const FORCE_MIN_MS = 20 * 1000;
const MAX_REPLY = 2200;
const COMMENT_FIELDS = 'id,text,username,timestamp,like_count,hidden,replies.limit(25){id,text,username,timestamp,hidden}';
let cache = null;

const userError = (message, status = 400) => Object.assign(new Error(message), { status });

function assertConfigured() {
  if (!marketing.isConfigured()) throw userError('Instagram ulanmagan', 503);
}

// Bir vaqtda ko'pi bilan 5 ta so'rov: Meta chegarasidan oshmaslik uchun
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]).catch(() => null);
    }
  }));
  return out;
}

async function getComments({ force = false } = {}) {
  assertConfigured();
  // "Yangilash"ni tez-tez bosish Meta'ga ortiqcha so'rov yubormasligi uchun: 20 soniya ichida keshdan beriladi
  if (cache && (Date.now() - cache.at < (force ? FORCE_MIN_MS : CACHE_TTL_MS))) return cache.data;
  const overview = await marketing.getOverview();
  const own = String(overview.profile?.username || '').toLowerCase();
  const posts = overview.posts.slice(0, 30);
  const perPost = await mapLimit(posts, 5, async (post) => {
    const res = await graph.get(`${post.id}/comments`, { fields: COMMENT_FIELDS, limit: 50 });
    return { post, rows: res.data || [] };
  });

  const items = [];
  for (const entry of perPost) {
    if (!entry) continue;
    for (const c of entry.rows) {
      const replies = (c.replies?.data || []).map(r => ({ id: r.id, text: r.text, username: r.username, timestamp: r.timestamp, mine: String(r.username || '').toLowerCase() === own }));
      items.push({
        id: c.id,
        text: c.text || '',
        username: c.username || '',
        timestamp: c.timestamp,
        likeCount: c.like_count || 0,
        hidden: !!c.hidden,
        mine: String(c.username || '').toLowerCase() === own,
        replies,
        answered: replies.some(r => r.mine),
        post: { id: entry.post.id, caption: entry.post.caption, permalink: entry.post.permalink, image: entry.post.image },
      });
    }
  }
  // O'zimizning izohlarimiz ro'yxatga kirmaydi; eng yangisi birinchi
  const list = items.filter(i => !i.mine).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  const data = {
    items: list,
    counts: { total: list.length, unanswered: list.filter(i => !i.answered && !i.hidden).length, hidden: list.filter(i => i.hidden).length },
    postsChecked: posts.length,
    fetchedAt: new Date().toISOString(),
  };
  cache = { at: Date.now(), data };
  return data;
}

// Amaldan keyin Meta'dan 30 ta post kommentlarini qayta tortmaymiz: keshdagi yozuvni o'zimiz yangilaymiz
function patchCache(id, fn) {
  if (!cache) return;
  const items = cache.data.items;
  const idx = items.findIndex(i => i.id === id);
  if (idx === -1) { cache = null; return; }
  if (fn(items[idx]) === 'remove') items.splice(idx, 1);
  cache.data.counts = { total: items.length, unanswered: items.filter(i => !i.answered && !i.hidden).length, hidden: items.filter(i => i.hidden).length };
}

const checkId = (id) => {
  if (!/^\d{5,25}$/.test(String(id))) throw userError('Noto‘g‘ri komment ID');
  return String(id);
};

async function reply(commentId, message) {
  assertConfigured();
  const id = checkId(commentId);
  const text = String(message || '').trim();
  if (!text) throw userError('Javob matni bo‘sh');
  if (text.length > MAX_REPLY) throw userError(`Javob ${MAX_REPLY} belgidan oshmasligi kerak`);
  const res = await graph.post(`${id}/replies`, { message: text });
  patchCache(id, (item) => {
    item.replies.push({ id: res.id, text, username: 'siz', timestamp: new Date().toISOString(), mine: true });
    item.answered = true;
  });
  return { target: { id, name: text.slice(0, 80) }, before: null, after: { replyId: res.id } };
}

async function setHidden(commentId, hidden) {
  assertConfigured();
  const id = checkId(commentId);
  await graph.post(id, { hide: hidden ? 'true' : 'false' });
  patchCache(id, (item) => { item.hidden = !!hidden; });
  return { target: { id, name: null }, before: { hidden: !hidden }, after: { hidden: !!hidden } };
}

async function remove(commentId) {
  assertConfigured();
  const id = checkId(commentId);
  await graph.del(id);
  patchCache(id, () => 'remove');
  return { target: { id, name: null }, before: null, after: { deleted: true } };
}

module.exports = { getComments, reply, setHidden, remove, MAX_REPLY };
