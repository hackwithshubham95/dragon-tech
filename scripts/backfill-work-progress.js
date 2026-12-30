// Non-destructive, idempotent backfill for 8-Stage Work Progress Tracking.
// Populates ONLY what real database records prove (registration, assignment, genuine closure).
// Never fabricates timestamps for intermediate stages.

const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const STAGES = [
  { number: 1, key: 'REGISTRATION' },
  { number: 2, key: 'ASSIGNED_TO_OFFICER' },
  { number: 3, key: 'SITE_INSPECTION' },
  { number: 4, key: 'ESTIMATE_REVIEW' },
  { number: 5, key: 'AWAITING_SANCTION' },
  { number: 6, key: 'WORK_IN_PROGRESS' },
  { number: 7, key: 'WORK_COMPLETED' },
  { number: 8, key: 'CLOSED_WITH_FEEDBACK' },
];

async function backfill() {
  const complaints = await prisma.complaint.findMany({
    include: {
      assigned_officer: { include: { user: { select: { id: true, name: true } } } },
      assignments: { orderBy: { created_at: 'desc' }, take: 1 },
      status_history: { where: { to_status: 'CLOSED' }, orderBy: { created_at: 'desc' }, take: 1 },
      work_cycles: true,
      stage_states: true,
    },
  });

  console.log(`Found ${complaints.length} complaints to inspect for work progress backfill.`);
  let cyclesCreated = 0;
  let stagesCreated = 0;

  for (const c of complaints) {
    if (c.work_cycles.length === 0) {
      await prisma.complaintWorkCycle.create({
        data: {
          complaint_id: c.id,
          cycle_number: 1,
          is_active: c.status !== 'CLOSED' && c.status !== 'CANCELLED_WITH_REASON',
          started_at: c.created_at,
          closed_at: c.status === 'CLOSED' ? c.status_history[0]?.created_at || null : null,
        },
      });
      cyclesCreated++;
    }

    if (c.stage_states.length > 0) continue;

    const assignedAt = c.assignments[0]?.created_at || null;
    const closedAt = c.status === 'CLOSED' ? c.status_history[0]?.created_at || null : null;
    const isCancelled = c.status === 'CANCELLED_WITH_REASON';

    const rows = STAGES.map((s) => {
      if (s.number === 1) {
        return {
          complaint_id: c.id,
          cycle_number: 1,
          stage_number: 1,
          stage_key: s.key,
          status: 'COMPLETED',
          started_at: c.created_at,
          completed_at: c.created_at,
          remarks: 'Grievance registered in system',
          is_historical_untracked: false,
        };
      }
      if (s.number === 2) {
        if (c.assigned_officer_id) {
          return {
            complaint_id: c.id,
            cycle_number: 1,
            stage_number: 2,
            stage_key: s.key,
            status: 'COMPLETED',
            responsible_officer_id: c.assigned_officer_id,
            responsible_name: c.assigned_officer?.user?.name || null,
            started_at: assignedAt,
            completed_at: assignedAt,
            remarks: assignedAt ? 'Assigned to officer' : 'Historical assignment record',
            is_historical_untracked: !assignedAt,
          };
        }
        return {
          complaint_id: c.id,
          cycle_number: 1,
          stage_number: 2,
          stage_key: s.key,
          status: isCancelled ? 'BLOCKED' : 'PENDING',
          is_historical_untracked: true,
        };
      }
      if (s.number === 8 && c.status === 'CLOSED') {
        return {
          complaint_id: c.id,
          cycle_number: 1,
          stage_number: 8,
          stage_key: s.key,
          status: 'COMPLETED',
          started_at: closedAt,
          completed_at: closedAt,
          remarks: 'Historical closed grievance (intermediate stages not tracked)',
          is_historical_untracked: true,
        };
      }
      return {
        complaint_id: c.id,
        cycle_number: 1,
        stage_number: s.number,
        stage_key: s.key,
        status: 'PENDING',
        is_historical_untracked: true,
      };
    });

    await prisma.complaintStageState.createMany({ data: rows, skipDuplicates: true });
    stagesCreated += rows.length;
  }

  console.log(`Backfill complete: ${cyclesCreated} work cycles created, ${stagesCreated} stage states created.`);
}

backfill()
  .catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
