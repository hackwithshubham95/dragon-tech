// JanSahayak AI - Foreign Key Validator & Canonical Category/Department Resolver
// Validates User, Department, and DepartmentZone references against live Prisma records
// and consistently maps synthetic master codes (D001..D020) and UI category keys
// to valid municipal Prisma Department rows without bypassing database constraints.

import { prisma } from '@/lib/prisma';
import { DEMO_ACCOUNTS } from '@/lib/auth';

export type MunicipalDeptCode = 'SWM' | 'SAN' | 'WTR' | 'PWD' | 'ELE' | 'GENERAL';

const MASTER_DEPT_TO_CODE: Record<string, MunicipalDeptCode> = {
  D001: 'PWD', // Public Works Department
  D002: 'WTR', // Water Supply Department
  D003: 'SWM', // Sanitation & Waste Department (C008 overridden to SAN below)
  D004: 'SAN', // Public Health & Sanitation Risks
  D005: 'ELE', // Electricity Distribution / Streetlights
  D006: 'GENERAL', // Revenue / Land Administration
  D007: 'GENERAL', // Rural Infrastructure
  D008: 'PWD', // Municipal Administration / Parks & Assets (partial match approved)
  D009: 'GENERAL', // Women & Child Welfare
  D010: 'GENERAL', // Social Justice
  D011: 'GENERAL', // Education Infrastructure
  D012: 'PWD', // Transport / Bus Stops (partial match approved)
  D013: 'GENERAL', // Agriculture / Canal Irrigation
  D014: 'SWM', // Animal Husbandry / Strays (partial match approved)
  D015: 'GENERAL', // Food & Civil Supplies
  D016: 'GENERAL', // Public Safety Liaison
  D017: 'GENERAL', // Women Support Cell (Confidential)
  D018: 'GENERAL', // Child Protection Unit (Confidential)
  D019: 'PWD', // Disaster Management / Storm Flooding (partial match approved)
  D020: 'GENERAL', // District Grievance Coordination Cell
};

const CATEGORY_ID_DEPT_OVERRIDE: Record<string, MunicipalDeptCode> = {
  C006: 'SWM',
  C007: 'SWM',
  C008: 'SAN',
};

export interface UiCategoryMapping {
  deptCode: MunicipalDeptCode;
  masterCategoryId?: string;
  label: string;
}

export const UI_CATEGORY_MAP: Record<string, UiCategoryMapping> = {
  water: { deptCode: 'WTR', masterCategoryId: 'C004', label: 'Water Supply' },
  drainage: { deptCode: 'SAN', masterCategoryId: 'C008', label: 'Drainage & Sewage' },
  road: { deptCode: 'PWD', masterCategoryId: 'C001', label: 'Roads & Potholes' },
  streetlight: { deptCode: 'ELE', masterCategoryId: 'C009', label: 'Streetlight & Electrical' },
  garbage: { deptCode: 'SWM', masterCategoryId: 'C006', label: 'Garbage & Waste' },
  stray: { deptCode: 'SWM', masterCategoryId: 'C024', label: 'Stray Animals / Veterinary' },
  encroachment: { deptCode: 'PWD', masterCategoryId: 'C016', label: 'Encroachment & Civic Space' },
  property_tax: { deptCode: 'SWM', masterCategoryId: 'C013', label: 'Property Tax & Certificates' },
  health: { deptCode: 'SAN', masterCategoryId: 'C011', label: 'Public Health & Sanitation' },
  garden: { deptCode: 'PWD', masterCategoryId: 'C016', label: 'Public Parks & Gardens' },
  other: { deptCode: 'GENERAL', label: 'General Municipal Grievance' },
};

