-- Evidence. Exactly one parent. Verified records' attachments are only superseded.

create table public.attachments (
  id                  uuid primary key default gen_random_uuid(),
  donation_payment_id uuid references public.donation_payments (id),
  expense_id          uuid references public.expenses (id),
  expense_payment_id  uuid references public.expense_payments (id),
  kind_id             uuid not null references public.proof_kinds (id),
  storage_path        text not null unique,
  file_name           text not null,
  mime                text not null,
  size_bytes          int not null check (size_bytes > 0),
  sha256              text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  uploaded_by         uuid default auth.uid(),
  uploaded_at         timestamptz not null default now(),
  superseded_by       uuid references public.attachments (id),
  removed_at          timestamptz,
  removed_by          uuid,
  remove_reason       text,
  check (num_nonnulls(donation_payment_id, expense_id, expense_payment_id) = 1)
);
create index attachments_dp_idx on public.attachments (donation_payment_id) where donation_payment_id is not null;
create index attachments_ex_idx on public.attachments (expense_id) where expense_id is not null;
create index attachments_ep_idx on public.attachments (expense_payment_id) where expense_payment_id is not null;
