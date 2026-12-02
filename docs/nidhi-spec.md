# Project: Nidhi (নিধি)

## Multi-Tenant Financial Management Platform for Non-Profit Organisations

You are a senior software architect, full-stack engineer, database designer, security engineer and product developer. Your task is to design and build **Nidhi**, a modern, feature-rich, secure, multi-tenant financial management platform for non-profit organisations, cultural associations, community groups and event-based committees.

This is not a simple expense tracker. It is a complete financial operations and transparency platform that manages donations, sponsorships, central funds, event-wise allocations, budgets, planned and unplanned expenses, approvals, cash and bank accounts, accounting, financial reporting and public transparency.

Build this as a production-oriented application with a strong foundation for future SaaS expansion.

---

# 1. Product Vision

**Product name:** নিধি (Nidhi)

**Product category:** Multi-tenant Financial Management Platform

**Primary market:** Non-profit organisations, cultural associations, community committees, charitable organisations and event-based organisations.

**Initial use case:** Managing the finances of a Bengali cultural association that organises Durga Puja, Saraswati Puja and other cultural activities.

However, do not hardcode the application around Durga Puja or any particular organisation. All programmes and activities must be configurable events so that the same application can support different types of organisations.

### Core objectives

1. Maintain a centralised record of all organisational income and expenditure.
2. Track donations, sponsorships, pledges and contributions.
3. Manage central funds and allocate budgets to individual events.
4. Manage multiple cash and bank accounts.
5. Support planned and unplanned expenses.
6. Implement configurable, threshold-based approval workflows.
7. Maintain accurate financial records using double-entry accounting principles.
8. Provide internal financial dashboards and reports.
9. Provide a public financial transparency dashboard.
10. Support invited members with role-based permissions.
11. Work as a responsive web application and installable Progressive Web App.
12. Introduce AI-assisted financial intelligence without allowing AI to make financial decisions or post transactions autonomously.

### Product philosophy

The application must be powerful enough for a Treasurer and simple enough for a volunteer.

Hide unnecessary accounting complexity from ordinary users while maintaining accurate financial records behind the scenes.

---

# 2. Architecture and Multi-Tenancy

Build the platform as a **multi-tenant SaaS-ready application**.

Initially, the platform will be used by one organisation, but its architecture must support multiple independent organisations without requiring a major redesign.

### Multi-tenancy requirements

- Every organisation must have an independent workspace.
- Each organisation must have its own members, roles, events, financial years, budgets, donations, expenses, accounts and reports.
- A user can belong to multiple organisations.
- A user may have different roles in different organisations.
- Example: A user can be Treasurer in Organisation A, Member in Organisation B and Approver in Organisation C.
- Provide an explicit organisation switcher.
- Organisation data must never leak across tenants.
- Enforce tenant isolation on the server and at the database level using PostgreSQL Row Level Security (RLS).
- Never rely only on frontend organisation selection for security.

### Three distinct experiences

**A. Public Transparency Portal**

- No login required.
- Shows only information explicitly published by an organisation.
- Provides public financial summaries and downloadable reports.
- Supports public donation and contribution pages.

**B. Organisation Workspace**

- Login required.
- Role-based dashboards and functionality.
- Used by Treasurers, Admins, Finance Reviewers, Approvers, Volunteers and Members.

**C. Platform Administration**

- Reserved for the platform-level Super Admin.
- Manage organisations, platform configuration, onboarding and platform-wide operational controls.
- Platform administrators must not automatically receive unrestricted access to private financial information without an explicitly authorised process.

---

# 3. Recommended Technology Stack

Use the following technology stack unless an existing repository has a strong technical reason to retain an alternative.

### Frontend

- Next.js with App Router
- React
- TypeScript
- Tailwind CSS
- shadcn/ui
- Radix UI
- React Hook Form
- Zod
- TanStack Query
- Recharts

### Backend and Database

- Supabase
- PostgreSQL
- Supabase Auth
- Supabase Storage
- PostgreSQL Row Level Security
- Supabase Queues or scheduled background workers where required

### PWA and Offline

- Service Worker / Serwist
- IndexedDB for offline drafts and queued attachments
- Installable PWA with responsive layouts

### Payment Integrations

- Razorpay or Cashfree
- Implement a provider-independent payment adapter so that another payment provider can be added later.

### Testing

- Vitest
- Playwright
- Database-level integration tests
- End-to-end financial workflow tests

### Hosting

- Vercel or equivalent Next.js hosting
- Managed Supabase PostgreSQL

### Development principles

- TypeScript strict mode.
- Reusable components.
- Modular and maintainable code.
- Server-side validation for all important business operations.
- Database constraints for financial integrity.
- Clear separation between UI, business logic, data access and integrations.
- Avoid unnecessary microservices. Begin with a modular monolith.
- Do not introduce unnecessary dependencies.