export function resolveMasterDeptCodeStrict(
  masterDeptId?: string | null,
  masterDeptName?: string | null,
  categoryId?: string | null
): MunicipalDeptCode | null {
  if (categoryId) {
    const catOverride = CATEGORY_ID_DEPT_OVERRIDE[categoryId.toUpperCase()];
    if (catOverride) return catOverride;
  }

  const upperId = (masterDeptId || '').trim().toUpperCase();
  if (upperId in MASTER_DEPT_TO_CODE) {
    return MASTER_DEPT_TO_CODE[upperId];
  }
  if (['SWM', 'SAN', 'WTR', 'PWD', 'ELE', 'GENERAL'].includes(upperId)) {
    return upperId as MunicipalDeptCode;
  }

  const lower = (masterDeptName || '').toLowerCase();
  if (lower.includes('water') || lower.includes('irrigation') || lower.includes('aquatic') || lower.includes('canal')) return 'WTR';
  if (lower.includes('electric') || lower.includes('light') || lower.includes('power')) return 'ELE';
  if (lower.includes('drain') || lower.includes('sew') || lower.includes('health')) return 'SAN';
  if (lower.includes('road') || lower.includes('public works') || lower.includes('transport') || lower.includes('park')) {
    return 'PWD';
  }
  if (lower.includes('waste') || lower.includes('sanitation') || lower.includes('garbage')) {
    return 'SWM';
  }
  return null;
}

export function mapMasterDeptToCode(
  masterDeptId?: string | null,
  masterDeptName?: string | null,
  categoryId?: string | null
): MunicipalDeptCode {
  return resolveMasterDeptCodeStrict(masterDeptId, masterDeptName, categoryId) ?? 'GENERAL';
}

const KNOWN_PLACEHOLDER_CITIZEN_IDS = new Set(['citizen-demo-1', 'demo-citizen-id']);

/**
 * Resolves a citizen user ID guaranteed to exist in Prisma `users`.
 * Handles stale demo cookie IDs cleanly while rejecting unknown explicit non-existent IDs.
 */
export async function resolveValidCitizenId(
  rawCitizenId?: string | null,
  sessionUser?: { id: string; email?: string; role?: string } | null
): Promise<{ id: string } | { error: string }> {
  const candidate = (rawCitizenId || '').trim();

  if (candidate) {
    const byId = await prisma.user.findUnique({ where: { id: candidate }, select: { id: true } });
    if (byId) return { id: byId.id };

    const demoMatch = DEMO_ACCOUNTS.find((a) => a.id === candidate);
    if (demoMatch) {
      const byEmail = await prisma.user.findUnique({ where: { email: demoMatch.email }, select: { id: true } });
      if (byEmail) return { id: byEmail.id };
    }

    if (!KNOWN_PLACEHOLDER_CITIZEN_IDS.has(candidate)) {
      if (sessionUser?.email) {
        const bySessionEmail = await prisma.user.findUnique({
          where: { email: sessionUser.email },
          select: { id: true },
        });
        if (bySessionEmail) return { id: bySessionEmail.id };
      }
      return { error: `Invalid citizen_id '${candidate}': referenced user does not exist.` };
    }
  }

  if (sessionUser?.id) {
    const bySession = await prisma.user.findUnique({ where: { id: sessionUser.id }, select: { id: true } });
    if (bySession) return { id: bySession.id };
    if (sessionUser.email) {
      const byEmail = await prisma.user.findUnique({ where: { email: sessionUser.email }, select: { id: true } });
      if (byEmail) return { id: byEmail.id };
    }
  }

  const defaultCitizen = await prisma.user.findFirst({
    where: { role: 'CITIZEN' },
    select: { id: true },
    orderBy: { created_at: 'asc' },
  });
  if (defaultCitizen) return { id: defaultCitizen.id };

  return { error: 'No valid citizen user record found in database.' };
}

/**
 * Validates an actor ID for child audit tables (status_history, evidence).
 */
