'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useAuth } from '@/context/AuthContext';
import { Bell, CheckCheck, Clock, FileText, ArrowRight } from 'lucide-react';

interface NotificationItem {
  id: string;
  complaint_id?: string;
  title: string;
  message: string;
  is_read: boolean;
  sent_at: string;
  complaint?: { complaint_id: string } | null;
}

export default function NotificationsPage() {
  const { user, refreshUnread } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchNotifications = async () => {
    setLoading(true);
    try {
      const url = user?.id ? `/api/notifications?user_id=${user.id}` : '/api/notifications';
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
      }
    } catch (e) {
      console.error('Failed to load notifications', e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNotifications();
  }, [user]);

  const markAllRead = async () => {
    try {
      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user_id: user?.id, mark_all_read: true }),
      });
      refreshUnread();
      fetchNotifications();
    } catch (e) {
      console.error('Error marking all as read', e);
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 text-slate-800 text-xs font-bold mb-1">
            <Bell className="w-3.5 h-3.5 text-slate-600" />
            सूचना केंद्र
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            Citizen Notifications • सूचना व संदेश
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Real-time status updates, assignment alerts, and resolution notices
          </p>
        </div>

        <button
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 text-xs font-semibold"
        >
          <CheckCheck className="w-4 h-4 text-emerald-600" />
          Mark All Read
        </button>
      </div>

      {loading ? (
        <div className="text-center py-16 bg-white rounded-xl border border-slate-200">
          <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-orange-500 border-t-transparent" />
          <p className="text-xs text-slate-500 mt-2 font-medium">Loading alerts...</p>
        </div>
      ) : notifications.length === 0 ? (
        <div className="text-center py-16 bg-white rounded-xl border border-slate-200 p-6 space-y-2">
          <p className="text-sm font-bold text-slate-700">No notifications at present</p>
          <p className="text-xs text-slate-500">You will receive alerts when your grievances make progress.</p>
        </div>
      ) : (
        <div className="space-y-3">
          {notifications.map((notif) => (
            <div
              key={notif.id}
              className={`p-4 rounded-xl border transition flex items-start justify-between gap-3 ${
                notif.is_read
                  ? 'bg-white border-slate-200'
                  : 'bg-orange-50/60 border-orange-200 shadow-2xs'
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-900 text-sm">{notif.title}</span>
                  {!notif.is_read && (
                    <span className="w-2 h-2 rounded-full bg-orange-600 animate-pulse" />
                  )}
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">{notif.message}</p>
                <div className="flex items-center gap-2 text-[11px] text-slate-400 pt-1">
                  <Clock className="w-3 h-3" />
                  <span>
                    {new Date(notif.sent_at).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
              </div>

              {notif.complaint_id && (
                <Link
                  href={`/citizen/complaints/${notif.complaint_id}`}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shrink-0 flex items-center gap-1"
                >
                  <span>View Case</span>
                  <ArrowRight className="w-3 h-3" />
                </Link>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

