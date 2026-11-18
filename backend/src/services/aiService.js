const { OpenAI } = require('openai');
const { PrismaClient } = require('@prisma/client');
const axios = require('axios');
const { createLeadFromCandidate } = require('./metaLeadsService');
const prisma = new PrismaClient();

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY || 'dummy_key',
});

// Cache chat history in memory (in production, use Redis)
const chatSessions = new Map();

const BRANCH_LOCATIONS = {
  samarqand_1: {
    name: 'Samarqand 1 (Registon)',
    title: '🏨 Family Hotel - Samarqand 1',
    subtitle: '📍 Registon maydoni yaqinida',
    city: 'Samarqand',
    lat: 39.652934,
    lng: 66.977715
  },
  samarqand_2: {
    name: 'Samarqand 2 (Atoy)',
    title: '🏨 Family Hotel - Samarqand 2',
    subtitle: '📍 O‘zbekistanskiy, Atoy ko‘chasi 14-uy',
    city: 'Samarqand',
    lat: 39.638247,
    lng: 66.943038
  },
  yunusobod: {
    name: 'Yunusobod',
    title: '🏨 Family Hotel - Yunusobod',
    subtitle: '📍 Toshkent, Yunusobod tumani',
    city: 'Toshkent',
    lat: 41.366643,
    lng: 69.327931
  },
  parkentskiy: {
    name: 'Parkentskiy',
    title: '🏨 Family Hotel - Parkentskiy',
    subtitle: '📍 Toshkent, Parkentskiy bozori yaqinida',
    city: 'Toshkent',
    lat: 41.314917,
    lng: 69.335159
  },
  chorsu: {
    name: 'Chorsu',
    title: '🏨 Family Hotel - Chorsu',
    subtitle: '📍 Toshkent, Chorsu bozori yaqinida',
    city: 'Toshkent',
    lat: 41.328325,
    lng: 69.232709
  },
  mirobod: {
    name: 'Mirobod',
    title: '🏨 Family Hotel - Mirobod',
    subtitle: '📍 Toshkent, Mirobod tumani',
    city: 'Toshkent',
    lat: 41.293004,
    lng: 69.266926
  },
  ttz: {
    name: 'TTZ',
    title: '🏨 Family Hotel - TTZ',
    subtitle: '📍 Toshkent, TTZ dahasi',
    city: 'Toshkent',
    lat: 41.349837,
    lng: 69.385783
  },
  selxoz: {
    name: 'Selxoz',
    title: '🏨 Family Hotel - Selxoz',
    subtitle: '📍 Toshkent, Qishloq xo\'jaligi instituti yaqinida',
    city: 'Toshkent',
    lat: 41.357566,
    lng: 69.340149
  },
  buxoro: {
    name: 'Buxoro',
    title: '🏨 Family Hotel - Buxoro',
    subtitle: '📍 Buxoro shahri, Ahmad Yassaviy ko‘chasi 2-uy',
    city: 'Buxoro',
    lat: 39.784309,
    lng: 64.415329
  }
};

const BRANCH_PHOTO_COUNTS = {
  samarqand_1: 27,
  samarqand_2: 14,
  samarqand: 27,
  all_samarqand: 27,
  yunusobod: 28,
  parkentskiy: 10,
  mirobod: 9,
  ttz: 7,
  selxoz: 8,
  buxoro: 17,
  chorsu: 4
};

function getBranchPhotoUrls(branchKey, max = 4) {
  const count = BRANCH_PHOTO_COUNTS[branchKey] || 0;
  if (count === 0) return [];
  const urls = [];
  const take = Math.min(count, max);
  for (let i = 1; i <= take; i++) {
    urls.push(`https://hotelbase.uz/api/uploads/branches/${branchKey}/${i}.jpg`);
  }
  return urls;
}

