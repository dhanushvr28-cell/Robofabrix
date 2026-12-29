-- Designs the admin posts in the home page banner. The model file sits in the private bucket under banners/.
create table banners (
  id bigint generated always as identity primary key,
  title text not null,
  text text not null default '',
  product_id bigint references products(id) on delete set null,
  model_key text not null,
  created_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now()
);
