// JanSahayak AI - HackFusion Synthetic Dataset Pack API Route
// Serves inspection data for 20 departments, 30 category master policy rows,
// 800 historical grievance precedents, and SLA performance benchmarks.
// All records strictly labeled SYNTHETIC_DEMO with non-operational contacts.

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { SlaRiskService } from '@/lib/services/sla-risk-service';
import { requireStaff } from '@/lib/server-auth';

export async function GET(req: NextRequest) {
  try {
    const auth = requireStaff(req);
    if ('response' in auth) return auth.response;
    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type') || 'summary';

    if (type === 'summary') {
      const [deptCount, catCount, histCount] = await Promise.all([
        prisma.departmentDirectory.count(),
        prisma.grievanceCategoryMaster.count(),
        prisma.mockGrievanceHistory.count(),
      ]);

      const slaAnalysis = await SlaRiskService.getHistoricalSlaAnalysis();

      return NextResponse.json({
        success: true,
        data_origin: 'SYNTHETIC_DEMO',
        summary: {
          department_directory_count: deptCount,
          grievance_category_master_count: catCount,
          mock_grievance_history_count: histCount,
          sla_compliance_rate_pct: slaAnalysis.compliance_rate_pct,
          avg_resolution_days: slaAnalysis.avg_resolution_days,
          resolved_cases: slaAnalysis.resolved_count,
          in_progress_cases: slaAnalysis.in_progress_count,
        },
        relationships: {
          'mock_grievance_history.category_id': 'grievance_category_master.category_id',
          'mock_grievance_history.department_id': 'department_directory.department_id',
          'grievance_category_master.responsible_department_id': 'department_directory.department_id',
        },
        runtime_source_of_truth: 'grievance_category_master',
        non_operational_notice:
          'All contacts and webhook IDs are synthetic and non-operational. Never sends real external requests.',
      });
    }

    if (type === 'departments') {
      const departments = await prisma.departmentDirectory.findMany({
        orderBy: { department_id: 'asc' },
      });
      return NextResponse.json({
        success: true,
        count: departments.length,
        departments,
        data_origin: 'SYNTHETIC_DEMO',
      });
    }

    if (type === 'categories') {
      const categories = await prisma.grievanceCategoryMaster.findMany({
        orderBy: { category_id: 'asc' },
        include: {
          department: {
            select: { department_id: true, department_name: true },
          },
        },
      });
      return NextResponse.json({
        success: true,
        count: categories.length,
        categories,
        data_origin: 'SYNTHETIC_DEMO',
      });
    }

    if (type === 'history') {
      const page = parseInt(searchParams.get('page') || '1', 10);
      const limit = Math.min(parseInt(searchParams.get('limit') || '50', 10), 100);
      const skip = (page - 1) * limit;
      const categoryId = searchParams.get('category_id');
      const departmentId = searchParams.get('department_id');

      const where: any = {};
      if (categoryId) where.category_id = categoryId;
      if (departmentId) where.department_id = departmentId;

      const [total, history] = await Promise.all([
        prisma.mockGrievanceHistory.count({ where }),
        prisma.mockGrievanceHistory.findMany({
          where,
          skip,
          take: limit,
          orderBy: { grievance_id: 'asc' },
        }),
      ]);

      return NextResponse.json({
        success: true,
        pagination: {
          page,
          limit,
          total,
          total_pages: Math.ceil(total / limit),
        },
        history,
        data_origin: 'SYNTHETIC_DEMO',
      });
    }

    if (type === 'sla-benchmarks') {
      const benchmarks = await SlaRiskService.getHistoricalSlaAnalysis();
      return NextResponse.json({
        success: true,
        benchmarks,
        data_origin: 'SYNTHETIC_DEMO',
      });
    }

    return NextResponse.json(
      { error: 'Invalid type parameter. Supported: summary, departments, categories, history, sla-benchmarks' },
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
