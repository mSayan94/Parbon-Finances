/** UI text lives here (the only place, with seed data and test fixtures, where literals are allowed).
 *  Business labels (statuses, categories, modes, currency, org name) come from the database, never from this file. */
export const en = {
  nav: { home: 'Home', receipts: 'Receipts', expenses: 'Expenses', approvals: 'Approvals', money: 'Money', plan: 'Plan', reports: 'Reports', admin: 'Admin', more: 'More', documents: 'Documents', account: 'Account' },
  tabs: { home: 'Home', ledger: 'Money In & Out', events: 'Events & Funds', approvals: 'Approvals' },
  action: { donation: 'Record a donation', sponsorship: 'Record a sponsor payment', expense: 'Submit an expense' },
  signIn: { title: 'Sign in', email: 'Email', password: 'Password', go: 'Sign in', forgot: 'Forgot password?', reset: 'Send reset link', sent: 'Check your email for the link', newPassword: 'Choose a new password', save: 'Save password' },
  lock: { title: 'Locked', hint: 'Use Face ID or your fingerprint to open', retry: 'Unlock', other: 'Sign in with a password instead' },
} as const;
export const t = en;
