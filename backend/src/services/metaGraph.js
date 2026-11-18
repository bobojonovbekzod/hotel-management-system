// Meta Graph API uchun umumiy yordamchi (reklama xizmati shuni ishlatadi).
const GRAPH = 'https://graph.facebook.com/v26.0';
const token = () => process.env.META_MARKETING_PAGE_TOKEN;

const encode = (params = {}) => {
  const out = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  return out;
};

async function request(method, path, params, { timeoutMs = 30000 } = {}) {
  const body = new URLSearchParams({ ...encode(params), access_token: token() });
  const inUrl = method === 'GET' || method === 'DELETE';
  const url = inUrl ? `${GRAPH}/${path}?${body}` : `${GRAPH}/${path}`;
  let res;
  try {
    res = await fetch(url, { method, body: inUrl ? undefined : body, signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    const err = new Error(`Meta bilan aloqa uzildi: ${e.message}`);
    err.status = 502;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error || {};
    const err = new Error(e.error_user_msg || e.message || `Meta API ${res.status}`);
    err.status = res.status === 401 || res.status === 403 ? 502 : res.status >= 500 ? 502 : 400;
    err.metaCode = e.code;
    throw err;
  }
  return data;
}

const get = (path, params) => request('GET', path, params);
const post = (path, params) => request('POST', path, params, { timeoutMs: 60000 });
const del = (path) => request('DELETE', path, {});

// Videoni sahifaga E'LON QILINMAGAN holatda yuklaydi (multipart). Oddiy so'rovlardan farqli domen, token va uzunroq kutish vaqti.
// Reklama hisobining advideos yo'li sahifa tokeni bilan ishlamaydi, sahifaga yuklash uchun pages_manage_posts ruxsati kerak.
async function uploadVideo(path, { buffer, filename, mimetype, title }) {
  const form = new FormData();
  form.append('access_token', process.env.META_ADS_VIDEO_TOKEN);
  form.append('published', 'false');
  form.append('no_story', 'true');
  if (title) form.append('title', title);
  form.append('source', new Blob([buffer], { type: mimetype }), filename);
  let res;
  try {
    res = await fetch(`${GRAPH.replace('graph.facebook.com', 'graph-video.facebook.com')}/${path}`, { method: 'POST', body: form, signal: AbortSignal.timeout(5 * 60 * 1000) });
  } catch (e) {
    throw Object.assign(new Error(`Meta bilan aloqa uzildi: ${e.message}`), { status: 502 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error || {};
    throw Object.assign(new Error(e.error_user_msg || e.message || `Meta API ${res.status}`), { status: res.status >= 500 || res.status === 401 || res.status === 403 ? 502 : 400, metaCode: e.code });
  }
  return data;
}

// Sahifalangan ro'yxat (paging.next bo'yicha), ko'pi bilan maxPages sahifa
async function getAll(path, params, maxPages = 6) {
  let page = await get(path, { limit: 200, ...params });
  const rows = [...(page.data || [])];
  for (let i = 1; i < maxPages && page.paging?.next; i += 1) {
    const res = await fetch(page.paging.next, { signal: AbortSignal.timeout(30000) });
    page = await res.json();
    if (!res.ok) break;
    rows.push(...(page.data || []));
  }
  return rows;
}

module.exports = { get, post, del, getAll, uploadVideo, isConfigured: () => !!(token() && process.env.META_AD_ACCOUNT_ID) };