---

# 4. Organisation Management

Build a complete organisation management module.

### Organisation profile

Each organisation should have:

- Organisation name
- Logo
- Description
- Address
- City
- State
- Country
- Contact email
- Contact number
- Website
- Branding configuration
- Public dashboard URL
- Default currency
- Timezone
- Financial year configuration
- Organisation status

### Organisation settings

Allow organisation administrators to configure:

- Financial years
- Receipt numbering
- Expense categories
- Donation categories
- Sponsorship categories
- Approval policies
- Budget policies
- Document requirements
- Public dashboard visibility
- Notification preferences
- Member invitation settings

### Membership management

Implement the following membership relationship:

User → Organisation Membership → Role → Permissions

Features:

- Invite members through email.
- Accept or reject invitations.
- Activate or deactivate membership.
- Assign roles.
- Configure permissions.
- Support multiple organisations per user.
- Maintain membership history.

An organisation must be able to manage its members independently.

---

# 5. Role-Based Access Control

Implement organisation-scoped RBAC.

Initial roles:

1. **Platform Super Admin**

   - Platform-level administration.
   - Organisation onboarding and management.
   - Platform configuration.

2. **Organisation Admin**

   - Manage organisation profile.
   - Manage users, memberships, settings and events.
   - Configure organisation-level policies.

3. **Treasurer**

   - Full financial operations.
   - Manage donations, sponsorships, expenses, accounts, budgets and reports.
   - Review financial transactions.
   - Perform authorised financial postings.

4. **Finance Reviewer**

   - Review financial records.
   - Verify bills, receipts and payment information.
   - Perform reconciliation tasks if authorised.

5. **Approver**

   - Review and approve or reject expenses according to assigned approval authority.

6. **Volunteer**

   - Submit expenses.
   - Record donation information if authorised.
   - Upload receipts.
   - Manage assigned advances.
   - View permitted event information.

7. **Member**

   - View permitted organisational and financial information.
   - Access published internal reports.

8. **Public Visitor**

   - No account.
   - Can view only publicly published information.

Do not hardcode permissions solely based on role names. Create a permission-based system that can be extended.

Enforce permissions on backend operations, not only by hiding UI elements.

---

# 6. Financial Years and Event Management

The platform must support multiple financial years and multiple events.

### Financial years

Default configuration for India:

- Financial year: April to March.
- Timezone: Asia/Kolkata.
- Currency: INR.

These must remain configurable.

### Event management

Events are organisational activities, not hardcoded application modules.

Examples:

- Durga Puja
- Saraswati Puja
- Kali Puja
- Cultural Programmes
- Community Events
- Charity Activities
- Other custom events

Each event should support:

- Event name
- Event type
- Description
- Financial year
- Start and end dates
- Event coordinator
- Committee members
- Event budget
- Fund allocation
- Event expenses
- Event income
- Event documents
- Event status
- Event-wise financial reports

Events should be independently configurable and reportable.

---

# 7. Fund Management

Implement a hybrid fund management model:

**One central organisational fund with event-wise budget allocations.**

This distinction is extremely important.

Central fund, event allocations and actual bank/cash accounts are three different concepts.

Example:

- Central unrestricted fund: ₹10,00,000
- Durga Puja allocation: ₹6,00,000
- Saraswati Puja allocation: ₹1,00,000
- Cultural programmes allocation: ₹1,50,000
- Contingency allocation: ₹1,50,000

These are illustrative management allocations.

An event allocation is NOT a separate bank account and does NOT represent an actual transfer of money.

### Fund features

- Central fund management.
- Multiple fund categories.
- Restricted and unrestricted donations.
- Event-wise allocations.
- Fund allocation history.
- Allocation revisions.
- Fund utilisation reports.
- Remaining allocation.
- Restricted-fund tracking.
- Contingency fund tracking.

Prevent restricted donations from being allocated to unrelated activities.

Budget allocations must never generate accounting journal entries.

---

# 8. Income and Donation Management

Create a complete income management module.

### Donation management

Support:

- Manual donations.
- Online donations.
- Cash donations.
- Bank transfers.
- UPI donations.
- Cheque donations.
- Anonymous donations.
- Recurring contributions.
- Partial donations.
- Pledged donations.
- Restricted donations.
- Unrestricted donations.
- Non-cash contributions.
- Refunds.

### Donor directory

Maintain:

- Donor name
- Contact information
- Email
- Phone
- Address, if required
- Donor history
- Donation history
- Total contributions
- Outstanding pledges
- Receipt history
- Communication preferences

Donor contact information must remain private by default.

### Donation record

Each donation should support:

