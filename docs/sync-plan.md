# Recomp sync plan (for review before anything is applied)

Project: urijah-hq (`hfnhmamphcgiezfnzyvh`). Only `fit_` tables are touched.

## What's there now (checked live, read-only)

- 7 tables: `fit_exercises`, `fit_sessions`, `fit_sets`, `fit_macro_targets`, `fit_foods`, `fit_food_log`, `fit_body_metrics`. All are **empty**.
- Every one already has: RLS on, an `owner_all` policy (`user_id = auth.uid()`, authenticated only), a `set_updated_at` trigger, and a `user_id` index.
- Views `fit_daily_macros` and `fit_personal_records` already use `security_invoker=true` (good).
- None of the `fit_` tables is in the Realtime publication yet.
- No `fit-photos` bucket yet (only `film`). Security advisors: no issues.

## How the app's data maps to the existing tables

| On the phone (Dexie) | Goes to | Notes |
|---|---|---|
| foods (seeded + scanned + custom + USDA picks) | `fit_foods` | Needs extra columns (below). Seeded foods get a fixed id derived from their key, so phone and computer never duplicate them. |
| diary (food log) | `fit_food_log` | `meal` values match. `custom_name` always holds the display name. |
| sessions (lifts) | `fit_sessions` + `fit_sets` + `fit_exercises` | kind: split upper/lower -> `split_upper`/`split_lower`, school -> `school_lift`, cardio -> `cardio`, custom -> `other`. Each set is a `fit_sets` row. |
| exercise library slugs + custom exercises | `fit_exercises` | Only exercises you actually log/create get a row (fixed id from the slug). |
| weigh-ins + waist/shoulder measurements | `fit_body_metrics` | One row per date (weight and tape measurements merged). |
| macro targets | `fit_macro_targets` | A row is written whenever your targets change (effective date = that day). |

## App data that doesn't fit the existing tables

**Missing columns on existing tables**

- `fit_foods`: stable key for seeded foods, serving qty/unit/grams/label, fiber/sugar/sodium, tags (for the dislike filter), package size, store section, custom flag, source (seed/usda/off/custom), NOVA group, ingredients text, allergens, a custom food's own recipe.
- `fit_food_log`: amount label ("2 eggs"), quick-add flag, recipe id, planned flag, time logged.
- `fit_sessions`: display name, split day 1-4, category, status (in progress / done), relation (planned / replaced / extra), started/finished times, readiness (sleep hours, WHOOP sleep, soreness, energy, pain + where), lighter-version flag, coach-review-pending flag, cardio details (option, machine, settings, planned minutes, calorie goal, WHOOP calories, machine calories, difficulty).
- `fit_sets`: exercise order, display name, planned exercise (for substitutes), superset group, prescribed reps ("7-10"), % note ("5 x 3 @ 75%"), exercise note, add-on flag, PR type.
- `fit_exercises`: slug, primary muscles, weight step, how-to, substitutes.
- `fit_body_metrics`: `shoulders_in`.
- All of them: `deleted_at` (soft delete) and `modified_at` (the time you made the change on the device, used for last-write-wins).

**New tables**

| New table | Holds |
|---|---|
| `fit_recipes` | your recipes + restaurant meals (restaurant name, order items, times ordered, last had) |
| `fit_recipe_ingredients` | recipe ingredients (food id or seeded-food key, servings, amount text) |
| `fit_saved_meals` | saved meals (list of food + servings) |
| `fit_meal_ratings` | 1-5 ratings + tags for recipes / foods |
| `fit_meal_plans` | weekly recipe plan (one row per week) |
| `fit_grocery_items` | manual grocery items + checked-off state |
| `fit_pantry` | pantry items |
| `fit_water_log` | each water entry |
| `fit_supplements` | your supplement/med checklist (Adderall dose only if you typed it) |
| `fit_supplement_log` | what you checked off and when |
| `fit_checkins` | daily check-in (sleep, WHOOP sleep, rest/practice done, sick) and weekly check-in (energy, hunger, sleep, waist) |
| `fit_events` | travel / tournaments / games / sick |
| `fit_plan_overrides` | moved / skipped / replaced / missed days and "rest today" |
| `fit_targets` | next-time lift targets from auto-progression |
| `fit_maxes` + `fit_max_history` | tracked 1RMs and their history |
| `fit_prs` | PR log |
| `fit_templates` | school-lift and custom workout templates |
| `fit_macro_changes` | approved/declined calorie changes from the macro review |
| `fit_photos` | progress photo records (date, pose, file path) — only used if "Sync progress photos" is on |
| `fit_coach_messages` | Coach chat history |
| `fit_goals` | goal weight band, waist target, shoulder-to-waist target, height, lift goals |
| `fit_settings` | one row: targets, schedule, rotation start, likes/dislikes, meal times, Mom's phone, preferences (water buttons, favorites, usual breakfast, cardio progression, substitutes...) as JSON |

