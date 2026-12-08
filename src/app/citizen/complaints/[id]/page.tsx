import GrievanceDetailView from '@/components/pages/GrievanceDetailView';

export default function CitizenComplaintDetailPage({ params }: { params: { id: string } }) {
  return <GrievanceDetailView id={params.id} />;
}
