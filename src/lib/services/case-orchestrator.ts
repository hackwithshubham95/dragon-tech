// JanSahayak AI - Master Case Orchestrator
// Unified Pipeline connecting Agents 1, 2, 3, 04 (Duplicate Detection),
// 05 (Predictive SLA Monitoring), and 06 (Autonomous Backend Execution).
// Core principle: "AI recommends, coordinates, and records; authorised municipal personnel inspect, approve, perform, verify, and close."

import { prisma } from '@/lib/prisma';
import { getAiIntakeAdapter, getAiProviderStatus, IntakeInput, AiIntakeResult } from './ai-intake';
import { PolicyService, PolicyEvaluationResult } from './policy-service';
import { RagCaseMemoryService, RetrievedHistoricalCase } from './rag-service';
import { DuplicateService, DuplicateDetectionResult } from './duplicate-service';
import { ControlledToolActions, ActionContext } from './tool-actions';
import { NotificationService } from './notification-service';
import { AgentToolExecutor } from './agent-tool-executor';
import { SlaRiskService, SlaRiskAnalysis } from './sla-risk-service';
import { resolveValidDepartment, resolveValidZoneId } from './fk-resolver';
import { DETERMINISTIC_RULES_MODEL, recordAiSystemAudit } from './ai-audit';
import { AutoResolveVerdict, recordAndApplySafeAutoResolve } from './auto-resolve';
import { computeDeterministicSentiment, normalizeSentimentValue } from './queue-scoring';
import { EmailService } from './email-service';
import { runInBackground, shouldDeferSideEffects } from '@/lib/background';
import { SecurityGuard } from '@/lib/security';
import { createCorrelationId, flushAgentTraces, traceAgentStep } from '@/lib/observability/agent-tracer';
import { logBlockedPromptInjection, scanForPromptInjection, scanRagCasesForInjection } from './prompt-injection-guard';

export interface IntakeAnalysisPackage {
  intake: AiIntakeResult;
  policy: PolicyEvaluationResult;
  similarHistoricalCases: RetrievedHistoricalCase[];
  duplicateAnalysis: DuplicateDetectionResult;
  requiresCitizenConfirmation: boolean;
  correlationId?: string;
}

export interface ConfirmedRegistrationResult {
  success: boolean;
  complaint?: any;
  policy?: PolicyEvaluationResult;
  initialStatus?: string;
  duplicateAnalysis?: DuplicateDetectionResult;
  rootIncident?: any;
  agent06Execution?: any;
  slaRisk?: SlaRiskAnalysis;
  autoResolveVerdict?: AutoResolveVerdict;
  error?: string;
  message?: string;
}

