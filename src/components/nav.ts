import { Banknote, BellRing, ShieldCheck, HandCoins, Users, Search as SearchIcon, Activity, CheckCircle2, FolderOpen, Home, Landmark, LayoutGrid, Receipt, Settings, TrendingUp, UserRound, type LucideIcon } from 'lucide-react';
import { t } from '@/lib/i18n';

export interface NavItem { href: string; label: string; icon: LucideIcon; any?: string[]; badge?: 'approvals' }
/** `any`: the item shows if the person holds at least one of these permissions. The server still enforces them. */
export const NAV: NavItem[] = [
  { href: '/home/', label: t.nav.home, icon: Home },
  { href: '/actions/', label: t.nav.actions, icon: BellRing },
  { href: '/search/', label: t.nav.search, icon: SearchIcon },
  { href: '/activity/', label: t.nav.activity, icon: Activity, any: ['donation.record', 'expense.submit', 'report.read'] },
  { href: '/validation/', label: t.nav.validation, icon: ShieldCheck, any: ['donation.verify', 'donation.record'] },
  { href: '/claims/', label: t.nav.claims, icon: HandCoins, any: ['expense.submit', 'expense.d2v_submit', 'expense.approve', 'expense.verify_d2v', 'expense.pay'] },
  { href: '/receipts/', label: t.nav.receipts, icon: Receipt, any: ['donor.read', 'donation.record', 'sponsorship.record', 'money.read_all'] },
  { href: '/expenses/', label: t.nav.expenses, icon: Banknote, any: ['expense.submit', 'money.read_all'] },
  { href: '/approvals/', label: t.nav.approvals, icon: CheckCircle2, any: ['expense.approve'], badge: 'approvals' },
  { href: '/money/', label: t.nav.money, icon: Landmark, any: ['money.read_all', 'account.transfer'] },
  { href: '/plan/', label: t.nav.plan, icon: LayoutGrid, any: ['budget.manage', 'event.manage', 'fund.manage', 'money.read_all'] },
  { href: '/documents/', label: t.nav.documents, icon: FolderOpen, any: ['money.read_all', 'proof.upload', 'document.read'] },
  { href: '/reports/', label: t.nav.reports, icon: TrendingUp, any: ['report.read'] },
  { href: '/people/', label: t.nav.people, icon: Users, any: ['users.manage', 'report.read'] },
  { href: '/admin/', label: t.nav.admin, icon: Settings, any: ['users.manage', 'settings.manage', 'lookups.manage', 'policy.manage', 'org.manage'] },
  { href: '/account/', label: t.nav.account, icon: UserRound },
];