- Donor
- Amount
- Donation date
- Financial year
- Organisation
- Fund designation
- Event allocation, if applicable
- Payment method
- Receiving account
- Transaction reference
- Donation status
- Receipt number
- Supporting documents
- Notes

Distinguish clearly between:

- Pledged amount
- Received amount
- Outstanding amount

A pledge must never be treated as received income until the money is actually received.

### Sponsorship management

Build sponsorship management as a dedicated module.

Support:

- Sponsor directory
- Sponsorship commitments
- Sponsorship packages
- Sponsor category
- Committed amount
- Received amount
- Partial payments
- Outstanding amount
- Payment dates
- Receipts
- Sponsor benefits
- Sponsorship documents
- Sponsor history

### Online donation flow

Implement the following flow:

1. Visitor opens the organisation's public donation page.
2. Visitor selects a general donation or an event-specific contribution.
3. Visitor enters the donation amount and relevant details.
4. Backend creates a payment order.
5. Payment gateway processes the payment.
6. Backend verifies the signed webhook.
7. Payment is marked successful only after server-side verification.
8. Donation and accounting entries are created through a secure, idempotent operation.
9. Receipt and acknowledgement are generated.
10. Treasurer can view the transaction in the organisation workspace.

Important:

- Never trust a browser redirect as payment confirmation.
- Verify gateway signatures.
- Implement webhook idempotency.
- Handle failed, pending and refunded payments.
- Use a payment gateway clearing account for funds not yet settled into the organisation's bank account.
- Never post the same payment twice.

---

# 9. Cash and Bank Account Management

Support multiple financial accounts.

Examples:

- HDFC Current Account
- SBI Savings Account
- Treasurer Cash
- Volunteer Cash Custody
- UPI Collection Account
- Payment Gateway Clearing Account

### Account features

- Create and configure accounts.
- Account type.
- Account name.
- Bank details where applicable.
- Opening balance.
- Current balance.
- Closing balance.
- Account status.
- Transaction history.
- Transfers between accounts.
- Cash custody tracking.
- Bank statement imports.
- Reconciliation.

Balances must be derived from posted accounting transactions, not maintained through unreliable frontend calculations.

### Transfers

Support:

- Bank-to-bank transfers.
- Bank-to-cash transfers.
- Cash-to-bank deposits.
- Cash custody transfers.
- Payment gateway settlement transfers.

A transfer must not inflate income or expenditure.

---

# 10. Expense Management

Build a complete expense management module supporting both planned and unplanned expenses.

### Expense types

- Planned expenses.
- Unplanned expenses.
- Emergency expenses.
- Recurring expenses.
- Volunteer reimbursements.
- Vendor payments.
- Advance settlements.
- Event-specific expenses.
- Shared expenses across multiple events.

### Expense record

Each expense should support:

- Expense title
- Description
- Expense category
- Vendor
- Requested by
- Organisation
- Financial year
- Event
- Expense date
- Amount
- Planned/unplanned classification
- Unplanned reason
- Budget allocation
- Payment status
- Payment method
- Paying account
- Receipt or bill
- Supporting documents
- Approval status
- Notes

### Expense workflow

Implement the following lifecycle:

1. Create expense.
2. Identify whether it is planned or unplanned.
3. Associate the expense with an event or central fund.
4. Check the applicable budget.
5. Request a reason if the expense is unplanned.
6. Determine approval requirements.
7. Submit for approval.
8. Approver reviews the expense.
9. Approver approves, rejects or requests more information.
10. Finance Reviewer verifies supporting documents.
11. Treasurer records payment.
12. Ledger entries are generated.
13. Budget utilisation and financial reports are updated.

Support:

- Partial payments.
- Multiple payment records.
- Reimbursements.
- Vendor management.
- Purchase commitments.
- Volunteer advances.
- Split expenses across events.
- Expense reversals.
- Duplicate expense detection.
- Missing receipt alerts.

Do not allow a posted expense to be silently edited or deleted. Use a reversal and correction process.

---

# 11. Approval Policy Manager

Build a configurable, threshold-based approval engine.

Do not hardcode approval thresholds inside frontend components or individual expense workflows.

### Illustrative approval policy

| Expense Amount  | Approval                            |
| --------------- | ----------------------------------- |
| ₹0–₹1,000       | Automatic or Treasurer verification |
| ₹1,001–₹10,000  | Treasurer                           |
| ₹10,001–₹50,000 | Treasurer + Approver                |
| Above ₹50,000   | Authorised Committee                |

These are example defaults only. Organisations must be able to configure their own policies.

### Approval engine requirements

Approval rules should evaluate:

- Organisation
- Expense amount
- Expense category
- Event
- Planned or unplanned status
- Requester
- Restricted-fund usage
- Budget availability
- Emergency classification

Support:

