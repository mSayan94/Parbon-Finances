import {
  House,
  HandHeart,
  ReceiptText,
  Layers,
  ListChecks,
  Wallet,
  ChartNoAxesCombined,
  Settings,
  History,
} from 'lucide-react';
import type { Role } from '@/lib/data/home';
export const icons = {
  Home: House,
  Donation: HandHeart,
  Expenses: ReceiptText,
  Budget: Layers,
  'Action Centre': ListChecks,
  'My Activity': History,
  'Fund Management': Wallet,
  Reports: ChartNoAxesCombined,
  Administration: Settings,
};
export type Page = keyof typeof icons;
export function pages(role: Role) {
  return (Object.keys(icons) as Page[]).filter((p) => {
    if (p === 'My Activity') return role === 'volunteer';
    if (p === 'Action Centre' || p === 'Administration' || p === 'Fund Management')
      return role === 'treasurer_admin';
    return true;
  });
}
export const entries = [
  'Record a Donation',
  'Reimbursement',
  'Vendor payment',
  'Donation promises',
  'Sponsorships',
  'Direct vendor contributions',
  'Cash handovers and deposits',
] as const;
export type Entry = (typeof entries)[number];
// Shortcuts preselect fields in existing entry forms; the writer only receives canonical modes.
export const entryPresets = {
  'Sponsor paid vendor directly': 'Direct vendor contributions',
  'Deposit cash to bank': 'Cash handovers and deposits',
} as const satisfies Record<string, Entry>;
export type EntryPreset = keyof typeof entryPresets;
export type Overlay =
  | Entry
  | EntryPreset
  | 'New Entry'
  | 'Record an Expense'
  | 'More'
  | 'Browse'
  | 'Notifications'
  | 'Profile'
  | 'Create event'
  | 'Add category'
  | 'Activity details';
export type Open = (name: Overlay | null) => void;
export type Navigate = (page: Page, kind?: 'donation' | 'sponsorship' | 'expense') => void;
