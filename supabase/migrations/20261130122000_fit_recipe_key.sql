-- Keep each recipe's app id (e.g. "my-1733000000" or "rest-viva-chicken-...") so favorites, ratings,
-- meal plans and logged meals that point at a recipe match on every device.
alter table public.fit_recipes add column if not exists recipe_key text;
create unique index if not exists fit_recipes_user_key on public.fit_recipes (user_id, recipe_key) where recipe_key is not null;
