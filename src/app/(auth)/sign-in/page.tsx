'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { t } from '@/lib/i18n';

const schema = z.object({ email: z.string().email(), password: z.string().min(1) });
const field = 'w-full rounded-2xl border border-line bg-surface px-4 py-3 outline-none focus:border-primary';

export default function SignIn() {
  const s = useSession(); const r = useRouter();
  const [msg, setMsg] = useState<string | null>(null); const [mode, setMode] = useState<'in' | 'reset'>('in');
  const f = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  useEffect(() => { if (s.status === 'in' || s.status === 'locked') { if (!s.recovery) r.replace('/home/'); } }, [s.status, s.recovery, r]);

  if (s.recovery) return <NewPassword />;

  const submit = f.handleSubmit(async (v) => {
    setMsg(null);
    if (mode === 'reset') {
      const { error } = await supabase.auth.resetPasswordForEmail(v.email, { redirectTo: `${location.origin}${process.env.NEXT_PUBLIC_BASE_PATH || ''}/sign-in/` });
      setMsg(error ? error.message : t.signIn.sent); return;
    }
    const { error } = await supabase.auth.signInWithPassword({ email: v.email, password: v.password });
    if (error) setMsg(error.message);
  });
  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <form onSubmit={submit} className="glass w-full max-w-sm space-y-4 p-6" noValidate>
        <div className="text-center"><div className="text-4xl font-extrabold text-primary">নিধি</div><div className="text-sm text-muted">Nidhi</div></div>
        <label className="block text-sm font-medium">{t.signIn.email}<input type="email" autoComplete="username" inputMode="email" className={field} {...f.register('email')} /></label>
        {mode === 'in' && <label className="block text-sm font-medium">{t.signIn.password}<input type="password" autoComplete="current-password" className={field} {...f.register('password')} /></label>}
        {msg && <p role="alert" className="text-sm text-bad">{msg}</p>}
        <button disabled={f.formState.isSubmitting} className="w-full rounded-2xl bg-primary py-3 font-semibold text-onprimary shadow-[var(--glow)]">{mode === 'in' ? t.signIn.go : t.signIn.reset}</button>
        <button type="button" onClick={() => { setMode(mode === 'in' ? 'reset' : 'in'); setMsg(null); }} className="block w-full text-center text-sm text-muted underline">{mode === 'in' ? t.signIn.forgot : t.signIn.go}</button>
      </form>
    </div>
  );
}

function NewPassword() {
  const r = useRouter(); const [msg, setMsg] = useState<string | null>(null);
  const f = useForm<{ password: string }>({ resolver: zodResolver(z.object({ password: z.string().min(8) })) });
  const submit = f.handleSubmit(async (v) => {
    const { error } = await supabase.auth.updateUser({ password: v.password, data: { must_change_password: false } });
    if (error) setMsg(error.message); else { location.assign(`${process.env.NEXT_PUBLIC_BASE_PATH || ''}/home/`); void r; }
  });
  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <form onSubmit={submit} className="glass w-full max-w-sm space-y-4 p-6">
        <h1 className="text-xl font-bold">{t.signIn.newPassword}</h1>
        <input type="password" autoComplete="new-password" aria-label={t.signIn.password} className={field} {...f.register('password')} />
        {f.formState.errors.password && <p role="alert" className="text-sm text-bad">At least 8 characters</p>}
        {msg && <p role="alert" className="text-sm text-bad">{msg}</p>}
        <button className="w-full rounded-2xl bg-primary py-3 font-semibold text-onprimary">{t.signIn.save}</button>
      </form>
    </div>
  );
}
