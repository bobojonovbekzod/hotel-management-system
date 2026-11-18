import axios from 'axios';

// Vite (dev) va Nginx (prod) orqali proxy qilinadi, shuning uchun doim '/api' ishlatiladi
const API_URL = '/api';

const api = axios.create({
  baseURL: API_URL,
  headers: { 'Content-Type': 'application/json' },
});

// Token qo'shish
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('hotel_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Foydalanuvchiga dasturchi tilidagi xato ko'rinmasligi uchun: texnik matnlar oddiy o'zbekcha bilan almashtiriladi
const FRIENDLY = {
  400: "Kiritilgan ma'lumotlarni tekshirib, qayta urinib ko'ring.",
  403: "Bu amalga ruxsatingiz yo'q.",
  404: "Kerakli ma'lumot topilmadi.",
  413: 'Fayl juda katta.',
  429: "Juda ko'p urinish bo'ldi. Biroz kutib, qayta urinib ko'ring.",
  server: "Tizimda kutilmagan nosozlik yuz berdi. Birozdan keyin qayta urinib ko'ring. Muammo takrorlansa, rahbarga xabar bering.",
  network: "Internet bilan aloqa yo'q yoki server javob bermayapti. Aloqani tekshirib, qayta urinib ko'ring.",
};
const TECHNICAL = /prisma|invocation|constraint|violat|undefined|not defined|cannot |typeerror|referenceerror|syntaxerror|econn|enoent|etimedout|\bsql\b|\.js:\d+|unexpected token|request failed|status code|network error|server error|internal|failed to|fetch failed|<html|<!doctype/i;
const looksTechnical = (s) => typeof s !== 'string' || s.length > 300 || /\n/.test(s) || TECHNICAL.test(s);

// Xato boshqarish
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('hotel_token');
      localStorage.removeItem('hotel_user');
      window.location.href = '/login';
    }
    const res = error.response;
    const status = res?.status;
    const friendly = !res ? FRIENDLY.network : FRIENDLY[status] || (status >= 500 ? FRIENDLY.server : FRIENDLY[400]);
    if (!res) {
      error.response = { status: 0, data: { success: false, message: friendly } };
      error.message = friendly;
    } else {
      const data = res.data && typeof res.data === 'object' ? res.data : {};
      if (looksTechnical(data.message) && !(data.message === undefined && typeof data.error === 'string' && !looksTechnical(data.error))) {
        res.data = { ...data, success: false, message: friendly, ...(typeof data.error === 'string' ? { error: friendly } : {}) };
      }
      // Axios'ning o'z xabari ("Request failed with status code 500") ham foydalanuvchiga chiqmasin
      error.message = res.data.message || friendly;
    }
    return Promise.reject(error);
  }
);

export default api;
