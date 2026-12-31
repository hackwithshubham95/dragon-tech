// Step 2 Part C — Server-side V3 evidence_mode enforcement shared across all resolution paths.
// - evidence_mode === 'before_after': requires paired BEFORE and AFTER photos.
// - evidence_mode === 'officer_note': requires a non-empty trimmed officer work note.
// - evidence_mode === null (V1/V2): keeps original rules (passes immediately).

export interface EvidenceCheckResult {
  ok: boolean;
  status: number;
  mode: string | null;
  missing: string[];
  error?: string;
}

export async function checkResolutionEvidenceRequirement(
  db: any,
  complaintId: string,
  options?: {
    note?: string | null;
    incomingBeforeUrl?: string | null;
    incomingAfterUrl?: string | null;
  }
): Promise<EvidenceCheckResult> {
  const complaint = await db.complaint.findUnique({
    where: { id: complaintId },
    select: { id: true, evidence_mode: true },
  });
  const mode = (complaint?.evidence_mode || '').trim().toLowerCase() || null;
  if (!mode) {
    return { ok: true, status: 200, mode: null, missing: [] };
  }

  if (mode === 'before_after') {
    const existingEv = await db.complaintEvidence.findMany({
      where: { complaint_id: complaintId },
      select: { role: true, file_url: true },
    });
    const hasBefore =
      Boolean(options?.incomingBeforeUrl && String(options.incomingBeforeUrl).trim()) ||
      existingEv.some((e: any) => String(e.role || '').toUpperCase() === 'BEFORE' && Boolean(String(e.file_url || '').trim()));
    const hasAfter =
      Boolean(options?.incomingAfterUrl && String(options.incomingAfterUrl).trim()) ||
      existingEv.some((e: any) => String(e.role || '').toUpperCase() === 'AFTER' && Boolean(String(e.file_url || '').trim()));

    const missing: string[] = [];
    if (!hasBefore) missing.push('BEFORE photo');
    if (!hasAfter) missing.push('AFTER photo');
    if (missing.length > 0) {
      return {
        ok: false,
        status: 400,
        mode,
        missing,
        error: `Policy requires paired BEFORE and AFTER photos before resolving (evidence_mode=before_after). Missing: ${missing.join(', ')}.`,
      };
    }
    return { ok: true, status: 200, mode, missing: [] };
  }

  if (mode === 'officer_note') {
    const incomingNote = String(options?.note || '').trim();
    if (incomingNote.length > 0) {
      return { ok: true, status: 200, mode, missing: [] };
    }
    const existingRep = await db.resolutionReport.findFirst({
      where: { complaint_id: complaintId },
      orderBy: { created_at: 'desc' },
      select: { actions_taken: true, verification_notes: true },
    });
    const hasStoredNote = Boolean(
      (existingRep?.actions_taken && String(existingRep.actions_taken).trim()) ||
        (existingRep?.verification_notes && String(existingRep.verification_notes).trim())
    );
    if (!hasStoredNote) {
      return {
        ok: false,
        status: 400,
        mode,
        missing: ['officer_note'],
        error: 'Policy requires a non-empty officer work note before resolving (evidence_mode=officer_note).',
      };
    }
    return { ok: true, status: 200, mode, missing: [] };
  }

  return { ok: true, status: 200, mode, missing: [] };
}
