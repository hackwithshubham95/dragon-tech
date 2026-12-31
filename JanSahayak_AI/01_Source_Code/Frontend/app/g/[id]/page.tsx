import GrievanceDetailView from '@/components/pages/GrievanceDetailView';

export default function GrievancePage({ params }: { params: { id: string } }) {
  return <GrievanceDetailView id={params.id} />;
}
