// Marketing: tasdiqlangan (scheduled) postlarni vaqti kelganda Instagramga joylaydi. Har daqiqada bittadan.
// Xavfsizlik: post avval 'publishing' holatiga o'tkaziladi (ikki marta joylanmasin); noaniq holatda qayta urinilmaydi.
const cron = require('node-cron');
const { PrismaClient } = require('@prisma/client');
const marketing = require('../services/marketingService');

const prisma = new PrismaClient();
const STALE_PUBLISHING_MS = 15 * 60 * 1000;
const TOO_LATE_MS = 6 * 60 * 60 * 1000;
let running = false;

async function tick() {
  if (running) return;
  running = true;
  try {
    // Server o'rtada to'xtab qolgan postlar: avtomatik qayta joylamaymiz, odam tekshiradi
    await prisma.socialPost.updateMany({
      where: { status: 'publishing', updatedAt: { lt: new Date(Date.now() - STALE_PUBLISHING_MS) } },
      data: { status: 'needs_check', error: 'Joylash jarayoni to‘xtab qoldi. Instagramda post chiqqan-chiqmaganini tekshiring.' },
    });

    if (process.env.MARKETING_PUBLISH_DISABLED === '1') return; // o'chirgich: .env da 1 qo'yilsa joylash to'xtaydi

    const due = await prisma.socialPost.findFirst({
      where: { status: 'scheduled', scheduledAt: { lte: new Date() } },
      orderBy: { scheduledAt: 'asc' },
    });
    if (!due) return;

    if (Date.now() - due.scheduledAt.getTime() > TOO_LATE_MS) {
      await prisma.socialPost.update({ where: { id: due.id }, data: { status: 'failed', error: 'Rejalashtirilgan vaqt o‘tib ketdi (server ishlamagan). Qayta tasdiqlang.' } });
      return;
    }

    const claimed = await prisma.socialPost.updateMany({ where: { id: due.id, status: 'scheduled' }, data: { status: 'publishing', error: null } });
    if (claimed.count !== 1) return;

    try {
      const result = await marketing.publishToInstagram(due);
      await prisma.socialPost.update({
        where: { id: due.id },
        data: { status: 'published', publishedAt: new Date(), igMediaId: result.igMediaId, permalink: result.permalink, error: null },
      });
      console.log(`[MARKETING] Post #${due.id} Instagramga joylandi: ${result.permalink || result.igMediaId}`);
    } catch (e) {
      // So'rov Instagramga yetgan-yetmaganini bilmasak (tarmoq uzilishi) — post chiqib ketgan bo'lishi mumkin
      const uncertain = !!e.uncertain;
      await prisma.socialPost.update({
        where: { id: due.id },
        data: {
          status: uncertain ? 'needs_check' : 'failed',
          error: uncertain ? `${e.message}. Instagramda post chiqqan-chiqmaganini tekshiring.` : e.message,
        },
      });
      console.error(`[MARKETING] Post #${due.id} joylanmadi:`, e.message);
    }
  } catch (e) {
    console.error('[MARKETING] Rejalashtiruvchi xatosi:', e.message);
  } finally {
    running = false;
  }
}

function initSocialPublisher() {
  cron.schedule('* * * * *', tick);
  console.log('[MARKETING] Post rejalashtiruvchisi ishga tushdi' + (process.env.MARKETING_PUBLISH_DISABLED === '1' ? ' (joylash O‘CHIRILGAN)' : ''));
}

module.exports = initSocialPublisher;
module.exports.tick = tick;
