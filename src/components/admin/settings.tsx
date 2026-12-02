'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { data } from '@/lib/data';
import { useSession } from '@/lib/session';
import { Card, Skeleton } from '@/components/ui';
import { Button, TextInput, useAction, useToast } from '@/components/form';

/** Every setting is a key and a JSON value. Thresholds, labels, currency and the organisation's name live here, not in code. */
export function SettingsEditor() {
  const s = useSession(); const q = useQuery({ queryKey: ['allsettings', s.org?.id], queryFn: data.allSettings });
  if (!q.data) return <Skeleton className="h-48" />;
  return (
    <div className="grid gap-3">{q.data.map((r) => <SettingRow key={r.key} k={r.key} value={r.value} description={r.description} canEdit={s.can('settings.manage')} />)}</div>
  );
}
function SettingRow({ k, value, description, canEdit }: { k: string; value: unknown; description: string | null; canEdit: boolean }) {
  const orig = JSON.stringify(value); const [text, setText] = useState(orig); const toast = useToast();
  const save = useAction((v: unknown) => data.saveSetting(k, v), 'Setting saved');
  const go = () => { try { save.mutate(JSON.parse(text)); } catch { toast('That is not valid: use a number, "text in quotes", true/false, or JSON', 'bad'); } };
  return (
    <Card><div className="flex flex-col gap-2 sm:flex-row sm:items-center"><div className="sm:w-1/3"><div className="font-mono text-sm font-semibold">{k}</div>{description && <div className="text-xs text-muted">{description}</div>}</div>
      <TextInput aria-label={k} value={text} disabled={!canEdit} onChange={(e) => setText(e.target.value)} className="font-mono !text-sm" />
      {canEdit && <Button tone="quiet" disabled={text === orig || save.isPending} onClick={go}>Save</Button>}</div></Card>
  );
}
