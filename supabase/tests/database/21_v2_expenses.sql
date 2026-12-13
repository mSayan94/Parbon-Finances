-- v2.0: reimbursements (with instalments), direct vendor payments, return for correction, overrides.
\ir ../support/fixtures.sql
\set vol1 '00000000-0000-0000-0000-000000000011'
\set vol2 '00000000-0000-0000-0000-000000000012'
\set tre  '00000000-0000-0000-0000-000000000031'
\set adm  '00000000-0000-0000-0000-000000000051'
\set aud  '00000000-0000-0000-0000-000000000041'

create function t.proof(p_kind uuid, p_n text) returns jsonb language sql as $$
  select jsonb_build_object('kind_id', p_kind, 'storage_path', 'x/' || p_n || '.webp', 'file_name', p_n || '.webp', 'mime', 'image/webp', 'size_bytes', 1000, 'sha256', repeat('a', 64)) $$;

-- ---------------------------------------------------------------- reimbursement: small claim is approved automatically
select t.as_user(:'vol1');
select t.throws(format($$select public.submit_reimbursement(%L,%L,%L,'Flowers',1500,1500)$$, :'y', :'c_idol', :'v1'), 'supporting document', 'a reimbursement needs a bill or payment proof');
select public.submit_reimbursement(:'y', :'c_idol', :'v1', 'Flowers', 1500, 1500, null, date '2026-03-01', date '2026-03-01', null, false, null, null, t.proof(:'k_bill', 'f1')) as r1 \gset
select t.as_owner();
select t.is((:'r1'::jsonb ->> 'auto_approved')::boolean, true, 'a claim at or below the threshold is approved automatically');
select t.is((select status from public.expense_reimbursements where id = (:'r1'::jsonb ->> 'reimbursement_id')::uuid), 'pending_disbursement', 'and waits for the treasurer to pay it');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 100000.00, 'an unpaid reimbursement does not touch the bank');

-- Over the threshold needs approval, by someone other than the submitter.
select t.as_user(:'vol1');
select public.submit_reimbursement(:'y', :'c_idol', :'v1', 'Idol decoration', 6000, 2000, 'INV-1', date '2026-03-02', date '2026-03-02', null, false, null, null, t.proof(:'k_bill', 'd1')) as r2 \gset
select t.as_owner();
select t.is((:'r2'::jsonb ->> 'auto_approved')::boolean, false, 'a larger bill needs approval');
select t.is((select status from public.expense_reimbursements where id = (:'r2'::jsonb ->> 'reimbursement_id')::uuid), 'pending_approval', 'pending approval');

-- Instalment: the second claim on the same 6000 bill is also held, even though 3000 alone is below nothing: threshold is on the parent.
select t.as_user(:'vol1');
select public.submit_reimbursement(:'y', null, null, null, null, 1500, null, null, date '2026-03-03', null, false, null, null, t.proof(:'k_shot', 'd2'), (:'r2'::jsonb ->> 'expense_id')::uuid) as r3 \gset
select t.throws(format($$select public.submit_reimbursement(%L,null,null,null,null,3000,null,null,date '2026-03-03',null,false,null,null,%L,%L)$$, :'y', t.proof(:'k_shot', 'd3')::text, (:'r2'::jsonb ->> 'expense_id')), 'exceed', 'claims cannot add up to more than the bill');
select t.as_owner();
select t.is((:'r3'::jsonb ->> 'auto_approved')::boolean, false, 'an instalment of a large bill cannot slip under the threshold');
select t.is((select count(*)::int from public.expense_reimbursements where expense_id = (:'r2'::jsonb ->> 'expense_id')::uuid), 2, 'both instalments hang off one parent expense');

