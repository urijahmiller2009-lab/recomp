// Supabase project for sync (urijah-hq). The publishable key is meant for browsers;
// row-level security limits every fit_ table to the signed-in user. Never put a secret/service key here.
export const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL ?? 'https://hfnhmamphcgiezfnzyvh.supabase.co';
export const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_KEY ?? 'sb_publishable_fkFkFQNJsc5Mjt3oCE_dxA_8gJqmXX7';
