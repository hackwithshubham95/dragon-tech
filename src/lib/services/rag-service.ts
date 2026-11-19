// JanSahayak AI - RAG Case Memory Service
// Retrieves top 3 similar historical grievance cases with past resolutions, resolution times,
// and similarity scores to assist municipal officers with precedent and decision context.
// NOTE: Historical cases are supporting evidence only; system never blindly copies past decisions.

import { prisma } from '@/lib/prisma';

export interface RetrievedHistoricalCase {
  case_id: string;
  category: string;
  location_zone: string;
  original_issue: string;
  previous_resolution: string;
  previous_resolution_time_hours: number;
  similarity_score: number;
  relevance_reason: string;
  data_origin?: string;
}

/**
 * Curated repository of historical municipal grievance precedents
 * representing realistic Maharashtra Nagarpalika resolved cases.
 */
const HISTORICAL_PRECEDENTS: Array<{
  case_id: string;
  category: string;
  department_code: string;
  location_zone: string;
  keywords: string[];
  original_issue: string;
  previous_resolution: string;
  previous_resolution_time_hours: number;
}> = [
    {
      case_id: 'MH-MC-2025-00109',
      category: 'Garbage not collected',
      department_code: 'SWM',
      location_zone: 'Ward 1 (Shivaji Nagar)',
      keywords: ['garbage', 'कचरा', 'घंटागाडी', 'lane', 'street', 'collection', 'waste'],
      original_issue: 'Door to door waste collection vehicle skipped street for 3 consecutive days.',
      previous_resolution: 'Dispatched secondary compactor vehicle MH-20-AQ-4412. Area swept and lime powder spread. Driver re-routed.',
      previous_resolution_time_hours: 14.5,
    },
    {
      case_id: 'MH-MC-2025-00144',
      category: 'Overflowing garbage bin',
      department_code: 'SWM',
      location_zone: 'Ward 2 (Kranti Chowk)',
      keywords: ['overflowing', 'bin', 'कचराकुंडी', 'साचला', 'market', 'चौक', 'stray animals'],
      original_issue: 'Community bin near market overflowing on roadway with cattle scattering waste.',
      previous_resolution: 'Dumper placer truck cleared 2.4 MT accumulated waste. Bin washed with detergent and disinfectant.',
      previous_resolution_time_hours: 8.0,
    },
    {
      case_id: 'MH-MC-2025-00215',
      category: 'Illegal garbage dumping',
      department_code: 'SWM',
      location_zone: 'Ward 5 (MIDC Industrial Area)',
      keywords: ['illegal', 'dumping', 'अवैध कचरा', 'commercial', 'debris', 'बायोमेडिकल', 'कचरा'],
      original_issue: 'Unidentified commercial trucks dumping commercial packaging and industrial scrap in open municipal plot.',
      previous_resolution: 'Sanitary Inspector conducted site panchnama. Commercial waste removed with JCB. Notice issued to surrounding vendors. Signboard installed.',
      previous_resolution_time_hours: 36.0,
    },
    {
      case_id: 'MH-MC-2025-00318',
      category: 'Water pipeline leakage',
      department_code: 'WTR',
      location_zone: 'Ward 4 (Railway Station Road)',
      keywords: ['water', 'leakage', 'पाणी', 'गळती', 'pipeline', 'pipe', 'burst', 'रस्त्यावर पाणी'],
      original_issue: 'Cast iron potable water distribution pipe ruptured, causing severe street flooding and low water pressure.',
      previous_resolution: 'Feeder valve isolated. PWD road cut made; replaced 4m cracked CI pipe with 150mm DI pipe and collar clamp. Supply restored.',
      previous_resolution_time_hours: 12.0,
    },
    {
      case_id: 'MH-MC-2025-00389',
      category: 'No water supply',
      department_code: 'WTR',
      location_zone: 'Ward 3 (Cidco Colony)',
      keywords: ['no water', 'पाणी नाही', 'टंचाई', 'low pressure', 'booster', 'flow'],
      original_issue: 'No municipal water received for 48 hours in elevated residential pockets.',
      previous_resolution: 'Discovered air lock in secondary distribution manifold. Bleed valves opened, booster pump re-primed, and emergency 10,000L municipal tankers deployed.',
      previous_resolution_time_hours: 9.5,
    },
    {
      case_id: 'MH-MC-2025-00442',
      category: 'Drain blockage',
      department_code: 'SAN',
      location_zone: 'Ward 1 (Old City Bazaar)',
      keywords: ['drain', 'blockage', 'गटार', 'तुंबले', 'plastic', 'stormwater', 'nallah'],
      original_issue: 'Underground masonry stormwater gutter jammed with silt and single-use plastic waste.',
      previous_resolution: 'Sanitation squad deployed vacuum suction jetting machine. 120 meters of drain de-silted and cleared.',
      previous_resolution_time_hours: 18.0,
    },
    {
      case_id: 'MH-MC-2025-00499',
      category: 'Wastewater overflow',
      department_code: 'SAN',
      location_zone: 'Ward 6 (Garkheda Parisar)',
      keywords: ['wastewater', 'sewage', 'मलनिस्सारण', 'manhole', 'overflow', 'दुर्गंधी'],
      original_issue: 'Sewage overflowing through public manhole covers onto primary school entrance.',
      previous_resolution: 'Emergency jetting unit removed cloth debris obstruction. Manhole replaced with heavy-duty ductile iron cover and chlorinated.',
      previous_resolution_time_hours: 6.5,
    },
    {
      case_id: 'MH-MC-2025-00512',
      category: 'Road damage or pothole',
      department_code: 'PWD',
      location_zone: 'Ward 5 (Bypass Highway)',
      keywords: ['road', 'pothole', 'रस्ता', 'खड्डा', 'accident', 'डांबर', 'tar'],
      original_issue: 'Deep 3-foot pothole cluster formed after monsoon downpour, causing vehicular skidding.',
      previous_resolution: 'Cold-mix asphalt patch work carried out. Compacted using mechanical vibratory roller. Reflector cones placed.',
      previous_resolution_time_hours: 28.0,
    },
    {
      case_id: 'MH-MC-2025-00620',
      category: 'Streetlight not working',
      department_code: 'ELE',
      location_zone: 'Ward 3 (Shivaji Nagar Sector B)',
      keywords: ['streetlight', 'light', 'दिवे', 'अंधार', 'bulb', 'fused', 'led'],
      original_issue: 'Cluster of 5 streetlamps non-functional, leaving entire residential street in dark.',
      previous_resolution: 'Replaced faulty 70W LED fixtures, repaired burnt junction fuse, and recalibrated automatic timer panel.',
      previous_resolution_time_hours: 16.0,
    },
    {
      case_id: 'MH-MC-2025-00677',
      category: 'Dangerous or leaning pole',
      department_code: 'ELE',
      location_zone: 'Ward 6 (Zilla Parishad Road)',
      keywords: ['pole', 'leaning', 'खांब', 'झुकला', 'electric', 'wire', 'sparks', 'धोका'],
      original_issue: 'Electric pole tilted 30 degrees after truck collision with sagging live conductors.',
      previous_resolution: 'Power shutdown coordinated with MSEDCL. Pole straightened and re-concreted at base with stay-wire tensioners. Line re-sagged.',
      previous_resolution_time_hours: 4.5,
    },
  ];

