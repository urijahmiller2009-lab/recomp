-- Performance advisor: cover the fit_ foreign keys with indexes.
create index if not exists fit_food_log_food_id_idx on public.fit_food_log (food_id);
create index if not exists fit_recipe_ingredients_food_id_idx on public.fit_recipe_ingredients (food_id);
create index if not exists fit_recipe_ingredients_recipe_id_idx on public.fit_recipe_ingredients (recipe_id);
