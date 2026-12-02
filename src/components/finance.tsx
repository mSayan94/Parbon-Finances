'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { useHome } from './home/use-home';

type Finance = ReturnType<typeof useHome>;
const Ctx = createContext<Finance | null>(null);
/** One set of dashboard queries shared by the hero card and the four screens, so nothing is fetched twice. `active` is false on screens that do not need them. */
export function FinanceProvider({ active, children }: { active: boolean; children: ReactNode }) { const v = useHome(active); return <Ctx.Provider value={v}>{children}</Ctx.Provider>; }
export function useFinance(): Finance { const v = useContext(Ctx); if (!v) throw new Error('useFinance outside FinanceProvider'); return v; }
