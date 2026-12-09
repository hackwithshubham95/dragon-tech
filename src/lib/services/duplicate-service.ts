// JanSahayak AI - Duplicate & Incident Grouping Service (Agent 04: No Silent Drops)
// Uses multi-factor semantic, geographic, and temporal clustering to group related complaints
// into a unified RootIncident (e.g. INC-1001) while strictly preserving every citizen's
// individual tracking reference number and sending individual status updates.

import { prisma } from '@/lib/prisma';

export interface DuplicateDetectionResult {
  has_duplicates: boolean;
  confidence: number;
  time_window_days: number;
  matched_complaints: Array<{
    id: string;
    complaint_id: string;
    category: string;
    location: string;
    status: string;
    created_at: Date;
    similarity_score: number;
    factor_breakdown: {
      semantic_score: number;
      geo_score: number;
      temporal_score: number;
    };
  }>;
  historical_duplicates?: Array<{
    grievance_id: string;
    category: string;
    location: string;
    status: string;
    submission_date: Date | null;
    similarity_score: number;
    data_origin: string;
  }>;
  existing_root_incident: {
    id: string;
    incident_code: string;
    title: string;
  } | null;
  recommendation: 'GROUP_UNDER_ROOT_INCIDENT' | 'FLAG_AS_POTENTIAL_DUPLICATE' | 'STANDALONE_NEW_CASE';
  no_silent_drops_guarantee: string;
}

