const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.join(__dirname, '../../uploads/eskiz_config.json');
const HISTORY_PATH = path.join(__dirname, '../../uploads/eskiz_sms_history.json');

const VALID_UZ_PREFIXES = new Set(['90','91','93','94','50','95','99','77','97','88','98','33','20']);

function normalizeUzPhone(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (!digits) return null;

  let nine = null;
  if (digits.length === 12 && digits.startsWith('998')) {
    nine = digits.slice(3);
  } else if (digits.length === 9) {
    nine = digits;
  } else {
    return null;
  }

  const prefix = nine.slice(0, 2);
  if (!VALID_UZ_PREFIXES.has(prefix)) return null;
  const rest = nine.slice(2);
  if (/^(\d)\1{6}$/.test(rest)) return null;

  return '998' + nine;
}

const DEFAULT_BIRTHDAY_TEMPLATE = "Hurmatli {name}! Family Hotel jamoasi sizni tug'ilgan kuningiz bilan samimiy tabriklaydi! Sizga mustahkam sog'lik, oilaviy baxt va ishlaringizda ulkan zafarlar tilaymiz!";

function readConfig() {
  let fileCfg = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      fileCfg = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
    }
  } catch (e) {
    console.error('[ESKIZ] readConfig error:', e.message);
  }
  return {
    email: fileCfg.email || process.env.ESKIZ_EMAIL || '',
    secretKey: fileCfg.secretKey || process.env.ESKIZ_SECRET_KEY || process.env.ESKIZ_PASSWORD || '',
    from: fileCfg.from || process.env.ESKIZ_FROM || '4546',
    token: fileCfg.token || '',
    tokenSavedAt: fileCfg.tokenSavedAt || 0,
    autoBirthdayEnabled: fileCfg.autoBirthdayEnabled !== undefined ? Boolean(fileCfg.autoBirthdayEnabled) : true,
    birthdayTemplate: fileCfg.birthdayTemplate || DEFAULT_BIRTHDAY_TEMPLATE,
    birthdaySentLog: fileCfg.birthdaySentLog || {},
  };
}

function writeConfig(patch) {
  const cur = readConfig();
  const next = { ...cur, ...patch };
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

function readHistory() {
  try {
    if (fs.existsSync(HISTORY_PATH)) {
      return JSON.parse(fs.readFileSync(HISTORY_PATH, 'utf8'));
    }
  } catch (e) {}
  return [];
}

function appendHistory(entry) {
  const list = readHistory();
  list.unshift({ id: Date.now(), createdAt: new Date().toISOString(), ...entry });
  const trimmed = list.slice(0, 100);
  fs.mkdirSync(path.dirname(HISTORY_PATH), { recursive: true });
  fs.writeFileSync(HISTORY_PATH, JSON.stringify(trimmed, null, 2), 'utf8');
  return trimmed[0];
}

async function getValidToken(forceRefresh = false) {
  const cfg = readConfig();
  if (!cfg.email || !cfg.secretKey) {
    const err = new Error('Eskiz API email yoki Secret Key kiritilmagan');
    err.status = 400;
    throw err;
  }

  // Token valid for 29 days
  const ageMs = Date.now() - (cfg.tokenSavedAt || 0);
  if (!forceRefresh && cfg.token && ageMs < 28 * 24 * 60 * 60 * 1000) {
    return cfg.token;
  }

  const form = new FormData();
  form.append('email', cfg.email);
  form.append('password', cfg.secretKey);

  const res = await fetch('https://notify.eskiz.uz/api/auth/login', {
    method: 'POST',
    body: form,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.data?.token) {
    const err = new Error(data?.message || `Eskiz avtorizatsiya xatosi (HTTP ${res.status})`);
    err.status = 400;
    throw err;
  }

  writeConfig({ token: data.data.token, tokenSavedAt: Date.now() });
  return data.data.token;
}

async function eskizFetch(endpoint, options = {}, retry = true) {
  const token = await getValidToken(false);
  const res = await fetch(`https://notify.eskiz.uz/api${endpoint}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.headers || {}),
    },
  });

  if (res.status === 401 && retry) {
    const newToken = await getValidToken(true);
    return fetch(`https://notify.eskiz.uz/api${endpoint}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${newToken}`,
        ...(options.headers || {}),
      },
    });
  }
  return res;
}

async function getAccountStatus() {
  const cfg = readConfig();
  const configured = Boolean(cfg.email && cfg.secretKey);
  if (!configured) {
    return {
      configured: false,
      connected: false,
      email: cfg.email || '',
      from: cfg.from || '4546',
      hasSecretKey: Boolean(cfg.secretKey),
      balance: null,
      user: null,
    };
  }

  try {
    const res = await eskizFetch('/auth/user');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        configured: true,
        connected: false,
        email: cfg.email,
        from: cfg.from || '4546',
        hasSecretKey: true,
        error: data?.message || `HTTP ${res.status}`,
      };
    }
    const u = data?.data || data;
    return {
      configured: true,
      connected: true,
      email: cfg.email,
      from: cfg.from || '4546',
      hasSecretKey: true,
      balance: u?.balance ?? null,
      role: u?.role ?? null,
      status: u?.status ?? null,
      name: u?.name ?? null,
    };
  } catch (e) {
    return {
      configured: true,
      connected: false,
      email: cfg.email,
      from: cfg.from || '4546',
      hasSecretKey: true,
      error: e.message,
    };
  }
}

