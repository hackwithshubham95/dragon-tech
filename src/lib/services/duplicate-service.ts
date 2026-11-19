// JanSahayak AI - Duplicate & Incident Grouping Service
// Detects localized recurring or duplicate civic complaints within a configurable time window.
// When duplicates or clustered incidents are detected:
// 1. Creates or links a unified RootIncident (e.g. INC-1001)
// 2. Links related complaints via ComplaintRelation
// 3. CRUCIAL: Preserves every citizen's individual complaint token intact (never deletes or silently merges records)
// 4. Surfaces linked cases on the municipal supervisor dashboard.

import { prisma } from '@/lib/prisma';

export interface DuplicateDetectionResult {
  has_duplicates: boolean;
  confidence: number;
  matched_complaints: Array<{
    id: string;
    complaint_id: string;
    category: string;
    location: string;
    status: string;
    created_at: Date;
    similarity_score: number;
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
}

export class DuplicateService {
  /**
   * Scans existing complaints in the same department and within a time window (default 14 days)
   * to detect duplicates and cluster them into a single localized root incident.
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

    // Fetch active complaints in the same department created within the time window
    const candidates = await prisma.complaint.findMany({
      where: {
        department_id,
        created_at: { gte: cutoff },
        status: { notIn: ['CLOSED', 'CANCELLED_WITH_REASON'] },
        ...(currentComplaintId ? { id: { not: currentComplaintId } } : {}),
      },
      include: {
        root_incident: true,
      },
      take: 50,
    });

    const targetTokens = (description + ' ' + location)
      .toLowerCase()
      .replace(/[^\w\s\u0900-\u097F]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2);

    const matches: DuplicateDetectionResult['matched_complaints'] = [];
    let linkedRootIncident: DuplicateDetectionResult['existing_root_incident'] = null;

    for (const cand of candidates) {
      let score = 0;

      // 1. Category exact match
      if (cand.category.toLowerCase() === category.toLowerCase()) {
        score += 0.4;
      }

      // 2. Location keyword overlap
      const candLoc = cand.location.toLowerCase();
      const targetLoc = location.toLowerCase();
      if (candLoc === targetLoc) {
        score += 0.35;
      } else {
        const locWords = targetLoc.split(/\s+/).filter((w) => w.length > 3);
        const locOverlap = locWords.filter((w) => candLoc.includes(w)).length;
        if (locOverlap > 0) {
          score += Math.min(0.3, locOverlap * 0.15);
        }
      }

      // 3. Description token overlap
      const candTokens = (cand.description + ' ' + cand.original_text)
        .toLowerCase()
        .replace(/[^\w\s\u0900-\u097F]/g, ' ')
        .split(/\s+/);
      const tokenOverlap = targetTokens.filter((t) => candTokens.includes(t)).length;
      if (tokenOverlap > 2) {
        score += Math.min(0.25, tokenOverlap * 0.05);
      }

      const finalScore = parseFloat(Math.min(1.0, score).toFixed(2));

      // Threshold: 0.65 or higher signifies localized duplicate/cluster
      if (finalScore >= 0.65) {
        matches.push({
          id: cand.id,
          complaint_id: cand.complaint_id,
          category: cand.category,
          location: cand.location,
          status: cand.status,
          created_at: cand.created_at,
          similarity_score: finalScore,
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

    // Sort by highest similarity
    matches.sort((a, b) => b.similarity_score - a.similarity_score);

    // Also check historical records in mock_grievance_history for recurring patterns
    const historicalDuplicates: DuplicateDetectionResult['historical_duplicates'] = [];
    try {
      const histCandidates = await prisma.mockGrievanceHistory.findMany({
        where: {
          category: { contains: category },
        },
        take: 50,
      });

      for (const hist of histCandidates) {
        let hScore = 0;
        const histLoc = `${hist.broad_location_taluka || ''} ${hist.broad_location_locality || ''}`.toLowerCase();
        const targetLoc = location.toLowerCase();

        if (hist.category.toLowerCase() === category.toLowerCase()) {
          hScore += 0.45;
        }

        if (targetLoc && (histLoc.includes(targetLoc) || targetLoc.includes(hist.broad_location_locality?.toLowerCase() || ''))) {
          hScore += 0.35;
        }

        const hTokens = (hist.complaint_text || '').toLowerCase().replace(/[^\w\s\u0900-\u097F]/g, ' ').split(/\s+/);
        const overlap = targetTokens.filter((t) => hTokens.includes(t)).length;
        if (overlap > 1) {
          hScore += Math.min(0.2, overlap * 0.05);
        }

        if (hScore >= 0.6) {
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
    if (matches.length >= 2 || maxScore >= 0.8) {
      recommendation = 'GROUP_UNDER_ROOT_INCIDENT';
    } else if (hasDuplicates) {
      recommendation = 'FLAG_AS_POTENTIAL_DUPLICATE';
    }

    return {
      has_duplicates: hasDuplicates,
      confidence: maxScore,
      matched_complaints: matches,
      historical_duplicates: historicalDuplicates.slice(0, 5),
      existing_root_incident: linkedRootIncident,
      recommendation,
    };
  }

  /**
   * Links a complaint into a RootIncident.
   * If root incident does not exist yet, creates one (e.g. INC-1001) and groups all matched complaints.
   * IMPORTANT: Retains every complaint ID; no citizen records are deleted.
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
    const { complaintId, departmentId, zoneId, category, location, matchedComplaintIds, actorId } =
      params;

    // Check if any matched complaint already has a root incident
    let rootIncident = await prisma.rootIncident.findFirst({
      where: {
        complaints: {
          some: { id: { in: [complaintId, ...matchedComplaintIds] } },
        },
      },
    });

    if (!rootIncident) {
      // Create new Root Incident
      const totalIncidents = await prisma.rootIncident.count();
      const codeNumber = (1000 + totalIncidents + 1).toString();
      const incidentCode = `INC-${codeNumber}`;

      rootIncident = await prisma.rootIncident.create({
        data: {
          incident_code: incidentCode,
          title: `Clustered Incident: ${category} at ${location}`,
          description: `Grouped civic event across multiple citizen reports in ${location}.`,
          department_id: departmentId,
          zone_id: zoneId || null,
          status: 'ACTIVE',
        },
      });
    }

    // Associate current complaint to root incident
    await prisma.complaint.update({
      where: { id: complaintId },
      data: {
        root_incident_id: rootIncident.id,
        // Mark status as DUPLICATE_RELATED if appropriate, or keep track of root incident
      },
    });

    // Also associate all matched complaints to the same root incident
    if (matchedComplaintIds.length > 0) {
      await prisma.complaint.updateMany({
        where: { id: { in: matchedComplaintIds }, root_incident_id: null },
        data: { root_incident_id: rootIncident.id },
      });

      // Create complaint relation records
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

    // Record Event
    await prisma.complaintEvent.create({
      data: {
        complaint_id: complaintId,
        event_type: 'ROOT_INCIDENT_LINKED',
        actor_id: actorId || null,
        actor_role: 'CASE_ORCHESTRATOR',
        payload_json: JSON.stringify({
          root_incident_code: rootIncident.incident_code,
          linked_count: matchedComplaintIds.length + 1,
        }),
        description: `Linked to Root Incident #${rootIncident.incident_code} (${matchedComplaintIds.length} related complaints in area). Individual citizen complaint token preserved.`,
      },
    });

    return rootIncident;
  }
}
