// JanSahayak AI - Master Case Orchestrator
// Coordinates Intake Agent, Policy Agent, RAG Memory, Duplicate Detection,
// SLA-Risk monitoring, and routes all actions strictly through ControlledToolActions.
// Core principle: "AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."

import { prisma } from '@/lib/prisma';
import { getAiIntakeAdapter, IntakeInput, AiIntakeResult } from './ai-intake';
import { PolicyService, PolicyEvaluationResult } from './policy-service';
import { RagCaseMemoryService, RetrievedHistoricalCase } from './rag-service';
import { DuplicateService, DuplicateDetectionResult } from './duplicate-service';
import { ControlledToolActions, ActionContext } from './tool-actions';
import { NotificationService } from './notification-service';

export interface IntakeAnalysisPackage {
  intake: AiIntakeResult;
  policy: PolicyEvaluationResult;
  similarHistoricalCases: RetrievedHistoricalCase[];
  duplicateAnalysis: DuplicateDetectionResult;
  requiresCitizenConfirmation: boolean;
}

export interface ConfirmedRegistrationResult {
  success: boolean;
  complaint?: any;
  policy?: PolicyEvaluationResult;
  initialStatus?: string;
  error?: string;
  message?: string;
}

export class CaseOrchestrator {
  /**
   * Stage 1: AI Intake & Policy Analysis
   * Invoked when citizen types/records grievance.
   * Produces structured intake, evaluates policy rules, searches historical cases,
   * checks duplicates, and returns structured confirmation package for citizen sign-off.
   * NOTE: Does NOT register complaint in database until citizen confirms!
   */
  static async analyzeIntake(input: IntakeInput): Promise<IntakeAnalysisPackage> {
    // 1. Run AI Intake Adapter
    const intakeAdapter = getAiIntakeAdapter();
    const intakeResult = await intakeAdapter.extractGrievance(input);

    // 2. Fetch Active Departments & Categories for Policy evaluation
    const departments = await prisma.department.findMany({
      where: { is_active: true },
      include: {
        zones: true,
        categories: true,
      },
    });

    // 3. Evaluate Policy & Safety Rules
    const policyResult = PolicyService.evaluatePolicy(intakeResult, departments as any);

    // 4. Retrieve Top 3 Similar Historical Cases via RAG Memory
    const historicalCases = await RagCaseMemoryService.searchSimilarCases({
      text: intakeResult.description,
      category: intakeResult.category,
      location: intakeResult.location_text,
      limit: 3,
    });

    // 5. Scan for Duplicates in the same department & time window
    const duplicateAnalysis = await DuplicateService.detectDuplicates({
      department_id: policyResult.department_id,
      category: intakeResult.category,
      location: intakeResult.location_text,
      description: intakeResult.description,
      timeWindowDays: 14,
    });

    return {
      intake: intakeResult,
      policy: policyResult,
      similarHistoricalCases: historicalCases,
      duplicateAnalysis,
      requiresCitizenConfirmation: true, // Citizen must review and confirm before registration
    };
  }

  /**
   * Stage 2: Confirmed Registration & Controlled Pipeline Execution
   * Invoked ONLY after citizen confirms or edits the extracted grievance fields.
   */
  static async confirmAndRegister(
    params: {
      citizenId: string;
      confirmedCategory: string;
      confirmedSubcategory?: string;
      confirmedDescription: string;
      confirmedLocation: string;
      confirmedUrgency: string;
      confirmedDepartmentId: string;
      confirmedZoneId?: string | null;
      originalText: string;
      language: string;
      evidenceUrl?: string;
      affectedPopulation?: string;
      aiExtractedJson?: any;
      retrievedHistoricalCaseIds?: string[];
      matchedDuplicateIds?: string[];
    },
    context: ActionContext
  ): Promise<ConfirmedRegistrationResult> {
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
      retrievedHistoricalCaseIds = [],
      matchedDuplicateIds = [],
    } = params;

