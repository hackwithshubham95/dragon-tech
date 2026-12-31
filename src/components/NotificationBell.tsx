'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/lib/i18n';
import { useRealtimeEvents } from '@/lib/use-realtime';

interface NotificationRow {
  id: string;
  complaint_id?: string | null;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export default function NotificationBell({
  dark = false,
  isAdmin = false,
}: {
  dark?: boolean;
  isAdmin?: boolean;
}) {
  const { user } = useAuth();
  const { lang } = useI18n();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(false);

  const labels = {
    en: {
      title: 'Notifications',
      live: 'Live',
      syncing: 'Polling',
      unread: 'unread',
      readAll: 'Mark all read',
      loading: 'Loading notifications…',
      empty: 'No notifications yet.',
      open: 'Open',
    },
    mr: {
      title: 'सूचना',
      live: 'थेट',
      syncing: 'अपडेट सुरू',
      unread: 'न वाचलेल्या',
      readAll: 'सर्व वाचल्या करा',
      loading: 'सूचना लोड होत आहेत…',
      empty: 'अजून कोणतीही सूचना नाही.',
      open: 'पहा',
    },
    hi: {
      title: 'सूचनाएँ',
      live: 'लाइव',
      syncing: 'अपडेट जारी',
      unread: 'अपठित',
      readAll: 'सभी पढ़ा चिह्नित करें',
      loading: 'सूचनाएँ लोड हो रही हैं…',
      empty: 'अभी कोई सूचना नहीं है।',
      open: 'खोलें',
    },
  }[lang];

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetch('/api/notifications', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      setItems(Array.isArray(data.notifications) ? data.notifications : []);
      setUnread(Number(data.unreadCount || 0));
    } catch {
      // Non-blocking
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  // Real-time SSE listener
  const { connected } = useRealtimeEvents(
    () => {
      void load();
    },
    { enabled: Boolean(user) }
  );

  // Visibility-aware polling fallback (15s when SSE disconnected, 30s backup when connected)
  useEffect(() => {
    if (!user) return;
    const intervalMs = connected ? 30_000 : 15_000;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void load();
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [user, connected, load]);

  const markRead = async (id: string) => {
    try {
      const res = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (res.ok) {
        setItems((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)));
        setUnread((u) => Math.max(0, u - 1));
      }
    } catch {}
  };

  const markAllRead = async () => {
    try {
      const res = await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mark_all_read: true }),
      });
      if (res.ok) {
        setItems((prev) => prev.map((n) => ({ ...n, is_read: true })));
        setUnread(0);
      }
    } catch {}
  };

  if (!user) return null;

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) void load();
        }}
        aria-label="Notifications"
        title={connected ? 'Real-time notifications connected (SSE)' : 'Reconnecting notifications…'}
        className={
          dark
            ? 'relative w-9 h-9 grid place-items-center rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 text-white transition cursor-pointer'
            : 'relative w-9 h-9 grid place-items-center rounded-xl border border-line bg-white hover:border-brand-400 text-ink transition cursor-pointer'
        }
      >
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center shadow-xs">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
        <span
          className={`absolute bottom-1 right-1 w-1.5 h-1.5 rounded-full ${
            connected ? 'bg-emerald-400' : 'bg-amber-400'
          }`}
        />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-200 bg-white shadow-2xl z-50 overflow-hidden text-slate-900">
            <div className="px-3.5 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2">
              <div>
                <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                  {labels.title}
                  <span
                    className={`text-[9px] px-1.5 py-0.5 rounded-full font-bold uppercase ${
                      connected ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {connected ? labels.live : labels.syncing}
                  </span>
                </p>
                <p className="text-[10.5px] text-slate-500">{unread} {labels.unread}</p>
              </div>
              {unread > 0 && (
                <button
                  type="button"
                  onClick={markAllRead}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-orange-600 hover:underline cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" /> {labels.readAll}
                </button>
              )}
            </div>

            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
              {loading && items.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">{labels.loading}</p>
              ) : items.length === 0 ? (
                <p className="p-4 text-xs text-slate-500">{labels.empty}</p>
              ) : (
                items.slice(0, 20).map((n) => (
                  <div
                    key={n.id}
                    onClick={() => !n.is_read && void markRead(n.id)}
                    className={`p-3 text-xs transition cursor-pointer hover:bg-slate-50 ${
                      n.is_read ? 'bg-white' : 'bg-orange-50/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-slate-900 leading-snug">{n.title}</p>
                      {!n.is_read && <span className="w-2 h-2 rounded-full bg-orange-600 shrink-0 mt-1" />}
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5 leading-snug">{n.message}</p>
                    <div className="flex items-center justify-between mt-1.5 text-[10px] text-slate-400">
                      <span>{new Date(n.created_at).toLocaleString('en-IN')}</span>
                      {n.complaint_id && (
                        <Link
                          href={isAdmin ? `/admin/case/${n.complaint_id}` : `/g/${n.complaint_id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpen(false);
                          }}
                          className="inline-flex items-center gap-1 text-orange-600 font-bold hover:underline"
                        >
                          {labels.open} <ExternalLink className="w-3 h-3" />
                        </Link>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