-- Approval independence.
select t.as_user(:'vol1');
select t.throws(format($$select public.approve_reimbursement(%L)$$, (:'r2'::jsonb ->> 'reimbursement_id')), 'permission denied', 'a volunteer cannot approve');
select t.as_user(:'tre');
select public.return_reimbursement((:'r2'::jsonb ->> 'reimbursement_id')::uuid, 'bill is unreadable');
select t.as_owner();
select t.is((select status from public.expense_reimbursements where id = (:'r2'::jsonb ->> 'reimbursement_id')::uuid), 'returned', 'the treasurer returns it for correction');
select t.as_user(:'vol1');
select public.resubmit_reimbursement((:'r2'::jsonb ->> 'reimbursement_id')::uuid, 2000, date '2026-03-02', null, 'clearer photo', t.proof(:'k_bill', 'd1b'));
select t.as_owner();
select t.is((select status from public.expense_reimbursements where id = (:'r2'::jsonb ->> 'reimbursement_id')::uuid), 'pending_approval', 'the volunteer corrects and resubmits; approval applies again');
select t.as_user(:'tre');
select t.throws(format($$select public.reject_reimbursement(%L, '')$$, (:'r3'::jsonb ->> 'reimbursement_id')), 'reason', 'rejecting needs a reason');
select public.approve_reimbursement((:'r2'::jsonb ->> 'reimbursement_id')::uuid);
select t.as_owner();
select t.is((select status from public.expense_reimbursements where id = (:'r2'::jsonb ->> 'reimbursement_id')::uuid), 'pending_disbursement', 'approved claims wait for payment');

-- Paying: money leaves only now, dated today.
select t.as_user(:'tre');
select public.mark_reimbursement_paid((:'r1'::jsonb ->> 'reimbursement_id')::uuid, :'m_upi', 'UTR-R1') as pay1 \gset
select t.as_owner();
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 98500.00, 'the bank falls by the reimbursement when it is marked paid');
select t.is((select disbursed_on from public.expense_reimbursements where id = (:'r1'::jsonb ->> 'reimbursement_id')::uuid), app.local_today(), 'the payment date is the day it was marked paid');
select t.is((select status from public.expenses where id = (:'r1'::jsonb ->> 'expense_id')::uuid), 'paid', 'the expense is paid');
select t.is((select status from public.expenses where id = (:'r2'::jsonb ->> 'expense_id')::uuid), 'approved', 'a part-paid parent is not fully paid');

-- ---------------------------------------------------------------- direct vendor payments
-- A treasurer's own D2V counts at once; without any evidence it needs a justification and is flagged.
select t.as_user(:'tre');
select t.throws(format($$select public.record_d2v_expense(%L,%L,%L,'Pandal',5000,5000,%L,date '2026-03-05')$$, :'y', :'c_banq', :'v1', :'m_bank'), 'justification', 'no evidence and no justification is refused');
select public.record_d2v_expense(:'y', :'c_banq', :'v1', 'Pandal advance', 5000, 5000, :'m_bank', date '2026-03-05', null, null, 'UTR-D1', null, false, null, null, null, null, 'vendor sent no bill') as d1 \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'d1'), 'paid', 'a treasurer''s D2V is confirmed at once');
select t.is((select no_evidence_exception from public.expenses where id = :'d1'), true, 'and flagged as created without supporting evidence');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 93500.00, 'the bank falls straight away');

