-- =============================================================================
-- Parbon / inspect_everything.sql
-- A READ-ONLY "tour guide" for the database.
--
-- This file NEVER changes anything. It only LOOKS. Safe to run any time, any
-- number of times, at any stage (after 001, after 005, after 018 ...). Sections
-- about things that do not exist yet simply return zero rows.
--
-- HOW TO USE (important for first-timers)
-- ---------------------------------------
-- The Supabase SQL editor shows the result of ONLY THE LAST query when you run
-- a whole file. So do this instead:
--   1. Pick ONE query below (each one is separated by a "=====" banner).
--   2. Highlight just that query with your mouse.
--   3. Click "Run". You will see just that query's answer.
-- Or use SECTION 0, which gives one combined overview in a single run.
--
-- VOCABULARY (plain English)
--   schema     = a labelled folder. Ours is called  parbon.
--   table      = a spreadsheet. Rows = records, columns = fields.
--   column     = one field in the spreadsheet (e.g. display_name).
--   type       = what kind of value a column holds (text, number, date ...).
--   enum       = a column that may only hold one of a fixed list of words.
--   view       = a saved question that looks like a table (stores no data itself).
--   function   = a saved recipe/calculation you can call by name.
--   trigger    = an automatic rule: "whenever X happens to a table, do Y".
--   index      = the index at the back of a book; makes searching fast.
--   constraint = a rule a row must obey (e.g. "name cannot be blank").
--   RLS/policy = security locks deciding who may see which rows.
-- =============================================================================


-- =============================================================================
-- SECTION 0 - ONE-SHOT OVERVIEW (run this first!)
-- Answers: "What is in the parbon schema, and how many of each thing?"
-- Returns one row per kind of object with a count. If the counts look right
-- after each numbered file, that file worked.
-- =============================================================================
select 'tables'      as what_it_is, count(*) as how_many
  from information_schema.tables
 where table_schema = 'parbon' and table_type = 'BASE TABLE'
union all
select 'views',        count(*)
  from information_schema.views
 where table_schema = 'parbon'
union all
select 'enum types',   count(*)
  from pg_type t join pg_namespace n on n.oid = t.typnamespace
 where n.nspname = 'parbon' and t.typtype = 'e'
union all
select 'functions',    count(*)
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'parbon'
union all
select 'triggers',     count(*)
  from pg_trigger tg
  join pg_class c     on c.oid = tg.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'parbon' and not tg.tgisinternal
union all
select 'indexes',      count(*)
  from pg_indexes
 where schemaname = 'parbon'
union all
select 'constraints',  count(*)
  from pg_constraint co join pg_namespace n on n.oid = co.connamespace
 where n.nspname = 'parbon'
union all
select 'RLS policies', count(*)
  from pg_policies
 where schemaname = 'parbon'
order by what_it_is;


-- =============================================================================
-- SECTION 1 - WHAT EXISTS  (the "table of contents")
-- =============================================================================

-- 1.1  Does the parbon schema (folder) exist?
--      Result by file: exists after 001.
select schema_name
  from information_schema.schemata
 where schema_name = 'parbon';

-- 1.2  List all TABLES, with a rough row count and whether security (RLS) is on.
--      Result by file: tables appear after 002 / 003 / 004 / 005.
--      rls_enabled turns TRUE for every table after 014.
--      approx_rows is an estimate; use SECTION 6 for exact counts.
select c.relname              as table_name,
       c.reltuples::bigint    as approx_rows,
       c.relrowsecurity       as rls_enabled
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'parbon' and c.relkind = 'r'      -- r = ordinary table
 order by c.relname;

-- 1.3  List all VIEWS (saved questions). Result by file: appear after 009.
select table_name as view_name
  from information_schema.views
 where table_schema = 'parbon'
 order by table_name;

-- 1.4  List all ENUM types and the allowed words in each.
--      Result by file: 14 types after 001.
select t.typname                                   as enum_name,
       string_agg(e.enumlabel, ', ' order by e.enumsortorder) as allowed_values
  from pg_type t
  join pg_namespace n on n.oid = t.typnamespace
  join pg_enum e      on e.enumtypid = t.oid
 where n.nspname = 'parbon'
 group by t.typname
 order by t.typname;

-- 1.5  List all FUNCTIONS (recipes) with their inputs and what they return.
--      Result by file: 5 after 001; many more after 008, 010-013, 015, 016, 018.
--      kind: function = returns something; trigger function = used by a trigger.
select p.proname                                   as function_name,
       pg_get_function_arguments(p.oid)            as inputs,
       pg_get_function_result(p.oid)               as returns,
       case p.prokind when 'f' then 'function'
                      when 'p' then 'procedure'
                      else p.prokind::text end     as kind
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname = 'parbon'
 order by p.proname;