- Multi-stage approval.
- Parallel approvals.
- Sequential approvals.
- Delegated approvals.
- Approval reminders.
- Rejection with mandatory reason.
- Request for additional information.
- Approval history.
- Emergency expedited approval.

### Mandatory controls

- A user cannot approve their own expense.
- An unplanned expense can require stricter approval.
- Restricted-fund violations must be blocked.
- Over-budget spending must require the appropriate authorisation.
- The backend must enforce approval policies.
- Policy changes must apply prospectively and must not silently alter already-submitted approval workflows.
- Maintain a complete audit trail.

---

# 12. Budget Management

Implement event-wise and category-wise budget management.

### Budget capabilities

- Create annual budgets.
- Create event budgets.
- Create category budgets.
- Allocate funds.
- Revise allocations.
- Track planned expenses.
- Track actual expenses.
- Track committed expenses.
- Track budget utilisation.
- Generate budget-versus-actual reports.
- Alert when budgets approach or exceed limits.

### Budget calculations

Use:

Available Budget = Approved Budget − Actual Expense − Committed Expense

Show these separately:

- Approved Budget
- Actual Expense
- Committed Expense
- Available Budget
- Utilisation Percentage

Do not confuse budget availability with actual cash availability.

Actual financial availability must also consider restricted funds, payables and other obligations.

Budget revisions must preserve historical records.

---

# 13. Double-Entry Accounting Ledger

The financial foundation must use double-entry accounting principles.

Ordinary users should not need to understand journal entries to record donations and expenses.

The application should generate appropriate journal entries automatically through validated business operations.

### Example transactions

**A. Cash donation of ₹5,000**

- Debit: Cash ₹5,000
- Credit: Donation Income ₹5,000

**B. Bank expense payment of ₹2,000**

- Debit: Expense ₹2,000
- Credit: Bank ₹2,000

**C. Approved expense of ₹2,000, not yet paid**

- Debit: Expense ₹2,000
- Credit: Accounts Payable ₹2,000

**D. Settlement of the payable**

- Debit: Accounts Payable ₹2,000
- Credit: Bank ₹2,000

### Ledger requirements

- Chart of accounts.
- Assets.
- Liabilities.
- Income.
- Expenses.
- Fund dimensions.
- Event dimensions.
- Category dimensions.
- Journal entries.
- Journal lines.
- Multi-line journals.
- Opening balances.
- Period locking.
- Reversals.
- Financial year closing.
- Audit history.

### Financial integrity rules

- Every journal must balance.
- Debit total must equal credit total.
- Posted journal entries cannot be edited or deleted.
- Corrections must use reversals and replacement entries.
- Duplicate posting must be prevented.
- All financial operations must be transactional.
- Budget allocation changes must not generate journal entries.
- Account transfers must not be counted as income or expenses.
- Balances must be derived from the ledger.

---

# 14. Bank Reconciliation

Implement bank reconciliation functionality.

Features:

- Import bank statements.
- Support CSV initially.
- Map statement columns.
- Match statement lines to recorded transactions.
- Automatically suggest matches.
- Allow manual matching.
- Identify unmatched transactions.
- Identify duplicate transactions.
- Identify missing transactions.
- Record reconciliation adjustments through authorised workflows.
- Track reconciliation status.
- Maintain reconciliation history.

A reconciled transaction must remain traceable to its original accounting entry.

---

# 15. Volunteer Advances and Settlements

Support cash advances issued to volunteers.

Example:

A volunteer receives ₹10,000 for event-related purchases and spends ₹8,500.

The system must track:

- Advance issued: ₹10,000
- Expenses submitted: ₹8,500
- Remaining balance: ₹1,500
- Settlement status
- Refund received, if applicable
- Supporting bills and receipts

Advance issuance and settlement must be represented correctly in the accounting ledger.

---

# 16. Financial Reports and Dashboards

Create separate internal and public reporting experiences.

### Internal dashboard

Show:

- Total income.
- Total expenses.
- Current cash balance.
- Current bank balance.
- Central fund balance.
- Event-wise allocations.
- Budget utilisation.
- Outstanding donations.
- Outstanding sponsorships.
- Pending expenses.
- Pending approvals.
- Unpaid expenses.
- Restricted fund balances.
- Volunteer advances.
- Unplanned expenses.
- Recent transactions.

Provide date filters, financial year filters and event filters.

### Internal reports

Implement:

1. Income and Expenditure Statement.
2. Balance Sheet.
3. Cash Flow Statement.
4. Event-wise Financial Statement.
5. Budget vs Actual Report.
6. Bank Reconciliation Report.
7. Outstanding Donation Report.
8. Sponsorship Outstanding Report.
9. Accounts Payable Report.
10. Volunteer Advance Report.
11. Restricted Fund Report.
12. Unplanned Expense Analysis.
13. Year-on-Year Comparison.