export class DuplicateService {
  /**
   * Multi-factor duplicate clustering across active complaints & 800-row mock_grievance_history.
   */
  static async detectDuplicates(params: {
    department_id: string;
    category: string;
    location: string;
    description: string;
    currentComplaintId?: string;
    timeWindowDays?: number;
  }): Promise<DuplicateDetectionResult> {
    const {
      department_id,
      category,
      location,
      description,
      currentComplaintId,
      timeWindowDays = 14,
    } = params;

    const cutoff = new Date(Date.now() - timeWindowDays * 24 * 60 * 60 * 1000);

    const whereClause: any = {
      created_at: { gte: cutoff },
      status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
      ...(currentComplaintId ? { id: { not: currentComplaintId } } : {}),
    };
    if (department_id && department_id !== 'ALL') {
      whereClause.department_id = department_id;
    }

    const candidates = await prisma.complaint.findMany({
      where: whereClause,
      include: {
        root_incident: true,
      },
      take: 60,
    });

    const targetTokens = (description + ' ' + category + ' ' + location)
      .toLowerCase()
      .replace(/[^\w\s\u0900-\u097F]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2);

    const matches: DuplicateDetectionResult['matched_complaints'] = [];
    let linkedRootIncident: DuplicateDetectionResult['existing_root_incident'] = null;

    for (const cand of candidates) {
      let semanticScore = 0;
      let geoScore = 0;

      // 1. Semantic Category + Token Overlap (up to 0.50)
      if (
        cand.category.toLowerCase() === category.toLowerCase() ||
        cand.category.toLowerCase().includes(category.toLowerCase()) ||
        category.toLowerCase().includes(cand.category.toLowerCase())
      ) {
        semanticScore += 0.30;
      }

      const candTokens = (cand.description + ' ' + cand.original_text + ' ' + cand.category)
        .toLowerCase()
        .replace(/[^\w\s\u0900-\u097F]/g, ' ')
        .split(/\s+/);
      const tokenOverlap = targetTokens.filter((t) => candTokens.includes(t)).length;
      if (tokenOverlap > 0) {
        semanticScore += Math.min(0.25, tokenOverlap * 0.05);
      }

      // 2. Geographic Proximity (up to 0.35)
      const candLoc = cand.location.toLowerCase();
      const targetLoc = location.toLowerCase();
      if (candLoc === targetLoc && targetLoc.length > 0) {
        geoScore += 0.35;
      } else {
        const locWords = targetLoc.split(/[\s,.-]+/).filter((w) => w.length > 2);
        const locOverlap = locWords.filter((w) => candLoc.includes(w)).length;
        if (locOverlap > 0) {
          geoScore += Math.min(0.32, locOverlap * 0.16);
        }
      }

      // 3. Temporal Window Decay Score (up to 0.15)
      const ageDays = Math.max(0, (Date.now() - new Date(cand.created_at).getTime()) / (24 * 3600 * 1000));
      const temporalScore = parseFloat(Math.max(0.03, 0.15 * (1 - ageDays / timeWindowDays)).toFixed(2));

      const finalScore = parseFloat(Math.min(1.0, semanticScore + geoScore + temporalScore).toFixed(2));

      if (finalScore >= 0.55) {
        matches.push({
          id: cand.id,
          complaint_id: cand.complaint_id,
          category: cand.category,
          location: cand.location,
          status: cand.status,
          created_at: cand.created_at,
          similarity_score: finalScore,
          factor_breakdown: {
            semantic_score: parseFloat(semanticScore.toFixed(2)),
            geo_score: parseFloat(geoScore.toFixed(2)),
            temporal_score: temporalScore,
          },
        });

        if (cand.root_incident && !linkedRootIncident) {
          linkedRootIncident = {
            id: cand.root_incident.id,
            incident_code: cand.root_incident.incident_code,
            title: cand.root_incident.title,
          };
        }
      }
    }

    matches.sort((a, b) => b.similarity_score - a.similarity_score);

    // Search 800-row mock_grievance_history datasheet for recurring hotspot patterns
    const historicalDuplicates: DuplicateDetectionResult['historical_duplicates'] = [];
    try {
      const catKeyword = category.split(/[\s\/]+/)[0] || category;
      const histCandidates = await prisma.mockGrievanceHistory.findMany({
        where: {
          OR: [
            { category: { contains: catKeyword } },
            { complaint_text: { contains: catKeyword } },
          ],
        },
        take: 60,
      });

      for (const hist of histCandidates) {
        let hScore = 0;
        const histLoc = `${hist.broad_location_taluka || ''} ${hist.broad_location_locality || ''}`.toLowerCase();
        const targetLoc = location.toLowerCase();

        if (hist.category.toLowerCase().includes(catKeyword.toLowerCase())) {
          hScore += 0.45;
        }
        if (targetLoc && (histLoc.includes(targetLoc) || (hist.broad_location_locality && targetLoc.includes(hist.broad_location_locality.toLowerCase())))) {
          hScore += 0.35;
        }
        const hTokens = (hist.complaint_text || '').toLowerCase().replace(/[^\w\s\u0900-\u097F]/g, ' ').split(/\s+/);
        const overlap = targetTokens.filter((t) => hTokens.includes(t)).length;
        if (overlap > 1) {
          hScore += Math.min(0.2, overlap * 0.05);
        }

        if (hScore >= 0.5) {
          historicalDuplicates.push({
            grievance_id: hist.grievance_id,
            category: hist.category,
            location: [hist.broad_location_taluka, hist.broad_location_locality].filter(Boolean).join(' - ') || 'Municipal Area',
            status: hist.status,
            submission_date: hist.submission_date,
            similarity_score: parseFloat(Math.min(1.0, hScore).toFixed(2)),
            data_origin: hist.data_origin || 'SYNTHETIC_DEMO',
          });
        }
      }
      historicalDuplicates.sort((a, b) => b.similarity_score - a.similarity_score);
    } catch (hErr) {
      console.warn('Could not query mock_grievance_history for duplicates:', hErr);
    }

    const hasDuplicates = matches.length > 0;
    const maxScore = matches.length > 0 ? matches[0].similarity_score : 0;

    let recommendation: DuplicateDetectionResult['recommendation'] = 'STANDALONE_NEW_CASE';
    if (matches.length >= 2 || maxScore >= 0.72) {
      recommendation = 'GROUP_UNDER_ROOT_INCIDENT';
    } else if (hasDuplicates) {
      recommendation = 'FLAG_AS_POTENTIAL_DUPLICATE';
    }

    return {
      has_duplicates: hasDuplicates,
      confidence: maxScore,
      time_window_days: timeWindowDays,
      matched_complaints: matches,
      historical_duplicates: historicalDuplicates.slice(0, 5),
      existing_root_incident: linkedRootIncident,
      recommendation,
      no_silent_drops_guarantee:
        'Every citizen complaint keeps its unique MH-MC-2026-XXXXX reference number and receives individual updates.',
    };
  }

