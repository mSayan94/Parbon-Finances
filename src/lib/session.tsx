'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { supabase, setActiveOrg, setReadOnlyView } from './supabase';
import { data } from './data';
import { biometric } from './biometric';
import { moneyFormatter } from './format';
import type { Org, PendingWork, Settings, ViewAs, Year } from './types';

type Status = 'loading' | 'out' | 'locked' | 'in';
interface Ctx {
  status: Status; session: Session | null; recovery: boolean;
  orgs: Org[]; org: Org | null; switchOrg: (id: string) => void;
  years: Year[]; year: Year | null; setYear: (id: string) => void;
  settings: Settings; perms: string[]; can: (...codes: string[]) => boolean; canAny: (...codes: string[]) => boolean;
  pending: PendingWork[]; money: ReturnType<typeof moneyFormatter>;
  orgName: string; unlock: () => Promise<boolean>; signOut: () => Promise<void>; ready: boolean;
  /** First thing that failed while opening the app (network, permissions), so the loading screen can say so and offer a retry. */
  bootError: Error | null; retry: () => void;
  /** An admin may preview another user's screens, read only. `perms`/`can` then reflect that user. */
  viewAs: ViewAs | null; canViewAs: boolean; startViewAs: (v: ViewAs) => void; stopViewAs: () => void;
}
const C = createContext<Ctx | null>(null);
export const useSession = () => { const v = useContext(C); if (!v) throw new Error('useSession outside provider'); return v; };