export class RagCaseMemoryService {
  /**
   * Searches for the top 3 similar historical grievance cases.
   * Leverages the 800-record HackFusion synthetic dataset (mock_grievance_history table)
   * preserved with original grievance IDs (GRV-00001..GRV-00800) and labeled SYNTHETIC_DEMO.
   * Falls back to curated ULB historical precedents if database table is unavailable.
   * NOTE: Historical cases are supporting evidence only; system never blindly copies past decisions.
   */
  static async searchSimilarCases(query: {
    text: string;
    category?: string;
    location?: string;
    limit?: number;
  }): Promise<RetrievedHistoricalCase[]> {
    const { text, category, location, limit = 3 } = query;
    const lowerText = (text || '').toLowerCase();
    const lowerCategory = (category || '').toLowerCase();
    const lowerLoc = (location || '').toLowerCase();

    // Split text into meaningful tokens (filtering common short/stop words)
    const tokens = lowerText
      .replace(/[^\w\s\u0900-\u097F]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 2);

    try {
      // Query the 800 synthetic historical records in mock_grievance_history
      const dbHistory = await prisma.mockGrievanceHistory.findMany({
        take: 800,
        select: {
          grievance_id: true,
          complaint_text: true,
          category: true,
          subcategory: true,
          broad_location_taluka: true,
          broad_location_locality: true,
          submission_date: true,
          resolution_date: true,
          status: true,
          resolution_text: true,
          sla_days: true,
          data_origin: true,
        },
      });

      if (dbHistory && dbHistory.length > 0) {
        const scoredDbCases = dbHistory.map((item) => {
          let score = 0;
          const itemText = (item.complaint_text || '').toLowerCase();
          const itemCategory = (item.category || '').toLowerCase();
          const itemSubcat = (item.subcategory || '').toLowerCase();
          const itemLocality = (item.broad_location_locality || '').toLowerCase();
          const itemTaluka = (item.broad_location_taluka || '').toLowerCase();
          const itemLoc = `${itemTaluka} ${itemLocality}`;

          // 1. Category exact or partial match
          if (lowerCategory) {
            if (itemCategory === lowerCategory || itemSubcat === lowerCategory) {
              score += 0.45;
            } else if (itemCategory.includes(lowerCategory) || lowerCategory.includes(itemCategory)) {
              score += 0.25;
            }
          }

          // 2. Location / Taluka overlap
          if (lowerLoc) {
            if (itemLoc.includes(lowerLoc) || lowerLoc.includes(itemLocality)) {
              score += 0.2;
            }
          }

          // 3. Keyword / token overlap in complaint text
          const itemTokens = itemText.replace(/[^\w\s\u0900-\u097F]/g, ' ').split(/\s+/);
          const overlap = tokens.filter((t) => itemTokens.includes(t)).length;
          if (overlap > 0) {
            score += Math.min(0.3, overlap * 0.06);
          }

          // Compute resolution time in hours
          let resolutionHours = 24;
          if (item.submission_date && item.resolution_date) {
            resolutionHours = Math.max(
              1,
              Math.round((item.resolution_date.getTime() - item.submission_date.getTime()) / (1000 * 3600))
            );
          } else if (item.sla_days) {
            resolutionHours = item.sla_days * 24;
          }

          const finalScore = parseFloat(Math.min(0.98, Math.max(0.35, score)).toFixed(2));
          const locationZone = [item.broad_location_taluka, item.broad_location_locality]
            .filter(Boolean)
            .join(' - ') || 'Maharashtra Municipal Area';

          return {
            case_id: item.grievance_id,
            category: item.category + (item.subcategory ? ` (${item.subcategory})` : ''),
            location_zone: locationZone,
            original_issue: item.complaint_text,
            previous_resolution:
              item.resolution_text ||
              (item.status === 'Resolved'
                ? 'Standard field resolution executed by municipal department crew.'
                : 'Under active field inspection by municipal department.'),
            previous_resolution_time_hours: resolutionHours,
            similarity_score: finalScore,
            relevance_reason: `Historical precedent in ${locationZone} for '${item.category}'. Supporting evidence only.`,
            data_origin: item.data_origin || 'SYNTHETIC_DEMO',
          };
        });

        // Sort descending by similarity score
        scoredDbCases.sort((a, b) => b.similarity_score - a.similarity_score);
        return scoredDbCases.slice(0, limit);
      }
    } catch (dbErr) {
      console.warn('Unable to read mockGrievanceHistory from DB, falling back to static precedents:', dbErr);
    }

    // Fallback: evaluate against curated static precedents
    const scoredCases = HISTORICAL_PRECEDENTS.map((item) => {
      let score = 0;

      // 1. Category exact match
      if (lowerCategory && item.category.toLowerCase() === lowerCategory) {
        score += 0.45;
      } else if (lowerCategory && item.category.toLowerCase().includes(lowerCategory)) {
        score += 0.25;
      }

      // 2. Keyword overlap in complaint text
      let matchedKeywords = 0;
      for (const kw of item.keywords) {
        if (lowerText.includes(kw.toLowerCase())) {
          matchedKeywords++;
          score += 0.12;
        }
      }

      // 3. Location / Zone similarity
      if (lowerLoc && item.location_zone.toLowerCase().includes(lowerLoc)) {
        score += 0.2;
      }

      // 4. Token overlap with original issue
      const issueTokens = item.original_issue.toLowerCase().split(/\s+/);
      const overlap = tokens.filter((t) => issueTokens.includes(t)).length;
      score += Math.min(0.2, overlap * 0.04);

      // Normalize between 0.35 and 0.98
      const finalScore = parseFloat(Math.min(0.98, Math.max(0.35, score)).toFixed(2));

      return {
        case_id: item.case_id,
        category: item.category,
        location_zone: item.location_zone,
        original_issue: item.original_issue,
        previous_resolution: item.previous_resolution,
        previous_resolution_time_hours: item.previous_resolution_time_hours,
        similarity_score: finalScore,
        relevance_reason: `Matches category '${item.category}' and ${matchedKeywords} civic terms in ${item.location_zone}`,
        data_origin: 'SYNTHETIC_DEMO',
      };
    });

    // Sort descending by similarity score
    scoredCases.sort((a, b) => b.similarity_score - a.similarity_score);

    return scoredCases.slice(0, limit);
  }

  /**
   * Helper to log retrieved historical cases into the complaint audit event stream.
   */
  static async logRagAudit(complaintId: string, retrievedCases: RetrievedHistoricalCase[], actorId?: string) {
    if (!complaintId || retrievedCases.length === 0) return;
    try {
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaintId,
          event_type: 'RAG_CASE_MEMORY_RETRIEVED',
          actor_id: actorId || null,
          actor_role: 'AI_ORCHESTRATOR',
          payload_json: JSON.stringify(
            retrievedCases.map((c) => ({
              case_id: c.case_id,
              similarity: c.similarity_score,
              category: c.category,
              time_hours: c.previous_resolution_time_hours,
            }))
          ),
          description: `Retrieved ${retrievedCases.length} similar historical cases (${retrievedCases
            .map((c) => c.case_id)
            .join(', ')}) to assist officer decision-making. Supporting evidence only.`,
        },
      });
    } catch (e) {
      console.error('Failed to log RAG audit:', e);
    }
  }
}
