create table if not exists projects (
  github_id bigint primary key,
  owner_id bigint not null,
  owner text not null,
  name text not null,
  description text not null check (char_length(description) between 1 and 240),
  website text check (char_length(website) <= 2048 and website ~ '^https?://'),
  stars integer not null check (stars >= 0),
  icon bytea check (octet_length(icon) <= 65536),
  submitted_by bigint,
  created_at timestamptz not null default now()
);

create unique index if not exists projects_full_name on projects (lower(owner), lower(name));

alter table projects add column if not exists pin_order smallint unique check (pin_order > 0);
