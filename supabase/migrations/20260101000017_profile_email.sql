-- Keep the sign-in email in our own table, so the list of app users lives in the database.
alter table public.profiles add column email text;
create unique index profiles_email_uq on public.profiles (lower(email));

create or replace function app.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''), new.email)
  on conflict (id) do nothing;
  return new;
end $$;

-- Follow later email changes made in Supabase Auth.
create function app.sync_user_email() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email, updated_at = now() where id = new.id;
  return new;
end $$;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function app.sync_user_email();

update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;
