/** UI text lives here (the only place, with seed data and test fixtures, where literals are allowed).
 *  Business labels (statuses, categories, modes, currency, org name) come from the database, never from this file. */
export const en = {
  nav: { home: 'Home', receipts: 'Receipts', expenses: 'Expenses', approvals: 'Approvals', money: 'Money', plan: 'Plan', reports: 'Reports', admin: 'Admin', more: 'More', documents: 'Documents', account: 'Account', actions: 'Action Centre', activity: 'My Activity', search: 'Search' },
  actions: { title: 'Action Centre', sub: 'Everything waiting for you, most important first', empty: 'All caught up', emptyHint: 'Nothing needs your attention.', overBudget: 'Over budget', unplanned: 'Unplanned', open: 'Open',
    kinds: { expense: 'Expense to approve', d2v: 'Direct-to-vendor to verify', reimbursement: 'Reimbursement to approve', returned: 'Returned to you', donation: 'Donation to validate', handover: 'Cash handover to reconcile', disbursement: 'Payment to make' } as Record<string, string> },
  activity: { title: 'My Activity', sub: 'What you have recorded this year', donations: 'Donations recorded', validated: 'Validated', pending: 'Waiting for validation', expenses: 'Expenses submitted', volunteers: 'Volunteers', none: 'Nothing recorded yet' },
  closing: { button: 'Close event', title: 'Close this event', blocked: 'Resolve these before closing', ready: 'Nothing is open. The event can be closed.', reason: 'Note (optional)', confirm: 'Close event', done: 'Event closed',
    items: { pending_donations: 'Donations waiting for validation', pending_expenses: 'Expenses not yet approved', pending_reimbursements: 'Reimbursements not yet settled', cash_handovers_pending: 'Cash handovers not reconciled', payables: 'Bills still unpaid' } as Record<string, string>,
    blocking: ['pending_donations', 'pending_expenses', 'pending_reimbursements', 'cash_handovers_pending'] as string[] },
  notifPrefs: { title: 'Notifications', sub: 'Choose which reminders you get. Required ones cannot be switched off.', required: 'Required', kinds: { approval_reminder: 'Approval reminders', returned: 'Items returned to you' } as Record<string, string> },
  search: { title: 'Search', placeholder: 'Donor, bill number, receipt or reference', hint: 'Type at least two characters', none: 'No matches', kinds: { donor: 'Donor', expense: 'Expense', donation: 'Donation', sponsor: 'Sponsor', vendor: 'Vendor' } as Record<string, string> },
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