const ls = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [locked, setLocked] = useState(false);
  const [recovery, setRecovery] = useState(false);
  const [orgId, setOrgId] = useState<string | null>(null);
  const [yearId, setYearId] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: d }) => {
      setSession(d.session);
      setLocked(!!d.session && biometric.enabledFor(d.session.user.id));
      setLoaded(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s);
      if (event === 'PASSWORD_RECOVERY') setRecovery(true);
      if (event === 'SIGNED_OUT') { qc.clear(); setOrgId(null); setYearId(null); setActiveOrg(null); setRecovery(false); }
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);

  const [viewAs, setViewAs] = useState<ViewAs | null>(() => {
    try { const v = sessionStorage.getItem('nidhi.viewas'); return v ? (JSON.parse(v) as ViewAs) : null; } catch { return null; }
  });
  const uid = session?.user.id ?? null;
  const unlocked = !!session && !locked;

  const orgsQ = useQuery({ queryKey: ['orgs', uid], queryFn: () => data.organisations(uid!), enabled: unlocked });
  const orgs = useMemo(() => orgsQ.data ?? [], [orgsQ.data]);
  const org = useMemo(() => orgs.find((o) => o.id === orgId) ?? orgs.find((o) => o.id === ls.get('nidhi.org')) ?? orgs[0] ?? null, [orgs, orgId]);
  // The header must be set before any org-scoped query runs, so set it during render, not in an effect.
  // While memberships are still loading, use the organisation this phone used last, so the rest of the app
  // loads in parallel instead of waiting one more round trip. The database ignores it unless the person is a member.
  const oid = org?.id ?? (orgsQ.isPending && unlocked ? ls.get('nidhi.org') : null);
  setActiveOrg(oid);

  const yearsQ = useQuery({ queryKey: ['years', oid], queryFn: data.years, enabled: !!oid });
  const settingsQ = useQuery({ queryKey: ['settings', oid], queryFn: data.settings, enabled: !!oid, staleTime: 5 * 60_000 });
  const permsQ = useQuery({ queryKey: ['perms', oid], queryFn: data.myPermissions, enabled: !!oid });
  const pendingQ = useQuery({ queryKey: ['pending', oid], queryFn: data.pendingWork, enabled: !!oid, refetchInterval: 60_000 });

  const years = useMemo(() => yearsQ.data ?? [], [yearsQ.data]);
  const year = useMemo(() => years.find((y) => y.id === yearId) ?? years.find((y) => y.id === ls.get(`nidhi.year.${oid}`))
    ?? years.find((y) => y.status === 'open') ?? years[0] ?? null, [years, yearId, oid]);
  const settings = useMemo<Settings>(() => settingsQ.data ?? {}, [settingsQ.data]);
  const realPerms = useMemo(() => permsQ.data ?? [], [permsQ.data]);
  // A developer preview, not a feature of the product: needs users.manage, the flag ui.role_preview = 1, and the person named in ui.role_preview_user.
  const canViewAs = realPerms.includes('users.manage') && settings['ui.role_preview'] === 1 && settings['ui.role_preview_user'] === uid;
  const viewing = canViewAs && viewAs && viewAs.userId !== uid ? viewAs : null;   // never honoured for someone who may not manage users
  setReadOnlyView(!!viewing);                                                    // set during render, before any query in this pass runs
  const perms = viewing ? viewing.perms : realPerms;
  const money = useMemo(() => moneyFormatter(settings), [settings]);

  const switchOrg = useCallback((id: string) => {
    ls.set('nidhi.org', id); try { sessionStorage.removeItem('nidhi.viewas'); } catch { /* ignore */ } setViewAs(null); setYearId(null); setActiveOrg(id); qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'orgs' }); setOrgId(id);
  }, [qc]);
  const setYear = useCallback((id: string) => { ls.set(`nidhi.year.${oid}`, id); setYearId(id); }, [oid]);
  const unlock = useCallback(async () => { const okk = await biometric.verify(); if (okk) setLocked(false); return okk; }, []);
  const signOut = useCallback(async () => { try { sessionStorage.removeItem('nidhi.viewas'); } catch { /* ignore */ } setViewAs(null); setReadOnlyView(false); await supabase.auth.signOut(); }, []);
  const startViewAs = useCallback((v: ViewAs) => {
    try { sessionStorage.setItem('nidhi.viewas', JSON.stringify(v)); } catch { /* ignore */ }
    setViewAs(v); void data.logViewAs('view_as.start', v.userId).catch(() => undefined);
  }, []);
  const stopViewAs = useCallback(() => {
    const was = viewAs; try { sessionStorage.removeItem('nidhi.viewas'); } catch { /* ignore */ }
    setViewAs(null); setReadOnlyView(false); if (was) void data.logViewAs('view_as.stop', was.userId).catch(() => undefined);
  }, [viewAs]);

  const bootError = (orgsQ.error ?? yearsQ.error ?? permsQ.error ?? settingsQ.error) as Error | null;
  const retry = useCallback(() => { void qc.invalidateQueries(); }, [qc]);

  const status: Status = !loaded ? 'loading' : !session ? 'out' : locked ? 'locked' : 'in';
  const ready = status === 'in' && !!org && !!year && permsQ.isSuccess && settingsQ.isSuccess;

  // Once the app is open, warm the lists every form uses so screens and dialogs appear instantly.
  useEffect(() => {
    if (!ready || !org) return;
    const warm: [string, () => Promise<unknown>][] = [['modes', data.modes], ['accounts', data.accounts], ['expenseCategories', data.expenseCategories], ['donors', data.donors],
      ['vendors', data.vendors], ['proofKinds', data.proofKinds], ['stages', data.stages], ['fundedBy', data.fundedBy], ['events', data.events], ['members', data.members]];
    for (const [k, fn] of warm) void qc.prefetchQuery({ queryKey: ['lookup', org.id, k], queryFn: fn, staleTime: 60_000 });
  }, [ready, org, qc]);

  const value: Ctx = {
    status, session, recovery: recovery || !!session?.user.user_metadata?.must_change_password, orgs, org, switchOrg, years, year, setYear, settings, perms,
    can: (...c) => c.every((x) => perms.includes(x)), canAny: (...c) => c.some((x) => perms.includes(x)),
    pending: pendingQ.data ?? [], money, orgName: typeof settings['org.name'] === 'string' ? (settings['org.name'] as string) : (org?.name ?? ''),
    unlock, signOut, ready, bootError, retry, viewAs: viewing, canViewAs, startViewAs, stopViewAs,
  };
  return <C.Provider value={value}>{children}</C.Provider>;
}
