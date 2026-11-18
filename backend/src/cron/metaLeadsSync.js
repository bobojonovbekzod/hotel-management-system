const cron = require('node-cron');
const { syncMetaLeads } = require('../services/metaLeadsService');

let running = false;

async function runSync(io) {
  if (running) return;
  running = true;
  try {
    const res = await syncMetaLeads({ io });
    if (res.synced > 0) {
      console.log(`[META-LEADS-SYNC] ${res.synced} ta yangi lid CRM ga saqlandi (${res.formsChecked} ta forma tekshirildi)`);
    }
  } catch (err) {
    console.error('[META-LEADS-SYNC] Xatolik:', err.message);
  } finally {
    running = false;
  }
}

module.exports = function initMetaLeadsSync(io) {
  setTimeout(() => runSync(io), 10 * 1000).unref();
  cron.schedule('* * * * *', () => runSync(io));
  console.log('📥 Meta Lead Ads sinxronizatsiyasi ishga tushirildi (har daqiqada)');
};

