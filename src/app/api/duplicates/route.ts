// JanSahayak AI - Agent 04: Duplicate Detection & Root Incident API
// Provides multi-factor duplicate analysis, root incident overview, and authorized match review.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DuplicateService } from '@/lib/services/duplicate-service';
import { SecurityGuard } from '@/lib/security';
import { requireMutableStaff, requireStaff } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id');
    const complaintId = searchParams.get('complaint_id');

    if (complaintId) {
      const target = await prisma.complaint.findFirst({
        where: { OR: [{ id: complaintId }, { complaint_id: complaintId }] },
      });
      if (!target) {
        return NextResponse.json({ error: 'Complaint not found' }, { status: 404 });
      }
      if (
        SecurityGuard.isSensitiveComplaintRecord(target) &&
        !SecurityGuard.canAccessSensitiveDetails(auth.user, true)
      ) {
        return NextResponse.json(
          { error: 'Forbidden: Sensitive duplicate analysis restricted to Supervisor, Senior Officer, or Admin.' },
          { status: 403 }
        );
      }
      const analysis = await DuplicateService.detectDuplicates({
        department_id: target.department_id,
        category: target.category,
        location: target.location,
        description: target.description,
        latitude: target.latitude,
        longitude: target.longitude,
        currentComplaintId: target.id,
      });
      return NextResponse.json({ success: true, complaint_id: target.complaint_id, analysis });
    }

    const incWhere: any = {};
    if (department_id && department_id !== 'ALL') {
      incWhere.department_id = department_id;
    }

    const [incidents, candidateReviews] = await Promise.all([
      prisma.rootIncident.findMany({
        where: incWhere,
        include: {
          department: { select: { id: true, name: true, code: true } },
          zone: { select: { id: true, name: true } },
          complaints: {
            select: {
              id: true,
              complaint_id: true,
              category: true,
              location: true,
              status: true,
              urgency: true,
              priority: true,
              sensitive_flag: true,
              identity_protection_flag: true,
              created_at: true,
              sla_deadline: true,
              department: { select: { name: true, code: true } },
              assigned_officer: { include: { user: { select: { name: true } } } },
            },
            orderBy: { created_at: 'asc' },
          },
        },
        orderBy: { created_at: 'desc' },
      }),
      prisma.duplicateCandidateReview.findMany({
        where:
          department_id && department_id !== 'ALL'
            ? { source_complaint: { department_id } }
            : undefined,
        include: {
          source_complaint: {
            select: {
              id: true,
              complaint_id: true,
              category: true,
              location: true,
              status: true,
              created_at: true,
              department: { select: { name: true, code: true } },
            },
          },
          candidate_complaint: {
            select: {
              id: true,
              complaint_id: true,
              category: true,
              location: true,
              status: true,
              created_at: true,
            },
          },
        },
        orderBy: { created_at: 'desc' },
        take: 40,
      }),
    ]);

    const canViewSensitive = SecurityGuard.canAccessSensitiveDetails(auth.user, true);
    const enrichedIncidents = incidents.map((inc) => {
      const visibleComplaints = canViewSensitive
        ? inc.complaints
        : inc.complaints.map((c) =>
            SecurityGuard.isSensitiveComplaintRecord(c)
              ? SecurityGuard.redactSensitivePrismaComplaint(c)
              : c
          );
      const dates = visibleComplaints.map((c) => new Date(c.created_at).getTime()).sort((a, b) => a - b);
      return {
        ...inc,
        complaints: visibleComplaints,
        related_count: visibleComplaints.length,
        first_reported_at: dates.length ? new Date(dates[0]).toISOString() : inc.created_at,
        most_recent_report_at: dates.length ? new Date(dates[dates.length - 1]).toISOString() : inc.created_at,
      };
    });

    return NextResponse.json({
      success: true,
      incidents: enrichedIncidents,
      candidate_reviews: candidateReviews,
      summary: {
        total_root_incidents: enrichedIncidents.length,
        total_clustered_complaints: enrichedIncidents.reduce((acc, i) => acc + i.complaints.length, 0),
        pending_reviews: candidateReviews.filter((r) => r.status === 'PENDING_REVIEW').length,
      },
    });
  } catch (error: any) {
    console.error('Duplicate intelligence GET error:', error);
    return NextResponse.json({ error: error.message || 'Failed to fetch duplicates' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireMutableStaff(req);
    if ('response' in auth) return auth.response;
    const sessionUser = auth.user;

    const body = await req.json();
    const { action } = body;

    if (action === 'REVIEW') {
      const { reviewId, decision, notes } = body;
      if (!reviewId || !['CONFIRMED_DUPLICATE', 'MARKED_SEPARATE'].includes(decision)) {
        return NextResponse.json(
          { error: 'reviewId and valid decision (CONFIRMED_DUPLICATE | MARKED_SEPARATE) are required.' },
          { status: 400 }
        );
      }

      const result = await DuplicateService.reviewDuplicateCandidate({
        reviewId,
        decision,
        reviewerId: sessionUser.id,
        notes,
      });

      return NextResponse.json({ success: true, ...result });
    }

    if (action === 'SCAN_ACTIVE') {
      const recent = await prisma.complaint.findMany({
        where: { status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] } },
        orderBy: { created_at: 'desc' },
        take: 20,
      });

      let flagged = 0;
      for (const c of recent) {
        const res = await DuplicateService.detectDuplicates({
          department_id: c.department_id,
          category: c.category,
          location: c.location,
          description: c.description,
          latitude: c.latitude,
          longitude: c.longitude,
          currentComplaintId: c.id,
        });
        const allCands = [...res.matched_complaints, ...res.uncertain_candidates];
        if (allCands.length > 0) {
          await DuplicateService.recordUncertainCandidatesForReview({
            complaintId: c.id,
            candidates: allCands,
          });
          flagged += allCands.length;
        }
      }

      return NextResponse.json({
        success: true,
        scanned: recent.length,
        candidates_recorded: flagged,
      });
    }

    return NextResponse.json({ error: 'Unsupported action. Use REVIEW or SCAN_ACTIVE.' }, { status: 400 });
  } catch (error: any) {
    console.error('Duplicate intelligence POST error:', error);
    return NextResponse.json({ error: error.message || 'Duplicate action failed' }, { status: 500 });
  }
}
