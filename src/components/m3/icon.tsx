'use client';
import clsx from 'clsx';
import type { IconName } from '@/lib/icons';

/** A Material Symbols Outlined icon. Outline when idle, filled when active. Hidden from screen readers: the control around it carries the name. */
export function Icon({ name, filled, size = 22, className }: { name: IconName; filled?: boolean; size?: number; className?: string }) {
  return <span aria-hidden className={clsx('ms', filled && 'ms-fill', className)} style={{ fontSize: size }}>{name}</span>;
}

