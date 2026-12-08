/** The only database access the screens use. Reads come from RLS-filtered tables and views; money is written only by RPC. */
import { core } from './core';
import { lookups } from './lookups';
import { receipts } from './receipts';
import { expenses } from './expenses';
import { money } from './money';
import { plan } from './plan';
import { reports } from './reports';
import { admin } from './admin';
import { dashboard } from './dashboard';
import { v2 } from './v2';
export const data = { ...core, ...lookups, ...receipts, ...expenses, ...money, ...plan, ...reports, ...admin, ...dashboard, ...v2 };
export type { Proof } from './proof';
export type { ActionItem, VolunteerActivity, SearchHit, ClosingItem } from './v2';
