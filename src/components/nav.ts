import {
  ChartNoAxesCombined,
  HandHeart,
  History,
  House,
  Layers,
  ListChecks,
  ReceiptText,
  Settings,
} from 'lucide-react';
import type { Role } from '@/lib/data/home';
export const icons = {
  Home: House,
  Donation: HandHeart,
  Expenses: ReceiptText,
  Budget: Layers,
  'Action Centre': ListChecks,
  'My Activity': History,
  Reports: ChartNoAxesCombined,
  Administration: Settings,
};
export type Page = keyof typeof icons;
export function pages(role: Role) {
  return (Object.keys(icons) as Page[]).filter((p) => {
    if (p === 'My Activity') return role === 'volunteer';
    if (p === 'Action Centre' || p === 'Administration') return role === 'treasurer_admin';
    return true;
  });
}
export const entries = [
  'Record Donation',
  'Record Sponsorship',
  'Donation Promise',
  'Sponsorship Promise',
  'Reimbursement',
  'Vendor payment',
  'Cash handovers and deposits',
] as const;
export type Entry = (typeof entries)[number];
export type Overlay =
  | Entry
  | 'New Entry'
  | 'Record Contribution'
  | 'Record Promise'
  | 'Record an Expense'
  | 'More'
  | 'Browse'
  | 'Notifications'
  | 'Profile'
  | 'Create event'
  | 'Activity details';
export type Open = (name: Overlay | null) => void;
export type Navigate = (page: Page, kind?: 'donation' | 'sponsorship' | 'expense') => void;
// Volunteers use Expenses only to claim money back, so the page reads Claims for them.
export const pageLabel = (page: Page, role: Role) =>
  page === 'Expenses' && role === 'volunteer' ? 'Claims' : page;
