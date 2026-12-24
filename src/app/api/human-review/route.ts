// JanSahayak AI - Human Review Queue Endpoint
// Lists complaints requiring human oversight (low confidence, sensitive enforcement, safety hazards, town-planning).

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { RagCaseMemoryService } from '@/lib/services/rag-service';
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

    const reviews = await prisma.humanReview.findMany({
      where,
      include: {
        complaint: {
          include: {
            department: true,
            zone: true,
            citizen: { select: { id: true, name: true, phone: true, email: true } },
            events: { take: 5, orderBy: { created_at: 'desc' } },
            evidence: true,
          },
        },
        reviewer: { select: { id: true, name: true, role: true } },
      },
      orderBy: { created_at: 'desc' },
    });

    // Augment with RAG historical cases for quick reviewer decision support
    const augmentedReviews = await Promise.all(
      reviews.map(async (r) => {
        let historicalPrecedents: any[] = [];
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

        let aiExtracted = null;
        if (r.complaint.ai_extracted_json) {
          try {
            aiExtracted = JSON.parse(r.complaint.ai_extracted_json);
          } catch (e) {}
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
      total: reviews.length,
    });
  } catch (error: any) {
    console.error('Human review list error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