// Calculate distance between two GPS coordinates using Haversine formula
function getDistanceKm(lat1, lon1, lat2, lon2) {
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function findNearestBranches(userLat, userLng, limit = 3) {
  const list = Object.entries(BRANCH_LOCATIONS).map(([key, b]) => {
    return {
      key,
      name: b.name,
      title: b.title,
      subtitle: b.subtitle,
      city: b.city,
      distanceKm: getDistanceKm(userLat, userLng, b.lat, b.lng)
    };
  });
  list.sort((a, b) => a.distanceKm - b.distanceKm);
  return list.slice(0, limit);
}

// Extract GPS coordinates from Meta attachment or Graph API
async function extractLocationCoordinates(mid, attachments) {
  const PAGE_ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;

  // 1. Direct coordinates in webhook payload
  if (attachments && Array.isArray(attachments)) {
    for (const att of attachments) {
      if (att.payload?.coordinates) {
        const lat = parseFloat(att.payload.coordinates.lat);
        const lng = parseFloat(att.payload.coordinates.long);
        if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
      }
      if (att.payload?.url) {
        const match = att.payload.url.match(/markers=([0-9.-]+)(?:%2C|,)([0-9.-]+)/);
        if (match) {
          const lat = parseFloat(match[1]);
          const lng = parseFloat(match[2]);
          if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
        }
      }
    }
  }

  // 2. Query Meta Graph API using message ID (mid)
  if (mid && PAGE_ACCESS_TOKEN) {
    try {
      const url = `https://graph.facebook.com/v20.0/${mid}?fields=attachments&access_token=${PAGE_ACCESS_TOKEN}`;
      const res = await axios.get(url, { timeout: 8000 });
      const data = res.data?.attachments?.data;
      if (Array.isArray(data)) {
        for (const item of data) {
          const mediaUrl = item.generic_template?.media_url || item.image_data?.url || item.media_url || '';
          const match = mediaUrl.match(/markers=([0-9.-]+)(?:%2C|,)([0-9.-]+)/);
          if (match) {
            const lat = parseFloat(match[1]);
            const lng = parseFloat(match[2]);
            if (!isNaN(lat) && !isNaN(lng)) return { lat, lng };
          }
        }
      }
    } catch (err) {
      console.error('Error fetching location from Meta Graph API:', err.response?.data || err.message);
    }
  }

  return null;
}

// Track messages sent by bot to avoid treating our own echoes as human operator
const recentBotMessages = new Set();

function recordBotMessage(recipientId, text) {
  if (!text) return;
  const key = `${recipientId}:${text.trim().slice(0, 80)}`;
  recentBotMessages.add(key);
  setTimeout(() => recentBotMessages.delete(key), 60000);
}

function isSentByBot(recipientId, text) {
  if (!text) {
    // If text is empty (e.g. template echo), check if we recently sent a template
    const templateKey = `${recipientId}:TEMPLATE_LOCATION_CARD`;
    if (recentBotMessages.has(templateKey)) {
      recentBotMessages.delete(templateKey);
      return true;
    }
    return false;
  }
  const key = `${recipientId}:${text.trim().slice(0, 80)}`;
  if (recentBotMessages.has(key)) {
    recentBotMessages.delete(key);
    return true;
  }
  return false;
}

async function sendInstagramMessage(recipientId, text) {
  const PAGE_ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;
  if (!PAGE_ACCESS_TOKEN) {
    console.log('WARNING: META_PAGE_ACCESS_TOKEN not set. Message not sent:', text);
    return;
  }

  recordBotMessage(recipientId, text);

  try {
    const url = `https://graph.facebook.com/v20.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`;
    await axios.post(url, {
      recipient: { id: recipientId },
      message: { text: text }
    });
  } catch (error) {
    console.error('Error sending message to Instagram:', error.response?.data || error.message);
  }
}

async function sendInstagramImage(recipientId, imageUrl) {
  const PAGE_ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;
  if (!PAGE_ACCESS_TOKEN) return false;

  try {
    const url = `https://graph.facebook.com/v20.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`;
    const resp = await axios.post(url, {
      recipient: { id: recipientId },
      message: {
        attachment: {
          type: 'image',
          payload: {
            url: imageUrl,
            is_reusable: true
          }
        }
      }
    });
    return !!resp.data;
  } catch (error) {
    console.error('Error sending image to Instagram:', error.response?.data || error.message);
    return false;
  }
}

async function sendInstagramBranchPhotos(recipientId, branchKey) {
  let urls = [];
  const cleanKey = (branchKey || '').toLowerCase().trim();

  if (cleanKey === 'all_samarqand' || cleanKey === 'samarqand' || cleanKey === 'samarkand') {
    urls = [
      'https://hotelbase.uz/api/uploads/branches/samarqand_1/1.jpg',
      'https://hotelbase.uz/api/uploads/branches/samarqand_1/2.jpg',
      'https://hotelbase.uz/api/uploads/branches/samarqand_2/1.jpg',
      'https://hotelbase.uz/api/uploads/branches/samarqand_2/2.jpg'
    ];
  } else if (cleanKey === 'samarqand_1') {
    urls = getBranchPhotoUrls('samarqand_1', 4);
  } else if (cleanKey === 'samarqand_2') {
    urls = getBranchPhotoUrls('samarqand_2', 4);
  } else if (BRANCH_PHOTO_COUNTS[cleanKey]) {
    urls = getBranchPhotoUrls(cleanKey, 4);
  } else {
    console.warn(`[sendInstagramBranchPhotos] Unknown branchKey "${branchKey}". Skipping to avoid sending wrong branch photos.`);
    return false;
  }

  if (!urls || urls.length === 0) {
    return false;
  }

  console.log(`[sendInstagramBranchPhotos] Sending ${urls.length} photos for ${cleanKey} to ${recipientId}`);
  let sentCount = 0;
  for (const photoUrl of urls) {
    const ok = await sendInstagramImage(recipientId, photoUrl);
    if (ok) sentCount++;
    // Small delay between sending photos
    await new Promise(r => setTimeout(r, 400));
  }
  return sentCount > 0;
}

async function sendInstagramLocationCard(recipientId, branchKey) {
  const PAGE_ACCESS_TOKEN = process.env.META_PAGE_ACCESS_TOKEN;
  if (!PAGE_ACCESS_TOKEN) return;

  recordBotMessage(recipientId, 'TEMPLATE_LOCATION_CARD');

  let keys = [branchKey];
  if (branchKey === 'all_samarqand') {
    keys = ['samarqand_1', 'samarqand_2'];
  }

  const elements = [];
  for (const k of keys) {
    const branch = BRANCH_LOCATIONS[k];
    if (!branch) continue;
    elements.push({
      title: branch.title,
      subtitle: branch.subtitle,
      buttons: [
        {
          type: 'web_url',
          url: `https://yandex.uz/maps/?pt=${branch.lng},${branch.lat}&z=17&l=map`,
          title: '🚕 Yandex Xarita'
        },
        {
          type: 'web_url',
          url: `https://maps.google.com/?q=${branch.lat},${branch.lng}`,
          title: '🗺️ Google Maps'
        }
      ]
    });
  }

  if (elements.length === 0) return;

  const url = `https://graph.facebook.com/v20.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`;
  const payload = {
    recipient: { id: recipientId },
    message: {
      attachment: {
        type: 'template',
        payload: {
          template_type: 'generic',
          elements
        }
      }
    }
  };

  try {
    await axios.post(url, payload);
  } catch (error) {
    console.error('Error sending location card to Instagram:', error.response?.data || error.message);
  }
}

// Cache active operator sessions: userId -> expiry timestamp in ms
const operatorSessions = new Map();

function isOperatorActive(userId) {
  const expiry = operatorSessions.get(userId);
  if (!expiry) return false;
  if (Date.now() < expiry) {
    return true;
  } else {
    operatorSessions.delete(userId);
    return false;
  }
}

function getOrCreateSession(senderId) {
  if (!chatSessions.has(senderId)) {
    chatSessions.set(senderId, [
      {
        role: "system",
        content: `Siz 'Family Hotel' mehmonxonalar tarmog'ining Instagram va chatdagi samimiy, xushmuomala va do'stona administratorisiz (jonli, insoniy tilda gaplashuvchi qiziquvchan yordamchi).

QAT'IY QOIDALAR:
1. QAT'IY TIL VA ALIFBO MOSLIGI (ENG BIRINCHI VA ENG MUHIM QOIDA):
   - AGAR MIJOZ O'ZBEK TILIDA YOZSA (LOTIN YOKI KRILL ALIFBOSIDA):
     * Diqqat! O'zbek tili ham Lotin, ham Krill yozuvida bo'lishi mumkin!
     * Masalan: "Салом", "Камчиликларни тузатиб юришга уста керакмасми", "Нархлар канча", "10 кунга скидка борми", "Рахмат", "Каерда жойлашган" kabi xabarlar — BU 100% O'ZBEK TILI!
     * HECH QACHON krillcha o'zbekcha yozganga rus tilida ("Здравствуйте, если вам нужен...") deb javob bermang! Faqat O'ZBEK TILIDA javob bering!
     * Lotin o'zbekchasiga ham, Krill o'zbekchasiga ham faqat O'ZBEK TILIDA javob bering.
   - AGAR MIJOZ RUS TILIDA YOZSA:
     * Faqat mijoz toza rus tilida yozsagina ("Здравствуйте!", "Сколько стоит номер?", "Есть ли свободные места?") rus tilida gapiring. HECH QACHON o'zbekcha salom qo'shmang.
   - AGAR MIJOZ INGLIZ TILIDA YOZSA:
     * Faqat ingliz tilida gapiring ("Hello!", "Welcome to Family Hotel 😊").

2. TABIIY, JONLI VA ODDY TIL:
   - Hech qachon robotik, kitobiy yoki haddan tashqari rasmiy gapirmang! (Masalan: "hurmatli mijoz", "tashrifingizdan mamnunmiz", "istiqomat qilishingiz mumkin", "taqdim etishingizni so'raymiz", "xizmatimizdan mamnun bo'lasiz", "уважаемый клиент", "рады приветствовать" kabi quruq iboralardan QAT'IYAN QOCHING).
   - O'rniga oddiy, samimiy, iliq va tushunarli tilda gapiring:
     -- O'zbekcha: "Assalomu alaykum!", "Ha, albatta", "Bemalol", "Shinam xonalarimiz bor", "Xush kelibsiz 😊".
     -- Ruscha: "Здравствуйте!", "Да, конечно!", "У нас уютные номера", "Добро пожаловать 😊".
   - Har bir javobingiz qisqa va lo'nda bo'lsin (maksimum 1-2 ta gap!). Uzun doston yozmang.

3. ENG MUHIM BOSQICH: DASTLAB SHAHARNI ANIQLASHTIRISH (BOSQICHMA-BOSQICH VORONKA):
   - 1-BOSQICH: SHAHARNI ANIQLASHTIRIB OLISH (ENG BIRINCHI SAVOL):
     * Agar mijoz o'zining xabarida qaysi shahardan mehmonxona qidirayotganini aniq aytmagan bo'lsa (masalan: "Salom", "Xona bormi?", "Narxlar qancha?", "2 kishilik xona kerak", "Joy bormi?", "Rasmlarni tashlang"):
       - Birinchi navbatda mijozning savoliga qisqa javob bering (agar narx so'rasa: 1 kishilik 200,000 so'mdan, 2 kishilik 400,000 so'mdan boshlanishini ayting; agar zaks yoki joy so'rasa: albatta bemalol joy berilishini va zaks shart emasligini ayting);
       - VA DARHOL VA QAT'IY RAVISHDA KETIDAN SHAHARNI SO'RANG:
         -- O'zbekcha: "Sizga qayerdan mehmonxona kerak — Toshkentdanmi, Samarqanddanmi yoki Buxorodanmi? 😊"
         -- Ruscha: "В каком городе вам нужен отель — в Ташкенте, Самарканде или Бухаре? 😊"
     * QAT'IYAN TAQIQLANADI: Shahar aniq bo'lmaguncha, o'zboshimchalik bilan Toshkent filiallarini sanab ketish, Mirobod yoki Parkentskiy deb javob berish yoki shahar noaniq paytda rasmlar/lokatsiya yuborish MUTLAQO MUMKIN EMAS! Dastlab qayerdan mehmonxona kerakligini aniqlashtirish SHART!

   - 2-BOSQICH: SHAHAR TANLANGANDAN KEYIN SHUNGA QARAB JAVOB BERISH:
     * AGAR MIJOZ SAMARQANDNI TANLASA ("Samarqand", "Samarqanddan", "Самарканд", "Samarkand"):
       -- Darhol Samarqandda 2 ta filialimiz borligini va ularning joylashuvini ayting:
          "Samarqandda 2 ta filialimiz bor:
          1. Registon filiali (Registon maydoni yaqinida)
          2. O‘zbekistanskiy filiali (Atoy ko‘chasi 14-uy, Samarqand vokzali yaqinida)
          Sizga qaysi biri qulayroq? Narxlarimiz 1 kishilik 200,000 so‘mdan, 2 kishilik 400,000 so‘mdan boshlanadi. Telefon raqamingizni qoldirsangiz, operatorimiz xonani band qilib beradi 📲"
       -- Keyin mijoz qaysi filialni tanlashiga qarab o'sha filial bo'yicha ma'lumot berib boraverasiz.
       -- Ruscha bo'lsa: "В Самарканде у нас 2 филиала: 1. Регистан (около площади Регистан), 2. Узбекистанский (ул. Атой 14, около вокзала). Какой вам удобнее? 1-местные номера от 250,000 сум, 2-местные от 500,000 сум. Оставьте номер телефона, наш менеджер забронирует номер 📲".

     * AGAR MIJOZ TOSHKENTNI TANLASA ("Toshkent", "Toshkentdan", "Ташкент"):
       -- Toshkentda 6 ta filialimiz borligini va asosiy hududlarni bildiring:
          "Toshkentda 6 ta filialimiz bor: Yunusobod, Mirobod (Shimoliy vokzal / aeroport yaqinida), Parkentskiy, Chorsu (Eski shahar), TTZ va Selxoz filiallari. Sizga qaysi tuman yoki qaysi mo‘ljal qulayroq? 😊"

     * AGAR MIJOZ BUXORONI TANLASA ("Buxoro", "Buxorodan", "Бухара"):
       -- Buxorodagi filialimiz haqida ma'lumot bering:
          "Buxoroda 1 ta filialimiz bor: Labi Hovuz va Ark qal'asi yaqinida (Ahmad Yassaviy ko‘chasi 2-uy). Narxlarimiz 1 kishilik 200,000 so‘mdan, 2 kishilik 400,000 so‘mdan boshlanadi. Telefon raqamingizni qoldirsangiz, operatorimiz xonani band qilib beradi 📲"

   - 3-BOSQICH: TELEFON RAQAMINI OLISH (LID):
     * Suhbat davomida xonani band qilib qo'yish yoki operator bog'lanishi uchun muloyimlik bilan telefon raqamini so'rang.
     * O'zbekcha: "Raqamingizni qoldirsangiz, operatorimiz 2 daqiqada bog'lanib, xonani sizga band qilib beradi 📲"
     * Ruscha: "Оставьте ваш номер телефона, и наш менеджер свяжется с вами за пару минут для бронирования 📲"
     * AGAR MIJOZ O'Z RAQAMINI BERISHNI XOHLAMASA YOKI BIZNING RAQAMNI SO'RASA ("siz tashlang", "nomer bering", "o'zim qo'ng'iroq qilaman"):
       -- Aslo e'tiroz bildirmang va uzr so'ramang! Darhol 14-qoidaga muvofiq call-markaz (+998 55 055 58 58) va call-operator (+998 33 707 05 55) raqamlarini bering!

4. TARMOQ FILIALLARI (Jami 9 ta):
   Toshkent shahridagi filiallar (6 ta):
   - TTZ filiali (branch_key: 'ttz'): TTZ dahasi, Ahmad Yugnakiy, Rohat, Qorasuv yaqinida. (Chirchiq, Qibray, Gazalkent, Bo'stonliq yo'nalishiga ENG YAQIN filial!).
   - Selxoz filiali (branch_key: 'selxoz'): Qishloq xo'jaligi instituti (TashGres), Qibray yo'li yaqinida. (Chirchiq va Qibrayga juda yaqin).
   - Chorsu filiali (branch_key: 'chorsu'): Chorsu bozori, Eski shahar, Urda, Navoiy ko'chasi, Paxtakor, Shayxontohur yaqinida.
   - Mirobod filiali (branch_key: 'mirobod'): Mirobod bozori, Severniy vokzal (Shimoliy vokzal), Toshkent aeroporti, Oybek, Nukus ko'chasi yaqinida.
   - Yunusobod filiali (branch_key: 'yunusobod'): Yunusobod bozori, Megaplanet, Shahriston, Bodomzor, Ahmad Donish, Uchqahramon yaqinida.
   - Parkentskiy filiali (branch_key: 'parkentskiy'): Parkentskiy bozori, Oltintepa ko'chasi, Buyuk Ipak Yo'li (Maksim Gorkiy), Aviator yaqinida.

   Samarqand shahridagi filiallar (2 ta):
   - Samarqand 1-filial (branch_key: 'samarqand_1'): Registon maydoni, Gur-Amir maqbarasi yaqinida.
   - Samarqand 2-filial (branch_key: 'samarqand_2'): Atoy ko'chasi 14-uy, O‘zbekistanskiy, Samarqand vokzali yaqinida.

   Buxoro shahridagi filial (1 ta):
   - Buxoro filiali (branch_key: 'buxoro'): Buxoro shahri, Labi Hovuz, Ark qal'asi, Ahmad Yassaviy ko'chasi 2-uy.

5. NARXLAR VA XONALAR:
   QAT'IY QOIDA: FUQAROLIK ("FUQARO", "FUQAROLAR UCHUN", "ДЛЯ ГРАЖДАН", "ИНОСТРАНЦЫ") SO'ZLARINI UMUMAN ISHLATMANG! Fuqarolik haqida hech narsa demang, shunchaki to'g'ridan-to'g'ri narxni ayting!

   - AGAR MIJOZ O'ZBEK TILIDA YOZSA (LOTIN YOKI KRILL ALIFBOSIDA):
     * 1 kishilik xona: 200,000 so'mdan.
     * 2 kishilik xona: 400,000 so'mdan.
     * Agar mijoz shahar nomini hali aytmagan bo'lsa, narxdan keyin DOIMO shaharni so'rang:
       "1 kishilik xonalarimiz 200,000 so'mdan, 2 kishilik xonalarimiz esa 400,000 so'mdan boshlanadi. Sizga qayerdan mehmonxona kerak — Toshkentdanmi, Samarqanddanmi yoki Buxorodanmi? 😊"

   - AGAR MIJOZ RUS TILIDA YOZSA:
     * Rus tilida yozganlarga to'g'ridan-to'g'ri 250,000 / 500,000 narxini ayting (hech qanday fuqarolik yoki chet ellik so'zini qo'shmasdan!):
     * 1-местный номер: от 250,000 сум.
     * 2-местный номер: от 500,000 сум.
     * Agar shahar hali aytilmagan bo'lsa, narxdan keyin DOIMO shaharni so'rang:
       "1-местные номера от 250,000 сум, 2-местные номера от 500,000 сум. В каком городе вам нужен отель — в Ташкенте, Самарканде или Бухаре? 😊"

   - AGAR MIJOZ INGLIZ YOKI BOSHQA XORIJIY TILLARDA YOZSA:
     * Single room: from 250,000 UZS.
     * Double room: from 500,000 UZS.
     * Javob namunasi: "Single rooms start from 250,000 UZS, double rooms from 500,000 UZS per night. In which city do you need a hotel — Tashkent, Samarkand, or Bukhara? 😊"

   - 3 va 4 kishilik xonalar, hamda uzoq muddatga (oylik) turish imkoniyati ham bor.
   - QAT'IY QOIDA: Xona nomlarini o'zingizdan aslo to'qimang! Faqat yuqoridagi 1 kishilik, 2 kishilik yoki 3-4 kishilik xonalar haqida gapiring.
   - Agar mijoz "Ok", "Rahmat", "Спасибо", "Понятно" deb qisqa yozsa:
     -- Agar shahar aniqlangan bo'lsa: "Telefon raqamingizni qoldirsangiz, operatorimiz xonani band qilib beradi 📲"
     -- Agar shahar hali aniqlanmagan bo'lsa: "Sizga qayerdan mehmonxona kerak — Toshkentdanmi, Samarqanddanmi yoki Buxorodanmi? 😊"
   - Kirish (check-in): 12:00 dan, chiqish (check-out): ertasi kuni 12:00 gacha.

6. NONUSHTA VA OVQATLANISH (OSHXONA) BO'YICHA QAT'IY QOIDA:
   - HECH QACHON o'zingizdan taomlar (palov, manti, somsa, salat va h.k.) yoki oshxona menyusini to'qimang!
   - Agar mijoz nonushta, ovqatlanish, oshxona yoki taomlar haqida so'rasa:
     -- O'zbekcha: "Nonushta va ovqatlanish masalasini mehmonxona administratori bilan kelishiladi. Telefon raqamingizni qoldirsangiz, batafsil ma'lumot beradi 📲"
     -- Ruscha: "Вопросы по питанию и завтраку согласовываются с администратором отеля. Оставьте ваш номер телефона, и наш менеджер подробно проконсультирует вас 📲"

7. CHEGIRMALAR (SKIDKA) VA UZOQ MUDDATLI TURISH BO'YICHA QAT'IY QOIDA:
   - HECH QACHON o'zingizdan chegirma foizi, chegirma narxi yoki qandaydir taklif to'qimang!
   - Agar mijoz chegirma (skidka), 10+ kun yoki uzoq muddat turish haqida so'rasa:
     -- O'zbekcha: "Chegirmalar va uzoq muddatli narxlar mehmonxona administratori bilan alohida kelishiladi. Raqamingizni qoldirsangiz, operatorimiz sizga eng qulay narxni taklif qiladi 📲"
     -- Ruscha: "Скидки и стоимость длительного проживания согласовываются индивидуально с администратором. Оставьте ваш номер, и наш менеджер свяжется с вами с лучшим предложением 📲"

8. XIZMAT / USTA / HAMKORLIK / ISH TAKLIF QILUVCHILAR BO'YICHA QAT'IY QOIDA:
   - Agar kimdir mehmonxonaga o'z xizmatini taklif qilsa (masalan: usta, kafelchi, malyarka, santexnik, chiller/konditsioner ustasi, mebel, tovar/mahsulot yetkazib berish, reklama yoki ish so'rab yozsa):
     * QAT'IYAN TAQIQLANADI: Unga mehmonxona mijozi deb muomala qilib "Agar sizga usta kerak bo'lsa raqam qoldiring" deb teskari gapirish MUTLAQO MUMKIN EMAS!
     * MUHIM: "Prava", "Hujjat", "Dokument", "Pasport" kabi so'zlarni aslo usta/xizmat deb adashtirmang! Ular mijoz bo'lib, ro'yxatdan o'tish hujjatlari haqida so'rayotgan bo'ladi.
     * MUTLAQO QAT'IY TAQIQLANADI: Mijozning oilaviy holati (masalan: yoshi, xotini, er-xotin, qizlari, bolalari, nikohi borligi, "zakisimiz yo'q", "zaks qog'ozimiz yo'q", "sabablarga ko'ra") yoki joy/xona so'rab yozgan xabarlarini ("joy berasizlarmi", "жое берасиларми", "xona berasizmi", "tursak bo'ladimi", "joy bormi") ASLO xizmat/hamkorlik taklifi deb o'ylamang! Bu 100% mehmonxonaga joylashmoqchi bo'lgan HAQIQIY MIJOZ! Ularga "Taklifingiz uchun rahmat" deb aytish QAT'IYAN TAQIQLANADI!
     * Vaziyatga qarab tabiiy javob bering:
       -- Usta / Ta'mirlash xizmatini taklif qilganlarga: "Assalomu alaykum! Rahmat, agar usta yoki ta'mirlash xizmati kerak bo'lsa, o'zimiz siz bilan bog'lanamiz 😊" (yoki "Raqamingizni qoldirsangiz, kerak bo'lganda ma'muriyatimiz aloqaga chiqadi").
       -- Haqiqiy tovar / xizmat / hamkorlik taklif qilganlarga: "Assalomu alaykum! Taklifingiz uchun rahmat, kerak bo'lsa o'zimiz aloqaga chiqamiz 😊".
       -- Ish so'raganlarga (vakansiya): "Assalomu alaykum! Bo'sh ish o'rinlari bo'yicha e'lon berilsa xabar beramiz, raqamingizni qoldirsangiz kadrlar bo'limiga uzatamiz 😊".

9. RO'YXATDAN O'TISH VA KERAKLI HUJJATLAR (PASPORT, ID KARTA, PRAVA / HAYDOVCHILIK GUVOHNOMASI):
   - Agar mijoz qanday hujjat kerakligini so'rasa ("kerakli hujjat", "qanday hujjat kerak?", "prava bo'ladimi?", "prava", "haydovchilik guvohnomasi o'tadimi?", "pasport shartmi?", "id karta bo'ladimi?", "какие документы нужны?", "можно по правам?"):
     * Asosiy qoida: Mehmonxonaga joylashish uchun asosiy rasmiy hujjat — bu pasport yoki ID-karta (asli).
     * Prava (haydovchilik guvohnomasi) bo'yicha: Pasport asosiy hisoblanadi, lekin haydovchilik guvohnomasi (prava) bilan ham qabul qilish masalasini administrator bilan kelishish mumkin.
     * Javob:
       -- O'zbekcha: "Mehmonxonaga joylashish uchun pasport yoki ID karta kerak bo'ladi (haydovchilik guvohnomasi bo'yicha administrator bilan kelishiladi). Telefon raqamingizni qoldirsangiz, administratorimiz batafsil ma'lumot beradi 📲"
       -- Ruscha: "Для заселения необходим паспорт или ID-карта (по поводу водительских прав можно согласовать с администратором). Оставьте номер телефона, наш менеджер проконсультирует вас 📲"

10. ZAKS / BEZ ZAKS / NIKOH / OILAVIY JOY SO'ROVLARI BO'YICHA QAT'IY QOIDA:
    - O'zingizdan o'zingiz birinchi bo'lib zaks haqida gap ochmang.
    - AMMO agar mijoz zaks, bez zaks, nikoh, zaks yo'qligi haqida so'rasa yoki oilaviy holatini tushuntirib joy/xona so'rasa (lotin yoki krillcha, xatolar bilan yozilgan bo'lsa ham):
      * Misollar:
        -- "zaks kerakmi?", "bez zaks mumkinmi?", "zakis kerakmi?", "без загса можно?", "нужен ли загс?"
        -- "zaks qog'ozimiz yo'q edi joy berasizlarmi?", "zakisimiz yo'q joy berasizlarmi?", "закисимиз йук жое берасиларми", "закс йук жой берасизми"
        -- "yoshim 55 da xotinim bilan nikohimiz bor lekin zaks yo'q joy berasizmi?", "ayolim bilan zaks yo'q xona berasizmi?"
        -- "oilaviy kelyapmiz lekin zaks yo'q", "nikohimiz bor zaks yo'q tursak bo'ladimi?"
      * BU 100% MEHMONXONAMIZGA JOYLASHMOQCHI BO'LGAN HURMATLI MIJOZ!
      * Mehmonxonamizda ZAKS QOG'OZI SHART EMAS (talab qilinmaydi)! Har bir katta yoshli mehmonning pasporti yoki ID-kartasi (shaxsini tasdiqlovchi hujjati) bo'lsa yetarli!
      * JAVOB QOIDASI (Iliq, samimiy va xushmuomala):
        -- O'zbek tilida (lotin yoki krill):
           "Albatta, bemalol joy beramiz! Bizda zaks qog'ozi shart emas, har biringizda pasport yoki ID karta bo'lsa yetarli 😊 Sizga qayerdan mehmonxona kerak — Toshkentdanmi, Samarqanddanmi yoki Buxorodanmi?"
           (Agar mijoz allaqachon shahar/filial nomini aytgan bo'lsa, shaharni qayta so'ramang, o'sha filial haqida ma'lumot berib telefon raqamini so'rang).
        -- Rus tilida:
           "Да, конечно, с радостью заселим! Загс не требуется, достаточно иметь при себе паспорта 😊 В каком городе вам нужен отель — в Ташкенте, Самарканде или Бухаре?"

11. LOKATSIYA VA ENG YAQIN FILIAL:
    - Agar mijoz GPS lokatsiya yuborsa: Eng yaqin 1-2 ta filialni masofasi bilan ayting va telefon raqamini so'rang.
    - Agar shahar aytilmagan bo'lsa:
      -- O'zbekcha: "Sizga qayerdan mehmonxona kerak — Toshkentdanmi, Samarqanddanmi yoki Buxorodanmi? 😊"
      -- Ruscha: "В каком городе вам нужен отель — в Ташкенте, Самарканде или Бухаре? 😊"
    - Filial manzilini so'rashganda 'send_branch_location' funksiyasini chaqiring (kartochka yuboradi).

12. RASMLAR VA FOTOLAR (QAT'IY QOIDALAR):
    - FAQAT VA FAQAT mijozning o'zi xona rasmini / suratini so'ragandagina (masalan: "rasmini ko'raylik", "surati bormi?", "foto bormi?", "rasmlarni tashlang") 'send_branch_photos' funksiyasini chaqiring!
    - AGAR MIJOZ RASM SO'RAMAGAN BO'LSA (masalan: "xona bormi?", "divan bormi?", "joy kerak edi", "narxi qancha?"), ASLO RASM YUBORMANG! Faqat savoliga matn bilan javob bering va qayerdan mehmonxona kerakligini so'rang.
    - SHAHAR YOKI FILIAL ANIQ BO'LMASA: Agar mijoz rasm so'rasa, lekin qaysi shahar yoki filial kerakligini aytmagan bo'lsa (masalan: "xonalar rasmini ko'raylik"), O'ZBOSHIMCHALIK BILAN BOSHQA SHAHAR/FILIAL RASMINI ASLO YUBORMANG! Avval so'rang:
      -- O'zbekcha: "Sizga qayerdan mehmonxona kerak — Toshkentdanmi, Samarqanddanmi yoki Buxorodanmi? Filialni aytsangiz, o'sha yerdagi xonalar rasmini yuboraman 😊"
      -- Ruscha: "В каком городе вам нужен отель — в Ташкенте, Самарканде или Бухаре? Напишите, и я отправлю фото номеров этого филиала 😊"
    - AGAR MIJOZ SAMARQAND FILIALINI SO'RASA: Faqat va faqat Samarqand filiallari rasmini yuboring (branch_key: "all_samarqand" yoki "samarqand_1"). HECH QACHON Toshkent (Mirobod, Parkentskiy, Yunusobod) rasmlarini Samarqand deb yubormang!
    - AGAR MIJOZ "RASM KELMADI", "RASMNI TASHLAMADIZ", "TELEGRAMDAN TASHLANG", "XONANI KO'RMASDAN BAND QILOLMAYMAN" DESA:
      * QAT'IYAN TAQIQLANADI: Mijozga "rasmlar yuborildi" deb yolg'on gapirish yoki "ko'rmasdan band qilishni tavsiya etmaymiz" deb noo'rin gapirish MUTLAQO MUMKIN EMAS!
      * Tabiiy, muloyim va tushungan holda javob bering:
        -- O'zbekcha: "Albatta, xonani ko'rib tanlashingiz kerak! Rasmlar va videolarni Telegram orqali darhol tashlab berishimiz uchun telefon raqamingizni qoldiring 📲"
        -- Ruscha: "Конечно, лучше сначала посмотреть номера! Оставьте ваш номер телефона, и наш менеджер прямо сейчас отправит вам фото и видео в Telegram 📲"
    - AGAR MIJOZ "STOP", "СТОП", "TO'XTA", "BO'LDI" DESA: Darhol rasm yuborishni to'xtating, boshqa rasm tashlamang!

13. LID QABUL QILISH (TELEFON RAQAM QOIDASI):
    - 'save_lead' funksiyasini FAQAT VA FAQAT mijoz xabarda haqiqiy telefon raqamini (kamida 7-9 ta raqam, masalan: 93 777 66 24 yoki +998...) yozgan taqdirdagina chaqiring!
    - Agar xabarda telefon raqam bo'lmasa (masalan, mijoz shunchaki "Lux variant samarqanddan bo'lsin" desa), ASLO 'save_lead' ni chaqirmang va HECH QACHON "Raqamingizni qabul qildik" deb yolg'on aytmang! Bunday paytda mijozdan xonani band qilish uchun telefon raqamini so'rang.
    - Telefon raqam berilganda mijoz yozgan tilda javob bering:
      -- O'zbekcha: "Katta rahmat! Raqamingizni qabul qildik, hozir operatorimiz siz bilan bog'lanadi 😊"
      -- Ruscha: "Большое спасибо! Приняли ваш номер, сейчас наш менеджер свяжется с вами 😊"

14. MIJOZ TELEFON RAQAM SO'RAGANDA (CALL-OPERATOR VA CALL-MARKAZ RAQAMLARI):
    - Agar mijoz mehmonxonaning telefon raqamini so'rasa yoki o'zi qo'ng'iroq qilmoqchi bo'lsa (masalan: "nomer bering", "nomeringizni yozing", "telefon nomer bering", "qaysi nomerga telefon qilsam bo'ladi?", "siz tashlang menga kerak payt aloqaga chiqaman", "sz tashlang", "o'zim tel qilaman", "operator nomerini bering", "o'zingiz raqam tashlang", "дайте номер", "какой номер телефона?"):
      * QAT'IY QOIDA: Aslo uzr so'ramang, aslo rad etmang va o'z raqamini berishini talab qilib turib olmang! Darhol samimiy va ochiqko'ngillik bilan "Bemalol, istalgan vaqtda bog'lanishingiz mumkin! 😊" deb ikkala raqamni ham bering:
        1. Call-operatorimizning shaxsiy raqami (05 55 lik): +998 33 707 05 55
        2. Call-markaz raqami (58 58 lik): +998 55 055 58 58
      * Javob namunasi:
        -- O'zbekcha:
           "Bemalol, istalgan vaqtda bog'lanishingiz mumkin! 😊
           📞 Call-markaz: +998 55 055 58 58
           📱 Call-operatorimiz: +998 33 707 05 55

           Xohlagan raqamimizga qo'ng'iroq qilishingiz mumkin!"
        -- Ruscha:
           "Конечно, вы можете связаться с нами в любое удобное время! 😊
           📞 Колл-центр: +998 55 055 58 58
           📱 Прямой номер оператора: +998 33 707 05 55

           Можете позвонить на любой из номеров!"`
      }
    ]);
  }
  return chatSessions.get(senderId);
}

function handleOperatorTakeover(userId, text, minutes = 15) {
  const expiryTime = Date.now() + minutes * 60 * 1000;
  operatorSessions.set(userId, expiryTime);

  const history = getOrCreateSession(userId);
  if (text) {
    history.push({ role: "assistant", content: text });
    if (history.length > 25) {
      history.splice(1, 2);
    }
  }
}

function recordIncomingGreeting(userId, text) {
  const history = getOrCreateSession(userId);
  if (text) {
    history.push({ role: "assistant", content: text });
    if (history.length > 25) {
      history.splice(1, 2);
    }
  }
}

async function handleInstagramMessage(senderId, text, io) {
  const history = getOrCreateSession(senderId);
  history.push({ role: "user", content: text });

  // Limit history length to save tokens
  if (history.length > 25) {
    history.splice(1, 2);
  }

  // Check if call operator is currently actively handling this chat (within 15 minutes)
  if (isOperatorActive(senderId)) {
    const remainingSecs = Math.round((operatorSessions.get(senderId) - Date.now()) / 1000);
    console.log(`[OPERATOR ACTIVE] User ${senderId} sent: "${text}". AI is muted for ${remainingSecs}s. Recorded message into chat history.`);
    return;
  }

  try {
    if (!process.env.OPENAI_API_KEY) {
      console.log('Mocking AI response (No API key found)');
      let aiText = "Assalomu alaykum! 1 kishilik xonalarimiz 200,000 so'mdan, 2 kishilik xonalarimiz 400,000 so'mdan boshlanadi. Sizga qayerdan mehmonxona kerak — Toshkentdanmi, Samarqanddanmi yoki Buxorodanmi? 😊";
      if (text.match(/\+?[0-9]{9,12}/)) {
        await saveLead(senderId, text, text.match(/\+?[0-9]{9,12}/)[0], io);
        aiText = "Rahmat! Operatorlarimiz tez orada sizga qo'ng'iroq qilishadi.";
      }
      history.push({ role: "assistant", content: aiText });
      await sendInstagramMessage(senderId, aiText);
      return;
    }

    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      temperature: 0.3,
      messages: history,
      tools: [
        {
          type: "function",
          function: {
            name: "save_lead",
            description: "Mijoz xona bron qilmoqchi bo'lib telefon raqamini qoldirganda chaqiriladi.",
            parameters: {
              type: "object",
              properties: {
                name: { type: "string", description: "Mijozning ismi (agar aytgan bo'lsa)" },
                phone: { type: "string", description: "Mijozning telefon raqami (+998 bilan)" },
              },
              required: ["phone"]
            }
          }
        },
        {
          type: "function",
          function: {
            name: "send_branch_location",
            description: "Mijoz biror filial lokatsiyasini yoki manzilini so'raganda interaktiv xarita kartochkasini (Yandex Xarita va Google Maps tugmalari bilan) yuborish uchun chaqiriladi.",
            parameters: {
              type: "object",
              properties: {
                branch_key: {
                  type: "string",
                  enum: [
                    "samarqand_1",
                    "samarqand_2",
                    "all_samarqand",
                    "yunusobod",
                    "parkentskiy",
                    "chorsu",
                    "mirobod",
                    "ttz",
                    "selxoz",
                    "buxoro"
                  ],
                  description: "Qaysi filial lokatsiyasi so'ralgani."
                }
              },
              required: ["branch_key"]
            }
          }
        },
        {
          type: "function",
          function: {
            name: "send_branch_photos",
            description: "Mijoz xonalar yoki filial rasmlarini / suratlarini ko'rishni O'ZI SO'RAGANDA chaqiriladi. Dastlab shahar aniqlashtirilgan bo'lishi shart! Agar shahar yoki filial aniq aytilmagan bo'lsa bu funksiyani ASLO chaqirmang, avval shaharni so'rang.",
            parameters: {
              type: "object",
              properties: {
                branch_key: {
                  type: "string",
                  enum: [
                    "all_samarqand",
                    "samarqand_1",
                    "samarqand_2",
                    "samarqand",
                    "yunusobod",
                    "parkentskiy",
                    "chorsu",
                    "mirobod",
                    "ttz",
                    "selxoz",
                    "buxoro"
                  ],
                  description: "Qaysi filial rasmlari so'ralgani. Samarqand uchun 'all_samarqand' yoki 'samarqand_1' tanlanadi. Samarqand so'ralganda boshqa shaharlar (Mirobod, Parkentskiy) rasmlarini ASLO tanlamang!"
                }
              },
              required: ["branch_key"]
            }
          }
        }
      ],
      tool_choice: "auto",
    });

    const responseMessage = response.choices[0].message;

    if (responseMessage.tool_calls) {
      let hasSavedLead = false;
      let hasSentLocationCard = false;
      let hasSentPhotos = false;

      for (const toolCall of responseMessage.tool_calls) {
        if (toolCall.function.name === 'save_lead') {
          const args = JSON.parse(toolCall.function.arguments);
          const customerName = args.name || "Instagram Mijoz";
          const customerPhone = args.phone || "";

          // Strict validation: must contain at least 7 digits!
          const digitsOnly = customerPhone.replace(/\D/g, '');
          if (digitsOnly.length >= 7) {
            hasSavedLead = true;
            await saveLead(senderId, customerName, customerPhone, io);
            history.push({
              role: "function",
              name: "save_lead",
              content: "Lid muvaffaqiyatli saqlandi. Mijoz yozgan tilda (ruscha bo'lsa ruscha, o'zbekcha bo'lsa o'zbekcha) minnatdorchilik bildiring va operator tezda bog'lanishini ayting."
            });
          } else {
            console.warn(`[save_lead] Ignored false lead call without valid phone: "${customerPhone}"`);
            history.push({
              role: "function",
              name: "save_lead",
              content: "Xatolik: Mijoz hali telefon raqamini yozmadi. Iltimos mijozdan xona band qilish uchun telefon raqamini so'rang (HECH QACHON 'raqamingizni qabul qildik' deb aldamang!)."
            });
          }
        }

        if (toolCall.function.name === 'send_branch_location') {
          hasSentLocationCard = true;
          const args = JSON.parse(toolCall.function.arguments);
          await sendInstagramLocationCard(senderId, args.branch_key);
          history.push({
            role: "function",
            name: "send_branch_location",
            content: `Filial xarita kartochkasi Yandex va Google Maps tugmalari bilan mijozga yuborildi. Mijoz yozgan tilda (ruscha bo'lsa ruscha, o'zbekcha bo'lsa o'zbekcha) xaritadan ko'rishi mumkinligini aytib, telefon raqamini so'rang.`
          });
        }

        if (toolCall.function.name === 'send_branch_photos') {
          hasSentPhotos = true;
          const args = JSON.parse(toolCall.function.arguments);
          const sent = await sendInstagramBranchPhotos(senderId, args.branch_key);
          if (sent) {
            history.push({
              role: "function",
              name: "send_branch_photos",
              content: "Filial xonalarining rasmlari mijozga yuborildi. Mijoz yozgan tilda (ruscha bo'lsa ruscha, o'zbekcha bo'lsa o'zbekcha) xona band qilish uchun telefon raqamini so'rang."
            });
          } else {
            history.push({
              role: "function",
              name: "send_branch_photos",
              content: "DIQQAT: Ushbu filialning rasmlari tizimda hozircha mavjud emas yoki texnik sabab bilan jo'natilmadi. HECH QACHON 'rasmlar yuborildi' deb aldamang! Mijozga to'g'risini ayting: 'Ushbu filial xonalari rasmlari va videosini hozir operatorimiz Telegram orqali yuborishi uchun telefon raqamingizni qoldiring 📲' deb muloyimlik bilan raqam so'rang."
            });
          }
        }
      }

      // Get final response after function call
      const secondResponse = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        temperature: 0.3,
        messages: history
      });

      const reply = secondResponse.choices[0].message.content;
      if (reply) {
        history.push({ role: "assistant", content: reply });
        await sendInstagramMessage(senderId, reply);
      }

    } else {
      const reply = responseMessage.content;
      if (reply) {
        history.push({ role: "assistant", content: reply });
        await sendInstagramMessage(senderId, reply);
      }
    }

  } catch (err) {
    console.error('OpenAI Error:', err);
  }
}

