insert into storage.buckets (id, name, public, allowed_mime_types)
values ('sonic-invoices', 'sonic-invoices', false, array['application/pdf'])
on conflict (id) do update set public = false, allowed_mime_types = excluded.allowed_mime_types;

create table public.sonic_invoice_jobs (
  order_id text primary key check (order_id ~ '^gid://shopify/Order/[1-9][0-9]{0,19}$'),
  queued_at timestamptz not null default now(),
  snapshot jsonb,
  storage_path text,
  archived_at timestamptz,
  email_started_at timestamptz,
  email_id text,
  sent_at timestamptz,
  review_reason text,
  check ((storage_path is null) = (archived_at is null)),
  check ((email_id is null) = (sent_at is null)),
  check (sent_at is null or archived_at is not null)
);

alter table public.sonic_invoice_jobs enable row level security;
revoke all on public.sonic_invoice_jobs from public, anon, authenticated;
grant select, insert, update on public.sonic_invoice_jobs to service_role;

create policy "SONIC PDF objects are server only" on storage.objects
  as restrictive for all to anon, authenticated
  using (bucket_id <> 'sonic-invoices')
  with check (bucket_id <> 'sonic-invoices');
