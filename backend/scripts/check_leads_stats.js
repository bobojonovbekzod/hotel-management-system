const { PrismaClient } = require("@prisma/client");
const prisma = new PrismaClient();
const axios = require("axios");
require("dotenv").config();

async function run() {
  try {
    console.log("=== 1. CRM LEADS STATS ===");
    const recentLeads = await prisma.lead.findMany({
      where: {
        createdAt: { gte: new Date("2026-11-01T00:00:00Z") }
      },
      orderBy: { createdAt: "desc" }
    });

    console.log("Jami yangi lidlar (1-noyabrdan beri):", recentLeads.length);

    const bySource = {};
    const byStatus = {};
    const byCampaign = {};
    const byDay = {};

    for (const l of recentLeads) {
      const src = l.source || "boshqa";
      bySource[src] = (bySource[src] || 0) + 1;
      
      const st = l.status || "noma'lum";
      byStatus[st] = (byStatus[st] || 0) + 1;

      const camp = l.campaign || "kampaniyasiz";
      byCampaign[camp] = (byCampaign[camp] || 0) + 1;

      const day = l.createdAt.toISOString().slice(0, 10);
      byDay[day] = (byDay[day] || 0) + 1;
    }

    console.log("\n--- Manba bo'yicha (Source): ---");
    console.log(JSON.stringify(bySource, null, 2));

    console.log("\n--- Status bo'yicha: ---");
    console.log(JSON.stringify(byStatus, null, 2));

    console.log("\n--- Kampaniya bo'yicha: ---");
    console.log(JSON.stringify(byCampaign, null, 2));

    console.log("\n--- Kunlar bo'yicha dinamika: ---");
    console.log(JSON.stringify(byDay, null, 2));

    console.log("\n--- Oxirgi 10 ta lid: ---");
    console.log(JSON.stringify(recentLeads.slice(0, 10).map(l => ({
      ism: l.name,
      telefon: l.phone,
      manba: l.source,
      status: l.status,
      kampaniya: l.campaign,
      sana: l.createdAt,
      eslatma: l.notes ? l.notes.slice(0, 100) : null
    })), null, 2));

    // 2. META MARKETING API ADS / CAMPAIGNS
    console.log("\n=== 2. META ADS ACCOUNTS & CAMPAIGNS ===");
    const token = process.env.META_PAGE_ACCESS_TOKEN || process.env.META_ACCESS_TOKEN;
    const userToken = process.env.META_MARKETING_PAGE_TOKEN || token;

    try {
      const adAccRes = await axios.get(`https://graph.facebook.com/v21.0/me/adaccounts?fields=id,name,account_status,currency,amount_spent&access_token=${userToken}`);
      console.log("Ad Accounts:", JSON.stringify(adAccRes.data, null, 2));
      
      if (adAccRes.data && adAccRes.data.data) {
        for (const acc of adAccRes.data.data) {
          try {
            const campRes = await axios.get(`https://graph.facebook.com/v21.0/${acc.id}/campaigns?fields=id,name,status,effective_status,objective,daily_budget,lifetime_budget,insights{impressions,clicks,spend,reach,actions}&access_token=${userToken}`);
            console.log(`Campaigns for ${acc.name} (${acc.id}):`, JSON.stringify(campRes.data, null, 2));
          } catch (e) {
            console.log(`Camp err for ${acc.id}:`, e.response ? e.response.data : e.message);
          }
        }
      }
    } catch (e) {
      console.log("Ad accounts fetch err:", e.response ? e.response.data : e.message);
    }

  } catch (err) {
    console.error("General error:", err);
  } finally {
    await prisma.$disconnect();
  }
}
run();