Not a separate table: **split rotation position.** The app already works it out from your finished sessions plus the rotation start date (which lives in `fit_settings`), so storing it separately could only drift out of date.

**Never synced (stays on each device)**

Anthropic API key, USDA API key, the offline USDA food database (8,000 rows, bundled with the app), receipt photos, the last tab opened, "sleep asked today", and the seed version. Progress photos stay device-only unless you turn on "Sync progress photos".

## How sync works

- On the phone, every synced row gets a `uid` (uuid made on the device), `modifiedAt`, `deletedAt` and a `dirty` flag. This is a Dexie v4 migration that only adds fields, so nothing you've logged changes.
- **Push:** changes are marked dirty and uploaded about 2 seconds later as one batch per table. Offline, they wait and go up when you're back online.
- **Pull:** rows changed since the last pull come down on app open, when the app returns to the foreground, when the network comes back, and every 2 minutes. Realtime pushes changes from the other device within seconds.
- **Conflicts:** the server keeps whichever version has the newer `modified_at` (the time you made the change on the device, not the time it arrived). A delete is a change too, so it beats any older edit. This is enforced by a trigger, so a late upload from a phone that was offline can't overwrite a newer edit made on the computer.
- **First sign-in:** the phone first saves a JSON backup on the device, then uploads everything with a progress bar. The upload is an upsert on fixed ids, so running it twice, or on both devices, can't create duplicates. A new device (your computer) downloads everything instead.

## Auth note (your call)

Sign-in is email + password. If your Supabase project has **Confirm email** turned on (the default), signing up sends one confirmation email. Tapping its link opens Safari rather than the home-screen app, which is fine: confirm, then sign in inside the app. If you'd rather skip the confirmation email, turn it off in the Supabase dashboard (Authentication > Sign In / Providers > Email). I won't change auth settings myself.

## SQL I plan to run (one migration file: `supabase/migrations/20261130_fit_sync.sql`)

