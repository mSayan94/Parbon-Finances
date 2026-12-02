'use client';
import dynamic from 'next/dynamic';
import { Skeleton } from './ui';

/** The chart library is large; load it only on screens that draw a chart, so every other screen opens faster. */
const load = <K extends 'TrendArea' | 'Donut' | 'Bars'>(name: K) =>
  dynamic(() => import('./charts').then((m) => m[name] as never), { ssr: false, loading: () => <Skeleton className="h-40" /> }) as unknown as (typeof import('./charts'))[K];
export const TrendArea = load('TrendArea');
export const Donut = load('Donut');
export const Bars = load('Bars');