async function getTemplates() {
  const res = await eskizFetch('/user/templates');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || 'Shablonlarni olib bo‘lmadi');
    err.status = 400;
    throw err;
  }
  return data?.result || data?.data || [];
}

async function submitTemplate(text) {
  const form = new FormData();
  form.append('template', text);
  const res = await eskizFetch('/user/template', {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || 'Shablonni moderatsiyaga yuborishda xatolik');
    err.status = 400;
    throw err;
  }
  return data;
}

async function sendSingleSms(phone, message) {
  const cfg = readConfig();
  const cleanPhone = normalizeUzPhone(phone);
  if (!cleanPhone) {
    const err = new Error(`Yaroqsiz telefon raqam: ${phone}`);
    err.status = 400;
    throw err;
  }

  const form = new FormData();
  form.append('mobile_phone', cleanPhone);
  form.append('message', message);
  form.append('from', cfg.from || '4546');

  const res = await eskizFetch('/message/sms/send', {
    method: 'POST',
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `SMS yuborishda xatolik (HTTP ${res.status})`);
    err.status = 400;
    throw err;
  }
  return data;
}

async function sendBatchSms(phones, message, meta = {}) {
  const cfg = readConfig();
  const cleanPhones = Array.from(new Set(phones.map(normalizeUzPhone).filter(Boolean)));
  if (cleanPhones.length === 0) {
    const err = new Error('Yuborish uchun yaroqli telefon raqam topilmadi');
    err.status = 400;
    throw err;
  }

  const dispatchId = `hb_${Date.now()}`;

  // If 1 phone, send single
  if (cleanPhones.length === 1) {
    const res = await sendSingleSms(cleanPhones[0], message);
    const log = appendHistory({
      dispatchId,
      type: 'single',
      branchLabel: meta.branchLabel || 'Test SMS',
      message,
      totalRecipients: 1,
      sentCount: 1,
      failedCount: 0,
      userName: meta.userName || 'Owner',
    });
    return { result: res, log };
  }

  // Eskiz send-batch supports JSON body
  const payload = {
    messages: cleanPhones.map((p, idx) => ({
      user_sms_id: `${dispatchId}_${idx + 1}`,
      to: Number(p),
      text: message,
    })),
    from: cfg.from || '4546',
    dispatch_id: dispatchId,
  };

  const res = await eskizFetch('/message/sms/send-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `Ommaviy SMS yuborishda xatolik (HTTP ${res.status})`);
    err.status = 400;
    throw err;
  }

  const log = appendHistory({
    dispatchId,
    type: 'batch',
    branchLabel: meta.branchLabel || 'Barcha filiallar',
    message,
    totalRecipients: cleanPhones.length,
    sentCount: cleanPhones.length,
    failedCount: 0,
    userName: meta.userName || 'Owner',
  });

  return { result: data, log };
}

async function sendPersonalizedSmsList(items, meta = {}) {
  // items: [{ phone, text, name }]
  const cfg = readConfig();
  const validItems = items
    .map((it) => ({
      phone: normalizeUzPhone(it.phone),
      text: (it.text || '').trim(),
      name: it.name || '',
    }))
    .filter((it) => it.phone && it.text);

  if (validItems.length === 0) {
    const err = new Error('Yuborish uchun yaroqli telefon raqam topilmadi');
    err.status = 400;
    throw err;
  }

  const dispatchId = `hb_staff_${Date.now()}`;

  if (validItems.length === 1) {
    const res = await sendSingleSms(validItems[0].phone, validItems[0].text);
    const log = appendHistory({
      dispatchId,
      type: meta.type || 'staff_single',
      branchLabel: meta.branchLabel || `Xodim: ${validItems[0].name || validItems[0].phone}`,
      message: validItems[0].text,
      totalRecipients: 1,
      sentCount: 1,
      failedCount: 0,
      userName: meta.userName || 'Avtomatik (Tizim)',
    });
    return { result: res, log };
  }

  const payload = {
    messages: validItems.map((it, idx) => ({
      user_sms_id: `${dispatchId}_${idx + 1}`,
      to: Number(it.phone),
      text: it.text,
    })),
    from: cfg.from || '4546',
    dispatch_id: dispatchId,
  };

  const res = await eskizFetch('/message/sms/send-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data?.message || `Xodimlarga SMS yuborishda xatolik (HTTP ${res.status})`);
    err.status = 400;
    throw err;
  }

  const log = appendHistory({
    dispatchId,
    type: meta.type || 'staff_batch',
    branchLabel: meta.branchLabel || 'Faol xodimlar',
    message: meta.sampleMessage || validItems[0].text,
    totalRecipients: validItems.length,
    sentCount: validItems.length,
    failedCount: 0,
    userName: meta.userName || 'Owner',
  });

  return { result: data, log };
}

module.exports = {
  DEFAULT_BIRTHDAY_TEMPLATE,
  normalizeUzPhone,
  readConfig,
  writeConfig,
  readHistory,
  appendHistory,
  getAccountStatus,
  getTemplates,
  submitTemplate,
  sendSingleSms,
  sendBatchSms,
  sendPersonalizedSmsList,
};
