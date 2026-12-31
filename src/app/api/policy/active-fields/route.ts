// Public read-only endpoint returning active policy snapshot version & dynamic form field schemas
// (zero PII, zero secrets — allows the citizen /new form to render live V2–V4 required fields immediately).

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getActivePolicyVersion } from '@/lib/services/live-policy-engine';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [activeVersion, fields, masters] = await Promise.all([
      getActivePolicyVersion(),
      prisma.policyFieldDef.findMany({ orderBy: { field_id: 'asc' } }),
      prisma.grievanceCategoryMaster.findMany({
        where: { is_active_in_version: true },
        select: {
          category_id: true,
          responsible_department_id: true,
          responsible_department: true,
          sla_days: true,
          required_fields: true,
          evidence_mode: true,
        },
      }).catch(() =>
        prisma.grievanceCategoryMaster.findMany({
          select: {
            category_id: true,
            responsible_department_id: true,
            responsible_department: true,
            sla_days: true,
            required_fields: true,
            evidence_mode: true,
          },
        })
      ),
    ]);

    return NextResponse.json({
      activeVersion,
      fields,
      categories: masters,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
