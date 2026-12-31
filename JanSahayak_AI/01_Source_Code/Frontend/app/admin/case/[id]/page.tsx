import CaseFileView from '@/components/pages/admin/CaseFileView';

export default function AdminCaseFilePage({ params }: { params: { id: string } }) {
  return <CaseFileView id={params.id} />;
}
