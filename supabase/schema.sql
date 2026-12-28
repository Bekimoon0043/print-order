create table if not exists public.orders (
  id text primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null check (status in ('pending_upload', 'awaiting_payment', 'payment_failed', 'paid', 'notified', 'expired', 'completed')),
  details jsonb not null,
  files jsonb not null,
  pricing jsonb not null,
  total numeric(12, 2) not null check (total >= 0),
  currency text not null,
  file_size bigint not null check (file_size >= 0),
  payment_provider text not null check (payment_provider in ('mock', 'chapa', 'cheki')),
  payment_ref text,
  payment_receipt jsonb,
  notification_status text not null default 'pending' check (notification_status in ('pending', 'sending', 'sent', 'failed')),
  notification_attempts integer not null default 0,
  notification_error text,
  paid_at timestamptz,
  expires_at timestamptz,
  storage_deleted boolean not null default false,
  ip_hash text
);

alter table public.orders add column if not exists payment_receipt jsonb;

create index if not exists orders_expiry_idx on public.orders (status, expires_at) where storage_deleted = false;
create index if not exists orders_notification_idx on public.orders (notification_status, notification_attempts) where status in ('paid', 'notified');
create unique index if not exists orders_payment_ref_unique_idx on public.orders (payment_ref) where payment_ref is not null;
create index if not exists orders_created_at_idx on public.orders (created_at desc);

create table if not exists public.rate_limits (
  rate_key text primary key,
  request_count integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.app_config (
  key text primary key check (key in ('shop', 'pricing', 'payments')),
  value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.admin_audit (
  id bigint generated always as identity primary key,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists admin_audit_created_at_idx on public.admin_audit (created_at desc);

create or replace function public.consume_rate_limit(rate_key text, rate_limit integer)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  current_count integer;
  v_rate_key text := rate_key;
  v_rate_limit integer := rate_limit;
begin
  insert into public.rate_limits (rate_key, request_count)
  values (v_rate_key, 1)
  on conflict on constraint rate_limits_pkey do update
    set request_count = public.rate_limits.request_count + 1
    where public.rate_limits.request_count < v_rate_limit
  returning request_count into current_count;

  return current_count is not null and current_count <= v_rate_limit;
end;
$$;

alter table public.orders enable row level security;
alter table public.rate_limits enable row level security;
alter table public.app_config enable row level security;
alter table public.admin_audit enable row level security;

revoke all on table public.orders from anon, authenticated;
revoke all on table public.rate_limits from anon, authenticated;
revoke all on table public.app_config from anon, authenticated;
revoke all on table public.admin_audit from anon, authenticated;
revoke all on function public.consume_rate_limit(text, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer) to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'print-files',
  'print-files',
  false,
  47185920,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/tiff', 'application/acad', 'application/dxf', 'application/dwt', 'application/dws', 'application/dwf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
