// JanSahayak AI - Multi-Agent Workbench API (Agent 2 Policy Gate & Agent 3 RAG Memory)
// Provides live execution, Chain of Thought (CoT), and validation for HackFusion 4.0 evaluation.

import { NextRequest, NextResponse } from 'next/server';
import { getAiIntakeAdapter, IntakeInput } from '@/lib/services/ai-intake';
import { PolicyService } from '@/lib/services/policy-service';
import { RagCaseMemoryService } from '@/lib/services/rag-service';
import { prisma, containsInsensitive } from '@/lib/prisma';
import { createCorrelationId, flushAgentTraces, traceAgentStep } from '@/lib/observability/agent-tracer';
import { requireStaff } from '@/lib/server-auth';

export async function POST(req: NextRequest) {
  const auth = requireStaff(req);
  if ('response' in auth) return auth.response;

  const startTime = Date.now();
  try {
    const body = await req.json();
    const {
      text = '',
      category = '',
      location = '',
      language = 'mr',
      confidenceThreshold = 0.85,
    } = body;

    const trimmed = (text || '').trim();
    if (!trimmed) {
      return NextResponse.json({ error: 'Grievance text is required' }, { status: 400 });
    }

    const intakeInput: IntakeInput = {
      text: trimmed,
      language,
      location: location || 'Nanded Ward Area',
    };

    const correlationId = createCorrelationId('WB');

    // -------------------------------------------------------------
    // STAGE 1: AGENT 1 - CONVERSATIONAL INTAKE & PARSER
    // -------------------------------------------------------------
    const t1Start = Date.now();
    const intakeAdapter = getAiIntakeAdapter();
    const intakeResult = await traceAgentStep(
      {
        traceName: 'Agent01_WorkbenchIntake',
        runType: 'llm',
        fromAgent: 'WORKBENCH_UI',
        toAgent: 'AGENT_01',
        correlationId,
      },
      intakeInput,
      () => intakeAdapter.extractGrievance(intakeInput)
    );
    const t1Duration = Date.now() - t1Start;

    // -------------------------------------------------------------
    // STAGE 2: AGENT 2 - SAFETY & POLICY AGENT (SOURCE OF TRUTH GATE)
    // -------------------------------------------------------------
    const t2Start = Date.now();
    const targetCatId = category && /^C0\d{2}$/i.test(category) ? category.toUpperCase() : undefined;
    const policyResult = await traceAgentStep(
      {
        traceName: 'Agent02_WorkbenchPolicyGate',
        runType: 'chain',
        fromAgent: 'AGENT_01',
        toAgent: 'AGENT_02',
        correlationId,
        isSensitive: intakeResult.sensitive,
      },
      intakeResult,
      () => PolicyService.evaluateFromMaster(intakeResult, targetCatId)
    );

    // Apply Dynamic Confidence Threshold Slider
    const parsedThreshold = typeof confidenceThreshold === 'number' ? confidenceThreshold : 0.85;
    const isBelowConfidenceThreshold = intakeResult.confidence < parsedThreshold;
    if (isBelowConfidenceThreshold) {
      policyResult.mandatory_human_review = true;
      policyResult.mandatory_human_review_reasons.push(
        `Configured Confidence Gate: Score (${Math.round(intakeResult.confidence * 100)}%) is below active threshold (${Math.round(parsedThreshold * 100)}%).`
      );
      policyResult.suggested_initial_status = 'HUMAN_REVIEW_REQUIRED';
      policyResult.auto_routing_allowed = false;
    }

    const t2Duration = Date.now() - t2Start;

    // Fetch master category row details
    let matchedCategoryMaster = null;
    try {
      matchedCategoryMaster = await prisma.grievanceCategoryMaster.findFirst({
        where: {
          OR: [
            { category_id: policyResult.category_id || undefined },
            { subcategory: containsInsensitive(intakeResult.subcategory || intakeResult.category) },
            { category: containsInsensitive(intakeResult.category) },
          ],
        },
        include: {
          department: true,
        },
      });
    } catch (e) {
      console.warn('Category master DB query warning:', e);
    }

    // -------------------------------------------------------------
    // STAGE 3: AGENT 3 - HISTORICAL CASE MEMORY & SEMANTIC RAG
    // -------------------------------------------------------------
    const t3Start = Date.now();
    const resolvedCategoryId = policyResult.category_id || targetCatId || matchedCategoryMaster?.category_id;
    const retrievedPrecedents = await traceAgentStep(
      {
        traceName: 'Agent03_WorkbenchRagMemory',
        runType: 'retriever',
        fromAgent: 'AGENT_02',
        toAgent: 'AGENT_03',
        correlationId,
        isSensitive: policyResult.sensitive_case,
      },
      { text: intakeResult.description || trimmed, resolvedCategoryId },
      () =>
        RagCaseMemoryService.searchSimilarCases({
          text: intakeResult.description || trimmed,
          category: matchedCategoryMaster?.category || category || intakeResult.category,
          categoryId: resolvedCategoryId,
          location: location || intakeResult.location_text,
          limit: 3,
        })
    );
    const t3Duration = Date.now() - t3Start;

    // Average precedent resolution time
    const avgResolutionHours =
      retrievedPrecedents.length > 0
        ? parseFloat(
            (
              retrievedPrecedents.reduce((acc, c) => acc + c.previous_resolution_time_hours, 0) /
              retrievedPrecedents.length
            ).toFixed(1)
          )
        : 24;

    const ragRetrievalMode = retrievedPrecedents[0]?.retrieval_mode || 'SPARSE_FALLBACK';
    const ragVectorBackend = retrievedPrecedents[0]?.vector_store_backend || 'IN_MEMORY_SPARSE_FALLBACK';
    const ragEmbeddingModel = retrievedPrecedents[0]?.embedding_model || 'deterministic-sparse-v1';
    const ragFallbackReason = retrievedPrecedents[0]?.fallback_reason || null;

    // Generate AI Synthesized Field SOP Recommendation
    const synthesizedSop = RagCaseMemoryService.synthesizeFieldSop(
      retrievedPrecedents,
      intakeResult.category,
      policyResult.sensitive_case
    );

    const totalDuration = Date.now() - startTime;

    // Construct HackFusion Chain of Thought (CoT) Logs
    const chainOfThought = [
      {
        agent: 'Agent 1: Intake & NLU Agent',
        status: intakeResult.ai_failed ? 'FALLBACK_HUMAN_REVIEW' : 'SUCCESS',
        durationMs: t1Duration,
        summary: `Parsed raw civic input (${intakeResult.language.toUpperCase()}) via ${
          intakeResult.is_mock ? `Mock AI (${intakeResult.model_used})` : `Live Gemini (${intakeResult.model_used})`
        }. Extracted category: '${intakeResult.category}' (confidence: ${intakeResult.confidence}).`,
        details: {
          provider_mode: intakeResult.provider_mode,
          is_mock: intakeResult.is_mock,
          model_used: intakeResult.model_used,
          ai_failed: intakeResult.ai_failed,
          model_invalid: Boolean(intakeResult.model_invalid),
          fallback_reason: intakeResult.fallback_reason || null,
          detected_language: intakeResult.language,
          confidence_score: intakeResult.confidence,
          urgency: intakeResult.urgency,
          location: intakeResult.location_text,
          sensitive_keyword_detected: intakeResult.sensitive,
        },
      },
      {
        agent: 'Agent 3: Case Memory RAG Agent',
        status: ragRetrievalMode === 'DENSE_SQLITE_COSINE' ? 'DENSE_SQLITE_COSINE' : 'SPARSE_FALLBACK',
        durationMs: t3Duration,
        summary: `Queried 800 historical municipal records via ${ragRetrievalMode} (${ragEmbeddingModel}). Retrieved top ${retrievedPrecedents.length} precedents. Average past resolution time: ${avgResolutionHours} hrs.`,
        details: {
          corpus_size: 800,
          retrieval_mode: ragRetrievalMode,
          vector_store_backend: ragVectorBackend,
          embedding_model: ragEmbeddingModel,
          fallback_reason: ragFallbackReason,
          precedents_retrieved: retrievedPrecedents.map((p) => ({
            case_id: p.case_id,
            category: p.category,
            similarity: `${Math.round(p.similarity_score * 100)}%`,
            prev_resolution_hours: p.previous_resolution_time_hours,
            rationale: p.relevance_reason,
          })),
          hackfusion_disclaimer:
            'Historical cases are supporting evidence only; system never blindly copies past decisions.',
        },
      },
      {
        agent: 'Agent 2: Safety & Policy Agent (Master Gate)',
        status: policyResult.mandatory_human_review ? 'HUMAN_REVIEW_GATE' : 'AUTO_ROUTED',
        durationMs: t2Duration,
        summary: `Evaluated against grievance_category_master. Sensitive: ${
          policyResult.sensitive_case ? 'TRUE (Whistleblower Protection)' : 'FALSE'
        }. Auto-Resolution: ${
          policyResult.auto_routing_allowed ? 'PERMITTED' : 'STRICTLY PROHIBITED'
        }. Final Decision: ${policyResult.suggested_initial_status}.`,
        details: {
          source_of_truth: 'grievance_category_master.csv (30 statutory categories)',
          responsible_department: policyResult.department_name,
          department_code: policyResult.department_code,
          sla_hours: policyResult.default_sla_hours,
          sla_days: Math.round(policyResult.default_sla_hours / 24),
          priority: policyResult.priority,
          sensitive_flag: policyResult.sensitive_case,
          whistleblower_protection: policyResult.identity_protection_required,
          auto_resolution_allowed: !policyResult.mandatory_human_review,
          human_review_required: policyResult.mandatory_human_review,
          human_review_reasons: policyResult.mandatory_human_review_reasons,
          applied_rules: policyResult.applicable_rules,
        },
      },
    ];

    return NextResponse.json({
      success: true,
      trace_id: correlationId,
      execution_time_ms: totalDuration,
      input: {
        raw_text: trimmed,
        language: intakeResult.language,
        location: intakeResult.location_text,
      },
      agent_1_intake: intakeResult,
      agent_2_policy: {
        ...policyResult,
        category_master_row: matchedCategoryMaster,
        confidence_threshold_applied: parsedThreshold,
        confidence_gate_triggered: isBelowConfidenceThreshold,
      },
      agent_3_rag: {
        precedents: retrievedPrecedents,
        avg_resolution_hours: avgResolutionHours,
        corpus_records: 800,
        retrieval_mode: ragRetrievalMode,
        vector_store_backend: ragVectorBackend,
        embedding_model: ragEmbeddingModel,
        fallback_reason: ragFallbackReason,
        synthesized_sop: synthesizedSop,
        disclaimer:
          'Historical cases are supporting evidence only; system never blindly copies past decisions.',
      },
      chain_of_thought: chainOfThought,
      pipeline_decision: {
        status: policyResult.suggested_initial_status,
        can_auto_resolve:
          !policyResult.sensitive_case &&
          !policyResult.mandatory_human_review &&
          !isBelowConfidenceThreshold &&
          policyResult.auto_routing_allowed,
        responsible_dept: policyResult.department_name,
        sla_hours: policyResult.default_sla_hours,
      },
    });
  } catch (error: any) {
    console.error('Agent Workbench API error:', error);
    return NextResponse.json({ error: error.message || 'Internal error' }, { status: 500 });
  } finally {
    await flushAgentTraces();
  }
}

