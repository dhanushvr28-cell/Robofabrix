-- Six-digit codes sent by email, for signing up, changing a password and getting back in.
create table email_codes (
  email text not null,
  purpose text not null check (purpose in ('signup','password','forgot','verify')),
  code_hash text not null,
  attempts integer not null default 0,
  expires_at timestamptz not null,
  primary key (email, purpose)
);
alter table users add column email_verified boolean not null default false;
