'use client';
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from './data';
import { useSession } from './session';

const L = {
  modes: data.modes, accounts: data.accounts, expenseCategories: data.expenseCategories, donorCategories: data.donorCategories,
  stages: data.stages, fundedBy: data.fundedBy, proofKinds: data.proofKinds, packages: data.packages,
  donors: data.donors, sponsors: data.sponsors, vendors: data.vendors, events: data.events, funds: data.funds, ledgerAccounts: data.ledgerAccounts, members: data.members,
};
type LK = keyof typeof L;
type Item<K extends LK> = Awaited<ReturnType<(typeof L)[K]>>[number];

/** An admin-managed list, cached per organisation. `byId` resolves a foreign key to its row (name, flags). */
export function useLookup<K extends LK>(key: K) {
  const s = useSession();
  const q = useQuery({ queryKey: ['lookup', s.org?.id, key], queryFn: L[key] as () => Promise<Item<K>[]>, staleTime: 60_000, enabled: !!s.org });
  const rows = useMemo(() => (q.data ?? []) as Item<K>[], [q.data]);
  const byId = useMemo(() => new Map(rows.map((r) => [(r as { id: string }).id, r])), [rows]);
  return { rows, byId, loading: q.isLoading, name: (id?: string | null) => (id ? ((byId.get(id) as { name?: string; full_name?: string } | undefined)?.name ?? (byId.get(id) as { full_name?: string } | undefined)?.full_name ?? '') : '') };
}

/** Today as YYYY-MM-DD in the organisation's time zone (setting `timezone`), never parsed from locale text. */
export function useToday() {
  const s = useSession();
  const tz = typeof s.settings.timezone === 'string' ? (s.settings.timezone as string) : undefined;
  return useMemo(() => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()), [tz]);
}

/** Display label for a fixed status, from settings `labels.status`; falls back to the status itself. */
export function useStatusLabel() {
  const s = useSession();
  const labels = (s.settings['labels.status'] ?? {}) as Record<string, string>;
  return (status: string) => labels[status] ?? status.replace(/_/g, ' ');
}
export function useProofRules() {
  const s = useSession();
  return { maxBytes: typeof s.settings['proof.max_bytes'] === 'number' ? (s.settings['proof.max_bytes'] as number) : undefined,
    mimes: Array.isArray(s.settings['proof.allowed_mime']) ? (s.settings['proof.allowed_mime'] as string[]) : undefined };
}
/** Parse a decimal the user typed ("1500.50"). Returns null when it is not a positive plain number. */
export function parseAmount(v: string): number | null {
  const t = v.trim(); if (!/^\d+(\.\d{1,2})?$/.test(t)) return null; const n = Number(t); return n > 0 ? n : null;
}

import { useEffect, useState } from 'react';
/** Tab state that honours `?tab=` on first load (static export: read from the URL on the client, no Suspense needed). */
export function useTab<T extends string>(def: T, allowed: readonly T[]): [T, (t: T) => void] {
  const [tab, set] = useState<T>(def);
  useEffect(() => { const t = new URLSearchParams(location.search).get('tab') as T | null; if (t && allowed.includes(t)) set(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);
  return [tab, set];
}

/** A category's name; a child shows its group first ("Decor › Flowers"), so an expense reads as tagged to the budget. */
export function catPath(l: { byId: Map<string, unknown>; name: (id?: string | null) => string }, id?: string | null) {
  const c = id ? (l.byId.get(id) as { parent_id?: string | null } | undefined) : undefined;
  return c?.parent_id ? `${l.name(c.parent_id)} › ${l.name(id)}` : l.name(id);
}