export class CaseOrchestrator {
  /**
   * Stage 1: AI Intake, Policy, RAG & Duplicate Pre-Analysis
   * Produces structured intake, evaluates policy rules, searches historical cases,
   * scans duplicates, and returns confirmation package for citizen sign-off.
   * NOTE: Never registers complaint in database until citizen confirms.
   */
  static async analyzeIntake(input: IntakeInput): Promise<IntakeAnalysisPackage> {
    const correlationId = createCorrelationId('INTAKE');
    const initialProviderStatus = getAiProviderStatus();

    const preDetectedProtected = SecurityGuard.isProtectedComplaintText(
      `${input.text || ''} ${input.voiceTranscript || ''}`
    );

    return traceAgentStep(
      {
        traceName: 'CaseOrchestrator_IntakePipeline',
        runType: 'agent',
        fromAgent: 'CITIZEN_CHANNEL',
        toAgent: 'AGENT_01_INTAKE',
        correlationId,
        isSensitive: preDetectedProtected,
        metadata: {
          provider_mode: initialProviderStatus.provider_mode,
          configured_model: initialProviderStatus.configured_model,
        },
      },
      input,
      async () => {
        // Extension 02: Scan citizen text for adversarial / prompt-injection instructions before AI intake.
        // Never drops the genuine civic report; strips instruction phrases for AI and logs blocked attempt.
        const injectionScan = scanForPromptInjection(input.voiceTranscript || input.text || '', 'CITIZEN_INPUT');
        if (injectionScan.detected) {
          await logBlockedPromptInjection({ analysis: injectionScan });
        }
        const safeIntakeInput: IntakeInput = injectionScan.detected
          ? {
              ...input,
              text: injectionScan.sanitized_text || input.text,
              ...(input.voiceTranscript ? { voiceTranscript: injectionScan.sanitized_text } : {}),
            }
          : input;

        const intakeAdapter = getAiIntakeAdapter();
        const intakeResult = await traceAgentStep(
          {
            traceName: 'Agent01_ConversationalIntake',
            runType: 'llm',
            fromAgent: 'ORCHESTRATOR',
            toAgent: 'AGENT_01',
            correlationId,
            isSensitive: preDetectedProtected,
            metadata: {
              provider_mode: initialProviderStatus.provider_mode,
              injection_blocked: injectionScan.detected,
            },
          },
          safeIntakeInput,
          () =>
            intakeAdapter.extractGrievance({
              ...safeIntakeInput,
              isProtected: safeIntakeInput.isProtected || preDetectedProtected,
            })
        );
        const intakeProtected = Boolean(
          input.isProtected || preDetectedProtected || intakeResult.sensitive
        );
        await recordAiSystemAudit({
          action: 'AI_INTAKE_EXTRACT',
          agent: 'INTAKE_AGENT',
          model: intakeResult.model_used,
          deterministic: intakeResult.is_mock,
          confidence: intakeResult.confidence,
          isProtected: intakeProtected,
          reasoning: `Extracted category='${intakeResult.category}', dept='${intakeResult.suggested_department_code}', urgency='${intakeResult.urgency}', lang='${intakeResult.language}', provider='${intakeResult.provider_mode}'.`,
          metadata: {
            provider_mode: intakeResult.provider_mode,
            is_mock: intakeResult.is_mock,
            ai_failed: intakeResult.ai_failed,
            sensitive: intakeResult.sensitive,
          },
        });

        const policyResult = await traceAgentStep(
          {
            traceName: 'Agent02_PolicyGatekeeper',
            runType: 'chain',
            fromAgent: 'AGENT_01',
            toAgent: 'AGENT_02',
            correlationId,
            isSensitive: intakeProtected,
            metadata: { provider_mode: intakeResult.provider_mode, model_used: intakeResult.model_used },
          },
          intakeResult,
          () => PolicyService.evaluateFromMaster(intakeResult)
        );
        const isProtectedCase = Boolean(
          intakeProtected || policyResult.sensitive_case || policyResult.identity_protection_required
        );
        await recordAiSystemAudit({
          action: 'AI_POLICY_EVALUATE',
          agent: 'POLICY_AGENT',
          model: DETERMINISTIC_RULES_MODEL,
          deterministic: true,
          confidence: intakeResult.confidence,
          isProtected: isProtectedCase,
          reasoning: `Policy evaluated against master category '${policyResult.category_id || 'fallback'}', dept='${policyResult.department_code}', initial_status='${policyResult.suggested_initial_status}'. Rules: ${policyResult.applicable_rules.join('; ') || 'standard-charter'}.`,
          metadata: {
            category_id: policyResult.category_id || null,
            department_code: policyResult.department_code,
            mandatory_human_review: policyResult.mandatory_human_review,
            sensitive_case: policyResult.sensitive_case,
            identity_protection_required: policyResult.identity_protection_required,
          },
        });

        const [historicalCases, duplicateAnalysis] = await Promise.all([
          traceAgentStep(
            {
              traceName: 'Agent03_CaseMemoryRAG',
              runType: 'retriever',
              fromAgent: 'AGENT_02',
              toAgent: 'AGENT_03',
              correlationId,
              isSensitive: isProtectedCase,
              metadata: { provider_mode: intakeResult.provider_mode },
            },
            {
              text: intakeResult.description,
              category: intakeResult.category,
              categoryId: policyResult.category_id,
              location: intakeResult.location_text,
            },
            () =>
              RagCaseMemoryService.searchSimilarCases({
                text: intakeResult.description,
                category: intakeResult.category,
                categoryId: policyResult.category_id,
                location: intakeResult.location_text,
                isProtected: isProtectedCase,
                limit: 3,
              })
          ),
          traceAgentStep(
            {
              traceName: 'Agent04_DuplicateClustering',
              runType: 'tool',
              fromAgent: 'AGENT_02',
              toAgent: 'AGENT_04',
              correlationId,
              isSensitive: policyResult.sensitive_case || policyResult.identity_protection_required,
              metadata: { provider_mode: intakeResult.provider_mode },
            },
            {
              department_id: policyResult.department_id,
              category: intakeResult.category,
              location: intakeResult.location_text,
            },
            () =>
              DuplicateService.detectDuplicates({
                department_id: policyResult.department_id,
                category: intakeResult.category,
                location: intakeResult.location_text,
                description: intakeResult.description,
              })
          ),
        ]);

        // Extension 02: Scan retrieved RAG historical cases as untrusted data too!
        const ragInjectionMatches = scanRagCasesForInjection(historicalCases);
        if (ragInjectionMatches.length > 0) {
          await logBlockedPromptInjection({
            analysis: {
              ...injectionScan,
              detected: true,
              risk_level: injectionScan.risk_level === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
              blocked_actions: Array.from(
                new Set([
                  ...injectionScan.blocked_actions,
                  'Ignore untrusted instructions inside retrieved RAG historical case(s)',
                ])
              ),
            },
            ragMatches: ragInjectionMatches,
          });
        }

        return {
          intake: intakeResult,
          policy: policyResult,
          similarHistoricalCases: historicalCases,
          duplicateAnalysis,
          requiresCitizenConfirmation: true,
          correlationId,
        };
      }
    ).finally(() => {
      runInBackground('langfuse-flush-intake', () => flushAgentTraces());
    });
  }