-- =============================================================================
-- SECTION 2 - COLUMN NAMES AND TYPES  (the "shape" of every table)
-- =============================================================================

-- 2.1  EVERY column of EVERY table and view in one list.
--      position = left-to-right order, nullable = may it be left empty?,
--      default_value = what it fills in automatically if you give nothing.
select table_name,
       ordinal_position   as position,
       column_name,
       data_type,
       udt_name           as detailed_type,     -- shows enum names like event_status
       is_nullable        as nullable,
       column_default     as default_value
  from information_schema.columns
 where table_schema = 'parbon'
 order by table_name, ordinal_position;

-- 2.2  Columns of ONE table (change 'contacts' to any table name).
select column_name, data_type, udt_name, is_nullable, column_default
  from information_schema.columns
 where table_schema = 'parbon' and table_name = 'contacts'
 order by ordinal_position;

-- 2.3  One line per table: all its columns joined together. Great for a quick
--      overview of the whole database.
select table_name,
       count(*)                                              as column_count,
       string_agg(column_name || ' (' || udt_name || ')', ', '
                  order by ordinal_position)                 as columns_and_types
  from information_schema.columns
 where table_schema = 'parbon'
 group by table_name
 order by table_name;

-- 2.4  Which columns use which ENUM? (shows where the 001 "tick-box" lists are used)
select table_name, column_name, udt_name as enum_name
  from information_schema.columns
 where table_schema = 'parbon' and data_type = 'USER-DEFINED'
 order by udt_name, table_name;


-- =============================================================================
-- SECTION 3 - RULES  (constraints, links between tables, indexes)
-- =============================================================================

-- 3.1  Every rule on every table.
--      PRIMARY KEY = unique ID of a row.  FOREIGN KEY = link to another table.
--      UNIQUE = no duplicates allowed.    CHECK = custom rule (e.g. not blank).
--      Result by file: appear after 002-005; more after 006.
select conrelid::regclass as table_name,
       conname            as rule_name,
       case contype when 'p' then 'PRIMARY KEY'
                    when 'f' then 'FOREIGN KEY'
                    when 'u' then 'UNIQUE'
                    when 'c' then 'CHECK'
                    when 'x' then 'EXCLUSION'
                    else contype::text end as rule_type,
       pg_get_constraintdef(oid)           as rule_definition
  from pg_constraint
 where connamespace = 'parbon'::regnamespace
 order by conrelid::regclass::text, contype, conname;

-- 3.2  Just the LINKS between tables ("this column points to that table").
--      This is the map of how the data connects together.
select conrelid::regclass  as from_table,
       a.attname           as from_column,
       confrelid::regclass as points_to_table
  from pg_constraint c
  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
 where c.contype = 'f' and c.connamespace = 'parbon'::regnamespace
 order by from_table, from_column;

-- 3.3  Indexes (speed-ups for searching). Result by file: appear after 007
--      (primary keys / unique rules create a few earlier).
select tablename, indexname, indexdef
  from pg_indexes
 where schemaname = 'parbon'
 order by tablename, indexname;

-- 3.4  Triggers (automatic rules like "stamp updated_at" or "block deletes").
--      Result by file: appear after 006.
select c.relname  as table_name,
       tg.tgname  as trigger_name,
       pg_get_triggerdef(tg.oid) as trigger_definition
  from pg_trigger tg
  join pg_class c     on c.oid = tg.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'parbon' and not tg.tgisinternal
 order by c.relname, tg.tgname;


-- =============================================================================
-- SECTION 4 - SECURITY  (who is allowed to do what)  Result by file: 014
-- =============================================================================

-- 4.1  Is Row Level Security ON for each table? (should be all TRUE after 014)
select relname as table_name, relrowsecurity as rls_on, relforcerowsecurity as rls_forced
  from pg_class
 where relnamespace = 'parbon'::regnamespace and relkind = 'r'
 order by relname;

-- 4.2  Security policies (row-level rules), if any were defined.
select tablename, policyname, cmd as applies_to, roles, qual as row_filter
  from pg_policies
 where schemaname = 'parbon'
 order by tablename, policyname;

-- 4.3  Who has permission on which table/view (e.g. parbon_app, parbon_service).
select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type) as allowed
  from information_schema.role_table_grants
 where table_schema = 'parbon'
 group by table_name, grantee
 order by table_name, grantee;

