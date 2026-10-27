import React, { useState, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../lib/api';
import toast from 'react-hot-toast';
import { 
  Bot, 
  X, 
  Maximize2, 
  Send, 
  Mic, 
  MicOff, 
  Volume2, 
  VolumeX, 
  PhoneCall, 
  Sparkles, 
  Wallet, 
  TrendingUp, 
  TrendingDown, 
  BedDouble,
  RefreshCw,
  User,
  ArrowUpRight,
  Loader2,
  Trash2,
  Zap
} from 'lucide-react';

const STORAGE_KEY_MESSAGES = 'hotel_ai_chat_messages';
const STORAGE_KEY_DRAFT = 'hotel_ai_draft_input';
const STORAGE_KEY_CALL_PHONE = 'hotel_ai_call_phone';
const STORAGE_KEY_CALL_RECIPIENT = 'hotel_ai_call_recipient';

const LATIN_TO_CYRILLIC_MAP = {
  'sh': 'ш', 'Sh': 'Ш', 'SH': 'Ш',
  'ch': 'ч', 'Ch': 'Ч', 'CH': 'Ч',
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

const getStoredMessages = () => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MESSAGES);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Filter out any corrupt or empty assistant messages that cause infinite spinning
        const valid = parsed
          .filter(m => {
            if (m.role === 'assistant') {
              return typeof m.text === 'string' && m.text.trim().length > 0;
            }
            return true;
          })
          .map(m => {
            // Automatically normalize any old Latin stored messages to clean Cyrillic
            if (m.role === 'assistant' && !/[\u0400-\u04FF]/.test(m.text || '')) {
              return { ...m, text: latinToCyrillic(m.text) };
            }
            return m;
          });
        if (valid.length > 0) return valid;
      }
    }
  } catch (e) {
    console.warn('Failed to parse stored AI messages:', e);
  }
  return [DEFAULT_WELCOME_MESSAGE];
};

const saveMessagesToStorage = (msgs) => {
  try {
    if (!msgs || !Array.isArray(msgs)) return;
    // Strip large audioBase64 strings to keep localStorage fast and prevent quota errors
    const sanitized = msgs.slice(-40).map(({ audioBase64, ...rest }) => rest);
    localStorage.setItem(STORAGE_KEY_MESSAGES, JSON.stringify(sanitized));
  } catch (e) {
    console.warn('Failed to save AI messages to storage:', e);
  }
};

