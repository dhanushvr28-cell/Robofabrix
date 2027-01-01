-- Technicians, payments to a UPI id or bank account, support tickets, reviews and settings the admin can edit.
alter table users drop constraint users_role_check;
alter table users add constraint users_role_check check (role in ('admin','technician','employee','customer'));

alter table settings
  add column state text not null default 'Tamil Nadu',
  add column ship_to text not null default 'all' check (ship_to in ('all','state')),
  add column cod_on boolean not null default true,
  add column cod_limit_paise bigint not null default 0 check (cod_limit_paise >= 0),
  add column upi_on boolean not null default true,
  add column upi_id text not null default '',
  add column upi_name text not null default '',
  add column bank_on boolean not null default true,
  add column bank_holder text not null default '',
  add column bank_name text not null default '',
  add column bank_account text not null default '',
  add column bank_ifsc text not null default '',
  add column online_on boolean not null default true,
  add column info jsonb not null default '{}';

-- Service keys typed in the admin panel. Always encrypted, and never sent back to a browser.
create table secrets (name text primary key, value text not null, hint text not null default '', updated_at timestamptz not null default now(), updated_by bigint references users on delete set null);

alter table products add column mrp_paise bigint check (mrp_paise >= 0);

alter table bills
  add column seller_gstin text not null default '',   -- our GSTIN on the day of the bill. Empty means no GST was charged
  add column payment_ref text not null default '',    -- the UTR or reference the customer typed in
  add column payment_ref_at timestamptz,
  add column paid_at timestamptz,
  add column courier text not null default '',
  add column tracking text not null default '',
  add column refund_id text not null default '';
update bills set seller_gstin = (select gstin from settings);

create table bill_events (
  id bigint generated always as identity primary key,
  bill_id bigint not null references bills on delete cascade,
  what text not null,
  note text not null default '',
  by_id bigint references users on delete set null,
  created_at timestamptz not null default now()
);
create index bill_events_bill on bill_events (bill_id);

-- What a technician found on the shelf or in the market. Nothing here changes the shop until an admin approves it.
create table checks (
  id bigint generated always as identity primary key,
  product_id bigint not null references products on delete cascade,
  kind text not null check (kind in ('stock','price','restock')),
  was bigint not null,
  found bigint not null,
  proposed bigint,
  source text not null default '',
  note text not null default '',
  status text not null check (status in ('ok','pending','approved','rejected','withdrawn')),
  created_by bigint references users on delete set null,
  created_at timestamptz not null default now(),
  decided_by bigint references users on delete set null,
  decided_at timestamptz,
  decision_note text not null default ''
);
create index checks_product on checks (product_id, kind, created_at);
create index checks_status on checks (status);

create table tickets (
  id bigint generated always as identity primary key,
  code text not null unique,
  user_id bigint not null references users on delete cascade,
  bill_id bigint references bills on delete set null,
  kind text not null check (kind in ('order','payment','return','repair','product','other')),
  subject text not null,
  status text not null default 'open' check (status in ('open','with_admin','waiting','resolved','closed')),
  priority text not null default 'medium' check (priority in ('low','medium','high')),
  admin_id bigint references users on delete set null,
  technician_id bigint references users on delete set null,
  repair_status text not null default '' check (repair_status in ('','requested','approved','received','repairing','testing','ready','returned','declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tickets_user on tickets (user_id);
create index tickets_status on tickets (status);

create table ticket_messages (
  id bigint generated always as identity primary key,
  ticket_id bigint not null references tickets on delete cascade,
  user_id bigint references users on delete set null,
  internal boolean not null default false,   -- staff only. Never sent to the customer
  body text not null,
  created_at timestamptz not null default now()
);
create index ticket_messages_ticket on ticket_messages (ticket_id);

create table reviews (
  id bigint generated always as identity primary key,
  product_id bigint not null references products on delete cascade,
  user_id bigint not null references users on delete cascade,
  stars integer not null check (stars between 1 and 5),
  body text not null default '',
  hidden boolean not null default false,
  created_at timestamptz not null default now(),
  unique (product_id, user_id)
);

insert into counters values ('ticket', 1000);