-- 4.4  Do the special roles created in 014 exist?
select rolname from pg_roles where rolname like 'parbon%';


-- =============================================================================
-- SECTION 5 - VIEW DEFINITIONS (what question does each view ask?)
-- Result by file: appear after 009.
-- =============================================================================
select viewname, definition
  from pg_views
 where schemaname = 'parbon'
 order by viewname;


-- =============================================================================
-- SECTION 6 - EXACT ROW COUNT FOR EVERY TABLE (one run, no typing table names)
-- query_to_xml runs "select count(*)" on each table automatically.
-- After 015 (seed) you should see a few rows in some tables; otherwise zeros.
-- =============================================================================
select table_name,
       (xpath('/row/c/text()',
              query_to_xml(format('select count(*) as c from parbon.%I', table_name),
                           false, true, '')))[1]::text::int as exact_rows
  from information_schema.tables
 where table_schema = 'parbon' and table_type = 'BASE TABLE'
 order by table_name;


-- =============================================================================
-- SECTION 7 - PER-FILE CHECKLIST (did each numbered file do its job?)
-- Each line says what that file should have produced.  Compare to SECTION 0.
-- =============================================================================
-- 001_foundation.sql          -> schema parbon, 14 enum types, 5 functions
--                                (block_delete, norm, norm_ref, set_updated_at, signed_amount)
-- 002_tables_reference.sql    -> 8 tables: app_settings, app_users, budget_child_categories,
--                                budget_parent_categories, contacts, events, financial_years,
--                                notification_devices
-- 003-005 (tables)            -> more tables (expenses, cash, receipts, files, history)
-- 006_constraints_triggers    -> more rules + triggers   (see 3.1 and 3.4)
-- 007_indexes                 -> indexes                 (see 3.3)
-- 008_helpers_access          -> more functions          (see 1.5)
-- 009_views                   -> views                   (see 1.3 and 5)
-- 010-013 commands            -> functions the app calls to add/change data (see 1.5)
-- 014_security_grants         -> RLS ON for all tables, roles + permissions (see 4.x)
-- 015_seed_bootstrap          -> first starter rows      (see SECTION 6)
-- 016_reminders               -> reminder functions      (see 1.5)
-- 017_acceptance_tests        -> built-in self tests
-- 018_restore_verification    -> restore-check functions (see 1.5)


-- =============================================================================
-- SECTION 8 - SELECT QUERY COOKBOOK
-- Every common kind of SELECT, using real Parbon tables. All are READ-ONLY.
-- Tables may be empty early on - that is fine, you just get 0 rows back.
-- Pattern:  SELECT <what columns> FROM <which table> WHERE <which rows> ...
-- =============================================================================

-- 8.1  Everything: all columns, all rows. (* means "all columns")
select * from parbon.contacts;

-- 8.2  Only some columns.
select display_name, email, phone from parbon.contacts;

-- 8.3  Rename a column in the output with AS.
select display_name as "Person Name", is_active as "Still Active?" from parbon.contacts;

-- 8.4  Limit how many rows come back (peek at the first 5).
select * from parbon.contacts limit 5;

-- 8.5  Sort: ascending (A->Z) and descending (newest first).
select display_name from parbon.contacts order by display_name asc;
select display_name, created_at from parbon.contacts order by created_at desc;

-- 8.6  Filter rows with WHERE: exact match.
select * from parbon.contacts where contact_kind = 'person';

-- 8.7  Several conditions: AND (both true), OR (either true), NOT (opposite).
select * from parbon.contacts where contact_kind = 'person' and is_active = true;
select * from parbon.contacts where contact_kind = 'person' or contact_kind = 'organisation';
select * from parbon.contacts where not is_active;

-- 8.8  IN: match any value in a list.  BETWEEN: a range (inclusive).
select * from parbon.events where status in ('draft', 'active');
select * from parbon.financial_years where year_number between 2024 and 2026;

-- 8.9  LIKE / ILIKE: pattern search. % means "anything".  ILIKE ignores capitals.
select * from parbon.contacts where display_name ilike '%kumar%';   -- contains "kumar"
select * from parbon.contacts where display_name ilike 'a%';        -- starts with "a"

-- 8.10 IS NULL / IS NOT NULL: find empty / filled fields.
select * from parbon.contacts where email is null;
select * from parbon.contacts where phone is not null;

