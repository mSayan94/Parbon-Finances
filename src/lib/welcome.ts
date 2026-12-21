import type { Role } from './data/home';

// The welcome message a Treasurer shares with a new user (WhatsApp, e-mail, SMS).
// EDIT THE WORDING HERE. {name}, the role line, the link and the validity are filled in automatically.
const ROLE_LINE: Record<Role, string> = {
  volunteer: 'You can record donations, sponsorships and expenses, and hand over the cash you collect.',
  member_auditor: 'You have read-only access to the committee’s summaries, budgets and reports.',
  treasurer_admin: 'You can manage the committee’s funds, verify records and administer the app.',
};
const ROLE_NAME: Record<Role, string> = {
  volunteer: 'Volunteer',
  member_auditor: 'Member / Auditor',
  treasurer_admin: 'Treasurer / Admin',
};

export function welcomeMessage({
  name,
  role,
  link,
  validMinutes,
  from,
}: {
  name: string;
  role: Role;
  link: string;
  validMinutes: number;
  from: string;
}) {
  const validity =
    validMinutes >= 120 && validMinutes % 60 === 0 ? `${validMinutes / 60} hours` : `${validMinutes} minutes`;
  return [
    `Welcome to Parbon, ${name || 'there'}!`,
    '',
    `You have been added as ${ROLE_NAME[role]} on Parbon, our committee’s finance app for tracking contributions, expenses and balances. ${ROLE_LINE[role]}`,
    '',
    'To get started:',
    '1. Open your one-time sign-in link:',
    link,
    '2. Choose a password (at least 8 characters).',
    '3. From then on, sign in with your email address and that password.',
    '',
    `This link works once and expires in about ${validity}. Please do not share or forward it. If it stops working, ask your Treasurer for a new one.`,
    '',
    `— ${from}`,
  ].join('\n');
}