export default function AIFloatingWidget() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const [isOpen, setIsOpen] = useState(false);
  const [stats, setStats] = useState(null);
  const [loadingStats, setLoadingStats] = useState(false);

  // Chat State with localStorage persistence
  const [messages, setMessages] = useState(() => getStoredMessages());
  const [inputText, setInputText] = useState(() => {
    return localStorage.getItem(STORAGE_KEY_DRAFT) || '';
  });
  const [sendingChat, setSendingChat] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(false);
  const [streamStatus, setStreamStatus] = useState('');

  // Audio State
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

  // Fetch KPI telemetry
  const fetchSummary = async () => {
    try {
      setLoadingStats(true);
      const res = await api.get('/ai-voice/summary');
      setStats(res.data);
    } catch (e) {
      console.warn('AI Floating Widget summary notice:', e.message);
    } finally {
      setLoadingStats(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      // Refresh messages and draft input when opening widget
      setMessages(getStoredMessages());
      const draft = localStorage.getItem(STORAGE_KEY_DRAFT);
      if (draft !== null && draft !== undefined) {
        setInputText(draft);
      }
      fetchSummary();
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, sendingChat, isOpen]);

  // Handle Speech-to-Text
  const toggleListening = () => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      toast.error("Brauzeringizda ovozli kiritish qo'llab-quvvatlanmaydi.");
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

      recognition.onerror = (e) => {
        if (e.error !== 'no-speech') {
          setIsListening(false);
        }
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognition.start();
    } catch (e) {
      setIsListening(false);
    }
  };

  // Send message with SSE streaming
  const handleSendMessage = async (customText = null) => {
    if (isListening && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch (e) {}
      setIsListening(false);
    }
    const textToSend = (customText || inputText).trim();
    if (!textToSend || sendingChat) return;

    const userMsg = {
      id: Date.now(),
      role: 'user',
      text: textToSend,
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
          message: textToSend,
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
              // ignore
            }
          }
        }
      }

      // Audio is only generated on demand when user clicks 'Eshitish' on the message
    } catch (err) {
      console.error('Chat error:', err);
      setMessages(prev => prev.map(m => m.id === aiMsgId ? {
        ...m,
        text: m.text || "Kechirasiz, ma'lumot olishda xatolik yuz berdi. Iltimos qaytadan urinib ko'ring."
      } : m));
    } finally {
      // Guarantee placeholder is NEVER left empty with spinning loader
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

  // Play audio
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

      audio.play().catch(e => console.warn('Autoplay blocked:', e));
      audio.onended = () => setPlayingAudioId(null);
      audio.onerror = () => setPlayingAudioId(null);
    } catch (e) {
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

  // Quick call to owner/saved phone
  const handleCallOwner = async () => {
    const savedPhone = localStorage.getItem(STORAGE_KEY_CALL_PHONE) || '+998337110555';
    const savedRecipient = localStorage.getItem(STORAGE_KEY_CALL_RECIPIENT) || 'Aziz aka';
    try {
      toast.loading(`📞 ${savedRecipient} (${savedPhone}) ga qo'ng'iroq yo'llanmoqda...`, { id: 'call-owner-toast' });
      const res = await api.post('/ai-voice/call', {
        phoneNumber: savedPhone,
        recipientName: savedRecipient,
        mode: 'dialogue'
      });
      toast.success(res.data.message || "Qo'ng'iroq yo'llandi!", { id: 'call-owner-toast' });
    } catch (e) {
      toast.error(e.response?.data?.error || "Qo'ng'iroq qilishda xatolik yuz berdi", { id: 'call-owner-toast' });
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

  // Open full-screen assistant page with state transfer
  const handleOpenFullScreen = () => {
    saveMessagesToStorage(messages);
    if (inputText) {
      localStorage.setItem(STORAGE_KEY_DRAFT, inputText);
    }
    setIsOpen(false);
    navigate('/owner/ai-assistant', { state: { draftText: inputText } });
  };

  const formatMoney = (sum) => {
    if (!sum) return "0 so'm";
    if (sum >= 1000000) {
      return (sum / 1000000).toFixed(1).replace('.0', '') + " mln so'm";
    }
    return (sum / 1000).toFixed(0) + " ming so'm";
  };

  const quickPrompts = [
    "Bugungi sof foyda va tushum qancha?",
    "Filiallarni tahlil qilib maslahat ber",
    "Kecha bilan solishtirganda dinamika qanday?"
  ];

  // Render text with simple bolding
  const renderMessageContent = (content) => {
    const lines = content.split('\n');
    return lines.map((line, idx) => {
      if (line.startsWith('### ')) {
        return <h5 key={idx} className="font-bold text-xs mt-2 mb-1 text-slate-900 dark:text-white">{line.replace('### ', '')}</h5>;
      }
      if (line.startsWith('* ') || line.startsWith('- ')) {
        const itemText = line.replace(/^[\*\-]\s+/, '');
        return (
          <div key={idx} className="flex items-start gap-1.5 my-0.5 text-xs">
            <span className="text-emerald-500 font-bold">•</span>
            <span>{renderFormattedInline(itemText)}</span>
          </div>
        );
      }
      if (!line.trim()) {
        return <div key={idx} className="h-1" />;
      }
      return <p key={idx} className="text-xs leading-relaxed my-0.5">{renderFormattedInline(line)}</p>;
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

  const isOwner = user && (user.role === 'owner' || user.role === 'superadmin');
  const isAIAssistantPage = location.pathname === '/owner/ai-assistant';

  if (!isOwner || isAIAssistantPage) {
    return null;
  }

  return (
    <>
      {/* 1. FLOATING ROBOT BUTTON (Bottom-Right FAB) */}
      {!isOpen && (
        <div className="fixed bottom-6 right-6 z-50">
          {/* Rounded Robot Button */}
          <div className="relative group">
            {/* Glowing animated halo */}
            <div className="absolute -inset-1 rounded-full bg-gradient-to-r from-indigo-500 via-purple-500 to-pink-500 opacity-75 blur-md group-hover:opacity-100 transition duration-300 animate-pulse pointer-events-none" />

            <button
              onClick={() => setIsOpen(true)}
              className="relative w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 border-2 border-indigo-400/60 text-white flex items-center justify-center shadow-2xl hover:scale-105 active:scale-95 transition-all cursor-pointer overflow-hidden ring-4 ring-indigo-500/20"
              title="AI CFO"
            >
              {/* Internal subtle gradient overlay */}
              <div className="absolute inset-0 bg-gradient-to-tr from-indigo-600/30 to-purple-600/30 pointer-events-none" />

              {/* Robot Icon with glowing visor */}
              <div className="relative flex flex-col items-center justify-center">
                <Bot size={28} className="text-white group-hover:text-indigo-200 transition-colors drop-shadow-[0_0_8px_rgba(99,102,241,0.8)]" />
                <span className="text-[9px] font-extrabold tracking-wider text-indigo-300 mt-0.5">AI CFO</span>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* 2. EXPANDED FLOATING AI ASSISTANT DIALOG / WIDGET */}
      {isOpen && (
        <div className="fixed bottom-4 right-3 sm:right-6 z-50 w-[95vw] sm:w-[420px] md:w-[440px] h-[620px] max-h-[88vh] rounded-3xl shadow-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
          
          {/* Header */}
          <div className="p-4 bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white flex items-center justify-between border-b border-indigo-900/40 relative">
            <div className="flex items-center gap-3">
              <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-tr from-indigo-500 to-purple-600 flex items-center justify-center text-white shadow-md ring-2 ring-indigo-400/30">
                <Bot size={22} />
              </div>
              <div>
                <h4 className="font-bold text-sm flex items-center gap-1.5">
                  Family Hotel AI CFO
                  <span className="px-1.5 py-0.2 text-[9px] font-bold bg-amber-500/20 text-amber-300 rounded border border-amber-400/30">GET</span>
                </h4>
                <p className="text-[11px] text-slate-300">
                  Jonli Moliyaviy Maslahatchi
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                onClick={handleClearChat}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white transition"
                title="Suhbatni tozalash"
              >
                <Trash2 size={15} />
              </button>
              <div
                className="px-2 py-1 rounded-xl bg-emerald-500/20 text-emerald-300 text-[11px] font-medium flex items-center gap-1"
                title="Tezkor matnli oqim. Xabarlarni eshitish uchun pastdagi 'Eshitish' tugmasini bosing."
              >
                <Zap size={13} className="text-emerald-400 fill-emerald-400" />
                <span>Tezkor</span>
              </div>
              <button
                onClick={handleOpenFullScreen}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200 transition"
                title="To'liq sahifaga o'tish (Full screen)"
              >
                <Maximize2 size={15} />
              </button>
              <button
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-red-500/40 text-slate-200 hover:text-white transition"
                title="Yopish"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          {/* KPI Strip */}
          <div className="grid grid-cols-4 gap-1.5 p-2.5 bg-slate-100/70 dark:bg-slate-800/60 border-b border-slate-200/80 dark:border-slate-800 text-[10px]">
            <div className="p-1.5 rounded-xl bg-white dark:bg-slate-800 text-center shadow-2xs">
              <span className="text-slate-500 dark:text-slate-400 block text-[9px]">Tushum</span>
              <span className="font-bold text-emerald-600 dark:text-emerald-400 truncate block">
                {formatMoney(stats?.summary?.todayTotalNetworkRevenue)}
              </span>
            </div>
            <div className="p-1.5 rounded-xl bg-white dark:bg-slate-800 text-center shadow-2xs">
              <span className="text-slate-500 dark:text-slate-400 block text-[9px]">Chiqim</span>
              <span className="font-bold text-rose-600 dark:text-rose-400 truncate block">
                {formatMoney(stats?.summary?.todayTotalExpenses || 0)}
              </span>
            </div>
            <div className="p-1.5 rounded-xl bg-white dark:bg-slate-800 text-center shadow-2xs">
              <span className="text-slate-500 dark:text-slate-400 block text-[9px]">Sof foyda</span>
              <span className="font-bold text-indigo-600 dark:text-indigo-400 truncate block">
                {formatMoney(stats?.summary?.todayNetProfit || stats?.summary?.todayTotalNetworkRevenue)}
              </span>
            </div>
            <div className="p-1.5 rounded-xl bg-white dark:bg-slate-800 text-center shadow-2xs">
              <span className="text-slate-500 dark:text-slate-400 block text-[9px]">Bandlik</span>
              <span className="font-bold text-amber-600 dark:text-amber-400 truncate block">
                {stats?.summary?.networkOccupancyRate || 0}%
              </span>
            </div>
          </div>

          {/* Quick Call Action Bar */}
          <div className="px-3 py-1.5 bg-indigo-50/50 dark:bg-indigo-950/20 border-b border-indigo-100 dark:border-indigo-950 flex items-center justify-between text-[11px]">
            <span className="text-slate-600 dark:text-slate-400 font-medium truncate max-w-[210px]">
              {localStorage.getItem(STORAGE_KEY_CALL_RECIPIENT) || 'Aziz aka'} ({localStorage.getItem(STORAGE_KEY_CALL_PHONE) || '+998 33 711 05 55'})
            </span>
            <button
              onClick={handleCallOwner}
              className="flex items-center gap-1 font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 bg-white dark:bg-slate-800 px-2 py-0.5 rounded-lg border border-indigo-200 dark:border-indigo-800 shadow-2xs transition shrink-0"
              title="Qo'ng'iroq yo'llash"
            >
              <PhoneCall size={11} />
              <span>Qo'ng'iroq</span>
            </button>
          </div>

          {/* Chat Messages */}
          <div className="flex-1 p-3.5 overflow-y-auto space-y-3 bg-slate-50/40 dark:bg-slate-900/40">
            {messages.map(msg => (
              <div
                key={msg.id}
                className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {msg.role === 'assistant' && (
                  <div className="w-6 h-6 rounded-lg bg-indigo-100 dark:bg-indigo-900/40 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0 mt-0.5">
                    <Bot size={14} />
                  </div>
                )}

                <div
                  className={`max-w-[88%] rounded-2xl p-3 shadow-2xs ${
                    msg.role === 'user'
                      ? 'bg-indigo-600 text-white rounded-tr-none'
                      : 'bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700/60 rounded-tl-none'
                  }`}
                >
                  <div>
                    {msg.text ? (
                      renderMessageContent(msg.text)
                    ) : sendingChat ? (
                      <div className="flex items-center gap-1.5 py-1 text-xs text-slate-500 dark:text-slate-400">
                        <Loader2 size={13} className="animate-spin text-indigo-500" />
                        <span>{streamStatus || "AI tahlil qilmoqda..."}</span>
                      </div>
                    ) : (
                      <div className="py-1 text-xs text-amber-600 dark:text-amber-400">
                        Javob olishda uzilish bo'ldi. Iltimos qayta so'rang.
                      </div>
                    )}
                  </div>

                  {/* Audio Play Button (shown when text is ready) */}
                  {msg.role === 'assistant' && msg.text && (
                    <div className="mt-2 pt-1.5 border-t border-slate-100 dark:border-slate-700/40 flex items-center justify-between">
                      <button
                        onClick={() => handlePlayMessageAudio(msg)}
                        disabled={loadingAudioId === msg.id}
                        className="flex items-center gap-1.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:underline disabled:opacity-50"
                      >
                        {loadingAudioId === msg.id ? (
                          <>
                            <Loader2 size={12} className="animate-spin text-indigo-500" />
                            <span>Ovoz tayyorlanmoqda...</span>
                          </>
                        ) : playingAudioId === msg.id ? (
                          <>
                            <VolumeX size={12} className="text-red-500 animate-pulse" />
                            <span>To'xtatish</span>
                          </>
                        ) : (
                          <>
                            <Volume2 size={12} className="text-emerald-500" />
                            <span>Ovozda eshitish</span>
                          </>
                        )}
                      </button>
                      <span className="text-[9px] text-slate-400">AI CFO</span>
                    </div>
                  )}
                </div>

                {msg.role === 'user' && (
                  <div className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 mt-0.5">
                    <User size={14} />
                  </div>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>

          {/* Quick Prompts Chips */}
          <div className="px-2.5 py-1.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto flex gap-1.5 no-scrollbar">
            {quickPrompts.map((q, idx) => (
              <button
                key={idx}
                onClick={() => handleSendMessage(q)}
                disabled={sendingChat}
                className="shrink-0 text-[10px] px-2.5 py-1 rounded-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400 transition"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input Footer */}
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-2">
            <button
              onClick={toggleListening}
              className={`p-2 rounded-xl transition ${
                isListening
                  ? 'bg-red-500 text-white animate-pulse'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300'
              }`}
              title={isListening ? "To'xtatish" : "Ovozda kiritish"}
            >
              {isListening ? <MicOff size={16} /> : <Mic size={16} />}
            </button>

            <input
              type="text"
              placeholder={isListening ? "Ovozingiz yozilmoqda, to'xtatish uchun mikrofonga bosing..." : "Savol yozing (masalan: Tushum qancha?)..."}
              value={inputText}
              onChange={e => setInputText(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleSendMessage()}
              disabled={sendingChat}
              className="flex-1 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl focus:outline-none focus:ring-1 focus:ring-indigo-500 text-slate-900 dark:text-white"
            />

            <button
              onClick={() => handleSendMessage()}
              disabled={!inputText.trim() || sendingChat}
              className="p-2 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-40 text-white rounded-xl transition shadow-sm"
              title="Yuborish"
            >
              <Send size={15} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