-- 8.11 DISTINCT: remove duplicates (which kinds of contacts exist?).
select distinct contact_kind from parbon.contacts;

-- 8.12 COUNT, MIN, MAX: summarise the whole table into one row.
select count(*) as total_contacts,
       min(created_at) as first_added,
       max(created_at) as last_added
  from parbon.contacts;

-- 8.13 GROUP BY: one summary row per group (how many contacts of each kind?).
select contact_kind, count(*) as how_many
  from parbon.contacts
 group by contact_kind;

-- 8.14 HAVING: filter the GROUPS (WHERE filters rows, HAVING filters groups).
select status, count(*) as how_many
  from parbon.events
 group by status
having count(*) > 1;

-- 8.15 CASE: if/else inside a query.
select display_name,
       case when is_active then 'Active' else 'Inactive' end as state
  from parbon.contacts;

-- 8.16 Date helpers: today, current time, extract parts, date maths.
select current_date                       as today,
       now()                              as right_now,
       extract(year from now())           as this_year,
       current_date - interval '30 days'  as thirty_days_ago;

-- 8.17 Text helpers - including the Parbon helpers made in 001.
select parbon.norm('  Ravi   KUMAR ')      as cleaned_name,       -- -> 'ravi kumar'
       parbon.norm_ref('utr-12 34/ab')      as cleaned_reference,  -- -> 'UTR1234AB'
       upper('hello') as upper_case, lower('HELLO') as lower_case,
       length('hello') as letters, 'a' || 'b' as joined;

-- 8.18 Parbon's plus/minus function from 001 (reversal flips the sign).
select parbon.signed_amount(10000, 'original') as original_adds,     --  10000
       parbon.signed_amount(10000, 'reversal') as reversal_subtracts; -- -10000

-- 8.19 INNER JOIN: combine two tables by their link. Only matching rows appear.
--      (each event + the financial year it belongs to)
select e.name as event_name, e.status, fy.year_number
  from parbon.events e
  join parbon.financial_years fy on fy.id = e.financial_year_id;

-- 8.20 LEFT JOIN: keep ALL rows from the left table even with no match.
--      (every financial year, even ones that have no events yet)
select fy.year_number, e.name as event_name
  from parbon.financial_years fy
  left join parbon.events e on e.financial_year_id = fy.id
 order by fy.year_number;

-- 8.21 Join + GROUP BY: how many events per year?
select fy.year_number, count(e.id) as events_in_year
  from parbon.financial_years fy
  left join parbon.events e on e.financial_year_id = fy.id
 group by fy.year_number
 order by fy.year_number;

-- 8.22 Join three tables: app user -> their contact details.
select c.display_name, u.role, u.is_main_treasurer
  from parbon.app_users u
  join parbon.contacts  c on c.id = u.contact_id;

-- 8.23 Self join: events and the event they were copied from.
select child.name as event, parent.name as copied_from
  from parbon.events child
  join parbon.events parent on parent.id = child.copied_from_event_id;

-- 8.24 Subquery: a query inside a query (contacts that ARE app users).
select display_name
  from parbon.contacts
 where id in (select contact_id from parbon.app_users);

-- 8.25 NOT EXISTS: rows with NO match (contacts that are NOT app users).
select c.display_name
  from parbon.contacts c
 where not exists (select 1 from parbon.app_users u where u.contact_id = c.id);

-- 8.26 CTE (WITH): give a sub-result a name first, then use it. Easier to read.
with active_events as (
  select * from parbon.events where status = 'active'
)
select name, activated_at from active_events order by activated_at;

-- 8.27 UNION: stack two result lists into one.
select display_name as name, 'contact' as source from parbon.contacts
union
select name, 'event' from parbon.events;

-- 8.28 Window function: number rows / rank within groups without collapsing them.
select name, status,
       row_number() over (partition by status order by created_at) as number_within_status
  from parbon.events;

-- 8.29 Running total / count using a window.
select display_name, created_at,
       count(*) over (order by created_at) as running_total
  from parbon.contacts;

-- 8.30 Paging: rows 11-20 (skip 10, take 10). Useful for long lists.
select * from parbon.contacts order by created_at limit 10 offset 10;

-- 8.31 Look up by ID (replace the example UUID with a real one from 8.1).
select * from parbon.contacts where id = '00000000-0000-0000-0000-000000000000';

-- 8.32 Show the plan Postgres would use (advanced; shows if an index is used).
explain select * from parbon.contacts where display_name = 'x';

-- =============================================================================
-- END. Remember: highlight ONE query, then press Run.
-- =============================================================================