Support export to PDF and Excel where appropriate.

### Public transparency portal

Each organisation can configure its own public financial dashboard.

Example URL:

`funds.example.com/o/parbon-sanskritik-samitee`

Public dashboard should display:

- Total funds received.
- Donations received.
- Sponsorships received.
- Total expenditure.
- Event-wise expenditure.
- Category-wise expenditure.
- Published financial balance.
- Financial year summaries.
- Downloadable financial reports.
- Publication date.
- Previous-year comparisons.

### Public privacy rules

Never expose:

- Donor contact details.
- Private donor information.
- Bank account numbers.
- Internal comments.
- Private documents.
- Approval discussions.
- Unpublished transactions.
- Sensitive member information.

### Publication workflow

1. Treasurer prepares a report.
2. Financial reconciliation checks are completed.
3. Report is reviewed.
4. Authorised Admin approves publication.
5. System generates a timestamped, immutable published snapshot.
6. Public portal displays the published snapshot.

Public dashboards must use explicitly published snapshots, not live private financial records.

If a published report requires correction, create a superseding version while preserving the original publication history.

---

# 17. Notifications

Implement a notification system with configurable delivery channels.

Initial channels:

- In-app notifications.
- Email notifications.
- PWA push notifications.

WhatsApp integration can be introduced in a later phase.

### Notification events

- Expense submitted.
- Expense approved.
- Expense rejected.
- Additional information requested.
- Donation recorded.
- Sponsorship payment received.
- Sponsorship outstanding.
- Budget approaching 75%.
- Budget exceeded.
- Missing receipt.
- Volunteer advance settlement due.
- Financial report published.
- New member invitation.

Notifications must be role-aware and configurable.

Avoid exposing sensitive financial information in notification previews.

---

# 18. Offline-First PWA

The application must be installable as a Progressive Web App.

PWA capability must be introduced early in development, not postponed until the final release.

### Offline functionality

Allow authorised users to:

- View cached dashboard information.
- View cached event information.
- Create expense drafts.
- Capture receipt photographs.
- Draft cash donation records.
- Draft sponsorship details.
- Queue submissions for synchronisation.

### Offline restrictions

Do not allow offline:

- Expense approval.
- Online payment processing.
- Budget modifications.
- Permission changes.
- Bank reconciliation.
- Ledger posting.

### Synchronisation design

- Use IndexedDB for drafts and attachment queues.
- Generate client-side idempotency keys.
- Keep offline drafts separate from posted server transactions.
- Sync when connectivity returns.
- Revalidate permissions on the server.
- Never automatically approve a queued expense.
- Display synchronisation status.
- Preserve drafts after application restarts.
- Clearly show failed submissions.
- Avoid storing unnecessary sensitive data locally.

---

# 19. AI-Assisted Financial Intelligence

Introduce AI capabilities as an assistance layer.

AI must never autonomously approve financial transactions, alter approval policies, or post accounting entries.

### AI features

1. **Expense Categorisation**

   - Suggest expense categories based on descriptions and historical transactions.

2. **Receipt OCR**

   - Extract vendor, date, invoice number, line items and total amount.
   - Allow users to verify extracted information.

3. **Duplicate Detection**

   - Flag potentially duplicated expenses and receipts.

4. **Budget Recommendations**

   - Analyse previous years' spending.
   - Suggest budget allocations for upcoming events.

5. **Anomaly Detection**

   - Identify unusual expenses.
   - Flag repeated unplanned expenses.
   - Identify unusual spending patterns.

6. **Financial Insights**

   - Summarise spending patterns.
   - Identify budget overruns.
   - Highlight outstanding commitments.

### AI governance

- AI recommendations must be reviewed by a human.
- Financial rules must remain deterministic.
- Never allow an AI model to directly modify posted accounting records.
- Store AI suggestions and user decisions where appropriate.
- Protect donor and financial information.
- Make AI features optional and configurable.

---

# 20. Database Architecture

Design a properly normalised PostgreSQL database.

Use UUID primary keys.

Every organisation-owned record must include:

- `id`
- `organisation_id`
- `created_at`
- `updated_at`
- `created_by`
- `updated_by`

Financial records should additionally support:

- `transaction_date`
- `currency_code`
- `status`
- `reference_number`
- `posted_at`

Use appropriate indexes, foreign keys, unique constraints and check constraints.

### Initial database domains and tables

**Platform**

- organisations
- organisation_settings

**Identity and Access**

- users
- organisation_memberships
- roles
- permissions
- role_permissions

**Committee**

- committees
- committee_members

**Events**

- financial_years
- events
- event_members

**Fund and Accounts**

- funds
- accounts
- account_types
- fund_allocations

**Income**

- donors
- donations
- donation_pledges
- donation_payments

