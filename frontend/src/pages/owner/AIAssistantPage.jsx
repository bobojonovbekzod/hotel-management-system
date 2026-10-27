import React, { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import { 
  Bot, 
  PhoneCall, 
  Mic, 
  MicOff, 
  Send, 
  Volume2, 
  VolumeX, 
  Clock, 
  TrendingUp, 
  TrendingDown, 
  BedDouble, 
  Wallet, 
  RefreshCw, 
  Sparkles,
  User,
  Trash2,
  Loader2,
  Plus,
  X,
  Calendar,
  Check,
  Zap
} from 'lucide-react';

const STORAGE_KEY_MESSAGES = 'hotel_ai_chat_messages';
const STORAGE_KEY_DRAFT = 'hotel_ai_draft_input';
const STORAGE_KEY_SCHEDULES = 'hotel_ai_automated_schedules';
const STORAGE_KEY_CALL_PHONE = 'hotel_ai_call_phone';
const STORAGE_KEY_CALL_RECIPIENT = 'hotel_ai_call_recipient';

const LATIN_TO_CYRILLIC_MAP = {
  'sh': 'ш', 'Sh': 'Ш', 'SH': 'Ш',
  'ch': 'ч', 'Ch': 'Ч', 'CH': 'CH',
  'yo': 'ё', 'Yo': 'Ё', 'YO': 'Ё',
  'yu': 'ю', 'Yu': 'Ю', 'YU': 'Ю',
  'ya': 'я', 'Ya': 'Я', 'YA': 'Я',
  'ye': 'е', 'Ye': 'Е', 'YE': 'Е',
  'ts': 'ц', 'Ts': 'Ц', 'TS': 'Ц',
  'a': 'а', 'A': 'А', 'b': 'б', 'B': 'Б', 'd': 'д', 'D': 'Д',
  'e': 'е', 'E': 'Е', 'f': 'ф', 'F': 'Ф', 'g': 'г', 'G': 'Г',
  'h': 'ҳ', 'H': 'Ҳ', 'i': 'и', 'I': 'И', 'j': 'ж', 'J': 'Ж',
  'k': 'к', 'K': 'К', 'l': 'л', 'L': 'Л', 'm': 'м', 'M': 'М',
  'n': 'н', 'N': 'Н', 'o': 'о', 'O': 'О', 'p': 'п', 'P': 'П',
  'q': 'қ', 'Q': 'Қ', 'r': 'р', 'R': 'Р', 's': 'с', 'S': 'С',
  't': 'т', 'T': 'Т', 'u': 'у', 'U': 'У', 'v': 'в', 'V': 'В',
  'x': 'х', 'X': 'Х', 'y': 'й', 'Y': 'Й', 'z': 'з', 'Z': 'З'
};

function latinToCyrillic(text) {
  if (!text || typeof text !== 'string') return '';
  let res = text
    .replace(/o['‘’`ʻ]/g, 'ў').replace(/O['‘’`ʻ]/g, 'Ў')
    .replace(/g['‘’`ʻ]/g, 'ғ').replace(/G['‘’`ʻ]/g, 'Ғ');
  for (const [k, v] of Object.entries(LATIN_TO_CYRILLIC_MAP)) {
    res = res.split(k).join(v);
  }
  return res;
}

const DEFAULT_WELCOME_MESSAGE = {
  id: 1,
  role: 'assistant',
  text: "Ассалому алайкум, ҳурматли раҳбар! Мен Family Hotel тармоғининг шахсий AI молиявий маслаҳатчисиман (CFO). Тармоқ бўйича тушумлар, чиқимлар, соф фойда ва филиаллар бандлиги бўйича ҳисобот беришим ҳамда филиалларни таҳлил қилиб, бизнесни ривожлантириш бўйича бошқарув маслаҳатларини тақдим этишим мумкин. Қандай саволингиз бор?",
  audioBase64: null,
  createdAt: new Date().toISOString()
};

const DEFAULT_SCHEDULES = [
  {
    id: 'plan-1',
    title: "Kunlik kassa va tushum hisoboti",
    time: "22:00",
    frequency: "Har kuni",
    recipient: "Aziz aka (+998 33 711 05 55)",
    type: "Hisobot qo'ng'irog'i",
    active: true
  },
  {
    id: 'plan-2',
    title: "Kechagi yakuniy tarmoq tahlili",
    time: "09:00",
    frequency: "Har tong",
    recipient: "Aziz aka (+998 33 711 05 55)",
    type: "Tahliliy xulosa",
    active: true
  }
];

const getStoredMessages = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MESSAGES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Clean out any corrupt or empty assistant messages and normalize Latin to Cyrillic
        const valid = parsed
          .filter(m => {
            if (m.role === 'assistant') {
              return typeof m.text === 'string' && m.text.trim().length > 0;
            }
            return true;
          })
          .map(m => {
            if (m.role === 'assistant' && !/[\u0400-\u04FF]/.test(m.text || '')) {
              return { ...m, text: latinToCyrillic(m.text) };
            }
            return m;
          });
        if (valid.length > 0) return valid;
      }
    }
  } catch (e) {
    console.warn('Failed to parse stored AI messages in page:', e);
  }
  return [DEFAULT_WELCOME_MESSAGE];
};

