import React, { useState, useEffect, useRef } from 'react';
import { Bell, Check, Info } from 'lucide-react';
import api from '../../lib/api';
import { format } from 'date-fns';
import { uz } from 'date-fns/locale';
import toast from 'react-hot-toast';
import { io } from 'socket.io-client';
import { useAuth } from '../../contexts/AuthContext';

export default function NotificationBell() {
  const { user } = useAuth();
  const [notifications, setNotifications] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef(null);

  const fetchNotifications = async () => {
    if (!user) return;
    try {
      const res = await api.get('/notifications');
      if (res.data.success) {
        setNotifications(res.data.data);
      }
    } catch (err) {
      // Quiet fail on network
    }
  };

  useEffect(() => {
    fetchNotifications();

    // Socket.io real-time connection
    const socket = io();
    socket.on('new_notification', (data) => {
      if (!data?.userId || data.userId === user?.id) {
        if (data?.userId === user?.id && data?.title) {
          toast(data.title, {
            icon: data.type === 'admin_expense' ? '💸' : '🔔',
            duration: 5000,
          });
        }
        fetchNotifications();
      }
    });
    socket.on('notifications_read', (data) => {
      if (!data?.userId || data.userId === user?.id) {
        fetchNotifications();
      }
    });

    const handleFocus = () => {
      if (!document.hidden) {
        fetchNotifications();
      }
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      socket.disconnect();
      window.removeEventListener('focus', handleFocus);
    };
  }, [user?.id]);

  // Tashqariga bosilganda yopish
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const unreadCount = notifications.filter(n => !n.isRead).length;

  const markAsRead = async (id) => {
    try {
      const res = await api.put(`/notifications/${id}/read`);
      if (res.data.success) {
        setNotifications(prev => prev.map(n => (n.id === id ? { ...n, isRead: true } : n)));
      }
    } catch (err) {
      // Quiet fail
    }
  };

  const markAllAsRead = async () => {
    try {
      const res = await api.put('/notifications/read-all');
      if (res.data.success) {
        setNotifications(notifications.map(n => ({ ...n, isRead: true })));
      }
    } catch (err) {
      toast.error('Xatolik yuz berdi');
    }
  };

  const handleToggleOpen = () => {
    const nextState = !isOpen;
    setIsOpen(nextState);
    if (nextState) {
      fetchNotifications();
    }
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button 
        onClick={handleToggleOpen}
        className={`relative p-2 rounded-xl transition-all duration-200 cursor-pointer ${
          unreadCount > 0
            ? 'text-amber-300 bg-amber-500/15 ring-1 ring-amber-400/40 hover:bg-amber-500/25 hover:text-amber-200'
            : 'text-slate-300 hover:text-white hover:bg-slate-700/50'
        }`}
        title={unreadCount > 0 ? `${unreadCount} ta o'qilmagan xabar` : 'Xabarlar'}
      >
        <Bell size={20} className={unreadCount > 0 ? 'animate-pulse' : ''} />
        {unreadCount > 0 && (
          <>
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-red-500 rounded-full animate-ping opacity-75 pointer-events-none" />
            <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center border border-[#1a2a3a] tabular-nums">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          </>
        )}
      </button>

      {isOpen && (
        <div className="absolute top-full right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-2xl border border-slate-200 z-50 overflow-hidden transform origin-top-right transition-all">
          <div className="p-4 bg-slate-50 border-b border-slate-100 flex justify-between items-center">
            <h3 className="font-bold text-slate-800">Xabarlar</h3>
            {unreadCount > 0 && (
              <button 
                onClick={markAllAsRead}
                className="text-xs text-primary-600 hover:text-primary-700 font-medium flex items-center gap-1 bg-primary-50 px-2 py-1 rounded-lg"
              >
                <Check size={14} /> Barchasini o'qish
              </button>
            )}
          </div>
          
          <div className="max-h-[400px] overflow-y-auto custom-scrollbar">
            {notifications.length === 0 ? (
              <div className="p-8 text-center text-slate-400">
                <Bell size={32} className="mx-auto mb-3 opacity-20" />
                <p className="text-sm">Yangi xabarlar yo'q</p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {notifications.map(notif => (
                  <div
                    key={notif.id}
                    onClick={() => { if (!notif.isRead) markAsRead(notif.id); }}
                    className={`p-4 transition-colors ${!notif.isRead ? 'bg-blue-50/40 hover:bg-blue-50/70 cursor-pointer' : 'hover:bg-slate-50'}`}
                  >
                    <div className="flex gap-3">
                      <div className={`mt-1.5 w-2 h-2 rounded-full flex-shrink-0 ${!notif.isRead ? 'bg-primary-500' : 'bg-transparent'}`} />
                      <div className="min-w-0 flex-1">
                        <h4 className={`text-sm ${!notif.isRead ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                          {notif.title}
                        </h4>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed whitespace-pre-line break-words">
                          {notif.message}
                        </p>
                        <div className="flex items-center justify-between gap-2 mt-2">
                          <p className="text-[10px] text-slate-400">
                            {format(new Date(notif.createdAt), 'd MMM HH:mm', { locale: uz })}
                          </p>
                          {!notif.isRead && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                markAsRead(notif.id);
                              }}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-2 py-0.5 rounded-md transition-colors cursor-pointer"
                            >
                              <Check size={12} /> O'qildi
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
