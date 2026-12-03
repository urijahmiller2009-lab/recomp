-- Log tab: dishes the user has logged before (name, serving unit, macros per unit, times used),
-- so they autocomplete and skip the lookup / AI next time. Named fit_ like every Recomp table.
create table if not exists public.fit_saved_dishes (
  id uuid primary key,
  dish_key text not null,
  name text not null,
  serving_unit text not null check (serving_unit in ('g','oz','lb','cup','tbsp','tsp','ml','scoop','slice','piece','serving')),
  grams_per_unit numeric check (grams_per_unit is null or grams_per_unit > 0),
  calories numeric not null default 0 check (calories >= 0),
  protein_g numeric not null default 0 check (protein_g >= 0),
  carbs_g numeric not null default 0 check (carbs_g >= 0),
  fat_g numeric not null default 0 check (fat_g >= 0),
  times_used integer not null default 0 check (times_used >= 0),
  source text check (source in ('saved','food','usda','off','ai','manual','preset')),
  last_used_at timestamptz
);

-- same shared columns, owner-only RLS, triggers, sync index and Realtime as the other fit_ tables
alter table public.fit_saved_dishes add column if not exists user_id uuid not null default auth.uid() references auth.users(id) on delete cascade;
alter table public.fit_saved_dishes add column if not exists created_at timestamptz not null default now();
alter table public.fit_saved_dishes add column if not exists updated_at timestamptz not null default now();
alter table public.fit_saved_dishes add column if not exists deleted_at timestamptz;
alter table public.fit_saved_dishes add column if not exists modified_at timestamptz;
create index if not exists fit_saved_dishes_sync_idx on public.fit_saved_dishes (user_id, updated_at);
create unique index if not exists fit_saved_dishes_user_key on public.fit_saved_dishes (user_id, dish_key);
alter table public.fit_saved_dishes enable row level security;
drop policy if exists owner_all on public.fit_saved_dishes;
create policy owner_all on public.fit_saved_dishes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop trigger if exists set_updated_at on public.fit_saved_dishes;
create trigger set_updated_at before update on public.fit_saved_dishes for each row execute function public.set_updated_at();
drop trigger if exists a_last_write_wins on public.fit_saved_dishes;
create trigger a_last_write_wins before update on public.fit_saved_dishes for each row execute function public.fit_last_write_wins();
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'fit_saved_dishes') then
    alter publication supabase_realtime add table public.fit_saved_dishes;
  end if;
end $$;