const saveMessagesToStorage = (msgs) => {
  try {
    if (!msgs || !Array.isArray(msgs)) return;
    const sanitized = msgs.slice(-40).map(({ audioBase64, ...rest }) => rest);
    localStorage.setItem(STORAGE_KEY_MESSAGES, JSON.stringify(sanitized));
  } catch (e) {
    console.warn('Failed to save AI messages to storage in page:', e);
  }
};

const getStoredSchedules = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SCHEDULES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('Failed to parse schedules:', e);
  }
  return DEFAULT_SCHEDULES;
};

export default function AIAssistantPage() {
  const location = useLocation();
  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(true);
  
  // Chat state with persistent storage and state transfer from floating modal
  const [messages, setMessages] = useState(() => getStoredMessages());
  const [inputText, setInputText] = useState(() => {
    return location.state?.draftText ?? localStorage.getItem(STORAGE_KEY_DRAFT) ?? '';
  });
  const [sendingChat, setSendingChat] = useState(false);
  const [streamStatus, setStreamStatus] = useState('');
  const [isListening, setIsListening] = useState(false);

  // Schedules state
  const [schedules, setSchedules] = useState(() => getStoredSchedules());
  const [showAddPlanModal, setShowAddPlanModal] = useState(false);
  const [newPlan, setNewPlan] = useState({
    title: '',
    time: '20:00',
    frequency: 'Har kuni',
    recipient: 'Aziz aka (+998 33 711 05 55)',
    type: "Hisobot qo'ng'irog'i"
  });

  // Call state
  const [callingState, setCallingState] = useState(null); // { recipient, phone, mode, status }
  const [showCallModal, setShowCallModal] = useState(false);
  const [callParams, setCallParams] = useState(() => ({
    recipient: localStorage.getItem(STORAGE_KEY_CALL_RECIPIENT) || 'Aziz aka',
    phone: localStorage.getItem(STORAGE_KEY_CALL_PHONE) || '+998337110555',
    mode: 'dialogue'
  }));

  // Audio state
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [playingAudioId, setPlayingAudioId] = useState(null);
  const [loadingAudioId, setLoadingAudioId] = useState(null);
  const audioRef = useRef(null);
  const messagesEndRef = useRef(null);
  const recognitionRef = useRef(null);

  // Sync messages to storage whenever updated
  useEffect(() => {
    saveMessagesToStorage(messages);
  }, [messages]);

  // Sync draft text to storage whenever typed
  useEffect(() => {
    if (inputText) {
      localStorage.setItem(STORAGE_KEY_DRAFT, inputText);
    } else {
      localStorage.removeItem(STORAGE_KEY_DRAFT);
    }
  }, [inputText]);

  // Sync schedules to storage whenever updated
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_SCHEDULES, JSON.stringify(schedules));
    } catch (e) {
      console.warn('Failed to save schedules:', e);
    }
  }, [schedules]);

  // Fetch summary & telemetry
  const fetchSummary = async () => {
    try {
      setLoadingStats(true);
      const res = await api.get('/ai-voice/summary');
      setStats(res.data);
    } catch (err) {
      console.error('Error fetching AI summary:', err);
      setStats({
        summary: { todayTotalNetworkRevenue: 0, totalRooms: 17, occupiedRooms: 0, availableRooms: 17 },
        pbxStatus: { online: true, trunk: 'UTC (55 055 58 58)', aiVoiceEngine: 'Gemini 3.1 & 3.5' }
      });
    } finally {
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    fetchSummary();
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sendingChat]);

  // Handle Speech-to-Text via Web Speech API
  const toggleListening = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error("Brauzeringizda ovozli kiritish (Speech-to-Text) qo'llab-quvvatlanmaydi. Matn yozishingiz mumkin.");
      return;
    }

    if (isListening) {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch (e) {}
      }
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = 'uz-UZ';
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onstart = () => {
        setIsListening(true);
        toast('🎙️ Gapiring, ovozingiz matnga yozilmoqda...', { icon: '🎙️' });
      };

      recognition.onresult = (event) => {
        let fullTranscript = '';
        for (let i = 0; i < event.results.length; i++) {
          fullTranscript += event.results[i][0].transcript;
        }
        if (fullTranscript) {
          setInputText(fullTranscript);
        }
      };

      recognition.onerror = (event) => {
        console.error('Speech recognition error:', event.error);
        if (event.error !== 'no-speech') {
          toast.error("Ovozni aniqlashda xatolik: " + event.error);
          setIsListening(false);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch (e) {
      console.error('Speech recognition failed to start:', e);
      setIsListening(false);
    }
  };

  // Send Chat Query with real-time SSE streaming
  const handleSendMessage = async (textToSend = null) => {
    if (isListening && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (e) {}
      setIsListening(false);
    }
    const query = (textToSend || inputText).trim();
    if (!query || sendingChat) return;

    const userMsg = {
      id: Date.now(),
      role: 'user',
      text: query,
      createdAt: new Date()
    };

    const aiMsgId = Date.now() + 1;
    const aiPlaceholder = {
      id: aiMsgId,
      role: 'assistant',
      text: '',
      audioBase64: null,
      createdAt: new Date()
    };

    setMessages(prev => [...prev, userMsg, aiPlaceholder]);
    setInputText('');
    localStorage.removeItem(STORAGE_KEY_DRAFT);
    setSendingChat(true);
    setStreamStatus("Savol tahlil qilinmoqda...");

    const token = localStorage.getItem('hotel_token');

    try {
      const historyPayload = messages.slice(-16).map(m => ({
        role: m.role,
        text: m.text
      }));

      const response = await fetch('/api/ai-voice/chat-stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          message: query,
          history: historyPayload
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP xatolik: ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulatedText = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();

        let currentEvent = 'message';
        for (const line of lines) {
          if (line.startsWith('event: ')) {
            currentEvent = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            const raw = line.slice(6).trim();
            if (!raw) continue;
            try {
              const data = JSON.parse(raw);
              if (currentEvent === 'chunk' && data.text) {
                accumulatedText += data.text;
                setMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: accumulatedText } : m));
              } else if (currentEvent === 'status' && data.status) {
                setStreamStatus(data.status);
              } else if (currentEvent === 'done') {
                if (data.text) {
                  accumulatedText = data.text;
                  setMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: data.text } : m));
                }
              } else if (currentEvent === 'error') {
                const errMsg = data.text || data.error || "Xatolik yuz berdi";
                if (!accumulatedText) {
                  accumulatedText = errMsg;
                  setMessages(prev => prev.map(m => m.id === aiMsgId ? { ...m, text: accumulatedText } : m));
                }
              }
            } catch (e) {
              // ignore parse errors
            }
          }
        }
      }
      // Audio is only generated on demand when user clicks 'Ovozda eshitish' on the message
    } catch (err) {
      console.error('Chat stream error:', err);
      toast.error("AI javob berishda xatolik yuz berdi");
      setMessages(prev => prev.map(m => m.id === aiMsgId ? {
        ...m,
        text: m.text || "Kechirasiz, ma'lumot olishda xatolik yuz berdi. Iltimos qaytadan urinib ko'ring."
      } : m));
    } finally {
      // Ensure assistant placeholder message is NEVER left blank with spinning loader
      setMessages(prev => prev.map(m => {
        if (m.id === aiMsgId && (!m.text || !m.text.trim())) {
          return {
            ...m,
            text: "Kechirasiz, tizimdan javob olinmadi. Iltimos qaytadan urinib ko'ring."
          };
        }
        return m;
      }));
      setSendingChat(false);
      setStreamStatus('');
    }
  };

  // Play Audio Base64 WAV
  const playAudio = (msgId, audioBase64) => {
    if (!audioBase64) return;
    try {
      if (playingAudioId === msgId && audioRef.current) {
        audioRef.current.pause();
        setPlayingAudioId(null);
        return;
      }

      if (audioRef.current) {
        audioRef.current.pause();
      }

      const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
      audioRef.current = audio;
      setPlayingAudioId(msgId);

      audio.play().catch(e => console.warn('Audio play autoplay policy blocked:', e));
      audio.onended = () => setPlayingAudioId(null);
      audio.onerror = () => setPlayingAudioId(null);
    } catch (e) {
      console.error('Audio playback error:', e);
      setPlayingAudioId(null);
    }
  };

  // On-demand message audio player
  const handlePlayMessageAudio = async (msg) => {
    if (playingAudioId === msg.id && audioRef.current) {
      audioRef.current.pause();
      setPlayingAudioId(null);
      return;
    }

    if (msg.audioBase64) {
      playAudio(msg.id, msg.audioBase64);
      return;
    }

    try {
      setLoadingAudioId(msg.id);
      const res = await api.post('/ai-voice/tts', { text: msg.text });
      if (res.data.audioBase64) {
        msg.audioBase64 = res.data.audioBase64;
        setMessages(prev => [...prev]);
        playAudio(msg.id, res.data.audioBase64);
      }
    } catch (e) {
      toast.error("Ovoz tayyorlashda xatolik yuz berdi");
    } finally {
      setLoadingAudioId(null);
    }
  };

  // Clear chat history
  const handleClearChat = () => {
    const reset = [DEFAULT_WELCOME_MESSAGE];
    setMessages(reset);
    saveMessagesToStorage(reset);
    setInputText('');
    localStorage.removeItem(STORAGE_KEY_DRAFT);
    toast.success("Suhbat tarixi tozalandi");
  };

  // Schedule management handlers
  const handleToggleSchedule = (id) => {
    setSchedules(prev => {
      const updated = prev.map(p => {
        if (p.id === id) {
          const nextVal = !p.active;
          toast.success(`"${p.title}" ${nextVal ? 'yoqildi' : "o'chirildi"}`);
          return { ...p, active: nextVal };
        }
        return p;
      });
      return updated;
    });
  };

  const handleDeleteSchedule = (id, title) => {
    if (!window.confirm(`"${title}" rejasini o'chirmoqchimisiz?`)) return;
    setSchedules(prev => prev.filter(p => p.id !== id));
    toast.success(`"${title}" rejasi o'chirildi`);
  };

  const handleAddSchedule = (e) => {
    e.preventDefault();
    if (!newPlan.title.trim()) {
      toast.error("Iltimos, reja nomini kiriting");
      return;
    }

    const createdPlan = {
      id: 'plan-' + Date.now(),
      title: newPlan.title.trim(),
      time: newPlan.time || '20:00',
      frequency: newPlan.frequency || 'Har kuni',
      recipient: newPlan.recipient.trim() || 'Aziz aka (+998 33 711 05 55)',
      type: newPlan.type || "Hisobot qo'ng'irog'i",
      active: true
    };

    setSchedules(prev => [...prev, createdPlan]);
    toast.success(`Yangi reja saqlandi: ${createdPlan.title}`);
    setNewPlan({
      title: '',
      time: '20:00',
      frequency: 'Har kuni',
      recipient: 'Aziz aka (+998 33 711 05 55)',
      type: "Hisobot qo'ng'irog'i"
    });
    setShowAddPlanModal(false);
  };

  // Trigger Phone Call
  const handleTriggerCall = async (recipientName, phoneNumber, mode = 'dialogue') => {
    if (callingState) {
      toast.error("Hozirda boshqa qo'ng'iroq jarayoni davom etmoqda!");
      return;
    }

    try {
      setCallingState({
        recipient: recipientName,
        phone: phoneNumber,
        mode,
        status: 'calling',
        startedAt: new Date()
      });

      toast.loading(`📞 ${recipientName} ga qo'ng'iroq yo'llanmoqda...`, { id: 'call-toast' });

      const res = await api.post('/ai-voice/call', {
        phoneNumber,
        recipientName,
        mode
      });

      toast.success(res.data.message || "Qo'ng'iroq muvaffaqiyatli yo'llandi!", { id: 'call-toast' });
      setCallingState(prev => ({ ...prev, status: 'ringing' }));

      setTimeout(() => {
        setCallingState(null);
      }, 35000);
    } catch (err) {
      toast.error(err.response?.data?.error || "Qo'ng'iroq qilishda xatolik yuz berdi", { id: 'call-toast' });
      setCallingState(null);
    }
  };

  const handleStartCallFromModal = (e) => {
    e.preventDefault();
    const cleanPhone = (callParams.phone || '').trim();
    const cleanRecipient = (callParams.recipient || '').trim() || 'Rahbar';

    if (!cleanPhone) {
      toast.error("Iltimos, telefon raqamini kiriting");
      return;
    }

    localStorage.setItem(STORAGE_KEY_CALL_PHONE, cleanPhone);
    localStorage.setItem(STORAGE_KEY_CALL_RECIPIENT, cleanRecipient);

    setShowCallModal(false);
    handleTriggerCall(cleanRecipient, cleanPhone, callParams.mode);
  };

  const quickPrompts = [
    "Bugungi sof foyda va umumiy tushum qancha?",
    "Filiallarni tahlil qilib, menga boshqaruv maslahatini ber",
    "Kecha bilan solishtirganda tushum dinamikasi qanday?",
    "Qaysi filial eng yaxshi ishlayapti, qaysi biri orqada qolyapti?",
    "Samarqand va Yunusobod filiallarining moliyaviy holati qanday?"
  ];

  const formatMoney = (sum) => {
    return new Intl.NumberFormat('uz-UZ').format(sum || 0) + " so'm";
  };

  const renderMessageContent = (content) => {
    const lines = content.split('\n');
    return lines.map((line, idx) => {
      if (line.startsWith('### ')) {
        return <h4 key={idx} className="font-bold text-base mt-2 mb-1 text-slate-900 dark:text-white">{line.replace('### ', '')}</h4>;
      }
      if (line.startsWith('* ') || line.startsWith('- ')) {
        const itemText = line.replace(/^[\*\-]\s+/, '');
        return (
          <div key={idx} className="flex items-start gap-2 my-0.5 text-sm">
            <span className="text-emerald-500 font-bold">•</span>
            <span>{renderFormattedInline(itemText)}</span>
          </div>
        );
      }
      if (line.trim() === '---') {
        return <hr key={idx} className="my-2 border-slate-200 dark:border-slate-700/60" />;
      }
      if (!line.trim()) {
        return <div key={idx} className="h-1.5" />;
      }
      return <p key={idx} className="text-sm leading-relaxed my-0.5">{renderFormattedInline(line)}</p>;
    });
  };

  const renderFormattedInline = (text) => {
    const parts = text.split(/(\*\*.*?\*\*)/g);
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <strong key={i} className="font-semibold text-slate-900 dark:text-white">{part.slice(2, -2)}</strong>;
      }
      return part;
    });
  };

  return (
    <div className="space-y-5 pb-12">
      {/* 1. Clean Header (Light / Enterprise theme - NO dark background) */}
      <div className="bg-white dark:bg-slate-800 p-5 md:p-6 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-xs border border-indigo-100 dark:border-indigo-900/40">
            <Bot size={26} />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                AI Boshqaruvchi Yordamchi
              </h1>
              <span className="px-2.5 py-0.5 text-xs font-semibold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 rounded-full border border-indigo-200/80 dark:border-indigo-800/80">
                Executive CFO
              </span>
              <span className="px-2.5 py-0.5 text-xs font-semibold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 rounded-full border border-emerald-200/80 dark:border-emerald-800/80 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Jonli Tahlil (Live)
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-400 text-xs md:text-sm mt-1">
              Family Hotel tarmog'ining 9 ta filiali bo'yicha moliyaviy hisobotlar, tushumlar va boshqaruv tahlili
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full md:w-auto justify-end">
          <button
            onClick={() => setShowCallModal(true)}
            disabled={callingState}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-xl bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 transition disabled:opacity-50"
            title="AI ovozli qo'ng'iroq qilish"
          >
            <PhoneCall size={14} />
            <span>Qo'ng'iroq</span>
          </button>
          <button
            onClick={() => { fetchSummary(); toast.success("Ma'lumotlar yangilandi"); }}
            className="flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-600 transition"
            title="Yangilash"
          >
            <RefreshCw size={14} className={loadingStats ? "animate-spin" : ""} />
            <span>Yangilash</span>
          </button>
        </div>
      </div>

      {/* Calling Banner (If active) */}
      {callingState && (
        <div className="bg-emerald-600 p-4 rounded-2xl text-white shadow-md flex items-center justify-between animate-pulse">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/20 rounded-xl">
              <PhoneCall size={18} className="animate-bounce" />
            </div>
            <div>
              <p className="font-bold text-sm">
                Qo'ng'iroq yo'llanmoqda: {callingState.recipient} ({callingState.phone})
              </p>
              <p className="text-xs text-emerald-100">
                Asterisk PBX ATS orqali ulanmoqda... Go'shak ko'tarilgach AI ovozli suhbatni boshlaydi.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 3. Financial KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex items-center gap-3">
          <div className="p-2.5 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-xl">
            <Wallet size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Bugungi Tushum</p>
            <p className="text-base font-bold text-slate-900 dark:text-white truncate">
              {formatMoney(stats?.summary?.todayTotalNetworkRevenue)}
            </p>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex items-center gap-3">
          <div className="p-2.5 bg-rose-500/10 text-rose-600 dark:text-rose-400 rounded-xl">
            <TrendingDown size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Bugungi Chiqim</p>
            <p className="text-base font-bold text-slate-900 dark:text-white truncate">
              {formatMoney(stats?.summary?.todayTotalExpenses || 0)}
            </p>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex items-center gap-3">
          <div className="p-2.5 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 rounded-xl">
            <TrendingUp size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Bugungi Sof Foyda</p>
            <p className="text-base font-bold text-slate-900 dark:text-white truncate">
              {formatMoney(stats?.summary?.todayNetProfit || (stats?.summary?.todayTotalNetworkRevenue - (stats?.summary?.todayTotalExpenses || 0)))}
            </p>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex items-center gap-3">
          <div className="p-2.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl">
            <BedDouble size={18} />
          </div>
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Umumiy Bandlik</p>
            <p className="text-base font-bold text-slate-900 dark:text-white truncate">
              {stats?.summary?.networkOccupancyRate || 0}% ({stats?.summary?.occupiedRooms || 0}/{stats?.summary?.totalRooms || 0})
            </p>
          </div>
        </div>
      </div>

      {/* 4. Main Two-Column Layout: Interactive Chat & Dynamic Automated Schedules */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left Column: Chat & Voice Interface (2 cols) */}
        <div className="lg:col-span-2 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-col h-[670px] overflow-hidden">
          {/* Chat Header */}
          <div className="p-4 border-b border-slate-100 dark:border-slate-700/60 flex items-center justify-between bg-slate-50/50 dark:bg-slate-800/40">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center font-bold">
                <Bot size={18} />
              </div>
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                  AI Assistent bilan jonli muloqot
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">Ovozda yoki matnda savol bering</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div
                className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60 font-medium"
                title="Javoblar matn sifatida tezkor oqimda keladi. Istalgan xabarni 'Ovozda eshitish' tugmasi orqali eshitishingiz mumkin."
              >
                <Zap size={13} className="text-emerald-500 fill-emerald-500" />
                <span>Tezkor matnli rejim</span>
              </div>
              <button
                onClick={handleClearChat}
                className="text-xs text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition px-2 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                Tozalash
              </button>
            </div>
          </div>

          {/* Chat Messages */}
          <div className="flex-1 p-4 md:p-5 overflow-y-auto space-y-4">
            {messages.map(msg => (
              <div
                key={msg.id}
                className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-1 border border-indigo-100 dark:border-indigo-900/40">
                    <Bot size={17} />
                  </div>
                )}

                <div
                  className={`max-w-[85%] rounded-2xl p-4 shadow-2xs ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white rounded-tr-none'
                      : 'bg-slate-50 dark:bg-slate-900/60 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/60 rounded-tl-none'
                  }`}
                >
                  <div className="prose dark:prose-invert max-w-none">
                    {msg.text ? (
                      renderMessageContent(msg.text)
                    ) : sendingChat ? (
                      <div className="flex items-center gap-2 py-2 text-sm text-slate-500 dark:text-slate-400">
                        <Loader2 size={16} className="animate-spin text-indigo-500" />
                        <span>{streamStatus || "AI tahlil qilmoqda..."}</span>
                      </div>
                    ) : (
                      <div className="py-2 text-sm text-amber-600 dark:text-amber-400">
                        Javob olishda uzilish bo'ldi. Iltimos, qayta yuboring.
                      </div>
                    )}
                  </div>

                  {/* Audio Play Button for Assistant Messages */}
                  {msg.role === 'assistant' && msg.text && (
                    <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between">
                      <button
                        onClick={() => handlePlayMessageAudio(msg)}
                        disabled={loadingAudioId === msg.id}
                        className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/50 px-2.5 py-1.5 rounded-lg transition disabled:opacity-50"
                      >
                        {loadingAudioId === msg.id ? (
                          <>
                            <Loader2 size={14} className="animate-spin text-indigo-500" />
                            <span>Ovoz tayyorlanmoqda...</span>
                          </>
                        ) : playingAudioId === msg.id ? (
                          <>
                            <VolumeX size={14} className="text-red-500 animate-pulse" />
                            <span>To'xtatish</span>
                          </>
                        ) : (
                          <>
                            <Volume2 size={14} className="text-emerald-500" />
                            <span>Ovozda eshitish</span>
                          </>
                        )}
                      </button>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">Gemini 3.1 & 3.5</span>
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 mt-1">
                    <User size={17} />
                  </div>
                )}
              </div>
            ))}

            <div ref={messagesEndRef} />
          </div>

          {/* Quick Prompts Chips */}
          <div className="px-4 py-2 border-t border-slate-100 dark:border-slate-700/40 overflow-x-auto flex gap-2 no-scrollbar bg-slate-50/30 dark:bg-slate-900/20">
            {quickPrompts.map((q, idx) => (
              <button
                key={idx}
                onClick={() => handleSendMessage(q)}
                disabled={sendingChat}
                className="shrink-0 text-xs px-3 py-1.5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400 dark:hover:border-indigo-500 transition shadow-2xs"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input Bar */}
          <div className="p-3.5 border-t border-slate-100 dark:border-slate-700/60 bg-white dark:bg-slate-800 flex items-center gap-2">
            <button
              onClick={toggleListening}
              className={`p-2.5 rounded-xl transition ${
                isListening
                  ? 'bg-red-500 text-white animate-pulse shadow-md ring-4 ring-red-400/20'
                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200'
              }`}
              title={isListening ? "Eshitishni to'xtatish" : "Ovozda gapirish (Microphone)"}
            >
              {isListening ? <MicOff size={17} /> : <Mic size={17} />}
            </button>

            <input
              type="text"
              placeholder={isListening ? "Ovozingiz yozilmoqda, to'xtatish uchun mikrofonga bosing..." : "Savolingizni yozing (masalan: Bugun Mirobodda tushum qancha?)..."}
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
              disabled={sendingChat}
              className="flex-1 px-3.5 py-2 text-xs md:text-sm bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500 text-slate-900 dark:text-white"
            />

            <button
              onClick={() => handleSendMessage()}
              disabled={!inputText.trim() || sendingChat}
              className="p-2.5 bg-indigo-600 hover:bg-indigo-700 active:scale-95 disabled:opacity-50 text-white rounded-xl transition shadow-xs"
              title="Yuborish"
            >
              <Send size={16} />
            </button>
          </div>
        </div>

        {/* Right Column: Dynamic Automated Schedules & Capabilities (1 col) */}
        <div className="space-y-4">
          {/* Automated Schedule Management Card */}
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs flex flex-col">
            <div className="flex items-center justify-between pb-3.5 mb-3.5 border-b border-slate-100 dark:border-slate-700/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
                  <Clock size={18} />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">Avtomatlashtirilgan Rejalar</h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Kunlik avtomatik hisobotlar</p>
                </div>
              </div>

              <button
                onClick={() => setShowAddPlanModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 active:scale-95 text-white shadow-2xs transition"
              >
                <Plus size={14} />
                <span>Yangi reja</span>
              </button>
            </div>

            <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-0.5">
              {schedules.length === 0 ? (
                <div className="text-center py-8">
                  <Clock size={28} className="mx-auto text-slate-300 mb-2" />
                  <p className="text-xs text-slate-500">Hozircha reja kiritilmagan</p>
                  <button
                    onClick={() => setShowAddPlanModal(true)}
                    className="mt-2 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    + Yangi reja qo'shish
                  </button>
                </div>
              ) : (
                schedules.map(plan => (
                  <div
                    key={plan.id}
                    className={`p-3.5 rounded-xl border transition-all ${
                      plan.active
                        ? 'bg-white dark:bg-slate-800/90 border-slate-200 dark:border-slate-700 shadow-2xs'
                        : 'bg-slate-50/60 dark:bg-slate-900/30 border-slate-100 dark:border-slate-800 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 font-mono text-xs font-bold border border-indigo-200/50 dark:border-indigo-800/50">
                          {plan.time}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                          {plan.frequency}
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={plan.active}
                          onChange={() => handleToggleSchedule(plan.id)}
                          className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500 cursor-pointer"
                          title={plan.active ? "Rejani o'chirish" : "Rejani yoqish"}
                        />
                        <button
                          onClick={() => handleDeleteSchedule(plan.id, plan.title)}
                          className="text-slate-400 hover:text-red-500 p-1 rounded-lg transition"
                          title="Rejani o'chirish"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs font-semibold text-slate-900 dark:text-white mt-1.5">
                      {plan.title}
                    </p>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-700/40">
                      <span className="truncate max-w-[170px]">{plan.recipient}</span>
                      <span className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-700/60 text-slate-600 dark:text-slate-300 text-[10px]">
                        {plan.type}
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* AI CFO Capabilities Card */}
          <div className="bg-white dark:bg-slate-800 p-5 rounded-2xl border border-slate-200 dark:border-slate-700/60 shadow-xs">
            <div className="flex items-center gap-2 mb-3">
              <Sparkles size={16} className="text-amber-500" />
              <h4 className="font-bold text-xs text-slate-900 dark:text-white">AI CFO Imkoniyatlari</h4>
            </div>

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
              <div className="flex items-start gap-2">
                <span className="text-emerald-500 font-bold">•</span>
                <span><strong>9 ta filial tahlili:</strong> Samarqand, Samarqand-2, Yunusobod, Mirobod, Parkentskiy, Chorsu, TTZ, Selxoz, Buxoro.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-500 font-bold">•</span>
                <span><strong>Kassa & Xarajatlar:</strong> Naqd, karta, QR kod tushumlari va xarajat kategoriyalari nazorati.</span>
              </div>
              <div className="flex items-start gap-2">
                <span className="text-emerald-500 font-bold">•</span>
                <span><strong>Boshqaruv maslahatlari:</strong> Oqsayotgan filiallar uchun dinamik narxlar va marketing takliflari.</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Modal: Yangi avtomatlashtirilgan reja qo'shish */}
      {showAddPlanModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white dark:bg-slate-800 rounded-3xl border border-slate-200 dark:border-slate-700 p-6 w-full max-w-md shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-700/60">
              <div className="flex items-center gap-2.5">
                <div className="p-2 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-400 rounded-xl">
                  <Clock size={18} />
                </div>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">Yangi Reja Qo'shish</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Avtomatik hisobot yoki qo'ng'iroq jadvali</p>
                </div>
              </div>
              <button
                onClick={() => setShowAddPlanModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition hover:bg-slate-100 dark:hover:bg-slate-700"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleAddSchedule} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Reja nomi *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Masalan: Kechki kassa va qarzlar auditi"
                  value={newPlan.title}
                  onChange={e => setNewPlan(p => ({ ...p, title: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Vaqti *
                  </label>
                  <input
                    type="time"
                    required
                    value={newPlan.time}
                    onChange={e => setNewPlan(p => ({ ...p, time: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Davriyligi
                  </label>
                  <select
                    value={newPlan.frequency}
                    onChange={e => setNewPlan(p => ({ ...p, frequency: e.target.value }))}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    <option value="Har kuni">Har kuni</option>
                    <option value="Har tong">Har tong (ertalab)</option>
                    <option value="Ish kunlari">Ish kunlari (Dush-Juma)</option>
                    <option value="Dam olish kunlari">Dam olish kunlari (Shanba-Yak)</option>
                    <option value="Haftada 1 marta (Dush)">Haftada 1 marta (Dush)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Qabul qiluvchi
                </label>
                <input
                  type="text"
                  value={newPlan.recipient}
                  onChange={e => setNewPlan(p => ({ ...p, recipient: e.target.value }))}
                  placeholder="Masalan: Aziz aka (+998 33 711 05 55)"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Reja turi
                </label>
                <select
                  value={newPlan.type}
                  onChange={e => setNewPlan(p => ({ ...p, type: e.target.value }))}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="Hisobot qo'ng'irog'i">Hisobot qo'ng'irog'i (Ovozli AI)</option>
                  <option value="Tahliliy xulosa">Tahliliy xulosa (SMS / Xabar)</option>
                  <option value="Kassa auditi">Kassa va qarzlar auditi</option>
                </select>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={() => setShowAddPlanModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition"
                >
                  Rejani saqlash
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Call Modal */}
      {showCallModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-800 w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl p-5 md:p-6 space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-700/60">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-900/40">
                  <PhoneCall size={18} />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-base">
                    AI Ovozli Qo'ng'iroq
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Qo'ng'iroq qilinadigan raqamni tanlang yoki kiriting
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowCallModal(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleStartCallFromModal} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Qabul qiluvchi ismi / lavozimi
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <User size={14} />
                  </div>
                  <input
                    type="text"
                    required
                    value={callParams.recipient}
                    onChange={e => setCallParams(p => ({ ...p, recipient: e.target.value }))}
                    placeholder="Masalan: Aziz aka"
                    className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Telefon raqami
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                    <PhoneCall size={14} />
                  </div>
                  <input
                    type="tel"
                    required
                    value={callParams.phone}
                    onChange={e => setCallParams(p => ({ ...p, phone: e.target.value }))}
                    placeholder="+998 33 711 05 55"
                    className="w-full pl-9 pr-3 py-2 text-xs font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                {/* Quick Presets */}
                <div className="flex items-center gap-1.5 mt-2 overflow-x-auto no-scrollbar">
                  <button
                    type="button"
                    onClick={() => setCallParams(p => ({ ...p, phone: '+998337110555', recipient: 'Aziz aka' }))}
                    className="text-[10px] px-2 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60 transition"
                  >
                    Aziz aka (+998 33 711 05 55)
                  </button>
                  <button
                    type="button"
                    onClick={() => setCallParams(p => ({ ...p, phone: '+998901234567', recipient: 'Boshqaruv' }))}
                    className="text-[10px] px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-300 transition"
                  >
                    Boshqaruv (+998 90 123 45 67)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Qo'ng'iroq rejimi
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div
                    onClick={() => setCallParams(p => ({ ...p, mode: 'dialogue' }))}
                    className={`cursor-pointer p-3 rounded-xl border text-left transition ${
                      callParams.mode === 'dialogue'
                        ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 ring-1 ring-indigo-500'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-xs text-slate-900 dark:text-white flex items-center gap-1">
                        <Sparkles size={12} className="text-indigo-600 dark:text-indigo-400" />
                        Jonli muloqot
                      </span>
                      {callParams.mode === 'dialogue' && (
                        <Check size={14} className="text-indigo-600 dark:text-indigo-400" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      AI bilan real vaqtda ikki tomonlama ovozli savol-javob
                    </p>
                  </div>

                  <div
                    onClick={() => setCallParams(p => ({ ...p, mode: 'intro' }))}
                    className={`cursor-pointer p-3 rounded-xl border text-left transition ${
                      callParams.mode === 'intro'
                        ? 'border-indigo-500 bg-indigo-50/50 dark:bg-indigo-950/30 ring-1 ring-indigo-500'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-semibold text-xs text-slate-900 dark:text-white flex items-center gap-1">
                        <TrendingUp size={12} className="text-emerald-600 dark:text-emerald-400" />
                        Hisobot taqdimoti
                      </span>
                      {callParams.mode === 'intro' && (
                        <Check size={14} className="text-indigo-600 dark:text-indigo-400" />
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Bugungi tarmoq tushumi va moliyaviy sarhisobni o'qib beradi
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-700/60">
                <button
                  type="button"
                  onClick={() => setShowCallModal(false)}
                  className="px-4 py-2 text-xs font-semibold rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 transition"
                >
                  Bekor qilish
                </button>
                <button
                  type="submit"
                  disabled={callingState}
                  className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition disabled:opacity-50"
                >
                  <PhoneCall size={13} />
                  <span>Qo'ng'iroqni boshlash</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