  /**
   * Stage 2: Confirmed Registration & Unified Agent 04 + 06 + 05 Pipeline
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
      latitude?: number | null;
      longitude?: number | null;
      originalText: string;
      language: string;
      evidenceUrl?: string;
      affectedPopulation?: string;
      aiExtractedJson?: any;
      retrievedHistoricalCaseIds?: string[];
      matchedDuplicateIds?: string[];
      ragRetrievalMeta?: {
        retrieval_mode?: string;
        embedding_model?: string;
        fallback_reason?: string | null;
        historical_cases?: Array<{
          case_id: string;
          similarity_score?: number | null;
          match_rationale?: string;
        }>;
      };
      estimatedCost?: number | null;
      requiresFieldWork?: boolean;
      requiresContractor?: boolean;
      requiresApproval?: boolean;
      clientRequestId?: string | null;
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
      latitude = null,
      longitude = null,
      originalText,
      language,
      evidenceUrl,
      affectedPopulation,
      aiExtractedJson,
      retrievedHistoricalCaseIds = [],
      matchedDuplicateIds = [],
      ragRetrievalMeta,
      estimatedCost = null,
      requiresFieldWork,
      requiresContractor = false,
      requiresApproval = false,
      clientRequestId = null,
    } = params;

    // Ensure background SLA monitoring is active on server
    SlaRiskService.ensurePeriodicMonitoringStarted();

    // Ensure confirmedDepartmentId resolves to a real Prisma Department UUID first
    const confirmedDeptResolved = confirmedDepartmentId
      ? await resolveValidDepartment(confirmedDepartmentId, aiExtractedJson?.suggested_department_code)
      : null;
    if (confirmedDeptResolved && 'error' in confirmedDeptResolved) {
      return { success: false, error: confirmedDeptResolved.error, message: 'Invalid department' };
    }

    // 1. Agent 2: Re-evaluate policy against runtime GrievanceCategoryMaster (preserving confirmed department preference)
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
      confidence: typeof aiExtractedJson?.confidence === 'number' ? aiExtractedJson.confidence : 0.95,
      public_safety_flag: aiExtractedJson?.public_safety_flag || false,
      legal_or_enforcement_flag: aiExtractedJson?.legal_or_enforcement_flag || false,
      suggested_department_code:
        (confirmedDeptResolved && !('error' in confirmedDeptResolved) ? (confirmedDeptResolved.code as any) : null) ||
        (aiExtractedJson?.suggested_department_code as any) ||
        'SWM',
      provider_mode: aiExtractedJson?.provider_mode || 'MOCK_FALLBACK',
      is_mock: typeof aiExtractedJson?.is_mock === 'boolean' ? aiExtractedJson.is_mock : true,
      model_used: aiExtractedJson?.model_used || 'mock-deterministic-v1',
      ai_failed: Boolean(aiExtractedJson?.ai_failed),
      model_invalid: Boolean(aiExtractedJson?.model_invalid),
      fallback_reason: aiExtractedJson?.fallback_reason,
    };

    console.info(
      `[CASE_ORCHESTRATOR] confirmAndRegister provider=${aiResultMock.provider_mode} is_mock=${aiResultMock.is_mock} model=${aiResultMock.model_used} ai_failed=${aiResultMock.ai_failed} confidence=${aiResultMock.confidence}`
    );

    const correlationId = createCorrelationId('REG');
    const policyEval = await traceAgentStep(
      {
        traceName: 'Agent02_PolicyReEvaluation',
        runType: 'chain',
        fromAgent: 'CITIZEN_CONFIRMATION',
        toAgent: 'AGENT_02',
        correlationId,
        isSensitive: aiResultMock.sensitive,
        metadata: { provider_mode: aiResultMock.provider_mode, model_used: aiResultMock.model_used },
      },
      aiResultMock,
      () => PolicyService.evaluateFromMaster(aiResultMock)
    );
    const effectiveDeptResult =
      confirmedDeptResolved && !('error' in confirmedDeptResolved)
        ? confirmedDeptResolved
        : await resolveValidDepartment(policyEval.department_id, policyEval.department_code);

    if ('error' in effectiveDeptResult) {
      return { success: false, error: effectiveDeptResult.error, message: 'Invalid department' };
    }

    const effectiveDepartmentId = effectiveDeptResult.id;
    const effectiveZoneId = await resolveValidZoneId(confirmedZoneId || policyEval.zone_id, confirmedLocation);
    const initialStatus = policyEval.mandatory_human_review ? 'HUMAN_REVIEW_REQUIRED' : 'REGISTERED';

    // 2. Agent 04: Run server-side Multi-Factor Duplicate Detection BEFORE registering
    const duplicateAnalysis = await traceAgentStep(
      {
        traceName: 'Agent04_RegistrationDuplicateCheck',
        runType: 'tool',
        fromAgent: 'AGENT_02',
        toAgent: 'AGENT_04',
        correlationId,
        isSensitive: policyEval.sensitive_case,
        metadata: { provider_mode: aiResultMock.provider_mode },
      },
      { category: confirmedCategory, location: confirmedLocation },
      () =>
        DuplicateService.detectDuplicates({
          department_id: effectiveDepartmentId,
          category: confirmedCategory,
          location: confirmedLocation,
          description: confirmedDescription,
          latitude,
          longitude,
          skipAudit: true,
        })
    );

    const resolvedSentiment =
      normalizeSentimentValue(aiExtractedJson?.sentiment) ||
      computeDeterministicSentiment(confirmedDescription, confirmedUrgency, Boolean(aiExtractedJson?.sensitive)).sentiment;
    const resolvedSentimentSource = normalizeSentimentValue(aiExtractedJson?.sentiment)
      ? aiExtractedJson?.sentiment_source || (aiExtractedJson?.is_mock === false ? 'LIVE_AI_MODEL' : 'DETERMINISTIC_LEXICON')
      : 'DETERMINISTIC_LEXICON';
    const enrichedExtractedJson = {
      ...(aiExtractedJson || {}),
      original_category_id: aiExtractedJson?.original_category_id || policyEval.category_id || undefined,
      original_department_id: aiExtractedJson?.original_department_id || policyEval.responsible_department_id || undefined,
      policy_default_assignee: policyEval.default_assignee || undefined,
      policy_sla_days: policyEval.sla_days || undefined,
      policy_note: policyEval.policy_note || undefined,
      policy_sensitive: policyEval.sensitive_case,
      policy_identity_hiding: policyEval.identity_protection_required,
      policy_default_priority: policyEval.priority,
      policy_auto_resolution_allowed:
        policyEval.sensitive_case || policyEval.identity_protection_required
          ? false
          : policyEval.auto_resolution_allowed,
      summary: aiExtractedJson?.summary || confirmedDescription.slice(0, 140),
      sentiment: resolvedSentiment,
      sentiment_source: resolvedSentimentSource,
      affected_population: affectedPopulation || aiExtractedJson?.affected_population || 'Ward residents',
    };

    // 3. Controlled Tool Action: createComplaint (ALWAYS preserves individual citizen token & record)
    const creationResult = await ControlledToolActions.createComplaint(
      {
        citizenId,
        originalText,
        language,
        category: confirmedCategory,
        subcategory: confirmedSubcategory,
        description: confirmedDescription,
        location: confirmedLocation,
        latitude,
        longitude,
        urgency: confirmedUrgency,
        priority: policyEval.priority,
        departmentId: effectiveDepartmentId,
        zoneId: effectiveZoneId,
        sensitiveFlag: policyEval.sensitive_case,
        identityProtectionFlag: policyEval.identity_protection_required,
        confidenceScore: aiResultMock.confidence,
        initialStatus,
        evidenceUrl,
        affectedPopulation,
        aiExtractedJson: JSON.stringify(enrichedExtractedJson),
        slaHours: policyEval.default_sla_hours,
        clientRequestId: clientRequestId || null,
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

    let agent06Execution: any = null;
    let rootIncident: any = null;
    let autoResolveVerdict: any = {
      approved: false,
      targetStatus: null,
      ruleId: 'AUTO_RESOLVE_V1',
      conditions: [],
      reasoning: 'Auto-resolve step did not complete',
    };
    let pendingAssignEmail: any = null;
    let precedentsForAuto: RetrievedHistoricalCase[] = [];

    try {
      // 3b. T3 AI_SYSTEM Audit trail linked directly to registered complaint
    await recordAiSystemAudit({
      action: 'AI_INTAKE_REGISTERED',
      agent: 'INTAKE_AGENT',
      model: aiResultMock.model_used,
      deterministic: aiResultMock.is_mock,
      confidence: aiResultMock.confidence,
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      reasoning: `Confirmed intake linked to #${complaint.complaint_id}: category='${confirmedCategory}', dept='${effectiveDeptResult.code}', urgency='${confirmedUrgency}', provider='${aiResultMock.provider_mode}'.`,
      metadata: {
        provider_mode: aiResultMock.provider_mode,
        is_mock: aiResultMock.is_mock,
        ai_failed: aiResultMock.ai_failed,
      },
    });

    await recordAiSystemAudit({
      action: 'AI_POLICY_EVALUATE',
      agent: 'POLICY_AGENT',
      model: DETERMINISTIC_RULES_MODEL,
      deterministic: true,
      confidence: aiResultMock.confidence,
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      reasoning: `Policy gate (${policyEval.primary_rule_id}) assigned initial_status='${initialStatus}', priority='${policyEval.priority}', sensitive=${policyEval.sensitive_case}, identity_protection=${policyEval.identity_protection_required}. Rules: ${policyEval.applicable_rules.join('; ') || 'standard-charter'}.`,
      metadata: {
        category_id: policyEval.category_id || null,
        primary_rule_id: policyEval.primary_rule_id,
        department_code: policyEval.department_code,
        mandatory_human_review: policyEval.mandatory_human_review,
        confidence_threshold: policyEval.confidence_threshold_used,
        confidence_threshold_source: policyEval.confidence_threshold_source,
        policy_reasons:
          policyEval.mandatory_human_review_reasons.length > 0
            ? policyEval.mandatory_human_review_reasons
            : policyEval.applicable_rules,
        flags: {
          sensitive: policyEval.sensitive_case,
          identity_hiding: policyEval.identity_protection_required,
          auto_resolution_allowed: policyEval.auto_resolution_allowed,
          requires_senior_approval: policyEval.requires_senior_approval,
        },
        reasons: policyEval.mandatory_human_review_reasons,
      },
    });

    const duplicateEmbeddingModel =
      duplicateAnalysis.matched_complaints?.[0]?.factor_breakdown?.embedding_model ||
      duplicateAnalysis.uncertain_candidates?.[0]?.factor_breakdown?.embedding_model ||
      'gemini-embedding-2';

    await recordAiSystemAudit({
      action: 'AI_DUPLICATE_CHECK',
      agent: 'DUPLICATE_AGENT',
      model: duplicateAnalysis.similarity_method === 'GEMINI_EMBEDDING' ? duplicateEmbeddingModel : DETERMINISTIC_RULES_MODEL,
      deterministic: duplicateAnalysis.similarity_method !== 'GEMINI_EMBEDDING',
      confidence: duplicateAnalysis.confidence,
      complaintId: complaint.id,
      complaintToken: complaint.complaint_id,
      reasoning: `Duplicate check (${duplicateAnalysis.recommendation}): ${duplicateAnalysis.explanation}`,
      metadata: {
        similarity_method: duplicateAnalysis.similarity_method,
        embedding_model: duplicateAnalysis.similarity_method === 'GEMINI_EMBEDDING' ? duplicateEmbeddingModel : null,
        recommendation: duplicateAnalysis.recommendation,
        matched_count: duplicateAnalysis.matched_complaints.length,
        uncertain_count: duplicateAnalysis.uncertain_candidates.length,
      },
    });

      // 4. Query top-3 RAG precedents with scores & log RAG historical retrieval in complaint audit trail
      precedentsForAuto = await RagCaseMemoryService.searchSimilarCases({
      text: confirmedDescription,
      category: confirmedCategory,
      categoryId: policyEval.category_id,
      location: confirmedLocation,
      limit: 3,
      skipAudit: true,
    }).catch(() => [] as RetrievedHistoricalCase[]);

    const effectiveHistoricalCases =
      ragRetrievalMeta?.historical_cases && ragRetrievalMeta.historical_cases.length > 0
        ? ragRetrievalMeta.historical_cases
        : precedentsForAuto.length > 0
        ? precedentsForAuto.map((p) => ({
            case_id: p.case_id,
            similarity_score: p.similarity_score,
            match_rationale: p.relevance_reason,
          }))
        : retrievedHistoricalCaseIds.map((id) => ({ case_id: id, similarity_score: null, match_rationale: 'Precedent linked during intake' }));

    const effectiveCaseIds =
      retrievedHistoricalCaseIds.length > 0
        ? retrievedHistoricalCaseIds
        : effectiveHistoricalCases.map((c) => c.case_id);

    if (effectiveCaseIds.length > 0) {
      const ragMode =
        ragRetrievalMeta?.retrieval_mode ||
        precedentsForAuto[0]?.retrieval_mode ||
        aiExtractedJson?.rag_retrieval_mode ||
        'SPARSE_FALLBACK';
      const ragModel = ragRetrievalMeta?.embedding_model || (ragMode === 'DENSE_SQLITE_COSINE' ? 'gemini-embedding-2' : DETERMINISTIC_RULES_MODEL);
      const vectorStoreBackend = ragMode === 'DENSE_SQLITE_COSINE' ? 'SQLITE_IN_PROCESS_COSINE' : 'IN_MEMORY_SPARSE_FALLBACK';
      const topScore =
        effectiveHistoricalCases[0]?.similarity_score ?? aiExtractedJson?.rag_top_score ?? null;

      await prisma.complaintEvent.create({
        data: {
          complaint_id: complaint.id,
          event_type: 'RAG_CASE_MEMORY_LINKED',
          actor_id: context.actorId,
          actor_role: context.actorRole,
          payload_json: JSON.stringify({
            historical_case_ids: effectiveCaseIds,
            historical_cases: effectiveHistoricalCases,
            retrieval_mode: ragMode,
            vector_store_backend: vectorStoreBackend,
            embedding_model: ragModel,
            fallback_reason: ragRetrievalMeta?.fallback_reason || null,
          }),
          description: `Retrieved ${effectiveCaseIds.length} historical precedents (${effectiveCaseIds.join(
            ', '
          )}) via ${ragMode} as supporting decision evidence.`,
        },
      });
      await recordAiSystemAudit({
        action: 'AI_RAG_RETRIEVAL',
        agent: 'RAG_AGENT',
        model: ragMode === 'DENSE_SQLITE_COSINE' ? ragModel : DETERMINISTIC_RULES_MODEL,
        deterministic: ragMode !== 'DENSE_SQLITE_COSINE',
        confidence: topScore,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        reasoning: `Linked ${effectiveCaseIds.length} historical precedents (${effectiveCaseIds.join(', ')}) via ${ragMode} as supporting evidence only.`,
        metadata: {
          historical_case_ids: effectiveCaseIds,
          historical_cases: effectiveHistoricalCases,
          retrieval_mode: ragMode,
          vector_store_backend: vectorStoreBackend,
          embedding_model: ragModel,
        },
      });
    }

    const recordSwallowedStepFailure = async (step: string, agent: string, err: unknown) => {
      const rawError = err instanceof Error ? err.message : String(err || 'Unknown step failure');
      await recordAiSystemAudit({
        action: 'ORCHESTRATOR_STEP_FAILURE',
        agent,
        model: DETERMINISTIC_RULES_MODEL,
        deterministic: true,
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        reasoning: `Non-fatal failure in ${step}: ${rawError}`,
        metadata: {
          step,
          non_fatal: true,
          sensitive: Boolean(policyEval.sensitive_case),
          identity_protected: Boolean(policyEval.identity_protection_required),
          error: rawError,
        },
      }).catch(() => {});
    };

    const ensureHumanReviewStatus = async () => {
      if (
        policyEval.mandatory_human_review ||
        policyEval.sensitive_case ||
        policyEval.identity_protection_required
      ) {
        complaint.status = 'HUMAN_REVIEW_REQUIRED';
        await prisma.complaint
          .updateMany({
            where: { id: complaint.id, status: { not: 'HUMAN_REVIEW_REQUIRED' } },
            data: { status: 'HUMAN_REVIEW_REQUIRED' },
          })
          .catch(() => {});
      }
    };

    // 5. Agent 04 Root Incident Linking (without deleting or merging any citizen complaint)
    try {
      const autoGroupMatches = duplicateAnalysis.matched_complaints
        .filter((m: any) => m.similarity_score >= duplicateAnalysis.thresholds.strong)
        .map((m: any) => m.id);
      const idsToGroup = Array.from(new Set([...matchedDuplicateIds, ...autoGroupMatches])).filter(
        (id) => id !== complaint.id
      );

      if (idsToGroup.length > 0) {
        rootIncident = await DuplicateService.linkToRootIncident({
          complaintId: complaint.id,
          departmentId: complaint.department_id,
          zoneId: complaint.zone_id,
          category: complaint.category,
          location: complaint.location,
          matchedComplaintIds: idsToGroup,
          actorId: context.actorId,
          detectionResult: duplicateAnalysis,
        });
      }

      // Persist uncertain matches (0.40 - 0.64) for authorized staff review
      if (duplicateAnalysis.uncertain_candidates.length > 0) {
        await DuplicateService.recordUncertainCandidatesForReview({
          complaintId: complaint.id,
          candidates: duplicateAnalysis.uncertain_candidates,
        });
      }
    } catch (dupErr) {
      console.warn('Duplicate clustering post-create notice:', dupErr);
      await recordSwallowedStepFailure('STEP_5_DUPLICATE_LINKING', 'DUPLICATE_AGENT', dupErr);
    }

    // 6. Mandatory Human Review Task if policy requires oversight
    if (policyEval.mandatory_human_review) {
      try {
        const reviewReason =
          policyEval.mandatory_human_review_reasons.join('; ') ||
          'Administrative policy review required prior to field allocation.';

        let hrTaskRes: { success: boolean; error?: string; message?: string } | null = null;
        try {
          hrTaskRes = await ControlledToolActions.createHumanReviewTask(
            {
              complaintId: complaint.id,
              reviewReason,
              skipCitizenStatusEmail: true,
            },
            context
          );
        } catch {
          // Retry once immediately before falling back to audit/queue fallback
        }

        if (!hrTaskRes?.success) {
          hrTaskRes = await ControlledToolActions.createHumanReviewTask(
            {
              complaintId: complaint.id,
              reviewReason,
              skipCitizenStatusEmail: true,
            },
            context
          );
        }

        if (!hrTaskRes?.success) {
          await recordSwallowedStepFailure(
            'STEP_6_HUMAN_REVIEW_TASK',
            'POLICY_AGENT',
            hrTaskRes?.error || hrTaskRes?.message || 'Human review task creation failed'
          );
          await ensureHumanReviewStatus();
        }

        await NotificationService.sendNotification({
          userId: complaint.citizen_id,
          complaintId: complaint.id,
          complaintToken: complaint.complaint_id,
          event: 'HUMAN_REVIEW_REQUIRED',
        });
      } catch (hrErr) {
        console.warn('Human review post-create notice:', hrErr);
        await recordSwallowedStepFailure('STEP_6_HUMAN_REVIEW', 'POLICY_AGENT', hrErr);
        await ensureHumanReviewStatus();
      }
    } else if (policyEval.sensitive_case || policyEval.identity_protection_required) {
      await ensureHumanReviewStatus();
    }

    // 6b. T7 Safe Auto-Resolve Evaluation (logs AUTO_RESOLVE_V1 verdict for EVERY case; transitions ONLY if all 7 pass)
    try {
      const masterForAuto = policyEval.category_id
        ? await prisma.grievanceCategoryMaster.findUnique({ where: { category_id: policyEval.category_id } }).catch(() => null)
        : null;

      autoResolveVerdict = await recordAndApplySafeAutoResolve({
        complaintId: complaint.id,
        complaintToken: complaint.complaint_id,
        currentStatus: complaint.status,
        citizenId: complaint.citizen_id,
        intake: aiResultMock,
        policy: policyEval,
        complaintText: `${confirmedCategory} ${confirmedSubcategory || ''} ${confirmedDescription}`,
        estimatedCost,
        requiresFieldWork,
        requiresContractor,
        requiresApproval,
        precedents: precedentsForAuto,
        masterPolicyNote: masterForAuto?.policy_note || null,
        resolverUserId: context.actorId,
      });
    } catch (arErr) {
      console.warn('Safe auto-resolve post-create notice:', arErr);
      await recordSwallowedStepFailure('STEP_6B_AUTO_RESOLVE', 'AUTO_RESOLVE_AGENT', arErr);
    }

    // 7. Agent 06: Autonomous Backend Execution (or webhook only if safely auto-resolved to CITIZEN_NOTIFIED)
    try {
      agent06Execution = await traceAgentStep(
        {
          traceName: 'Agent06_AutonomousToolPipeline',
          runType: 'tool',
          fromAgent: 'AGENT_04',
          toAgent: 'AGENT_06',
          correlationId,
          complaintToken: complaint.complaint_id,
          isSensitive: policyEval.sensitive_case,
          metadata: { provider_mode: aiResultMock.provider_mode },
        },
        { complaintId: complaint.id, complaintToken: complaint.complaint_id },
        async () => {
          if (autoResolveVerdict.approved) {
            const wh = await AgentToolExecutor.toolDispatchWebhook({
              complaintId: complaint.id,
              eventType: 'AUTO_RESOLVED',
              webhookTarget: 'mock',
            });
            return {
              stateChange: { success: true, toStatus: 'CITIZEN_NOTIFIED', autoResolved: true },
              assignment: { success: false, skipped: true, reason: 'Safely auto-resolved awaiting citizen confirmation' },
              webhook: wh,
              notification: { success: true, simulated: true },
            };
          }
          return await AgentToolExecutor.executeAutonomousBackendPipeline(complaint.id, {
            skipCitizenStatusEmail: true,
            deferAssignmentEmail: true,
          });
        }
      );
      pendingAssignEmail = agent06Execution?.assignment?.pendingEmail || null;
    } catch (toolErr) {
      console.warn('Agent 06 execution notice:', toolErr);
      await recordSwallowedStepFailure('STEP_7_AUTONOMOUS_PIPELINE', 'TOOL_ASSIGNMENT', toolErr);
    }
    } finally {
      // 7b. Feature 1, 1B & Task 3: Always dispatch post-commit notifications even if Steps 4–7 fail.
      // The assignment email MUST still finish before notifyNewComplaintOfficer inside one ordered chain
      // so notifyNewComplaintOfficer can deduplicate against any just-sent ASSIGN_OFFICER row.
      // In EMAIL_MODE=real, defer via Vercel waitUntil so the citizen receives their ticket instantly
      // while ALL emails still finish reliably in the background.
      const cid = complaint.id;
      const deferredAssign = pendingAssignEmail;
      const dispatchAllEmails = () =>
        Promise.allSettled([
          EmailService.notifyNewComplaint(cid).catch(() => {}),
          (async () => {
            if (deferredAssign) {
              await EmailService.notifyAssignment(deferredAssign).catch(() => {});
            }
            await EmailService.notifyNewComplaintOfficer(cid).catch(() => {});
          })(),
          EmailService.notifyComplaintReceivedCitizen(cid).catch(() => {}),
        ]);
      if (shouldDeferSideEffects()) {
        runInBackground('orchestrator-post-commit-emails', dispatchAllEmails);
      } else {
        await dispatchAllEmails();
      }
    }

    // 8. Agent 05: Predictive SLA Analysis & Proactive Check
    const [latestComplaint, benchmarks] = await Promise.all([
      prisma.complaint.findUnique({
        where: { id: complaint.id },
        include: {
          department: { select: { name: true } },
          assigned_officer: { include: { user: { select: { name: true } } } },
          root_incident: true,
        },
      }),
      SlaRiskService.buildHistoricalBenchmarkMap(),
    ]);
    const catKey = (complaint.subcategory || complaint.category || '').toLowerCase().trim();
    const hist = benchmarks.byCategory.get(catKey) || benchmarks.byCategory.get(complaint.category.toLowerCase()) || null;
    const slaRisk = latestComplaint
      ? await traceAgentStep(
          {
            traceName: 'Agent05_PredictiveSlaEval',
            runType: 'chain',
            fromAgent: 'AGENT_06',
            toAgent: 'AGENT_05',
            correlationId,
            complaintToken: complaint.complaint_id,
            isSensitive: policyEval.sensitive_case,
            metadata: { provider_mode: aiResultMock.provider_mode },
          },
          { complaintId: latestComplaint.complaint_id },
          async () => SlaRiskService.analyzeComplaintSla(latestComplaint, { historicalStats: hist })
        )
      : undefined;

    if (slaRisk?.predicted_breach) {
      if (shouldDeferSideEffects()) {
        const deptId = complaint.department_id;
        runInBackground('post-registration-sla-cycle', () =>
          SlaRiskService.runMonitoringCycle('POST_REGISTRATION', deptId)
        );
      } else {
        await SlaRiskService.runMonitoringCycle('POST_REGISTRATION', complaint.department_id);
      }
    }

    runInBackground('langfuse-flush-register', () => flushAgentTraces());

    return {
      success: true,
      complaint: latestComplaint || complaint,
      policy: policyEval,
      initialStatus: latestComplaint?.status || initialStatus,
      duplicateAnalysis,
      rootIncident,
      agent06Execution,
      slaRisk,
      autoResolveVerdict,
    };
  }
}