    // 1. Re-evaluate policy for final confirmed data
    const departments = await prisma.department.findMany({
      where: { is_active: true },
      include: { zones: true, categories: true },
    });

    const aiResultMock: AiIntakeResult = {
      category: confirmedCategory,
      subcategory: confirmedSubcategory || '',
      description: confirmedDescription,
      location_text: confirmedLocation,
      urgency: confirmedUrgency as any,
      affected_population: affectedPopulation || 'Residents',
      missing_details: [],
      language: language || 'mr',
      sensitive: aiExtractedJson?.sensitive || false,
      confidence: aiExtractedJson?.confidence || 0.95,
      public_safety_flag: aiExtractedJson?.public_safety_flag || false,
      legal_or_enforcement_flag: aiExtractedJson?.legal_or_enforcement_flag || false,
      suggested_department_code: (aiExtractedJson?.suggested_department_code as any) || 'SWM',
    };

    const policyEval = PolicyService.evaluatePolicy(aiResultMock, departments as any);

    // Initial status determined by policy rules (e.g. Low confidence or sensitive enforcement -> HUMAN_REVIEW_REQUIRED)
    const initialStatus = policyEval.mandatory_human_review
      ? 'HUMAN_REVIEW_REQUIRED'
      : 'REGISTERED';

    // 2. Invoke Controlled Tool Action: createComplaint
    const creationResult = await ControlledToolActions.createComplaint(
      {
        citizenId,
        originalText,
        language,
        category: confirmedCategory,
        subcategory: confirmedSubcategory,
        description: confirmedDescription,
        location: confirmedLocation,
        urgency: confirmedUrgency,
        priority: policyEval.priority,
        departmentId: confirmedDepartmentId || policyEval.department_id,
        zoneId: confirmedZoneId || policyEval.zone_id,
        sensitiveFlag: policyEval.sensitive_case,
        identityProtectionFlag: policyEval.identity_protection_required,
        confidenceScore: aiResultMock.confidence,
        initialStatus,
        evidenceUrl,
        affectedPopulation,
        aiExtractedJson: JSON.stringify(aiExtractedJson || {}),
      },
      context
    );

    if (!creationResult.success) {
      return {
        success: false,
        error: creationResult.error,
        message: creationResult.message,
      };
    }

    const complaint = creationResult.data;

    // 3. Log RAG historical retrieval in complaint audit trail
    if (retrievedHistoricalCaseIds.length > 0) {
      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'RAG_CASE_MEMORY_LINKED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          payload_json: JSON.stringify({ historical_case_ids: retrievedHistoricalCaseIds }),
          description: `Retrieved ${retrievedHistoricalCaseIds.length} historical precedents (${retrievedHistoricalCaseIds.join(
            ', '
          )}) as supporting decision evidence.`,
        },
      });
    }

    // 4. Handle Duplicate / Root Incident grouping if applicable
    if (matchedDuplicateIds.length > 0) {
      await DuplicateService.linkToRootIncident({
        complaintId: complaint.id,
        departmentId: complaint.department_id,
        zoneId: complaint.zone_id,
        category: complaint.category,
        location: complaint.location,
        matchedComplaintIds: matchedDuplicateIds,
        actorId: context.actorId,
      });
    }

    // 5. If policy dictates mandatory human review, create HumanReview task record
    if (policyEval.mandatory_human_review) {
      const reviewReason =
        policyEval.mandatory_human_review_reasons.join('; ') ||
        'Administrative policy review required prior to field allocation.';

      await ControlledToolActions.createHumanReviewTask(
        {
          complaintId: complaint.id,
          reviewReason,
        },
        context
      );

      // Notify citizen of human review queue status
      await NotificationService.sendNotification({
        userId: complaint.citizen_id,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        event: 'HUMAN_REVIEW_REQUIRED',
      });
    }

    return {
      success: true,
      complaint,
      policy: policyEval,
      initialStatus,
    };
  }
}
