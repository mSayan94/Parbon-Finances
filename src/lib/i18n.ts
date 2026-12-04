/** UI text lives here (the only place, with seed data and test fixtures, where literals are allowed).
 *  Business labels (statuses, categories, modes, currency, org name) come from the database, never from this file. */
export const en = {
  nav: { home: 'Home', receipts: 'Receipts', expenses: 'Expenses', approvals: 'Approvals', money: 'Money', plan: 'Plan', reports: 'Reports', admin: 'Admin', more: 'More', documents: 'Documents', account: 'Account' },
  tabs: { home: 'Home', ledger: 'Money In & Out', events: 'Events & Funds', approvals: 'Approvals' },
  action: { donation: 'Record a donation', sponsorship: 'Record a sponsor payment', expense: 'Submit an expense' },
  signIn: { title: 'Sign in', email: 'Email', password: 'Password', go: 'Sign in', forgot: 'Forgot password?', reset: 'Send reset link', sent: 'Check your email for the link', newPassword: 'Choose a new password', save: 'Save password' },
  people: { show: 'Show', showDisabled: 'Show disabled', showRemoved: 'Show removed', disabled: 'Disabled', removed: 'Removed' },
  invite: {
    /** The message an admin passes on with a new person's sign-in. English first, then Bengali. */
    message: (a: { name: string; org: string; url: string; email: string; password: string }) => [
      `${a.name ? `নমস্কার ${a.name}!` : 'নমস্কার!'} 🙏`,
      `${a.org} - নিধি (Nidhi) অ্যাপে আপনাকে স্বাগত। Welcome to the ${a.org} fund app.`,
      '',
      `🔗 App / অ্যাপ: ${a.url}`,
      `✉️ Email / ইমেইল: ${a.email}`,
      `🔑 Temporary password / সাময়িক পাসওয়ার্ড: ${a.password}`,
      '',
      'প্রথমবার সাইন ইন করার পর আপনাকে নিজের নতুন পাসওয়ার্ড বেছে নিতে হবে। You will be asked to choose your own password the first time you sign in.',
      'এই পাসওয়ার্ড অন্য কাউকে জানাবেন না। Please do not share this password.',
      '',
      `ধন্যবাদ / Thank you,`,
      a.org,
    ].join('\n'),
  },
  lock: { title: 'Locked', hint: 'Use Face ID or your fingerprint to open', retry: 'Unlock', other: 'Sign in with a password instead' },
} as const;
export const t = en;
