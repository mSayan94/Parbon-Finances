-- Foundation: schemas and extensions.
-- On Supabase, extensions live in the "extensions" schema; every function below
-- that needs one qualifies it, because they run with search_path = ''.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- Internal helpers. Not exposed through the API (PostgREST only serves "public").
create schema if not exists app;
comment on schema app is 'Internal helpers and trigger functions. Never exposed through the API.';