```sql
-- ============ 1. extra columns on the existing fit_ tables ============
alter table public.fit_foods
  add column if not exists food_key text,
  add column if not exists serving_qty numeric, add column if not exists serving_unit text,
  add column if not exists serving_grams numeric, add column if not exists serving_label text,
  add column if not exists fiber_g numeric, add column if not exists sugar_g numeric, add column if not exists sodium_mg numeric,
  add column if not exists tags text[] not null default '{}',
  add column if not exists pkg jsonb, add column if not exists section text,
  add column if not exists is_custom boolean not null default false,
  add column if not exists source text check (source in ('seed','usda','off','custom')),
  add column if not exists nova_group smallint check (nova_group between 1 and 4),
  add column if not exists ingredients_text text, add column if not exists allergens text,
  add column if not exists own_recipe jsonb;

alter table public.fit_food_log
  add column if not exists amount_label text, add column if not exists is_quick boolean not null default false,
  add column if not exists recipe_id uuid, add column if not exists template_id text,
  add column if not exists planned boolean not null default false, add column if not exists logged_at timestamptz;

alter table public.fit_sessions
  add column if not exists name text, add column if not exists split_day smallint check (split_day between 1 and 4),
  add column if not exists category text, add column if not exists status text not null default 'done' check (status in ('done','in-progress')),
  add column if not exists relation text check (relation in ('planned','replaced','extra')),
  add column if not exists started_at timestamptz, add column if not exists finished_at timestamptz,
  add column if not exists sleep_hours numeric, add column if not exists whoop_sleep_hours numeric,
  add column if not exists soreness smallint check (soreness between 1 and 5), add column if not exists energy smallint check (energy between 1 and 5),
  add column if not exists pain boolean, add column if not exists pain_note text,
  add column if not exists lighter boolean not null default false, add column if not exists ai_review_pending boolean not null default false,
  add column if not exists cardio_option text, add column if not exists cardio_machine text, add column if not exists cardio_settings text,
  add column if not exists planned_minutes integer, add column if not exists goal_calories integer,
  add column if not exists calories integer, add column if not exists machine_calories integer,
  add column if not exists difficulty smallint check (difficulty between 1 and 5),
  add column if not exists details jsonb;

alter table public.fit_sets
  add column if not exists exercise_order smallint not null default 0, add column if not exists exercise_name text,
  add column if not exists planned_exercise text, add column if not exists superset_group text,
  add column if not exists prescribed_reps text, add column if not exists pct_note text, add column if not exists exercise_note text,
  add column if not exists is_addon boolean not null default false,
  add column if not exists pr text check (pr in ('weight','rep','e1rm'));

alter table public.fit_exercises
  add column if not exists slug text, add column if not exists muscles text[] not null default '{}',
  add column if not exists weight_step numeric, add column if not exists how_to text, add column if not exists substitutes text[] not null default '{}';

alter table public.fit_body_metrics add column if not exists shoulders_in numeric;
create unique index if not exists fit_body_metrics_user_date on public.fit_body_metrics (user_id, measured_on);

-- ============ 2. new fit_ tables (shared columns are added in step 3) ============
create table if not exists public.fit_recipes (id uuid primary key, name text not null, tags text[] not null default '{}',
  servings numeric not null default 1, serving_size text, prep_min integer, cook_min integer, steps text[] not null default '{}',
  storage text, summary text, macros jsonb, restaurant jsonb);
create table if not exists public.fit_recipe_ingredients (id uuid primary key, recipe_id uuid not null references public.fit_recipes(id) on delete cascade,
  position smallint not null default 0, food_id uuid references public.fit_foods(id) on delete set null, food_key text,
  servings numeric not null default 1, amount text, grams numeric);
create table if not exists public.fit_saved_meals (id uuid primary key, name text not null, items jsonb not null default '[]');
create table if not exists public.fit_meal_ratings (id uuid primary key, rated_on date not null, item_key text not null, name text, rating smallint not null check (rating between 1 and 5), tags text[] not null default '{}');
create table if not exists public.fit_meal_plans (id uuid primary key, week_start date not null, days jsonb not null default '{}');
create table if not exists public.fit_grocery_items (id uuid primary key, week_start date, name text not null, amount text, store text, section text, food_key text, servings numeric, checked boolean not null default false);
create table if not exists public.fit_pantry (id uuid primary key, name text not null, have boolean not null default true);
create table if not exists public.fit_water_log (id uuid primary key, log_date date not null, oz numeric not null check (oz > 0), logged_at timestamptz);
create table if not exists public.fit_supplements (id uuid primary key, item_key text not null, name text not null, kind text check (kind in ('med','supp')),
  when_taken text, note text, dose text, active boolean not null default true, position smallint not null default 0);
create table if not exists public.fit_supplement_log (id uuid primary key, log_date date not null, item_key text not null, taken_at timestamptz not null);
create table if not exists public.fit_checkins (id uuid primary key, kind text not null check (kind in ('day','week')), checkin_date date not null,
  sleep_hours numeric, whoop_sleep_hours numeric, rest_done boolean, practice_done boolean, sick boolean,
  energy smallint, hunger smallint, sleep_rating smallint, waist_in numeric, done boolean);
create table if not exists public.fit_events (id uuid primary key, type text not null check (type in ('travel','tournament','game','sushi','sick')), title text not null,
  start_date date not null, end_date date not null, note text);
create table if not exists public.fit_plan_overrides (id uuid primary key, kind text not null check (kind in ('override','resolution')), plan_date date not null,
  slot text, rest_day boolean, split_day smallint, status text check (status in ('missed','skipped','replaced','moved')), moved_to date, note text);
create table if not exists public.fit_targets (id uuid primary key, exercise_slug text not null, weight_lb numeric not null, reps text not null, why text,
  source text check (source in ('rule','ai','manual')), set_on date, ai jsonb, ai_pending boolean not null default false);
create table if not exists public.fit_maxes (id uuid primary key, exercise_slug text not null, name text not null, current_lb numeric not null, measured_on date, locked boolean not null default false, goal_lb numeric);
create table if not exists public.fit_max_history (id uuid primary key, exercise_slug text not null, value_lb numeric not null, measured_on date not null, source text check (source in ('tested','predicted','manual')));
create table if not exists public.fit_prs (id uuid primary key, exercise_slug text not null, name text, pr_date date not null, kind text check (kind in ('weight','rep','e1rm')), weight_lb numeric, reps integer, est_1rm numeric);
create table if not exists public.fit_templates (id uuid primary key, name text not null, kind text check (kind in ('school','custom')), category text, exercises jsonb not null default '[]', is_default boolean not null default false);
create table if not exists public.fit_macro_changes (id uuid primary key, change_date date not null, from_kcal integer, to_kcal integer, reason text, approved boolean not null default false);
create table if not exists public.fit_photos (id uuid primary key, taken_on date not null, pose text check (pose in ('front','side')), storage_path text not null);
create table if not exists public.fit_coach_messages (id uuid primary key, sent_at timestamptz not null, role text not null check (role in ('user','assistant')), body text not null, json jsonb);
create table if not exists public.fit_goals (id uuid primary key, height_in numeric, goal_weight_lo numeric, goal_weight_hi numeric,
  waist_target_lo numeric, waist_target_hi numeric, ratio_target_lo numeric, ratio_target_hi numeric, lift_goals jsonb);
create table if not exists public.fit_settings (id uuid primary key, prefs jsonb not null default '{}');

-- ============ 3. shared columns, triggers, RLS, indexes, realtime for EVERY synced fit_ table ============
-- last write wins by the device's edit time; a stale upload leaves the newer row untouched
create or replace function public.fit_last_write_wins() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.modified_at is not null and new.modified_at is not null and new.modified_at < old.modified_at then
    return old;
  end if;
  return new;
end; $$;

do $$
declare t text;
  synced text[] := array['fit_exercises','fit_sessions','fit_sets','fit_macro_targets','fit_foods','fit_food_log','fit_body_metrics',
    'fit_recipes','fit_recipe_ingredients','fit_saved_meals','fit_meal_ratings','fit_meal_plans','fit_grocery_items','fit_pantry',
    'fit_water_log','fit_supplements','fit_supplement_log','fit_checkins','fit_events','fit_plan_overrides','fit_targets','fit_maxes',
    'fit_max_history','fit_prs','fit_templates','fit_macro_changes','fit_photos','fit_coach_messages','fit_goals','fit_settings'];
begin
  foreach t in array synced loop
    execute format('alter table public.%I add column if not exists user_id uuid not null default auth.uid() references auth.users(id) on delete cascade', t);
    execute format('alter table public.%I add column if not exists created_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists deleted_at timestamptz', t);
    execute format('alter table public.%I add column if not exists modified_at timestamptz', t);
    execute format('create index if not exists %I on public.%I (user_id, updated_at)', t || '_sync_idx', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists owner_all on public.%I', t);
    execute format('create policy owner_all on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', t);
    execute format('drop trigger if exists set_updated_at on public.%I', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
    execute format('drop trigger if exists a_last_write_wins on public.%I', t);  -- "a_" so it runs before set_updated_at
    execute format('create trigger a_last_write_wins before update on public.%I for each row execute function public.fit_last_write_wins()', t);
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- one row per user where that makes sense
create unique index if not exists fit_settings_user on public.fit_settings (user_id);
create unique index if not exists fit_goals_user on public.fit_goals (user_id);
create unique index if not exists fit_exercises_user_slug on public.fit_exercises (user_id, slug) where slug is not null;
create unique index if not exists fit_foods_user_key on public.fit_foods (user_id, food_key) where food_key is not null;

-- ============ 4. private photo bucket, files under {user_id}/... ============
insert into storage.buckets (id, name, public) values ('fit-photos', 'fit-photos', false) on conflict (id) do nothing;
create policy "fit-photos owner read"   on storage.objects for select to authenticated using (bucket_id = 'fit-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "fit-photos owner insert" on storage.objects for insert to authenticated with check (bucket_id = 'fit-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "fit-photos owner update" on storage.objects for update to authenticated using (bucket_id = 'fit-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "fit-photos owner delete" on storage.objects for delete to authenticated using (bucket_id = 'fit-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);
```

After applying it, I'll run Supabase's security and performance advisors and fix anything they flag on `fit_` tables.
