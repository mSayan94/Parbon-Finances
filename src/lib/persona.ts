'use client';
import { useSession } from './session';

/** The stored persona a set of permissions amounts to (the database derives it the same way). Used to label people in the preview. */
export type StoredPersona = 'admin_treasurer' | 'volunteer' | 'member_auditor';
export function personaOfPerms(perms: string[]): StoredPersona {
  if (perms.includes('expense.approve')) return 'admin_treasurer';
  return ['expense.submit', 'expense.d2v_submit', 'donation.record', 'sponsorship.record'].some((p) => perms.includes(p)) ? 'volunteer' : 'member_auditor';
}

/** What the person may do decides which home they get. Roles are admin-managed data, so this only looks at permissions. */
export type Persona = 'manager' | 'contributor' | 'viewer';
export function usePersona(): Persona {
  const s = useSession();
  if (s.can('expense.approve')) return 'manager';
  if (s.canAny('expense.submit', 'expense.d2v_submit', 'donation.record', 'sponsorship.record')) return 'contributor';
  return 'viewer';
}
