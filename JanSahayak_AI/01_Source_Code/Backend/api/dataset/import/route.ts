// Admin-only Validated CSV Dataset Import API (T5)
// Dry-run by default (`apply: false`). Requires explicit `overwrite: true` to replace existing data.

import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/server-auth';
import { validateAndImportDataset } from '@/lib/services/dataset-importer';
import { PolicyService } from '@/lib/services/policy-service';

export async function POST(req: NextRequest) {
  try {
    const auth = requirePermission(req, 'CONFIG_MANAGE');
    if ('response' in auth) return auth.response;

    const body = await req.json();
    const report = await validateAndImportDataset({
      departmentsCsv: body.departmentsCsv,
      categoriesCsv: body.categoriesCsv,
      historyCsv: body.historyCsv,
      apply: Boolean(body.apply),
      overwrite: Boolean(body.overwrite),
      dataOrigin: body.dataOrigin || 'SYNTHETIC_DEMO',
    });

    if (report.applied) {
      PolicyService.invalidateCache();
    }

    return NextResponse.json(report, { status: report.valid ? 200 : 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || 'Dataset import failed' }, { status: 500 });
  }
}
