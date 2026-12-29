-- Robofabrix schema. Money is stored in paise (integer) so totals never drift.
create table users (
  id bigint generated always as identity primary key,
  email text not null,
  name text not null check (length(name) between 1 and 120),
  phone text,
  role text not null check (role in ('admin','employee','customer')),
  permissions jsonb not null default '[]',
  password_hash text not null,
  must_change_password boolean not null default false,
  active boolean not null default true,
  address text, city text, state text, pincode text,
  created_at timestamptz not null default now()
);
create unique index users_email_key on users (lower(email));

create table sessions (
  token_hash text primary key,
  user_id bigint not null references users on delete cascade,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index sessions_user on sessions (user_id);

create table password_resets (
  token_hash text primary key,
  user_id bigint not null references users on delete cascade,
  expires_at timestamptz not null
);

create table rate_limits (
  key text primary key,
  window_start timestamptz not null default now(),
  hits integer not null default 1
);

create table settings (
  id boolean primary key default true check (id),
  company_name text not null default 'Robofabrix',
  email text not null default 'robofabrix@gmail.com',
  phone text not null default '',
  address text not null default '',
  gstin text not null default '',
  delivery_paise bigint not null default 9900 check (delivery_paise >= 0),
  free_delivery_over_paise bigint not null default 200000 check (free_delivery_over_paise >= 0)
);
insert into settings default values;

create table counters (name text primary key, value bigint not null);
insert into counters values ('enquiry',1000),('quotation',1000),('invoice',1000);

create table categories (
  id bigint generated always as identity primary key,
  name text not null,
  slug text not null unique,
  art text not null default 'board'
);
create unique index categories_name_key on categories (lower(name));

create table products (
  id bigint generated always as identity primary key,
  sku text not null,
  slug text not null unique,
  name text not null,
  category_id bigint not null references categories,
  hsn text not null default '',
  description text not null default '',
  specs jsonb not null default '[]',
  price_paise bigint not null check (price_paise >= 0),      -- selling price, GST included
  cost_paise bigint check (cost_paise >= 0),                 -- weighted average purchase cost, GST excluded
  gst_rate numeric(5,2) not null default 18 check (gst_rate between 0 and 40),
  stock integer not null default 0 check (stock >= 0),
  low_stock_at integer not null default 10 check (low_stock_at >= 0),
  quote_only boolean not null default false,
  published boolean not null default true,
  image_key text,
  archived boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index products_sku_key on products (lower(sku));
create index products_category on products (category_id);

create table enquiries (
  id bigint generated always as identity primary key,
  code text not null unique,
  user_id bigint references users on delete set null,
  customer_name text not null,
  phone text not null default '',
  email text not null default '',
  city text not null default '',
  channel text not null check (channel in ('ecommerce','academic')),
  source text not null check (source in ('website','whatsapp','phone','walk_in','email','other')),
  customer_type text not null default 'b2c' check (customer_type in ('b2b','b2c')),
  gstin text not null default '',
  status text not null default 'new' check (status in ('new','contacted','quotation','approved','in_progress','testing','completed','dropped')),
  value_paise bigint not null default 0 check (value_paise >= 0),
  message text not null default '',
  remarks text not null default '',
  drop_reason text not null default '',
  assigned_to bigint references users on delete set null,
  enquiry_date date not null default (now() at time zone 'Asia/Kolkata')::date,
  created_at timestamptz not null default now()
);

create table bills (
  id bigint generated always as identity primary key,
  number text not null unique,
  kind text not null check (kind in ('quotation','invoice')),
  origin text not null default 'counter' check (origin in ('online','counter')),
  user_id bigint references users on delete set null,
  enquiry_id bigint references enquiries on delete set null,
  channel text not null check (channel in ('ecommerce','academic')),
  customer_type text not null default 'b2c' check (customer_type in ('b2b','b2c')),
  customer_name text not null,
  phone text not null default '',
  email text not null default '',
  gstin text not null default '',
  address text not null default '',
  city text not null default '',
  state text not null default '',
  pincode text not null default '',
  status text not null check (status in ('quotation','placed','confirmed','packed','shipped','delivered','cancelled','refunded')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid','paid','refunded')),
  payment_mode text not null default '' check (payment_mode in ('','cash','upi','card','bank_transfer','cod','razorpay')),
  tax_paise bigint not null,
  total_paise bigint not null,
  razorpay_order_id text unique,
  razorpay_payment_id text unique,
  remarks text not null default '',
  created_by bigint references users on delete set null,
  bill_date date not null default (now() at time zone 'Asia/Kolkata')::date,
  created_at timestamptz not null default now()
);
create index bills_date on bills (bill_date);
create index bills_user on bills (user_id);

create table bill_items (
  id bigint generated always as identity primary key,
  bill_id bigint not null references bills on delete cascade,
  product_id bigint references products on delete set null,
  name text not null,
  sku text not null default '',
  hsn text not null default '',
  category text not null,
  qty integer not null check (qty > 0),
  unit_price_paise bigint not null check (unit_price_paise >= 0),
  gst_rate numeric(5,2) not null,
  total_paise bigint not null,
  tax_paise bigint not null,
  unit_cost_paise bigint,
  stock_taken boolean not null default false
);
create index bill_items_bill on bill_items (bill_id);
create index bill_items_product on bill_items (product_id);

-- Every change to stock is one row here; products.stock is the running total.
create table stock_movements (
  id bigint generated always as identity primary key,
  product_id bigint not null references products on delete cascade,
  kind text not null check (kind in ('opening','purchase','sale','return','wastage','adjustment')),
  qty integer not null check (qty <> 0),
  unit_cost_paise bigint,
  bill_id bigint references bills on delete set null,
  note text not null default '',
  moved_on date not null default (now() at time zone 'Asia/Kolkata')::date,
  created_by bigint references users on delete set null,
  created_at timestamptz not null default now()
);
create index stock_movements_product on stock_movements (product_id);
create index stock_movements_date on stock_movements (moved_on);

create table tasks (
  id bigint generated always as identity primary key,
  title text not null,
  notes text not null default '',
  assignee_id bigint not null references users on delete cascade,
  created_by bigint references users on delete set null,
  status text not null default 'assigned' check (status in ('assigned','in_progress','completed')),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  category text not null default 'General',
  deadline date,
  subtasks jsonb not null default '[]',
  created_at timestamptz not null default now()
);

create table training_programs (
  id bigint generated always as identity primary key,
  title text not null,
  audience text not null default '',
  hours integer not null check (hours > 0),
  mode text not null check (mode in ('on_campus','online','hybrid')),
  price_paise bigint not null default 0,
  summary text not null default '',
  topics jsonb not null default '[]',
  published boolean not null default true,
  created_at timestamptz not null default now()
);

create table webhook_events (id text primary key, received_at timestamptz not null default now());

create table audit_log (
  id bigint generated always as identity primary key,
  user_id bigint references users on delete set null,
  action text not null,
  entity text not null,
  entity_id text not null default '',
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
