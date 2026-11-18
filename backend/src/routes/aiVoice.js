const express = require('express');
const { 
  processVoiceTurn, 
  generateSpeechAudio,
  pcmToWav,
  processTextQuery,
  streamTextQuery,
  triggerPhoneCall,
  getExecutiveDashboardStats,
  getCallLogs,
  clearCallLogs
} = require('../services/voiceAssistantService');
const { authenticate, authorize } = require('../middleware/auth');

const router = express.Router();

// Moliyaviy AI faqat egasi uchun
const ownerOnly = authorize('owner', 'superadmin');

// /turn faqat Asterisk PBX serveridan to'g'ridan-to'g'ri (port orqali) qabul qilinadi.
// Nginx haqiqiy IP ni uzatmaydi, shuning uchun headerlarga ishonilmaydi: nginx orqali kelgan so'rov 127.0.0.1 bo'lib ko'rinadi va rad etiladi.
const PBX_ALLOWED_IPS = (process.env.ASTERISK_ALLOWED_IPS || '89.126.208.59')
  .split(',')
  .map(ip => ip.trim())
  .filter(Boolean);

const pbxOnly = (req, res, next) => {
  const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
  if (!PBX_ALLOWED_IPS.includes(ip)) {
    console.warn(`[ai-voice] /turn rad etildi: ${ip}`);
    return res.status(403).send('Forbidden');
  }
  next();
};

// GET /api/ai-voice/health
router.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'HotelBase Executive Voice Assistant' });
});

// GET /api/ai-voice/summary - Live stats for AI Assistant page
router.get('/summary', authenticate, ownerOnly, async (req, res) => {
  try {
    const stats = await getExecutiveDashboardStats();
    res.json(stats);
  } catch (err) {
    console.error('[ai-voice] Error fetching summary:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/ai-voice/logs - Recent calls
router.get('/logs', authenticate, ownerOnly, (req, res) => {
  try {
    const logs = getCallLogs();
    res.json(logs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE /api/ai-voice/logs - Clear call logs from CRM and Asterisk PBX
router.delete('/logs', authenticate, ownerOnly, async (req, res) => {
  try {
    await clearCallLogs();
    res.json({ success: true, message: "Qo'ng'iroqlar jurnali CRM va ATS serveridan butunlay tozalandi" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai-voice/chat - Web-based text & voice query (non-streaming fallback)
router.post('/chat', authenticate, ownerOnly, express.json(), async (req, res) => {
  try {
    const { message, history, generateAudio = false } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ error: 'Xabar matni kiritilmadi' });
    }

    const result = await processTextQuery(message, history || [], generateAudio);
    res.json(result);
  } catch (err) {
    console.error('[ai-voice] Error in chat query:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai-voice/chat-stream - Server-Sent Events (SSE) streaming endpoint
router.post('/chat-stream', authenticate, ownerOnly, express.json(), async (req, res) => {
  const { message, history } = req.body;
  if (!message || !message.trim()) {
    return res.status(400).json({ error: 'Xabar matni kiritilmadi' });
  }

  console.log(`[ai-voice] /chat-stream query: "${message.trim()}", history length: ${history?.length || 0}`);

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Disable Nginx proxy buffering for instant delivery
  res.flushHeaders?.();

  const sendEvent = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const fullText = await streamTextQuery(
      message,
      history || [],
      // onChunk
      (chunkText) => {
        sendEvent('chunk', { text: chunkText });
      },
      // onStatus
      (statusText) => {
        sendEvent('status', { status: statusText });
      }
    );
    sendEvent('done', { success: true, text: fullText });
    res.end();
  } catch (err) {
    console.error('[ai-voice] Streaming error:', err);
    const friendlyError = "Kechirasiz, tizimda vaqtinchalik ulanish uzilishi yuz berdi. Iltimos, qayta yuboring.";
    sendEvent('chunk', { text: friendlyError });
    sendEvent('error', { error: err.message, text: friendlyError });
    sendEvent('done', { success: false, text: friendlyError });
    res.end();
  }
});

// POST /api/ai-voice/tts - On-demand TTS generation
router.post('/tts', authenticate, ownerOnly, express.json(), async (req, res) => {
  try {
    const { text } = req.body;
    if (!text || !text.trim()) {
      return res.status(400).json({ error: 'Matn kiritilmadi' });
    }
    const pcm = await generateSpeechAudio(text);
    const wav = pcmToWav(pcm);
    res.json({ audioBase64: wav.toString('base64') });
  } catch (err) {
    console.error('[ai-voice] Error in tts generation:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai-voice/call - Trigger an executive call via Asterisk
router.post('/call', authenticate, authorize('owner', 'superadmin', 'director'), express.json(), async (req, res) => {
  try {
    const { phoneNumber, recipientName, mode } = req.body;
    const result = await triggerPhoneCall({ phoneNumber, recipientName, mode });
    res.json(result);
  } catch (err) {
    console.error('[ai-voice] Error originating call:', err);
    res.status(500).json({ error: err.message });
  }
});

// POST /api/ai-voice/turn - Receives audio from Asterisk PBX, processes with Gemini, returns PCM audio
router.post('/turn', pbxOnly, express.raw({ type: '*/*', limit: '15mb' }), async (req, res) => {
  try {
    const audioBuffer = req.body;
    if (!audioBuffer || audioBuffer.length === 0) {
      return res.status(400).send('Empty audio payload');
    }

    console.log(`[ai-voice] Received ${audioBuffer.length} bytes of audio from PBX`);
    const { text, pcmAudio } = await processVoiceTurn(audioBuffer);

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Voice-Text', encodeURIComponent(text.slice(0, 500)));
    res.send(pcmAudio);
  } catch (err) {
    console.error('[ai-voice] Error in turn:', err);
    try {
      const fallbackPcm = await generateSpeechAudio("Tizimda biroz nosozlik yuz berdi. Iltimos qaytadan urinib ko'ring.");
      res.setHeader('Content-Type', 'application/octet-stream');
      res.send(fallbackPcm);
    } catch (e) {
      res.status(500).send(err.message);
    }
  }
});

module.exports = router;

