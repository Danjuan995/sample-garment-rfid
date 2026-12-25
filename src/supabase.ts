import { createClient } from '@supabase/supabase-js';

// Public Supabase project URL & publishable key (safe for frontend; RLS enforced)
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://cnwuimllzotitgsurofn.supabase.co';
const SUPABASE_KEY =
  import.meta.env.VITE_SUPABASE_KEY || 'sb_publishable_5OBsE_fzC6D8c6nIMoNmmg_2VNdAT_S';

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false
  }
});

export const STORAGE_BUCKET = 'sample-rfid-images';
