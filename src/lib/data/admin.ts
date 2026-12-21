import { parseAmount } from '../finance';
import { ok, supabase } from '../supabase';
import { retryable } from './entries';
import { type Role, rows } from './home';

export type AdminUser = {
  user_id: string;
  display_name: string;
  role: Role;
  is_active: boolean;
  is_main_treasurer: boolean;
  contact_id: string;
};
export type AdminContact = {
  contact_id: string;
  display_name: string;
  contact_kind: 'person' | 'organisation';
  is_active: boolean;
  email: string | null;
  phone: string | null;
};
export type StartingBalances = {
  bank_paise: number;
  cash_paise: number;
  effective_on: string;
  cash_holder_name: string | null;
  entered_at: string;
};
export type NewUser = { user_id: string; link: string; valid_minutes: number };
export const MAX_ADMINS = 3;
export const roleOptions: [Role, string][] = [
  ['volunteer', 'Volunteer'],
  ['member_auditor', 'Member / Auditor'],
  ['treasurer_admin', 'Treasurer / Admin'],
];
// Fixed v1 rules from the database; displayed, never editable.
export const fixedRules: [string, string][] = [
  ['Financial year', 'January – December'],
  ['Currency', 'Indian Rupee (₹)'],
  ['Approval threshold', '₹2,000 (explicit approval at or above)'],
  ['Payment methods', 'Cash, UPI, Bank transfer'],
  ['Administrators', `At most ${MAX_ADMINS} active, one Main Treasurer`],
];

export const adminData = {
  users: () =>
    rows<AdminUser>(
      'v_app_users',
      'user_id,display_name,role,is_active,is_main_treasurer,contact_id',
      'display_name,user_id',
    ),
  contacts: () =>
    rows<AdminContact>(
      'v_contacts',
      'contact_id,display_name,contact_kind,is_active,email,phone',
      'display_name,contact_id',
    ),
  async starting() {
    return ok(
      await supabase
        .from('v_starting_balances')
        .select('bank_paise,cash_paise,effective_on,cash_holder_name,entered_at')
        .maybeSingle(),
    ) as StartingBalances | null;
  },
  async settings() {
    const list = ok(await supabase.from('v_app_settings').select('setting_key,setting_value')) as {
      setting_key: string;
      setting_value: string;
    }[];
    return Object.fromEntries(list.map((s) => [s.setting_key, s.setting_value])) as Record<string, string>;
  },
};

const unresolved: Record<string, string> = {
  pending_donations: 'donation payments awaiting verification',
  pending_sponsorships: 'sponsorship payments awaiting verification',
  pending_expenses: 'expenses awaiting verification',
  open_reimbursements: 'open reimbursement claims',
  pending_transfers: 'cash transfers awaiting confirmation',
};
// "Cannot close: unresolved items remain {...}" becomes a readable list.
export function closeError(message: string) {
  const json = /\{.*\}/.exec(message)?.[0];
  if (!json) return message;
  try {
    const counts = JSON.parse(json) as Record<string, number>;
    const parts = Object.entries(counts)
      .filter(([, n]) => n > 0)
      .map(([k, n]) => `${n} ${unresolved[k] ?? k.replace(/_/g, ' ')}`);
    return `This event cannot be closed yet. Resolve: ${parts.join(', ')}.`;
  } catch {
    return message;
  }
}

async function linkFunction(body: Record<string, string | undefined>) {
  const { data, error } = await supabase.functions.invoke('create-user', {
    body: { ...body, app_url: `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/sign-in/` },
  });
  if (error) {
    const reply = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(reply?.error ?? 'The sign-in link could not be created. Try again.');
  }
  return data as NewUser;
}

export function adminCommands() {
  const run = retryable();
  const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
  return {
    createEvent(f: FormData) {
      const source = text(f, 'source');
      const common = {
        p_year: Number(text(f, 'year')),
        p_name: text(f, 'name'),
        p_starts_on: text(f, 'starts') || null,
      };
      return source
        ? run('copy_event', { p_source_event_id: source, ...common })
        : run('create_event', common);
    },
    activateEvent: (id: string) => run('activate_event', { p_event_id: id }),
    async closeEvent(id: string, f: FormData) {
      try {
        return await run('close_event', { p_event_id: id, p_reason: text(f, 'reason') });
      } catch (e) {
        throw new Error(closeError(e instanceof Error ? e.message : String(e)));
      }
    },
    async addUser(f: FormData) {
      const existing = text(f, 'contact');
      const contact =
        existing ||
        (await run('create_contact', {
          p_display_name: text(f, 'name'),
          p_contact_kind: 'person',
          p_email: text(f, 'email'),
          p_phone: null,
        }).then((r) => r.contact_id));
      // The sign-in account and its one-time link are created by the create-user server function, which
      // checks the caller is a Treasurer and then runs parbon.create_user as that Treasurer.
      return linkFunction({
        email: text(f, 'email'),
        contact_id: contact,
        role: text(f, 'role'),
        name: text(f, 'name'),
      });
    },
    // A new one-time link for someone whose first link was lost or expired (they have never signed in).
    reissueLink: (f: FormData) => linkFunction({ action: 'reissue', email: text(f, 'email') }),
    updateAccess: (id: string, f: FormData) =>
      run('update_user_access', {
        p_user_id: id,
        p_role: text(f, 'role'),
        p_is_active: text(f, 'active') === 'true',
        p_reason: text(f, 'reason'),
      }),
    transferMain: (f: FormData) =>
      run('transfer_main_treasurer', { p_to_user_id: text(f, 'recipient'), p_reason: text(f, 'reason') }),
    createContact: (f: FormData) =>
      run('create_contact', {
        p_display_name: text(f, 'name'),
        p_contact_kind: text(f, 'kind'),
        p_email: text(f, 'email') || null,
        p_phone: text(f, 'phone') || null,
      }),
    updateContact: (id: string, f: FormData) =>
      run('update_contact', {
        p_contact_id: id,
        p_display_name: text(f, 'name'),
        p_email: text(f, 'email') || null,
        p_phone: text(f, 'phone') || null,
        p_is_active: text(f, 'active') !== 'false',
      }),
    enterStarting: (f: FormData) => {
      const amount = (k: string) => (text(f, k) === '0' ? 0 : parseAmount(text(f, k)));
      return run('enter_starting_balances', {
        p_bank_paise: amount('bank'),
        p_cash_paise: amount('cash'),
        p_effective_on: text(f, 'date'),
        p_cash_holder_user_id: text(f, 'holder'),
      });
    },
    saveSetting: (key: string, value: string) => run('update_setting', { p_key: key, p_value: value }),
  };
}