**Sponsorship**

- sponsors
- sponsorships
- sponsorship_payments

**Expenses**

- expenses
- expense_payments
- expense_categories
- vendors

**Budget**

- budgets
- budget_allocations
- budget_revisions

**Approvals**

- approval_policies
- approval_rules
- approval_requests
- approval_steps

**Accounting**

- ledger_accounts
- journal_entries
- journal_lines

**Reconciliation**

- bank_statements
- bank_statement_lines
- reconciliations

**Advances**

- volunteer_advances
- advance_settlements

**Documents**

- attachments
- document_links

**Governance**

- audit_logs
- notifications

**Reporting**

- published_reports
- report_snapshots

You may introduce additional tables when required by the business logic.

### Database integrity requirements

- Use tenant-consistent foreign keys and constraints.
- Ensure an event associated with an expense belongs to the same organisation.
- Ensure a payment belongs to the correct donation or sponsorship.
- Ensure every journal entry balances.
- Prevent duplicate payment and journal posting.
- Prevent self-approval.
- Protect posted financial records from direct modification.
- Maintain audit history.
- Use database transactions for multi-step financial operations.

Implement appropriate Row Level Security policies for all tenant-owned tables.

Do not rely on frontend filtering for tenant isolation.

---

# 21. Document and File Management

Support attachments for:

- Expense receipts.
- Vendor bills.
- Donation acknowledgements.
- Sponsorship agreements.
- Bank statements.
- Financial reports.
- Other supporting documents.

Requirements:

- Private storage buckets by default.
- Secure signed URLs.
- Organisation-scoped access.
- File type and size validation.
- Upload progress.
- Document previews where appropriate.
- Document-to-record relationships.
- No public access to private documents.

---

# 22. Audit and Governance

Financial accountability is a core product requirement.

Implement an append-only audit log.

Capture:

- Actor.
- Organisation.
- Affected record.
- Action.
- Previous values where appropriate.
- New values where appropriate.
- Timestamp.
- Reason.
- Related approval reference.

Audit:

- Donations.
- Sponsorships.
- Expenses.
- Payments.
- Fund allocations.
- Budgets.
- Approvals.
- Account transfers.
- Journal postings.
- Report publications.
- Permission changes.

Never silently overwrite important financial history.

---

# 23. Security and Compliance

Implement security as part of the architecture, not as a final enhancement.

Requirements:

- Supabase Auth.
- Organisation-scoped RBAC.
- PostgreSQL RLS.
- MFA for privileged users where supported.
- Server-side authorisation.
- Secure session management.
- Session revocation.
- Private document storage.
- Signed URLs.
- Rate limiting.
- Input validation.
- Secure payment webhook verification.
- Idempotent financial operations.
- Immutable posted journal entries.
- Audit logs.
- Backups.
- Recovery testing.
- Error handling without leaking sensitive information.

### India-specific defaults

- Currency: INR.
- Timezone: Asia/Kolkata.
- Financial year: April–March, configurable.
- Receipt numbering: organisation-specific.
- Support GST-related invoice information where applicable.
- Support PAN information only where legitimately required.
- Provide appropriate privacy and consent controls.

Do not automatically represent donations as tax-deductible.

Do not generate 80G receipts unless the organisation has the relevant eligibility and registration. Keep statutory compliance configurable and subject to professional review.

---

# 24. Application Structure

Organise the codebase using a modular architecture.

Suggested source structure:

```text
src/
├── app/
│   ├── (public)/
│   ├── (auth)/
│   ├── (workspace)/
│   └── api/
│
├── modules/
│   ├── organisations/
│   ├── memberships/
│   ├── permissions/
│   ├── financial-years/
│   ├── events/
│   ├── funds/
│   ├── accounts/
│   ├── ledger/
│   ├── donations/
│   ├── sponsorships/
│   ├── expenses/
│   ├── budgets/
│   ├── approvals/
│   ├── reconciliation/
│   ├── documents/
│   ├── reports/
│   ├── notifications/
│   ├── audit/
│   └── intelligence/
│
├── components/
│   ├── ui/
│   ├── forms/
│   ├── charts/
│   └── layouts/
│
├── lib/
│   ├── auth/
│   ├── database/
│   ├── validation/
│   ├── security/
│   └── integrations/
│
└── types/
```

You may adjust the structure if there is a strong architectural reason, but preserve clear module boundaries.

---

# 25. User Experience and Application Behaviour

Build a responsive application that works well on:

- Desktop.
- Laptop.
- Tablet.
- Mobile.
- Installed PWA.

The experience should be simple for volunteers but comprehensive for financial administrators.

### General UX requirements

