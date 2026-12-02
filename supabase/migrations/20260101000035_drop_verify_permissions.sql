-- Receipts post instantly (031): nobody verifies them, so the two verify permissions grant nothing.
-- Remove them from every role and from the permission list so the admin screens do not offer them.
delete from public.role_permissions where permission_code in ('donation.verify', 'sponsorship.verify');
delete from public.permissions where code in ('donation.verify', 'sponsorship.verify');
