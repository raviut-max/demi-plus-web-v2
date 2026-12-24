// lib/supabase/admin.ts
// ⚠️ ใช้เฉพาะใน API routes (server-side) — ห้าม import เข้า client component
import { createClient } from '@supabase/supabase-js';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error('❌ [admin] Missing env vars:', {
    hasUrl: !!supabaseUrl,
    hasKey: !!supabaseServiceKey,
  });
}

export const supabaseAdmin = createClient(
  supabaseUrl || '',
  supabaseServiceKey || '',
  {
    auth: { persistSession: false, autoRefreshToken: false },
  }
);