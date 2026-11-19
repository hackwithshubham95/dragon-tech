// JanSahayak AI - Confirmed Registration Endpoint
// Registers the grievance ONLY after the citizen reviews, edits, or confirms the AI extraction.
// Never creates a final complaint without citizen validation.

import { NextRequest, NextResponse } from 'next/server';
import { CaseOrchestrator } from '@/lib/services/case-orchestrator';
import { prisma } from '@/lib/prisma';

export async function POST(req: NextRequest) {
  try {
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
      originalText,
      language,
      evidenceUrl,
      affectedPopulation,
      aiExtractedJson,
      retrievedHistoricalCaseIds,
      matchedDuplicateIds,
      actorRole = 'CITIZEN',
    } = body;

    let actualCitizenId = citizenId;
    if (!actualCitizenId) {
      const defaultCitizen = await prisma.user.findFirst({ where: { role: 'CITIZEN' } });
      actualCitizenId = defaultCitizen?.id || 'demo-citizen-id';
    }

    const context = {
      actorId: actualCitizenId,
      actorRole: actorRole as any,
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
        originalText: originalText || confirmedDescription,
        language: language || 'mr',
        evidenceUrl,
        affectedPopulation,
        aiExtractedJson,
        retrievedHistoricalCaseIds,
        matchedDuplicateIds,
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
    });
  } catch (error: any) {
    console.error('Confirmed registration error:', error);
    return NextResponse.json({ error: error.message || 'Registration failed' }, { status: 500 });
  }
}
