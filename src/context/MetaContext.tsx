'use client';

import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { apiGet, type Meta } from '@/lib/ui-api';

type Picker = (o: Record<string, unknown> | null, b: string) => string;

interface Ctx extends Meta {
  ready: boolean;
  wardName: (id: string | null, pick: Picker) => string;
  deptName: (id: string | null, pick: Picker) => string;
  reload: () => void;
}

const MetaContext = createContext<Ctx>({
  wards: [],
  departments: [],
  staff: [],
  announcements: [],
  ready: false,
  wardName: () => '—',
  deptName: () => '—',
  reload: () => {},
});

export function MetaProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta>({ wards: [], departments: [], staff: [], announcements: [] });
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let active = true;
    apiGet<Meta>('meta')
      .then((m) => {
        if (active) {
          setMeta(m);
          setReady(true);
        }
      })
      .catch(() => active && setReady(true));
    return () => {
      active = false;
    };
  }, [tick]);

  return (
    <MetaContext.Provider
      value={{
        ...meta,
        ready,
        reload: () => setTick((t) => t + 1),
        wardName: (id, pick) => {
          const w = meta.wards.find((x) => String(x.id) === String(id));
          return w ? pick(w as unknown as Record<string, unknown>, 'name') : '—';
        },
        deptName: (id, pick) => {
          const d = meta.departments.find((x) => String(x.id) === String(id));
          return d ? pick(d as unknown as Record<string, unknown>, 'name') : '—';
        },
      }}
    >
      {children}
    </MetaContext.Provider>
  );
}

export const useMeta = () => useContext(MetaContext);
