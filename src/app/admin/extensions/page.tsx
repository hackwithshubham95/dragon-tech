'use client';

import AdminShell from '@/components/AdminShell';
import { AccessGate } from '@/components/pages/admin/shared';
import ExtensionsLabView from '@/components/pages/admin/ExtensionsLabView';

export default function AdminExtensionsPage() {
  return (
    <AdminShell>
      <AccessGate module="extensions">
        <ExtensionsLabView />
      </AccessGate>
    </AdminShell>
  );
}
