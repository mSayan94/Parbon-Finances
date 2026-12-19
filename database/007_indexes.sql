-- =============================================================================
-- Parbon v1 / 007_indexes.sql
-- Uniqueness rules that need partial indexes + foreign-key and report indexes.
-- =============================================================================
begin;

-- Uniqueness / integrity ------------------------------------------------------------
create unique index app_users_one_main_treasurer_uq on parbon.app_users ((true)) where is_main_treasurer;

-- Unique reversal / replacement targets
create unique index paid_expenses_reverses_uq        on parbon.paid_expenses (reverses_id)        where reverses_id is not null;
create unique index paid_expenses_replaces_uq        on parbon.paid_expenses (replaces_id)        where replaces_id is not null;
create unique index donation_payments_reverses_uq    on parbon.donation_payments (reverses_id)    where reverses_id is not null;
create unique index donation_payments_replaces_uq    on parbon.donation_payments (replaces_id)    where replaces_id is not null;
create unique index sponsorship_payments_reverses_uq on parbon.sponsorship_payments (reverses_id) where reverses_id is not null;
create unique index sponsorship_payments_replaces_uq on parbon.sponsorship_payments (replaces_id) where replaces_id is not null;
create unique index money_transfers_reverses_uq      on parbon.money_transfers (reverses_id)      where reverses_id is not null;
create unique index money_transfers_replaces_uq      on parbon.money_transfers (replaces_id)      where replaces_id is not null;

-- One original settlement per claim (rejects duplicate payment records)
create unique index paid_expenses_one_original_settlement_uq
  on parbon.paid_expenses (reimbursement_request_id)
  where reimbursement_request_id is not null and entry_kind = 'original';

-- A vendor-paid expense links to at most one contribution
create unique index donation_payments_expense_uq    on parbon.donation_payments (paid_expense_id)    where paid_expense_id is not null;
create unique index sponsorship_payments_expense_uq on parbon.sponsorship_payments (paid_expense_id) where paid_expense_id is not null;

-- Files: at most one current bill per claim / expense
create unique index supporting_files_one_current_claim_bill_uq
  on parbon.supporting_files (reimbursement_request_id)
  where file_kind = 'bill' and is_current and reimbursement_request_id is not null;

-- Same operation cannot be written twice for a table (corrections group by operation)
create index change_history_operation_idx on parbon.change_history (operation_id);
create index change_history_entity_idx    on parbon.change_history (entity_kind, entity_id, changed_at desc);
create index change_history_actor_idx     on parbon.change_history (actor_user_id, changed_at desc);

-- Foreign-key indexes -------------------------------------------------------------------
create index contacts_created_by_idx             on parbon.contacts (created_by_user_id);
create index app_users_created_by_idx            on parbon.app_users (created_by_user_id);
create index events_year_idx                     on parbon.events (financial_year_id, status);
create index events_copied_from_idx              on parbon.events (copied_from_event_id);
create index events_closed_by_idx                on parbon.events (closed_by_user_id);
create index notification_devices_user_idx       on parbon.notification_devices (user_id) where disabled_at is null;
create index budget_parent_event_idx             on parbon.budget_parent_categories (event_id);
create index budget_child_parent_idx             on parbon.budget_child_categories (parent_category_id);

create index donation_promises_event_idx         on parbon.donation_promises (event_id, promised_on);
create index donation_promises_donor_idx         on parbon.donation_promises (donor_contact_id);
create index donation_promises_solicitor_idx     on parbon.donation_promises (solicitor_user_id);
create index donation_payments_promise_idx       on parbon.donation_payments (donation_promise_id);          -- payment by promise
create index donation_payments_status_date_idx   on parbon.donation_payments (status, paid_on);
create index donation_payments_collector_idx     on parbon.donation_payments (cash_collector_user_id) where cash_collector_user_id is not null;
create index donation_payments_ref_idx           on parbon.donation_payments (payment_reference_norm) where payment_reference_norm is not null;
create index donation_payments_operation_idx     on parbon.donation_payments (operation_id);

create index sponsorship_promises_event_idx      on parbon.sponsorship_promises (event_id, promised_on);
create index sponsorship_promises_sponsor_idx    on parbon.sponsorship_promises (sponsor_contact_id);
create index sponsorship_payments_event_date_idx on parbon.sponsorship_payments (event_id, paid_on);
create index sponsorship_payments_promise_idx    on parbon.sponsorship_payments (sponsorship_promise_id);
create index sponsorship_payments_status_idx     on parbon.sponsorship_payments (status, paid_on);
create index sponsorship_payments_sponsor_idx    on parbon.sponsorship_payments (sponsor_contact_id);
create index sponsorship_payments_collector_idx  on parbon.sponsorship_payments (cash_collector_user_id) where cash_collector_user_id is not null;
create index sponsorship_payments_ref_idx        on parbon.sponsorship_payments (payment_reference_norm) where payment_reference_norm is not null;
create index sponsorship_payments_operation_idx  on parbon.sponsorship_payments (operation_id);

create index reimbursement_submitter_idx         on parbon.reimbursement_requests (submitted_by_user_id, status);   -- request submitter
create index reimbursement_status_date_idx       on parbon.reimbursement_requests (status, bill_date);
create index reimbursement_category_idx          on parbon.reimbursement_requests (budget_child_category_id);
create index reimbursement_vendor_idx            on parbon.reimbursement_requests (vendor_contact_id);
create index reimbursement_settlement_idx        on parbon.reimbursement_requests (current_settlement_expense_id) where current_settlement_expense_id is not null;

create index paid_expenses_category_idx          on parbon.paid_expenses (budget_child_category_id);            -- expense by category
create index paid_expenses_vendor_idx            on parbon.paid_expenses (vendor_contact_id);
create index paid_expenses_claim_idx             on parbon.paid_expenses (reimbursement_request_id) where reimbursement_request_id is not null;
create index paid_expenses_status_date_idx       on parbon.paid_expenses (status, paid_on);
create index paid_expenses_holder_idx            on parbon.paid_expenses (cash_holder_user_id) where cash_holder_user_id is not null;
create index paid_expenses_ref_idx               on parbon.paid_expenses (payment_reference_norm) where payment_reference_norm is not null;
create index paid_expenses_operation_idx         on parbon.paid_expenses (operation_id);

create index money_transfers_event_date_idx      on parbon.money_transfers (event_id, transfer_on);
create index money_transfers_from_idx            on parbon.money_transfers (from_cash_holder_user_id);           -- transfer by holder
create index money_transfers_to_idx              on parbon.money_transfers (to_cash_holder_user_id) where to_cash_holder_user_id is not null;
create index money_transfers_ref_idx             on parbon.money_transfers (payment_reference_norm) where payment_reference_norm is not null;
create index starting_balances_holder_idx        on parbon.starting_balances (cash_holder_user_id) where cash_holder_user_id is not null;

create index supporting_files_claim_idx          on parbon.supporting_files (reimbursement_request_id) where reimbursement_request_id is not null;
create index supporting_files_expense_idx        on parbon.supporting_files (paid_expense_id)          where paid_expense_id is not null;
create index supporting_files_donation_idx       on parbon.supporting_files (donation_payment_id)      where donation_payment_id is not null;
create index supporting_files_sponsorship_idx    on parbon.supporting_files (sponsorship_payment_id)   where sponsorship_payment_id is not null;
create index supporting_files_transfer_idx       on parbon.supporting_files (money_transfer_id)        where money_transfer_id is not null;
create index supporting_files_creator_idx        on parbon.supporting_files (created_by_user_id);

commit;