- Role-aware navigation.
- Organisation switcher.
- Financial year selector.
- Event filters.
- Search and filtering.
- Clear transaction statuses.
- Consistent forms and validation.
- Confirmation for sensitive operations.
- Useful empty states.
- Loading and error states.
- Accessible controls.
- Responsive tables and data views.
- Clear financial summaries.

Do not expose unnecessary accounting terminology to ordinary users.

### Dashboard differences

A Treasurer should see financial summaries, pending approvals, bank balances and budget utilisation.

An Approver should see pending approval requests and their approval history.

A Volunteer should see submitted expenses, assigned tasks and advance settlements.

An Organisation Admin should see membership, organisation configuration and operational summaries.

A Public Visitor should see only the organisation's published financial information.

---

# 26. Development Roadmap

Develop the application incrementally in the following releases.

Do not attempt to implement every module in one large, unverified code generation step.

## Release 1 — Platform Foundation

Build:

- Project setup.
- Authentication.
- Multi-tenant database foundation.
- Organisation management.
- Memberships.
- RBAC.
- Financial year management.
- Event management.
- Organisation settings.
- Audit infrastructure.
- Public portal foundation.
- Responsive PWA shell and installability.

Acceptance:

- Users can authenticate.
- Organisations can be created.
- Users can be invited.
- Membership roles work.
- Organisation data is isolated.
- Users can switch organisations.
- Financial years and events can be configured.

## Release 2 — Core Financial Operations

Build:

- Donations.
- Donor directory.
- Sponsorships.
- Expense management.
- Planned and unplanned expense handling.
- Fund management.
- Event-wise allocations.
- Budget management.
- Approval Policy Manager.
- Document uploads.
- Internal financial dashboards.

Acceptance:

- Users can record donations.
- Users can manage sponsorship commitments and payments.
- Users can submit planned and unplanned expenses.
- Approval rules are enforced.
- Budget utilisation is calculated correctly.
- Supporting documents are protected.

## Release 3 — Accounting and Fund Control

Build:

- Chart of accounts.
- Double-entry ledger.
- Cash accounts.
- Bank accounts.
- Transfers.
- Partial payments.
- Reimbursements.
- Volunteer advances.
- Journal reversals.
- Bank reconciliation.
- Accounting reports.

Acceptance:

- Journal entries balance.
- Ledger-derived balances are accurate.
- Transfers do not inflate income or expenditure.
- Partial payments work correctly.
- Posted journals cannot be edited or deleted.
- Reconciliation is traceable.

## Release 4 — Payments and Transparency

Build:

- Payment gateway integration.
- Verified webhooks.
- Idempotent payment processing.
- Online donation pages.
- Donation receipts.
- Email notifications.
- PWA push notifications.
- Public transparency dashboards.
- Published report snapshots.
- Member dashboard.

Acceptance:

- Online payments are verified server-side.
- Duplicate webhooks cannot duplicate income.
- Receipts are generated correctly.
- Only published information appears publicly.
- Published reports preserve their history.

## Release 5 — Advanced Management

Build:

- Vendors.
- Purchase commitments.
- Advanced approval workflows.
- Budget revisions.
- Year-on-year reports.
- Advanced analytics.
- Offline-first workflows.
- Improved synchronisation.
- Additional organisation-level configurations.

Acceptance:

- Offline drafts survive application restarts.
- Synchronisation is reliable and traceable.
- Permissions are revalidated on sync.
- Advanced approvals work correctly.
- Historical reports remain reproducible.

## Release 6 — Financial Intelligence

Build:

- Receipt OCR.
- AI expense categorisation.
- Duplicate detection.
- Anomaly detection.
- Budget forecasting.
- Financial insights.
- Multi-language support.
- Additional integrations.

Acceptance:

- AI suggestions require human confirmation.
- AI cannot post accounting transactions.
- AI cannot bypass approval policies.
- Financial records remain deterministic and auditable.

---

# 27. Mandatory End-to-End Test Scenarios

Implement automated tests for the following financial workflows.

1. Record a ₹5,000 cash donation.
2. Receive a ₹10,000 online donation.
3. Record a ₹50,000 sponsorship commitment with ₹25,000 received.
4. Submit an ₹8,000 unplanned expense.
5. Submit a ₹60,000 expense requiring committee approval.
6. Record a partial expense payment.
7. Issue a ₹10,000 volunteer advance and settle ₹8,500.
8. Transfer ₹20,000 from bank to cash.
9. Detect a duplicate expense.
10. Correct an already-published financial report without destroying its history.
11. Switch between multiple organisations without exposing cross-tenant data.
12. Submit an expense draft while offline and synchronise it later.
13. Attempt to approve one's own expense and verify that the operation is blocked.
14. Attempt to use restricted donations for an unrelated purpose and verify that the operation is blocked.
15. Attempt duplicate payment webhook processing and verify that no duplicate journal is created.

