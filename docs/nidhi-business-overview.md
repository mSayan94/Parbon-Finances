# Nidhi: What the app does, in plain words

Nidhi is the fund-tracking app for the Durga Puja committee. It replaces the Google Sheet. It runs on phones like an installed app and on a computer browser. Everything is stored in one secure online database, so the whole committee sees the same numbers.

This note covers what is built today in the v2.0 app. It is written for a business audience, not for engineers. Last checked against the running app and the test database on 9 Dec 2026.

> Status: built and tested in a test environment. It has not been tried on real phones or with real committee data yet. The latest database update (event closing summary, carry-forward and the new reports) is built and tested but not yet applied to the test database, so those parts cannot be tried there until it is.

---

## 1. The big idea in five lines

1. **Money in** (donations, sponsorships) and **money out** (expenses) are recorded with proof (photo of a bill or payment screenshot).
2. **Nothing is ever deleted.** A mistake is fixed by cancelling or reversing it, so there is always a trail.
3. **The Treasurer checks** what others enter: non-cash donations are validated, expenses above a limit are approved.
4. **Nobody approves their own entry.** The system itself refuses it, not just a rule on paper.
5. **What you see depends on your role.** A volunteer sees their own entries. Only people given the right role see fund totals.

---

## 2. Who uses it: three personas, and roles on top

**Persona** is the kind of person you are. There are three.

| Persona | Who | In short |
|---|---|---|
| **Treasurer** | The Treasurer and administrators | Runs the books. Validates, approves, pays, sets things up. |
| **Volunteer** | Committee volunteers | Records donations they collect and expenses they make. Sees their own work. |
| **Member / Auditor** | Members, auditors, transparency viewers | Read only. Can look, cannot change anything. |

**Roles** are bundles of permissions that the admin hands out. A person can hold several. A role never has a persona's name. The set of roles is fixed and predefined (the table below). The admin gives roles to people; the admin cannot invent new roles or edit what a role allows.

| Role | What it allows |
|---|---|
| Administrator | Everything: set-up, people, approvals, reports. |
| Donation Manager | Record donations and donor promises, manage donor details. |
| Sponsorship Manager | Record sponsorships and sponsor payments. |
| Expense Manager | Submit expenses and reimbursement claims, add vendors. |
| Direct Vendor Payment Submitter | Record a bill paid straight to a vendor. |
| OBO Submitter | Create an entry "on behalf of" another person. Switched off for now. |
| Financial Overview Viewer | See fund totals and reports. |
| Transaction Viewer | See all donation, sponsorship and expense lines. |
| Donor Information Viewer | See donor names and contact details. |
| Supporting Documents Viewer | See uploaded bills and proofs. |
| Volunteer Activity Viewer | See what each volunteer has entered. |
| Auditor | Read-only bundle for auditors: totals, records, reports (and PDF download), documents, audit history. |

Viewing roles can never carry the power to edit, approve or delete.

**Primary Treasurer.** One administrator is marked as the Primary Treasurer. There can be at most 3 active administrators and exactly 1 primary. Only the primary can hand the title to another administrator.

---

## 3. Feature list

### Money in
- **Donations**: record who gave, how much, how (cash, UPI, bank, cheque), date and proof. The entry forms ask for a proof photo or file for every payment mode. The database itself only insists on proof for bank, UPI and cheque.
- **Donor promises (pledges)**: record what a donor has promised. Payments are matched against the promise. Part payments are normal. Paying more than promised is allowed and shown clearly.
- **Restricted gifts**: a promise can be marked "restricted to a purpose", with a note. The solicitor (who asked for the donation) can be recorded.
- **Donor directory** with categories (such as block or flat details).
- **Sponsorships**: sponsor, package, committed amount, payments, and partly paid sponsorships.
- **Direct vendor sponsorship**: a sponsor pays a vendor directly. It is counted as sponsorship received and reduces what the sponsor still owes.
- **Validation** (Treasurer): non-cash donations (bank, UPI, cheque) entered by volunteers count in the books only after the Treasurer validates them, one at a time or in bulk. Rejecting is possible with a reason. **Cash donations count at once.**
- **Cash handover**: a volunteer who collected cash hands it to the Treasurer. The app tracks "cash collected but not yet handed over" and the Treasurer reconciles it, donation by donation. Reconciling checks the money; it does not change whether the donation counts.
- **Thank-you note** for donors from a short editable template.
- **Void** a wrong receipt: it is reversed, not deleted.

