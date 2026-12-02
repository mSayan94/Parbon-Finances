'use client';
import { useSyncExternalStore } from 'react';

/** Desktop preview of the phone layout (a 390 px frame). A per-browser choice; phones always get the real full-screen layout. */
const KEY = 'nidhi.phoneframe'; const subs = new Set<() => void>();
const read = () => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } };
export const setPhoneFrame = (on: boolean) => { try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* the choice still applies until reload */ } memo = on; subs.forEach((f) => f()); };
let memo: boolean | null = null;
const snap = () => (memo ??= read());
export const usePhoneFrame = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, snap, () => false);
