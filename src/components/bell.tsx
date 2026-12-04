'use client';
import { useState } from 'react';
import { Bell } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { Modal, useAction } from './form';

export function Bell_() {
  const s = useSession(); const [open, setOpen] = useState(false);
  const q = useQuery({ queryKey: ['notices', s.org?.id], queryFn: data.notices, refetchInterval: 60_000 });
  const read = useAction(() => data.markRead(), 'All marked as read');
  const unread = (q.data ?? []).filter((n) => !n.read_at).length;
  return (
    <>
      <button aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} onClick={() => setOpen(true)} className="relative grid h-10 w-10 place-items-center rounded-ctl bg-alt">
        <Bell size={18} />{unread > 0 && <span className="absolute -top-0.5 -right-0.5 rounded-ctl-sm bg-accent px-1.5 text-[10px] font-bold text-white">{unread}</span>}
      </button>
      {open && (
        <Modal title="Notifications" onClose={() => setOpen(false)}>
          {(q.data ?? []).length === 0 ? <p className="text-sm text-muted">Nothing new.</p> : <ul className="divide-y divide-line">{q.data!.map((n) => (
            <li key={n.id} className="py-3"><div className={`text-sm ${n.read_at ? '' : 'font-semibold'}`}>{n.title}</div>{n.body && <div className="text-sm text-muted">{n.body}</div>}<div className="text-xs text-muted">{n.created_at.slice(0, 16).replace('T', ' ')}</div></li>))}</ul>}
          {unread > 0 && <button className="mt-3 text-sm font-semibold text-primary" onClick={() => read.mutate()}>Mark all as read</button>}
        </Modal>
      )}
    </>
  );
}