-- A volunteer's D2V waits; it needs payment proof; it is not in the books until verified.
select t.as_user(:'vol1');
select t.throws(format($$select public.record_d2v_expense(%L,%L,%L,'Sound',4000,4000,%L,date '2026-03-06')$$, :'y', :'c_banq', :'v1', :'m_upi'), 'proof', 'a volunteer must attach payment proof');
-- Volunteer to volunteer payment is closed: not even with the on-behalf-of permission.
select t.as_owner();
insert into public.role_permissions (role_id, permission_code) select id, 'obo.submit' from public.roles where name = 'volunteer' on conflict do nothing;
select t.as_user(:'vol1');
select t.throws(format($$select public.record_d2v_expense(%L,%L,%L,'Sound',4000,4000,%L,date '2026-03-06',null,null,'UTR-X',null,false,null,%L,null,%L)$$, :'y', :'c_banq', :'v1', :'m_upi', :'vol2', t.proof(:'k_shot', 'payx')::text), 'another volunteer', 'a volunteer cannot record a direct payment for another volunteer');
select t.throws(format($$select public.submit_reimbursement(%L,%L,%L,'Flowers',100,100,null,null,null,null,false,null,%L,%L)$$, :'y', :'c_idol', :'v1', :'vol2', t.proof(:'k_bill', 'vv')::text), 'another volunteer', 'nor a reimbursement for another volunteer');
select t.as_owner();
insert into public.role_permissions (role_id, permission_code) select id, 'proof.upload' from public.roles where name = 'admin' on conflict do nothing;
-- With verification switched on, another administrator's D2V waits for someone else to verify; it needs payment proof; it is not in the books until verified.
update public.settings set value = '1' where key = 'd2v.volunteer_needs_verification';
select t.as_user(:'adm');
select t.throws(format($$select public.record_d2v_expense(%L,%L,%L,'Sound',4000,4000,%L,date '2026-03-06')$$, :'y', :'c_banq', :'v1', :'m_upi'), 'proof', 'payment proof is required');
select public.record_d2v_expense(:'y', :'c_banq', :'v1', 'Sound system', 4000, 4000, :'m_upi', date '2026-03-06', null, null, 'UTR-D2', null, false, null, null, null, t.proof(:'k_shot', 'pay2')) as d2 \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'d2'), 'pending_verification', 'waits for the treasurer');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 93500.00, 'and the bank has not moved');
select t.as_user(:'vol1');
select t.throws(format($$select public.verify_d2v_expense(%L)$$, :'d2'), 'permission denied', 'a volunteer cannot verify');
select t.as_user(:'tre');
select t.throws(format($$select public.override_d2v_amount(%L, 3800, '')$$, :'d2'), 'justification', 'overriding the amount needs a reason');
select public.override_d2v_amount(:'d2', 3800, 'vendor gave a discount');
select public.verify_d2v_expense(:'d2');
select t.as_owner();
select t.is((select original_bill_amount from public.expenses where id = :'d2'), 4000.00, 'the original amount is kept');
select t.is((select bill_amount from public.expenses where id = :'d2'), 3800.00, 'the new amount is recorded');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), 89700.00, 'verified: the bank falls by the confirmed amount');
select t.throws(format($$update public.expenses set bill_amount = 1 where id = %L$$, :'d2'), 'edit', 'once closed, the amount is locked');
select t.as_user(:'tre');
select t.throws(format($$select public.override_d2v_amount(%L, 10, 'again')$$, :'d2'), 'only', 'and the override is no longer available');

-- Return for correction on a D2V.
select t.as_user(:'adm');
select public.record_d2v_expense(:'y', :'c_banq', :'v1', 'Lights', 1000, 1000, :'m_upi', date '2026-03-07', null, null, 'UTR-D3', null, false, null, null, null, t.proof(:'k_shot', 'pay3')) as d3 \gset
select t.as_user(:'tre');
select public.return_expense(:'d3', 'wrong date');
select t.as_owner();
select t.is((select status from public.expenses where id = :'d3'), 'returned', 'returned to the person who entered it');
select t.as_owner();
update public.settings set value = '0' where key = 'd2v.volunteer_needs_verification';

-- Post-payment correction: date, category, payment mode only, with a reason.
select t.as_user(:'tre');
select t.throws(format($$select public.correct_expense_post_payment(%L, date '2026-03-04', null, null, null, '')$$, :'d1'), 'reason', 'a correction needs a reason');
select public.correct_expense_post_payment(:'d1', date '2026-03-04', :'c_idol', null, null, 'filed under the wrong head');
select t.as_owner();
select t.is((select category_id from public.expenses where id = :'d1'), :'c_idol'::uuid, 'the category was corrected');
select t.is((select bill_amount from public.expenses where id = :'d1'), 5000.00, 'the amount cannot be corrected');
select t.ok(exists (select 1 from public.audit_log where action = 'correct_expense_post_payment'), 'and the correction is in the audit log');