export async function resolveValidActorId(
  rawActorId?: string | null,
  fallbackUserId?: string | null
): Promise<string | null> {
  const candidate = (rawActorId || '').trim();
  if (candidate) {
    const found = await prisma.user.findUnique({ where: { id: candidate }, select: { id: true } });
    if (found) return found.id;
  }
  if (fallbackUserId) {
    const found = await prisma.user.findUnique({ where: { id: fallbackUserId }, select: { id: true } });
    if (found) return found.id;
  }
  return null;
}

/**
 * Resolves a real active Prisma Department record by UUID, code (SWM/SAN/WTR/PWD/ELE),
 * or synthetic directory ID (D001..D020).
 */
export async function resolveValidDepartment(
  rawDeptIdOrCode?: string | null,
  fallbackDeptCode?: string | null
): Promise<{ id: string; code: string; name: string } | { error: string }> {
  const candidate = (rawDeptIdOrCode || '').trim();

  if (candidate) {
    const direct = await prisma.department.findFirst({
      where: { OR: [{ id: candidate }, { code: candidate.toUpperCase() }] },
      select: { id: true, code: true, name: true },
    });
    if (direct) return direct;

    // Handle synthetic directory code like D001..D020 cleanly
    if (/^D\d{3}$/i.test(candidate)) {
      const mappedCode = mapMasterDeptToCode(candidate);
      const mappedDept = await prisma.department.findFirst({
        where: { code: mappedCode },
        select: { id: true, code: true, name: true },
      });
      if (mappedDept) return mappedDept;
      // Graceful pre-cutover fallback if GENERAL is not yet seeded (e.g., existing SQLite dev/test DB)
      if (mappedCode === 'GENERAL') {
        const swmFallback = await prisma.department.findFirst({
          where: { code: 'SWM' },
          select: { id: true, code: true, name: true },
        });
        if (swmFallback) return swmFallback;
      }
    }

    return { error: `Invalid department_id '${candidate}': referenced department does not exist.` };
  }

  if (fallbackDeptCode) {
    const codeUpper = /^D\d{3}$/i.test(fallbackDeptCode)
      ? mapMasterDeptToCode(fallbackDeptCode)
      : fallbackDeptCode.toUpperCase();
    const byFallback = await prisma.department.findFirst({
      where: { code: codeUpper },
      select: { id: true, code: true, name: true },
    });
    if (byFallback) return byFallback;
    if (codeUpper === 'GENERAL') {
      const swmFallback = await prisma.department.findFirst({
        where: { code: 'SWM' },
        select: { id: true, code: true, name: true },
      });
      if (swmFallback) return swmFallback;
    }
  }

  const defaultDept = await prisma.department.findFirst({
    where: { is_active: true },
    select: { id: true, code: true, name: true },
    orderBy: { code: 'asc' },
  });
  if (defaultDept) return defaultDept;

  return { error: 'No active municipal department found in database.' };
}

/**
 * Validates an optional zone/ward ID against Prisma `department_zones`.
 * Returns null instead of an invalid/empty string so nullable FK never fails.
 */
export async function resolveValidZoneId(
  rawZoneId?: string | null,
  locationText?: string | null
): Promise<string | null> {
  const candidate = (rawZoneId || '').trim();
  if (candidate) {
    const found = await prisma.departmentZone.findFirst({
      where: { OR: [{ id: candidate }, { zone_code: candidate.toUpperCase() }] },
      select: { id: true },
    });
    if (found) return found.id;
  }

  const loc = (locationText || '').replace(/[०-९]/g, (ch) => String(ch.charCodeAt(0) - 0x0966)).toLowerCase();
  const wardMatch = loc.match(/(?:ward|prabhag|प्रभाग|वार्ड)\s*(?:no\.?|क्र\.?)?\s*(\d+)/i);
  if (wardMatch) {
    const paddedCode = `WARD-${wardMatch[1].padStart(2, '0')}`;
    const byCode = await prisma.departmentZone.findFirst({
      where: { zone_code: paddedCode },
      select: { id: true },
    });
    if (byCode) return byCode.id;
  }

  return null;
}
