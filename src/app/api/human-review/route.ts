// JanSahayak AI - Human Review Queue Endpoint
// Lists complaints requiring human oversight (low confidence, sensitive enforcement, safety hazards, town-planning).

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { RagCaseMemoryService } from '@/lib/services/rag-service';
import { SecurityGuard } from '@/lib/security';
import { requireStaff } from '@/lib/server-auth';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id');
    const status = searchParams.get('status') || 'PENDING';

    const where: any = {};
    if (status && status !== 'ALL') {
      where.status = status;
    }
    if (department_id && department_id !== 'ALL') {
      where.complaint = { department_id };
    }

    const includeRelations = {
      department: { select: { id: true, name: true, code: true, description: true, is_active: true } },
      zone: true,
      citizen: { select: { id: true, name: true, phone: true, email: true } },
      events: { take: 5, orderBy: { created_at: 'desc' as const } },
      evidence: true,
    };

    const reviews = await prisma.humanReview.findMany({
      where,
      include: {
        complaint: {
          include: includeRelations,
        },
        reviewer: { select: { id: true, name: true, role: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    // Read-only union: also include complaints in HUMAN_REVIEW_REQUIRED that lack an open PENDING HumanReview row
    const seenComplaintIds = new Set(reviews.map((r) => r.complaint_id));
    let fallbackEntries: any[] = [];
    if (!status || status === 'PENDING' || status === 'ALL') {
      const fallbackWhere: any = {
        status: 'HUMAN_REVIEW_REQUIRED',
        human_reviews: { none: { status: 'PENDING' } },
      };
      if (department_id && department_id !== 'ALL') {
        fallbackWhere.department_id = department_id;
      }

      const unlinkedComplaints = await prisma.complaint.findMany({
        where: fallbackWhere,
        include: includeRelations,
        orderBy: { created_at: 'desc' },
      });

      fallbackEntries = unlinkedComplaints
        .filter((c) => !seenComplaintIds.has(c.id))
        .map((c) => ({
          id: c.id,
          complaint_id: c.id,
          review_reason: c.identity_protection_flag
            ? 'Identity-hiding case awaiting human review (fallback status entry)'
            : c.sensitive_flag
              ? 'Sensitive policy case awaiting human review (fallback status entry)'
              : 'Complaint in HUMAN_REVIEW_REQUIRED awaiting review (fallback status entry)',
          status: 'PENDING',
          reviewer_id: null,
          findings: null,
          recommendation: null,
          reviewed_at: null,
          created_at: c.created_at,
          complaint: c,
          reviewer: null,
          synthetic_review: true,
          missing_human_review_task: true,
        }));
    }

    const combined = [...reviews, ...fallbackEntries].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );

    const canViewSensitive = SecurityGuard.canAccessSensitiveDetails(auth.user, true);

    // Augment with RAG historical cases for quick reviewer decision support
    const augmentedReviews = await Promise.all(
      combined.map(async (r) => {
        if (SecurityGuard.isSensitiveComplaintRecord(r.complaint) && !canViewSensitive) {
          return {
            ...r,
            review_reason: 'Restricted sensitive case — Supervisor, Senior Officer, or Admin review required.',
            findings: null,
            recommendation: null,
            reviewer: null,
            complaint: SecurityGuard.redactSensitivePrismaComplaint(r.complaint),
            ai_extracted: null,
            historical_precedents: [],
            sensitive_redacted: true,
          };
        }

        const isProtectedComplaint = SecurityGuard.isSensitiveComplaintRecord(r.complaint);
        let historicalPrecedents: any[] = [];
        if (!isProtectedComplaint) {
          try {
            historicalPrecedents = await RagCaseMemoryService.searchSimilarCases({
              text: r.complaint.description,
              category: r.complaint.category,
              location: r.complaint.location,
              limit: 3,
            });
          } catch (e) {
            // ignore
          }
        }

        let aiExtracted: any = null;
        if (r.complaint.ai_extracted_json) {
          try {
            aiExtracted = JSON.parse(r.complaint.ai_extracted_json);
          } catch (e) {}
        }

        if (isProtectedComplaint) {
          try {
            historicalPrecedents = await RagCaseMemoryService.searchSimilarCases({
              text: r.complaint.description,
              category: r.complaint.category,
              location: r.complaint.identity_protection_flag ? '' : r.complaint.location,
              limit: 3,
              isProtected: true,
              skipAudit: true,
            });
          } catch (e) {
            // ignore
          }
          const maskedAiExtracted =
            aiExtracted && typeof aiExtracted === 'object'
              ? Object.fromEntries(
                  Object.entries(aiExtracted).map(([k, v]) => {
                    if (/citizen|phone|email|mobile|contact|full_name/i.test(k)) return [k, '[REDACTED]'];
                    if (r.complaint.identity_protection_flag && /location|address|landmark/i.test(k)) {
                      return [k, '[REDACTED — Protected location]'];
                    }
                    return [k, typeof v === 'string' ? SecurityGuard.redactPiiText(v) : v];
                  })
                )
              : null;
          return {
            ...r,
            review_reason: r.review_reason ? SecurityGuard.redactPiiText(r.review_reason) : r.review_reason,
            findings: r.findings ? SecurityGuard.redactPiiText(r.findings) : r.findings,
            recommendation: r.recommendation ? SecurityGuard.redactPiiText(r.recommendation) : r.recommendation,
            complaint: SecurityGuard.maskSensitivePrismaForAuthorizedScreen(r.complaint),
            ai_extracted: maskedAiExtracted,
            historical_precedents: historicalPrecedents,
          };
        }

        return {
          ...r,
          ai_extracted: aiExtracted,
          historical_precedents: historicalPrecedents,
        };
      })
    );

    return NextResponse.json({
      success: true,
      reviews: augmentedReviews,
      total: augmentedReviews.length,
    });
  } catch (error: any) {
    console.error('Human review list error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
