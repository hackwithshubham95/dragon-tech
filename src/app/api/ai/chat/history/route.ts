// JanSahayak AI - Per-Account-Email Real-Time Chatbot History API
// Strictly scoped to the authenticated session user's normalized email address.
// Never trusts client-supplied emails or user IDs, enforces 48h TTL, and degrades
// cleanly if the chat_conversations migration has not yet been applied.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireAuth } from '@/lib/server-auth';
import {
  isChatSessionExpired,
  isMissingChatTableError,
  normalizeChatAccountEmail,
} from '@/lib/chat-history';

export const dynamic = 'force-dynamic';

const MAX_MESSAGES = 120;
const MAX_JSON_BYTES = 250_000;

function sanitizeMessages(raw: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(raw)) return [];
  const allowedKeys = new Set([
    'id',
    'role',
    'content',
    'timestamp',
    'aiMeta',
    'structuredDraft',
    'confirmedTicket',
    'trackedComplaint',
    'quickReplies',
  ]);
  const out: Array<Record<string, unknown>> = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (rec.id === 'welcome-msg') continue;
    if (rec.role !== 'user' && rec.role !== 'assistant') continue;
    const clean: Record<string, unknown> = {};
    for (const k of allowedKeys) {
      if (rec[k] !== undefined) clean[k] = rec[k];
    }
    out.push(clean);
  }
  return out.slice(-MAX_MESSAGES);
}

export async function GET(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  const accountEmail = normalizeChatAccountEmail(auth.user.email);
  if (!accountEmail) {
    return NextResponse.json({
      synced: false,
      reason: 'NO_ACCOUNT_EMAIL',
      accountEmail: null,
      createdAt: null,
      updatedAt: null,
      messages: [],
    });
  }

  const sinceRaw = req.nextUrl.searchParams.get('since');
  const sinceMs = sinceRaw ? Number(sinceRaw) : 0;

  try {
    const row = await (prisma as any).chatConversation.findUnique({
      where: { account_email: accountEmail },
    });

    if (!row) {
      return NextResponse.json({
        synced: true,
        accountEmail,
        createdAt: null,
        updatedAt: null,
        messages: [],
      });
    }

    const createdAtMs = new Date(row.session_created_at).getTime();
    const updatedAtMs = new Date(row.updated_at).getTime();

    if (isChatSessionExpired(createdAtMs)) {
      await (prisma as any).chatConversation
        .delete({ where: { account_email: accountEmail } })
        .catch(() => {});
      return NextResponse.json({
        synced: true,
        expired: true,
        accountEmail,
        createdAt: null,
        updatedAt: null,
        messages: [],
      });
    }

    if (Number.isFinite(sinceMs) && sinceMs > 0 && updatedAtMs <= sinceMs) {
      return NextResponse.json({
        synced: true,
        unchanged: true,
        accountEmail,
        createdAt: createdAtMs,
        updatedAt: updatedAtMs,
      });
    }

    let messages: Array<Record<string, unknown>> = [];
    try {
      messages = sanitizeMessages(JSON.parse(row.messages_json || '[]'));
    } catch {
      messages = [];
    }

    return NextResponse.json({
      synced: true,
      accountEmail,
      createdAt: createdAtMs,
      updatedAt: updatedAtMs,
      messages,
    });
  } catch (err) {
    if (isMissingChatTableError(err)) {
      return NextResponse.json({
        synced: false,
        reason: 'TABLE_NOT_MIGRATED',
        accountEmail,
        createdAt: null,
        updatedAt: null,
        messages: null,
      });
    }
    return NextResponse.json({ error: 'Failed to load chat history' }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  const accountEmail = normalizeChatAccountEmail(auth.user.email);
  if (!accountEmail) {
    return NextResponse.json({ synced: false, reason: 'NO_ACCOUNT_EMAIL' }, { status: 200 });
  }

  let body: any = null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  const sanitized = sanitizeMessages(body?.messages);
  if (sanitized.length === 0) {
    return NextResponse.json({ synced: true, accountEmail, cleared: false, messages: [] });
  }

  const serialized = JSON.stringify(sanitized);
  if (serialized.length > MAX_JSON_BYTES) {
    return NextResponse.json(
      { error: 'Chat history payload exceeds maximum allowed size.' },
      { status: 413 }
    );
  }

  const now = new Date();
  const nowMs = now.getTime();
  const clientCreatedAt =
    typeof body?.createdAt === 'number' && !isChatSessionExpired(body.createdAt, nowMs)
      ? new Date(body.createdAt)
      : now;
  const clientUpdatedAt =
    typeof body?.updatedAt === 'number' && Number.isFinite(body.updatedAt) ? body.updatedAt : 0;

  try {
    const existing = await (prisma as any).chatConversation.findUnique({
      where: { account_email: accountEmail },
    });

    if (existing) {
      const existingCreatedMs = new Date(existing.session_created_at).getTime();
      const existingUpdatedMs = new Date(existing.updated_at).getTime();
      const expired = isChatSessionExpired(existingCreatedMs, nowMs);

      // Guard against stale tabs/devices overwriting newer messages
      if (!expired && clientUpdatedAt > 0 && existingUpdatedMs > clientUpdatedAt) {
        let latestMessages: Array<Record<string, unknown>> = [];
        try {
          latestMessages = sanitizeMessages(JSON.parse(existing.messages_json || '[]'));
        } catch {}
        return NextResponse.json({
          synced: true,
          conflict: true,
          accountEmail,
          createdAt: existingCreatedMs,
          updatedAt: existingUpdatedMs,
          messages: latestMessages,
        });
      }

      const updated = await (prisma as any).chatConversation.update({
        where: { account_email: accountEmail },
        data: {
          user_id: auth.user.id,
          messages_json: serialized,
          session_created_at: expired ? clientCreatedAt : existing.session_created_at,
          updated_at: now,
        },
      });

      return NextResponse.json({
        synced: true,
        accountEmail,
        createdAt: new Date(updated.session_created_at).getTime(),
        updatedAt: new Date(updated.updated_at).getTime(),
        messages: sanitized,
      });
    }

    const created = await (prisma as any).chatConversation.create({
      data: {
        account_email: accountEmail,
        user_id: auth.user.id,
        messages_json: serialized,
        session_created_at: clientCreatedAt,
        updated_at: now,
      },
    });

    return NextResponse.json({
      synced: true,
      accountEmail,
      createdAt: new Date(created.session_created_at).getTime(),
      updatedAt: new Date(created.updated_at).getTime(),
      messages: sanitized,
    });
  } catch (err) {
    if (isMissingChatTableError(err)) {
      return NextResponse.json({
        synced: false,
        reason: 'TABLE_NOT_MIGRATED',
        accountEmail,
      });
    }
    return NextResponse.json({ error: 'Failed to save chat history' }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const auth = requireAuth(req);
  if ('response' in auth) return auth.response;

  const accountEmail = normalizeChatAccountEmail(auth.user.email);
  if (!accountEmail) {
    return NextResponse.json({ synced: false, reason: 'NO_ACCOUNT_EMAIL' });
  }

  try {
    await (prisma as any).chatConversation.deleteMany({
      where: { account_email: accountEmail },
    });
    return NextResponse.json({ synced: true, cleared: true, accountEmail });
  } catch (err) {
    if (isMissingChatTableError(err)) {
      return NextResponse.json({
        synced: false,
        reason: 'TABLE_NOT_MIGRATED',
        accountEmail,
      });
    }
    return NextResponse.json({ error: 'Failed to clear chat history' }, { status: 500 });
  }
}
