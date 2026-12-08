'use client';
import { useSession } from './session';

/** What the person may do decides which home they get. Roles are admin-managed data, so this only looks at permissions. */
export type Persona = 'manager' | 'contributor' | 'viewer';
export function usePersona(): Persona {
  const s = useSession();
  if (s.can('expense.approve')) return 'manager';
  if (s.canAny('expense.submit', 'expense.d2v_submit', 'donation.record', 'sponsorship.record')) return 'contributor';
  return 'viewer';
}
