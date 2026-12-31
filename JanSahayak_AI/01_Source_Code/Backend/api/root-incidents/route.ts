// JanSahayak AI - Root Incidents & Duplicate Cluster API (Agent 04: No Silent Drops)
// GET: Lists clustered Root Incidents, single ?id= details, or ?scanText= multi-factor detection
// POST: Runs multi-factor clustering or cascades status updates to ALL linked citizen tokens.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { DuplicateService } from '@/lib/services/duplicate-service';
import { SecurityGuard } from '@/lib/security';
import { requireMutableStaff, requireStaff } from '@/lib/server-auth';
import { createCorrelationId, flushAgentTraces, traceAgentStep } from '@/lib/observability/agent-tracer';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const department_id = searchParams.get('department_id');
    const id = searchParams.get('id');
    const scanText = searchParams.get('scanText');
    const scanCategory = searchParams.get('category') || 'Water Supply';
    const scanLocation = searchParams.get('location') || '';

    if (id) {
      const incident = await prisma.rootIncident.findFirst({
        where: { OR: [{ id }, { incident_code: id }] },
        include: {
          department: { select: { id: true, name: true, code: true, description: true, is_active: true } },
          zone: true,
          complaints: {
            include: {
              citizen: { select: { name: true, phone: true } },
              assigned_officer: {
                select: {
                  id: true,
                  designation: true,
                  badge_no: true,
                  user: { select: { name: true } },
                },
              },
              events: { orderBy: { created_at: 'desc' }, take: 5 },
            },
            orderBy: { created_at: 'asc' },
          },
        },
      });
      if (!incident) {
        return NextResponse.json({ error: 'Root incident not found' }, { status: 404 });
      }
      const reviews = await prisma.duplicateCandidateReview.findMany({
        where: { root_incident_id: incident.id },
        include: {
          source_complaint: { select: { complaint_id: true } },
          candidate_complaint: { select: { complaint_id: true } },
        },
      });
      const canViewSensitive = SecurityGuard.canAccessSensitiveDetails(auth.user, true);
      const sanitizedIncident = canViewSensitive
        ? incident
        : {
            ...incident,
            complaints: incident.complaints.map((c) =>
              SecurityGuard.isSensitiveComplaintRecord(c)
                ? SecurityGuard.redactSensitivePrismaComplaint(c)
                : c
            ),
          };
      return NextResponse.json({ success: true, incident: sanitizedIncident, reviews });
    }

    const where: any = {};
    if (department_id && department_id !== 'ALL') {
      where.department_id = department_id;
    }

    const incidents = await prisma.rootIncident.findMany({
      where,
      include: {
        department: { select: { id: true, name: true, code: true, description: true, is_active: true } },
        zone: true,
        complaints: {
          include: {
            citizen: { select: { name: true, phone: true } },
            assigned_officer: {
              select: {
                id: true,
                designation: true,
                badge_no: true,
                user: { select: { name: true } },
              },
            },
          },
          orderBy: { created_at: 'asc' },
        },
      },
      orderBy: { created_at: 'desc' },
    });

    let liveScan = null;
    if (scanText) {
      liveScan = await DuplicateService.detectDuplicates({
        department_id: department_id || 'ALL',
        category: scanCategory,
        location: scanLocation,
        description: scanText,
      });
    }

    const canViewSensitive = SecurityGuard.canAccessSensitiveDetails(auth.user, true);
    const sanitizedIncidents = canViewSensitive
      ? incidents
      : incidents.map((inc) => ({
          ...inc,
          complaints: inc.complaints.map((c) =>
            SecurityGuard.isSensitiveComplaintRecord(c)
              ? SecurityGuard.redactSensitivePrismaComplaint(c)
              : c
          ),
        }));

    return NextResponse.json({
      success: true,
      incidents: sanitizedIncidents,
      total: sanitizedIncidents.length,
      liveScan,
    });
  } catch (error: any) {
    console.error('Root incidents fetch error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = requireMutableStaff(req);
    if ('response' in auth) return auth.response;

    const body = await req.json();
    const { action } = body;

    if (action === 'DETECT_CLUSTER') {
      const correlationId = createCorrelationId('DUP');
      const result = await traceAgentStep(
        {
          traceName: 'Agent04_DetectCluster',
          runType: 'tool',
          fromAgent: 'AGENTS_HUB',
          toAgent: 'AGENT_04',
          correlationId,
        },
        { category: body.category, location: body.location },
        () =>
          DuplicateService.detectDuplicates({
            department_id: body.department_id || 'ALL',
            category: body.category || 'Water Supply',
            location: body.location || '',
            description: body.description || '',
            timeWindowDays: Number(body.timeWindowDays) || 14,
          })
      );
      return NextResponse.json({ success: true, trace_id: correlationId, result });
    }

    if (action === 'CASCADE_UPDATE') {
      const correlationId = createCorrelationId('CASCADE');
      const { rootIncidentId, incidentStatus, updateMessage, actorId } = body;
      if (!rootIncidentId || !updateMessage) {
        return NextResponse.json({ error: 'rootIncidentId and updateMessage are required' }, { status: 400 });
      }
      const res = await traceAgentStep(
        {
          traceName: 'Agent04_CascadeNoSilentDrops',
          runType: 'tool',
          fromAgent: 'AGENT_04',
          toAgent: 'CITIZEN_NOTIFICATIONS',
          correlationId,
        },
        { rootIncidentId, incidentStatus },
        () =>
          DuplicateService.cascadeUpdateRootIncident({
            rootIncidentId,
            incidentStatus,
            updateMessage,
            actorId,
          })
      );
      return NextResponse.json({ success: true, trace_id: correlationId, ...res });
    }

    return NextResponse.json({ error: 'Unsupported action. Use DETECT_CLUSTER or CASCADE_UPDATE.' }, { status: 400 });
  } catch (error: any) {
    console.error('Root incidents POST error:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  } finally {
    await flushAgentTraces();
  }
}
