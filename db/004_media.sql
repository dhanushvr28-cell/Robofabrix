-- Product photos and banner designs. Served only through the site's /media routes.
create table media (
  key text primary key,
  body bytea not null,
  created_at timestamptz not null default now()
);
alter table media alter column body set storage external;