### Money out
- **Expenses (bills)**: description, vendor, category, invoice number, amount, event, proof. Marked planned or unplanned (an unplanned one needs a reason).
- **Approval**: small bills (up to the limit set by the committee) are approved automatically. Bigger bills need an approver, who is never the person who entered it.
- **Payment**: the Treasurer records how and when a bill was paid (full or part). Payments need proof.
- **Reimbursements**: a person paid out of pocket and claims the money back. Flow: submit, approve, return for correction or reject, then mark paid. Small claims are approved automatically.
- **Direct vendor payments**: the committee (or a volunteer) pays the vendor directly. Someone else verifies it. The verifier can correct the amount with a reason.
- **Return for correction**: a bill or claim can be sent back to its owner, who fixes it and resubmits.
- **Correct a paid bill**: the Treasurer can fix the bill date or category after payment, with a reason. The amount cannot be changed.
- **Cancel** an unpaid expense, or **void** a payment: reversed, not deleted.
- **Vendors** list, with the ability to add a new vendor or payee while entering a bill.

### Money held (Cash and bank)
- **Accounts**: exactly one Bank and one Cash account, with balances calculated from every entry. (The data also holds a technical "Paid by Donor" pass-through account for payments a donor makes straight to a vendor; it never holds money.)
- **Transfer Cash to Bank**: the Treasurer moves cash into the bank (amount, date, note). It is refused if more than the cash held. Transfers in other directions are not offered.
- The home screen shows "actual money held", which is the real cash and bank money, kept apart from promises and budgets.

### Planning
- **Budget** by category for the year.
- **Events** (such as the main Puja and smaller events): create, activate, close. Only one event can be active at a time. Event types (for example "Puja") are a separate list under Admin; they are categories, not events. Closing an event produces a closing summary (see below).
- **Closing summary**: opening and closing Bank and Cash, donations, sponsorship (including sponsors who paid vendors directly), expenditure, unpaid bills and reimbursements, unutilised funds, and each activity's budget against actual. It is saved when the event is closed and can never be changed. Closing is refused while donations await validation, expenses await approval or cash handovers are unreconciled, and any promise not fully collected is cancelled (what was received stays).
- **Carry-forward**: money given under a promise restricted to that event, or held in a restricted fund for it, stays restricted. The rest of the unspent money is carried to the next event as general funds. Bank and Cash are shared, so no money moves; the amount is earmarked when the next event is activated. Activity budgets are never copied.
- **Activity budgets** inside an event: volunteers suggest, the budget owner publishes.
- **Funds** and **allocations**: how much of the money is set aside for each event.
- **Years**: each Puja year is separate. The year selector shows the current and previous year. Older years sit under "Older years".

### Overview and reports
- **Home dashboard**: money held, collected vs promised, spending against budget, alerts, recent activity. Everyone signed in sees the high-level fund summary and the Bank and Cash balances; the detail (categories, budgets) needs the Financial Overview role.
- **Income and expense analysis** ("Money In & Out"): planned vs unplanned spending, income sources.
- **Reports**: ten agreed reports: Income & expenditure statement, Donation collection, Sponsorships, Expenses, Budget vs actual (by activity), Bank & Cash, Donor-wise, Volunteer activity, Outstanding commitments, and Reimbursements & payments due. Behind a "More" choice sit Cash flow, By event, Payables, Restricted funds, Year on year, Exceptions and Books check. "Save as PDF" appears only for people whose role allows downloads (Administrator, Auditor). There is no CSV export for now.
- **Documents**: all uploaded bills and proofs in one place, filtered by bills, payment proofs, donations and sponsors.