---

# 28. Definition of Done

The application is not considered production-ready until the following are verified:

- Tenant isolation is enforced at database and server levels.
- Role-based access is enforced on all protected operations.
- Donations and payments are traceable.
- Pledges are distinguished from received money.
- Online payment callbacks are verified and idempotent.
- Planned and unplanned expenses work correctly.
- Approval policies are enforced server-side.
- Users cannot approve their own expenses.
- Actual, committed and available budgets are calculated correctly.
- Journal entries always balance.
- Account transfers do not inflate income or expenditure.
- Bank reconciliation works.
- Private documents remain protected.
- Public dashboards show only explicitly published information.
- Offline drafts survive restarts.
- Financial audit history is preserved.
- Published reports are reproducible from snapshots.
- Automated tests cover critical financial workflows.

---

# 29. Instructions for the Coding AI Assistant

Follow these instructions throughout the project.

### First: Inspect the existing environment

Before making changes:

1. Inspect the existing repository.
2. Identify the framework, dependencies and project structure.
3. Check whether Supabase is already configured.
4. Inspect existing database migrations and environment configuration.
5. Identify reusable components and existing functionality.
6. Do not overwrite working code without understanding its purpose.

If this is a new project, initialise the recommended stack.

### Second: Establish the engineering foundation

Before building business features:

1. Set up the application architecture.
2. Configure TypeScript.
3. Configure Supabase.
4. Establish database migrations.
5. Implement authentication.
6. Implement multi-tenancy.
7. Implement RBAC.
8. Implement RLS policies.
9. Establish reusable form and validation patterns.
10. Establish error handling and audit infrastructure.
11. Establish automated testing.

### Third: Build in release order

Follow the six development releases defined above.

For each release:

1. Break down the release into manageable implementation tasks.
2. Identify dependencies.
3. Design the relevant database schema.
4. Implement migrations.
5. Implement server-side business logic.
6. Implement API routes or server actions.
7. Implement frontend pages and components.
8. Implement permissions and validation.
9. Write unit and integration tests.
10. Run tests and resolve failures.
11. Update technical documentation.
12. Report what has been completed and what remains.

Do not move to the next release while critical functionality in the current release is broken.

### Fourth: Financial correctness takes priority

Never sacrifice financial integrity for implementation speed.

Do not:

- Store calculated balances as independently editable values.
- Treat pledges as received income.
- Treat budget allocations as actual money transfers.
- Allow an unverified online payment to become income.
- Allow an expense to bypass its required approval.
- Modify posted journal entries directly.
- Count account transfers as income or expenses.
- Expose private donor or bank information publicly.
- Trust frontend permissions as the only security mechanism.

### Fifth: Be transparent about implementation status

Never claim a feature is complete when only its UI has been implemented.

Distinguish between:

- UI implemented.
- Database implemented.
- Backend/business logic implemented.
- Permissions implemented.
- Tests implemented and passing.
- End-to-end workflow verified.

Use realistic sample data only in development and clearly distinguish it from actual financial data.

Do not fabricate successful payments, approvals or accounting transactions.

### Sixth: Maintain documentation

Create and maintain these project documents:

- `README.md`
- `docs/PRODUCT_REQUIREMENTS.md`
- `docs/SYSTEM_ARCHITECTURE.md`
- `docs/DATABASE_DESIGN.md`
- `docs/FINANCIAL_BUSINESS_RULES.md`
- `docs/SECURITY_AND_RBAC.md`
- `docs/API_SPECIFICATION.md`
- `docs/DEVELOPMENT_ROADMAP.md`
- `docs/TESTING_STRATEGY.md`

Update the documents when implementation decisions change.

### Seventh: Avoid unnecessary clarification loops

Make sensible engineering decisions based on this specification.

If an important business rule is genuinely ambiguous and could affect financial correctness, security, data integrity or user permissions, explain the ambiguity and ask a focused question before implementing that part.

For non-critical decisions, use sensible defaults and document them.

---

# 30. Immediate Starting Instructions

Start with **Release 1 — Platform Foundation**.

Your first response should:

1. Inspect the repository and existing development environment.
2. Summarise the current technical state.
3. Identify missing infrastructure.
4. Propose the Release 1 implementation plan.
5. Identify the initial database entities and their relationships.
6. Highlight any architectural risks or decisions that need confirmation.

Then begin implementation in small, verifiable steps.

Do not generate the entire application in one unstructured response.

Do not build only a visual prototype. The objective is a functioning application with real database persistence, secure backend operations, proper permissions and tested business workflows.

**Final objective:** Build Nidhi into a reliable, scalable, transparent and easy-to-use financial management platform that can initially serve one Bengali cultural association and eventually support multiple independent non-profit organisations through a shared SaaS platform.
