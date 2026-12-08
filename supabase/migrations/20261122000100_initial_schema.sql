-- Reusable baseline for a completely fresh Supabase project.
-- No client-specific branding, currency, shipping values, coupons, or users are seeded here.

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  role text not null default 'customer'
    check (role in ('customer', 'admin')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id bigint generated always as identity primary key,
  name text not null check (length(trim(name)) between 1 and 120),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  description text not null default '',
  active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.products (
  id bigint generated always as identity primary key,
  category_id bigint not null references public.categories (id) on delete restrict,
  name text not null check (length(trim(name)) between 1 and 200),
  price numeric(12, 2) not null check (price > 0),
  old_price numeric(12, 2) check (old_price is null or old_price > price),
  rating numeric(3, 2) not null default 0 check (rating between 0 and 5),
  reviews integer not null default 0 check (reviews >= 0),
  image text not null check (length(trim(image)) > 0),
  badge text,
  description text not null default '',
  colors text[] not null check (cardinality(colors) > 0 and array_position(colors, '') is null),
  sizes text[] not null check (cardinality(sizes) > 0 and array_position(sizes, '') is null),
  stock integer not null default 0 check (stock >= 0),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.coupons (
  id bigint generated always as identity primary key,
  code text not null unique check (code = upper(trim(code)) and code ~ '^[A-Z0-9_-]{1,64}$'),
  percent integer not null check (percent between 1 and 100),
  active boolean not null default true,
  starts_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz not null default now(),
  check (expires_at is null or starts_at is null or expires_at > starts_at)
);

-- One row per independent client project. Public columns contain display values only;
-- provider secrets belong in Supabase Edge Function secrets or Vault.
create table public.settings (
  id smallint primary key default 1 check (id = 1),
  store_name text not null check (length(trim(store_name)) between 1 and 120),
  logo_path text,
  primary_color text not null check (primary_color ~ '^#[0-9A-Fa-f]{6}$'),
  accent_color text not null check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  background_color text not null check (background_color ~ '^#[0-9A-Fa-f]{6}$'),
  text_color text not null check (text_color ~ '^#[0-9A-Fa-f]{6}$'),
  contact_email text,
  contact_phone text,
  whatsapp_number text,
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  shipping_fee numeric(12, 2) not null check (shipping_fee >= 0),
  free_shipping_threshold numeric(12, 2) check (free_shipping_threshold is null or free_shipping_threshold >= 0),
  payment_methods jsonb not null default '[]'::jsonb check (jsonb_typeof(payment_methods) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.orders (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete restrict,
  coupon_id bigint references public.coupons (id) on delete set null,
  coupon_code text,
  subtotal numeric(12, 2) not null check (subtotal >= 0),
  discount_total numeric(12, 2) not null default 0 check (discount_total >= 0 and discount_total <= subtotal),
  shipping_total numeric(12, 2) not null check (shipping_total >= 0),
  total numeric(12, 2) not null check (total = subtotal - discount_total + shipping_total),
  status text not null default 'processing'
    check (status in ('processing', 'shipped', 'delivered', 'cancelled')),
  shipping_details jsonb not null check (jsonb_typeof(shipping_details) = 'object'),
  payment_method text not null check (length(trim(payment_method)) between 1 and 80),
  stock_deducted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.orders (id) on delete cascade,
  product_id bigint not null references public.products (id) on delete restrict,
  product_name text not null,
  unit_price numeric(12, 2) not null check (unit_price > 0),
  quantity integer not null check (quantity between 1 and 20),
  size text not null check (length(trim(size)) > 0),
  color text not null check (length(trim(color)) > 0),
  image text not null,
  line_total numeric(12, 2) not null check (line_total = unit_price * quantity),
  created_at timestamptz not null default now()
);

create table public.product_reviews (
  id bigint generated always as identity primary key,
  product_id bigint not null references public.products (id) on delete restrict,
  user_id uuid not null references public.profiles (id) on delete cascade,
  display_name text not null check (length(trim(display_name)) between 1 and 120),
  rating integer not null check (rating between 1 and 5),
  title text not null default '' check (length(title) <= 160),
  body text not null check (length(trim(body)) between 1 and 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (product_id, user_id)
);

create index products_category_active_idx on public.products (category_id, id) where active;
create index products_active_created_idx on public.products (created_at desc) where active;
create index coupons_active_code_idx on public.coupons (code) where active;
create index orders_user_created_idx on public.orders (user_id, created_at desc);
create index orders_status_created_idx on public.orders (status, created_at desc);
create index order_items_order_idx on public.order_items (order_id, id);
create index order_items_product_idx on public.order_items (product_id);
create index product_reviews_product_created_idx on public.product_reviews (product_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.coupons enable row level security;
alter table public.settings enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.product_reviews enable row level security;