### People and access
- **People and committee**: members, their persona, activate or deactivate, invite someone (the invitation message is in English and Bengali), add or remove roles.
- **Committee history**: who held which post and when.
- **Access requests**: a person who signs up without access can ask to join. The Treasurer approves or rejects.
- **Primary Treasurer transfer**.
- **View as**: an administrator can preview the app as another person, read only, to check what that person sees.

### Everyday helpers
- **Action Centre**: one list of everything waiting for you (approvals, validations, cash handovers, payments to make, items returned to you).
- **Search**: find a donor, vendor or bill from the search icon in the header.
- **My Activity**: a volunteer's own numbers for the year (donations, validated, pending, expenses).
- **Notifications**: reminders on the phone. Required reminders cannot be switched off. Others can be.
- **Biometric lock**: the phone can ask for fingerprint or face to open the app.
- **Works offline-friendly**: installable like an app. Icons and screens load without network.
- **Audit log**: a tamper-evident record of who did what and when. It can be moved intact to another database later.

---

## 4. Persona journeys

### Volunteer: "I collected a donation and paid a vendor"
1. Opens the app. Home shows their own numbers (no fund totals unless their role allows).
2. Taps **Receive** (or "Cash in"), picks the donor, amount and mode, attaches the proof, saves.
3. A **cash** donation counts at once. A bank, UPI or cheque donation shows as **waiting for validation** and does not count in the books until the Treasurer validates it.
4. Cash the volunteer holds shows as "collected, not yet handed over". The volunteer hands it over to the Treasurer, who reconciles it in "Cash handover".
5. Paid a vendor from their own pocket? Taps **Expense**, picks the vendor, amount and bill photo. It goes to the Treasurer as a bill or reimbursement claim.
6. If they have the right role, they can also tap **Pledge** to record a donor's promise, or switch on **Paid directly to the vendor/external payee** to record a payment made straight to a vendor.
7. **My Activity** shows what has been validated, what is pending, and anything **returned** for correction. They fix it and resubmit.

A volunteer cannot create a payment for another volunteer.

### Treasurer: "Run the books"
1. Opens **Action Centre** or the bell. Sees what is waiting: donations to validate, bills to approve, direct payments to verify, claims to pay, cash handovers to reconcile.
2. **Validation**: validates non-cash donations, one by one or in bulk, or accepts a cash handover.
3. **Approvals**: approves or rejects bills that are above the limit. Cannot approve a bill they entered.
4. **Pays** approved bills and reimbursements, choosing the payment mode and attaching proof.
5. Enters expenses: by default **Reimburse to** a volunteer. Switches on **Paid directly to the vendor/external payee** when the vendor was paid directly.
6. Sets up the year: budget, events (the **New event** button is on Events & Funds and on Plan), funds, categories, payment modes. Accounts are fixed at one Bank and one Cash.
7. Manages people: invites, assigns roles and personas, approves access requests, hands over the Primary Treasurer title.
8. Reviews **Reports**, checks **Exceptions**, closes events (and reads the closing summary), moves cash to the bank and saves reports as PDF.

### Member / Auditor: "Look but don't touch"
1. Opens the app and sees the read-only banner ("You can see everything but cannot change anything").
2. Browses records, reports and documents they have been given access to.
3. Cannot see entry buttons, cannot approve or change anything. If they type an entry page's address by hand, the page opens empty with no save button.

---

## 5. What is on the screen, and why

### Header (top)
| Item | Purpose |
|---|---|
| Logo, greeting, organisation, **Year** picker | Shows who you are, and switches between Puja years. |
| **Search** icon | Find a donor, vendor or bill. Has a close (X) button. |
| **Help** icon | Beginner guide for new users. |
| **Bell** (Treasurer only) | Opens Approvals with a count of items waiting. |
| **Theme** (wide screens) | Light, dark or automatic. |
| **More** (wide screens) | Opens the full menu. On phones, More is in the bottom bar. |
| **View** (admin preview, developer only) | Look at the app as another persona. Read only. |