-- Read-only persona.
select t.as_user(:'aud');
select t.throws(format($$select public.submit_reimbursement(%L,%L,%L,'x',10,10,null,null,null,null,false,null,null,%L)$$, :'y', :'c_idol', :'v1', t.proof(:'k_bill', 'z')::text), 'permission denied', 'an auditor cannot submit expenses');
select t.as_owner();
-- A volunteer paying a vendor from committee funds: posted and deducted at once, no approval for now.
select t.as_owner();
select balance as bank_vp from public.v_account_balances where account_id = :'a_bank' \gset
select t.as_user(:'vol1');
select public.record_d2v_expense(:'y', :'c_banq', :'v1', 'Sound by volunteer', 700, 700, :'m_upi', date '2026-03-11', null, null, 'UTR-V1', null, false, null, null, null, t.proof(:'k_shot', 'pv1')) as dv \gset
select t.as_owner();
select t.is((select status from public.expenses where id = :'dv'), 'paid', 'a volunteer''s committee-fund payment needs no approval');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), :'bank_vp'::numeric - 700, 'and the account falls by that amount straight away');

-- A volunteer's own-money claim, once the Treasurer approves it, is settled in the same step and taken from the account.
select t.as_user(:'vol1');
select public.submit_reimbursement(:'y', :'c_idol', :'v1', 'Own money bill', 3000, 3000, 'INV-OWN', date '2026-03-12', date '2026-03-12', null, false, null, null, t.proof(:'k_bill', 'own1')) as ro \gset
select t.as_owner();
select balance as bank_ro from public.v_account_balances where account_id = :'a_bank' \gset
select t.is((select status from public.expense_reimbursements where id = (:'ro'::jsonb ->> 'reimbursement_id')::uuid), 'pending_approval', 'an own-money claim is a reimbursement request');
select t.as_user(:'vol1');
select t.throws(format($$select public.approve_reimbursement_and_pay(%L, %L)$$, (:'ro'::jsonb ->> 'reimbursement_id'), :'m_bank'), 'permission denied', 'the volunteer cannot approve it');
select t.as_user(:'tre');
select public.approve_reimbursement_and_pay((:'ro'::jsonb ->> 'reimbursement_id')::uuid, :'m_bank');
select t.as_owner();
select t.is((select status from public.expense_reimbursements where id = (:'ro'::jsonb ->> 'reimbursement_id')::uuid), 'paid', 'approving settles the claim');
select t.is((select status from public.expenses where id = (:'ro'::jsonb ->> 'expense_id')::uuid), 'paid', 'and the expense is paid');
select t.is((select balance from public.v_account_balances where account_id = :'a_bank'), :'bank_ro'::numeric - 3000, 'and the account falls by the claim');

-- Category budget summary: totals only; settled money counts as paid and a waiting claim as pending.
select t.as_user(:'vol1');
select (public.category_budget_summary(:'y', :'c_idol') ->> 'pending')::numeric as pend0, (public.category_budget_summary(:'y', :'c_idol') ->> 'paid')::numeric as paid0 \gset
select public.submit_reimbursement(:'y', :'c_idol', :'v1', 'Waiting bill', 2000, 2000, null, date '2026-03-13', date '2026-03-13', null, false, null, null, t.proof(:'k_bill', 'own2')) as rw \gset
select t.is((public.category_budget_summary(:'y', :'c_idol') ->> 'pending')::numeric, :'pend0'::numeric + 2000.00, 'a new waiting claim adds to the pending total');
select t.is((public.category_budget_summary(:'y', :'c_idol') ->> 'paid')::numeric, :'paid0'::numeric, 'and does not change what has been paid');
select t.ok((public.category_budget_summary(:'y', :'c_idol') ->> 'paid')::numeric >= 3000.00, 'the settled own-money claim counts as paid');
select t.is((select count(*)::int from jsonb_object_keys(public.category_budget_summary(:'y', :'c_idol'))), 4, 'only four totals are returned, nothing itemised');
select t.as_owner();
rollback;
