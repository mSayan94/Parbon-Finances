'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Brand, Filigree } from '@/components/brand';
import { InstallApp } from '@/components/install-app';
import { ThemeToggle } from '@/components/theme-toggle';
import { useSession } from '@/lib/session';
import { supabase } from '@/lib/supabase';

export default function SignIn() {
  const s = useSession();
  const router = useRouter();
  const [msg, setMsg] = useState('');
  const [reset, setReset] = useState(false);
  const [show, setShow] = useState(false);
  // A one-time link from a Treasurer carries ?token_hash=...&type=invite|recovery. It is only used when the
  // person presses Continue, so link previews and mail scanners cannot use it up.
  const [link, setLink] = useState<{ hash: string; type: 'invite' | 'recovery' }>();
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(location.search);
    const hash = q.get('token_hash');
    const type = q.get('type');
    if (hash && (type === 'invite' || type === 'recovery')) setLink({ hash, type });
  }, []);
  const openLink = async () => {
    if (!link) return;
    setOpening(true);
    setMsg('');
    const { error } = await supabase.auth.verifyOtp({ token_hash: link.hash, type: link.type });
    setOpening(false);
    history.replaceState(null, '', location.pathname);
    setLink(undefined);
    if (error) setMsg('This link has expired or was already used. Ask your Treasurer for a new one.');
  };
  const welcome = !!s.session?.user.user_metadata.must_change_password;
  const schema = z.object({
    email: s.recovery ? z.string().optional() : z.email('Enter a valid email address.'),
    password:
      reset && !s.recovery
        ? z.string().optional()
        : z
            .string()
            .min(s.recovery ? 8 : 1, s.recovery ? 'Use at least 8 characters.' : 'Enter your password.'),
  });
  const f = useForm<z.infer<typeof schema>>({ resolver: zodResolver(schema) });
  useEffect(() => {
    if ((s.status === 'in' || s.status === 'locked') && !s.recovery) router.replace('/home/');
  }, [s.status, s.recovery, router]);
  const submit = f.handleSubmit(async (v) => {
    setMsg('');
    const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
    const { error } = s.recovery
      ? await supabase.auth.updateUser({ password: v.password, data: { must_change_password: false } })
      : reset
        ? await supabase.auth.resetPasswordForEmail(v.email ?? '', {
            redirectTo: `${location.origin + base}/sign-in/`,
          })
        : await supabase.auth.signInWithPassword({ email: v.email ?? '', password: v.password ?? '' });
    if (error) setMsg(error.message);
    else if (s.recovery) location.assign(`${base}/home/`);
    else if (reset) setMsg('Check your email for a password reset link.');
  });
  return (
    <main className="auth">
      <div className="signin">
        <div className="auth-art">
          <Filigree />
          <Brand />
          <div>
            <h1>
              Committee
              <br />
              finances
            </h1>
            <p>Track contributions, expenses and balances in one place.</p>
          </div>
        </div>
        <form onSubmit={submit} noValidate>
          {!reset && !s.recovery && !link && <InstallApp />}
          <ThemeToggle />
          <h2>
            {link || welcome
              ? 'Welcome to Parbon'
              : s.recovery
                ? 'Choose a password'
                : reset
                  ? 'Reset password'
                  : 'Welcome back'}
          </h2>
          <p>
            {link
              ? 'Your Treasurer has set up your account. Continue to finish signing in.'
              : welcome
                ? 'Choose a password of at least eight characters to finish setting up your account. From now on you will sign in with your email address and this password.'
                : s.recovery
                  ? 'Use at least eight characters.'
                  : reset
                    ? 'Enter the email you use for Parbon.'
                    : 'Sign in to your Parbon account.'}
          </p>
          {!s.recovery && !link && (
            <label>
              Email address
              <input
                type="email"
                autoComplete="username"
                placeholder="you@example.com"
                {...f.register('email')}
              />
            </label>
          )}
          {(!reset || s.recovery) && !link && (
            <label>
              Password
              <span className="password">
                <input
                  type={show ? 'text' : 'password'}
                  autoComplete={s.recovery ? 'new-password' : 'current-password'}
                  placeholder="Enter your password"
                  {...f.register('password')}
                />
                <button
                  type="button"
                  className="icon"
                  aria-label={show ? 'Hide password' : 'Show password'}
                  onClick={() => setShow(!show)}
                >
                  {show ? <EyeOff /> : <Eye />}
                </button>
              </span>
            </label>
          )}
          {(msg || f.formState.errors.email || f.formState.errors.password) && (
            <span role="alert">
              {f.formState.errors.email?.message || f.formState.errors.password?.message || msg}
            </span>
          )}
          {link ? (
            <button type="button" className="primary" disabled={opening} onClick={openLink}>
              Continue
              <ArrowRight size={18} />
            </button>
          ) : (
            <button type="submit" className="primary" disabled={f.formState.isSubmitting}>
              {s.recovery ? 'Save password' : reset ? 'Send reset link' : 'Sign in'}
              <ArrowRight size={18} />
            </button>
          )}
          {!s.recovery && !link && (
            <button
              type="button"
              className="link"
              onClick={() => {
                setReset(!reset);
                setMsg('');
                f.clearErrors();
              }}
            >
              {reset ? 'Back to sign in' : 'Forgot password?'}
            </button>
          )}
        </form>
      </div>
    </main>
  );
}
