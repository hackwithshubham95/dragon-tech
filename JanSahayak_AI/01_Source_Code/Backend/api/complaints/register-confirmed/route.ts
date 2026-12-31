// JanSahayak AI - Confirmed Registration Endpoint
// Registers the grievance ONLY after the citizen reviews, edits, or confirms the AI extraction.
// Invokes unified Agent 04 (Duplicate Detection), Agent 06 (Autonomous Execution), and Agent 05 (SLA Monitoring).

import { NextRequest, NextResponse } from 'next/server';
import { CaseOrchestrator } from '@/lib/services/case-orchestrator';
import { prisma } from '@/lib/prisma';
import { getAuthenticatedUser } from '@/lib/server-auth';
import { resolveValidActorId, resolveValidCitizenId } from '@/lib/services/fk-resolver';

export async function POST(req: NextRequest) {
  try {
    const sessionUser = getAuthenticatedUser(req);
    const body = await req.json();
    const {
      citizenId,
      confirmedCategory,
      confirmedSubcategory,
      confirmedDescription,
      confirmedLocation,
      confirmedUrgency,
      confirmedDepartmentId,
      confirmedZoneId,
      latitude,
      longitude,
      originalText,
      language,
      evidenceUrl,
      affectedPopulation,
      aiExtractedJson,
      retrievedHistoricalCaseIds,
      matchedDuplicateIds,
      estimatedCost,
      requiresFieldWork,
      requiresContractor,
      requiresApproval,
    } = body;

    const citizenResolved = await resolveValidCitizenId(
      sessionUser?.role === 'CITIZEN' ? sessionUser.id : citizenId,
      sessionUser
    );
    if ('error' in citizenResolved) {
      return NextResponse.json({ error: citizenResolved.error }, { status: 400 });
    }
    const actualCitizenId = citizenResolved.id;
    const actorId = (await resolveValidActorId(sessionUser?.id, actualCitizenId)) || actualCitizenId;

    const context = {
      actorId,
      actorRole: (sessionUser?.role || 'CITIZEN') as any,
    };

    const result = await CaseOrchestrator.confirmAndRegister(
      {
        citizenId: actualCitizenId,
        confirmedCategory,
        confirmedSubcategory,
        confirmedDescription,
        confirmedLocation,
        confirmedUrgency,
        confirmedDepartmentId,
        confirmedZoneId,
        latitude,
        longitude,
        originalText: originalText || confirmedDescription,
        language: language || 'mr',
        evidenceUrl,
        affectedPopulation,
        aiExtractedJson,
        retrievedHistoricalCaseIds,
        matchedDuplicateIds,
        estimatedCost,
        requiresFieldWork,
        requiresContractor,
        requiresApproval,
      },
      context
    );

    if (!result.success) {
      return NextResponse.json({ error: result.error || result.message }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      complaint: result.complaint,
      policy: result.policy,
      initialStatus: result.initialStatus,
      duplicateAnalysis: result.duplicateAnalysis,
      rootIncident: result.rootIncident,
      agent06Execution: result.agent06Execution,
      slaRisk: result.slaRisk,
      autoResolveVerdict: result.autoResolveVerdict,
    });
  } catch (error: any) {
    console.error('Confirmed registration error:', error);
    return NextResponse.json({ error: error.message || 'Registration failed' }, { status: 500 });
  }
}