  /**
   * Links complaints into a RootIncident (INC-1001+) without deleting or merging citizen records.
   */
  static async linkToRootIncident(params: {
    complaintId: string;
    departmentId: string;
    zoneId?: string | null;
    category: string;
    location: string;
    matchedComplaintIds: string[];
    actorId?: string;
  }) {
    const { complaintId, departmentId, zoneId, category, location, matchedComplaintIds, actorId } = params;

    let rootIncident = await prisma.rootIncident.findFirst({
      where: {
        complaints: {
          some: { id: { in: [complaintId, ...matchedComplaintIds] } },
        },
      },
    });

    if (!rootIncident) {
      const totalIncidents = await prisma.rootIncident.count();
      const codeNumber = (1000 + totalIncidents + 1).toString();
      const incidentCode = `INC-${codeNumber}`;

      rootIncident = await prisma.rootIncident.create({
        data: {
          incident_code: incidentCode,
          title: `Clustered Incident: ${category} at ${location}`,
          description: `Grouped civic event across multiple citizen reports in ${location}. All individual tokens preserved.`,
          department_id: departmentId,
          zone_id: zoneId || null,
          status: 'ACTIVE',
        },
      });
    }

    await prisma.complaint.update({
      where: { id: complaintId },
      data: { root_incident_id: rootIncident.id },
    });

    if (matchedComplaintIds.length > 0) {
      await prisma.complaint.updateMany({
        where: { id: { in: matchedComplaintIds }, root_incident_id: null },
        data: { root_incident_id: rootIncident.id },
      });

      for (const matchedId of matchedComplaintIds) {
        const existingRel = await prisma.complaintRelation.findFirst({
          where: {
            OR: [
              { parent_complaint_id: matchedId, related_complaint_id: complaintId },
              { parent_complaint_id: complaintId, related_complaint_id: matchedId },
            ],
          },
        });

        if (!existingRel) {
          await prisma.complaintRelation.create({
            data: {
              parent_complaint_id: matchedId,
              related_complaint_id: complaintId,
              relation_type: 'DUPLICATE',
            },
          });
        }
      }
    }

    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaintId,
        event_type: 'ROOT_INCIDENT_LINKED',
        actor_id: actorId || null,
        actor_role: 'AGENT_04_DUPLICATE_CLUSTERER',
        payload_json: JSON.stringify({
          root_incident_code: rootIncident.incident_code,
          linked_count: matchedComplaintIds.length + 1,
        }),
        description: `Linked to Root Incident #${rootIncident.incident_code} (${matchedComplaintIds.length} related complaints). Individual citizen token preserved (Zero Silent Drops).`,
      },
    });

    return rootIncident;
  }

  /**
   * Zero Silent Drops Cascade Broadcast:
   * Updates every linked complaint under a RootIncident and notifies EVERY citizen on their unique token.
   */
  static async cascadeUpdateRootIncident(params: {
    rootIncidentId: string;
    incidentStatus?: 'ACTIVE' | 'IN_PROGRESS' | 'RESOLVED';
    updateMessage: string;
    actorId?: string;
  }) {
    const incident = await prisma.rootIncident.findFirst({
      where: { OR: [{ id: params.rootIncidentId }, { incident_code: params.rootIncidentId }] },
      include: {
        complaints: {
          include: { citizen: { select: { id: true, name: true, phone: true } } },
        },
      },
    });

    if (!incident) {
      throw new Error(`Root incident '${params.rootIncidentId}' not found.`);
    }

    if (params.incidentStatus) {
      await prisma.rootIncident.update({
        where: { id: incident.id },
        data: { status: params.incidentStatus },
      });
    }

    const notifiedTokens: string[] = [];

    for (const c of incident.complaints) {
      const nextStatus =
        params.incidentStatus === 'RESOLVED'
          ? 'RESOLUTION_REPORTED'
          : params.incidentStatus === 'IN_PROGRESS' && c.status === 'REGISTERED'
            ? 'WORK_ASSIGNED'
            : c.status;

      if (nextStatus !== c.status) {
        await prisma.complaint.update({
          where: { id: c.id },
          data: { status: nextStatus },
        });
        await prisma.complaintStatusHistory.create({
          data: {
            complaint_id: c.id,
            from_status: c.status,
            to_status: nextStatus,
            changed_by_id: params.actorId || null,
            remarks: `Cascade update from Root Incident ${incident.incident_code}: ${params.updateMessage}`,
          },
        });
      }

      await prisma.complaintEvent.create({
        data: {
          complaint_id: c.id,
          event_type: 'ROOT_INCIDENT_CASCADE_UPDATE',
          actor_id: params.actorId || null,
          actor_role: 'AGENT_04_NO_SILENT_DROPS',
          payload_json: JSON.stringify({
            incident_code: incident.incident_code,
            citizen_token: c.complaint_id,
          }),
          description: `[Root Incident ${incident.incident_code}] Individual citizen update sent for token #${c.complaint_id}: ${params.updateMessage}`,
        },
      });

      await prisma.notification.create({
        data: {
          user_id: c.citizen_id,
          complaint_id: c.id,
          channel: 'IN_APP',
          title: `Update on #${c.complaint_id} (${incident.incident_code})`,
          message: `Dear ${c.citizen?.name || 'Citizen'}, your grievance #${c.complaint_id} (linked to ${incident.incident_code}) has an update: ${params.updateMessage}`,
          delivery_status: 'DELIVERED',
        },
      });

      notifiedTokens.push(c.complaint_id);
    }

    return {
      incident_code: incident.incident_code,
      total_citizens_notified: notifiedTokens.length,
      preserved_tokens: notifiedTokens,
    };
  }
}