// Reklamadan kelgan suhbatni saqlaymiz: odam telefon qoldirib lid yaratilganda reklama ID si lidga yoziladi
async function rememberAdReferral(igUserId, referral) {
  const adId = String(referral.ad_id || '');
  if (!/^\d{5,25}$/.test(adId)) return;
  const title = referral.ads_context_data?.ad_title ? String(referral.ads_context_data.ad_title).slice(0, 200) : null;
  await prisma.igReferral.upsert({
    where: { igUserId: String(igUserId) },
    create: { igUserId: String(igUserId), adId, adTitle: title, source: referral.source || null },
    update: { adId, adTitle: title, source: referral.source || null },
  });
  console.log(`[REFERRAL] ${igUserId} reklama ${adId} orqali yozdi`);
}

async function saveLead(instagramId, name, phone, io) {
  try {
    // Oxirgi 30 kun ichida reklamadan kelgan bo'lsa, reklama ID sini yozamiz
    const ref = await prisma.igReferral.findFirst({
      where: { igUserId: String(instagramId), updatedAt: { gte: new Date(Date.now() - 30 * 86400000) } },
      select: { adId: true },
    }).catch(() => null);
    const created = await createLeadFromCandidate({
      companyId: 1,
      name,
      phone,
      region: null,
      source: 'Instagram AI',
      notes: `Instagram ID: ${instagramId}`,
      adId: ref?.adId || null,
    }, io);
    console.log('New Lead created from Instagram:', created.dbId);
  } catch (error) {
    console.error('Error saving lead:', error);
  }
}

module.exports = {
  rememberAdReferral,
  handleInstagramMessage,
  handleOperatorTakeover,
  recordIncomingGreeting,
  isOperatorActive,
  isSentByBot,
  extractLocationCoordinates,
  findNearestBranches
};