### Home tiles
| Tile | Purpose |
|---|---|
| **Receive** (volunteers: "Cash in") | Record a donation received. |
| **Expense** (volunteers: "Log bill") | Record a bill, reimbursement or direct vendor payment. |
| **Pledge** | Record a donor or sponsor promise. Shown to anyone whose role allows it. |
| **Analytics & Ledger** | Open the money and income analysis. |
| **Persona band** | Tells you which view you are in. Treasurer sees "Open Action Centre". |
| **Share** | Share a snapshot of the dashboard. |

### Bottom bar (phones)
| Item | Purpose |
|---|---|
| **Home** | The dashboard. |
| **Money In & Out** | Income and spending analysis. |
| **Events & Funds** | How each event is doing against its budget, the Bank and Cash balances, and (for the Treasurer) the **New event** button. Shows the events of the year picked in the header. |
| **Approvals** (Treasurer) | The approval queue, with a count. |
| **More** | The rest of the menu. |

### The More menu (and the desktop menu)
Each item shows only if your role allows it.

| Item | Purpose |
|---|---|
| **Action Centre** | Everything waiting for you in one list. |
| **My Activity** | Your own numbers (everyone's, if you may see them). |
| **Validation** | Validate donations and reconcile cash handovers. |
| **Receipts** | Donations, donor promises, sponsors and donors. |
| **Expenses** | Three tabs: Bills, Reimbursements, Paid to vendor directly. |
| **Approvals** | The queue of bills waiting for approval, and how approval works here. |
| **Money** | Cash and bank accounts and the Transfer Cash to Bank action. (Statements, advances, journal and reconciliation are hidden for now.) |
| **Plan** | Budget, Events (create, edit, activate, close), Funds, Year. |
| **Documents** | All bills and proofs. |
| **Reports** | Ten agreed reports plus seven more under "More", with Save as PDF for those allowed. |
| **People** | Members, committee history, access requests. |
| **Admin** | Roles, Lists, Settings, Approval rules, Organisation, Audit log. |
| **Account** | Your phone lock, notification preferences, theme, check for updates, sign out. |

### Inside "Admin"
| Tab | Purpose |
|---|---|
| **Roles** | A read-only list of the predefined roles and what each allows. |
| **Lists** | Donor categories, payment modes, accounts (no Add button; one Bank and one Cash), expense categories, payment stages, "funded by" types, proof types, event types and sponsor packages. |
| **Settings** | Organisation-wide values such as currency, thresholds, reminders. |
| **Approval rules** | Amount above which approval is needed, and how many approvers. |
| **Organisation** | Name, logo, details. |
| **Audit log** | Who did what and when. |

### The entry sheet (after tapping Receive, Expense or Pledge)
| Entry type | What is asked |
|---|---|
| **Receive** | Donor, amount, payment mode, reference number if needed, proof. |
| **Expense** | What it is for, vendor (or "Reimburse to" for the Treasurer), bill number, event, category, planned or not, bill photo. A switch records it as paid directly to a vendor. |
| **Pledge** | Donor or sponsor, amount promised. For donors: collected by, and "restricted to a purpose". |

---

## 6. Business rules built into the app

### Honesty and trail
1. **Nothing is deleted.** Wrong entries are cancelled, voided or reversed, and the original stays visible.
2. **Everything is logged** in an audit log that cannot be edited. It records who, what, when and why.
3. **Money amounts are exact** (two decimal places). Balances are calculated from the full record, never typed in by hand.
4. **Dates are plain dates** with no confusion over time zones.

### Who can approve what
5. **Maker-checker**: an expense is never approved or verified by the person who entered it. The database refuses it.
6. **Approval limit**: bills up to the limit are approved automatically. Above it, at least one approver is needed. The limit and number of approvers are settings the committee can change (set to ₹2,000 and 1 approver for now).
7. **Only the Treasurer and Administrators approve.** Committee members no longer approve. There is no delegation.
8. **Non-cash donations are validated by the Treasurer.** Until then they do not count in balances. **Cash donations and entries made by an administrator count at once.**
9. **Direct vendor payments** are open to the Treasurer and to volunteers who hold the role. Another person must verify them. The verifier can change the amount and must give a reason. **A volunteer cannot make a payment for another volunteer.**
10. **Reimbursement** is claimed by the person who paid. The Treasurer can create one on behalf of a volunteer.

### Proof
11. **Proof is mandatory** for bank, UPI and cheque donations and for expense payments. The database allows a cash donation without proof, but the entry forms currently ask for a file every time. A payment with no bill needs a written reason and is flagged.
12. **Proof is attached at the time of entry.** An entry cannot exist without it, except where a reason is given.

### Budgets and planning
13. **Spending over a category budget is allowed but flagged.** It is not blocked.
14. **Unplanned expenses need a reason.**
15. **Each year is its own book.** Closing a year prevents further entries. Reopening a year is not offered in the app. Opening a new year carries the previous year's closing balances forward without double counting.
16. **Events** go through planned, active and closed. Only one event is active at a time. Closing needs everything pending cleared, saves an unchangeable closing summary, and earmarks the carry-forward (restricted money stays restricted).

### Money and promises
17. **Promises are separate from payments.** A promise is not money until a payment arrives.
18. **Part payments are normal.** Overpayment is allowed and shown.
19. **A donor paying a vendor directly** counts toward their promise. Voiding that payment restores the promise. The same is true for sponsors.
20. **Cash is tracked until handed over.** A volunteer's cash collected but not yet handed over is shown to the Treasurer, who reconciles each handover.
21. **One Bank and one Cash account.** The database refuses a second active one of either. Cash can be moved to the bank, never beyond what the cash account holds.

### Access and privacy
22. **What you see depends on your role.** The high-level fund summary and the Bank and Cash balances are visible to everyone signed in; detailed totals are shown only to people whose role includes the financial overview. A volunteer sees their own numbers.
23. **Read-only people can never edit.** Viewing roles cannot carry edit, approval or delete powers.
24. **Donor details are minimal.** Name, block, flat, optional phone and email. No ID numbers.
25. **At most 3 active administrators and exactly 1 Primary Treasurer.**
26. **Sign-in** is by email and password. The phone can add a fingerprint or face lock.
27. **Everything is configurable.** Years, donor categories, payment modes, accounts, expense categories, roles, thresholds, labels and the organisation name and currency are managed by the admin, not fixed in the code.

### Reminders
28. **Reminders are daily until resolved.** Required reminders cannot be turned off. Others can.

---

## 7. What is not included (on purpose, for now)
- Journals, trial balance, balance sheet, advance tracking, bank statement matching and account statements are hidden. The data is kept, so they can return later.
- Creating custom roles, and CSV export of reports.
- Reopening a closed year.
- A separate Lokkhi Pujo tab (stays a spreadsheet).
- Email notifications. Reminders are in the app and by phone only.
- Real-phone testing, and testing with real committee data, has not happened yet.

## 8. Things worth confirming with the committee
- **"Net surplus" on the home screen** is money received (donations plus sponsorship) minus money spent in the year. This was corrected in the latest update; please confirm the figure matches your own sheet.
- **Restricted money at event close**: the app treats the larger of (gifts given under a restricted promise) and (balance in restricted funds) as restricted, capped at the unspent money. Please confirm this matches how the committee treats restricted gifts.
- **Cash proof**: should a cash donation really need a photo or file? The forms require it today.
- Whether the **Direct Vendor Payment Submitter** role is still needed, now that the Treasurer can record these payments without it.
- Which committee members should get which roles. Test accounts such as Test Committee and Test Treasurer have no role yet.
- Whether volunteers may see fund totals. Today they do not unless given the Financial Overview Viewer role.
