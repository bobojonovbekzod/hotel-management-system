require('dotenv').config();
const axios = require('axios');
const { NodeSSH } = require('node-ssh');

(async () => {
  const acc = 'act_1661497875639784';
  const token = process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN;

  // 1. Meta: daily clicks on CALL_NOW campaigns, since account creation
  console.log('=== META (kunlik, Qo\'ng\'iroq kampaniyalari) ===');
  try {
    const tr = encodeURIComponent(JSON.stringify({ since: '2026-10-31', until: '2026-11-17' }));
    const r = await axios.get(`https://graph.facebook.com/v21.0/${acc}/insights?level=campaign&time_range=${tr}&time_increment=1&limit=500&fields=campaign_name,spend,actions&access_token=${token}`, { timeout: 30000 });
    const byDay = {};
    for (const d of r.data.data) {
      const day = d.date_start;
      byDay[day] = byDay[day] || { callClicks: 0, msgs: 0, spend: 0 };
      const lc = (d.actions || []).find(a => a.action_type === 'link_click');
      const msg = (d.actions || []).find(a => a.action_type === 'onsite_conversion.messaging_conversation_started_7d');
      byDay[day].spend += parseFloat(d.spend || 0);
      if (/Qo'ng'iroq/.test(d.campaign_name)) byDay[day].callClicks += lc ? parseInt(lc.value) : 0;
      byDay[day].msgs += msg ? parseInt(msg.value) : 0;
    }
    for (const day of Object.keys(byDay).sort()) {
      const v = byDay[day];
      console.log(`${day} | call_bosilish=${v.callClicks} | direct=${v.msgs} | spend=$${v.spend.toFixed(2)}`);
    }
  } catch (e) {
    console.log('Meta err:', e.response ? JSON.stringify(e.response.data) : e.message);
  }

  // 2. Asterisk CDR (read-only)
  console.log('\n=== ASTERISK CDR (kunlik) ===');
  const ssh = new NodeSSH();
  try {
    await ssh.connect({ host: '89.126.208.59', username: 'root', password: process.env.ASTERISK_SSH_PASSWORD, readyTimeout: 8000 });
    const q1 = `sqlite3 -header -csv /var/log/asterisk/master.db "SELECT substr(calldate,1,10) AS day, disposition, count(*) AS n FROM cdr WHERE lastapp != 'Hangup' AND calldate >= '2026-10-31' AND src NOT LIKE '1001%' GROUP BY day, disposition ORDER BY day;"`;
    const r1 = await ssh.execCommand(q1);
    console.log(r1.stdout || r1.stderr);
    console.log('\n=== Kiruvchi qo\'ng\'iroqlar: qaysi raqamga (dst) ===');
    const q2 = `sqlite3 -header -csv /var/log/asterisk/master.db "SELECT dst, count(*) AS n FROM cdr WHERE lastapp != 'Hangup' AND calldate >= '2026-11-07' AND src NOT LIKE '1001%' GROUP BY dst ORDER BY n DESC LIMIT 10;"`;
    const r2 = await ssh.execCommand(q2);
    console.log(r2.stdout || r2.stderr);
  } catch (e) {
    console.log('CDR err:', e.message);
  } finally {
    ssh.dispose();
  }
})();
