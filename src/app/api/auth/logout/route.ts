import { NextResponse } from 'next/server';
import { clearSession } from '@/lib/auth';
import { hasCommandSupabaseAuth } from '@/lib/command-crm/config';
import { createCommandServerClient } from '@/lib/command-crm/supabase';

export const runtime = 'nodejs';

export async function POST() {
  if (hasCommandSupabaseAuth()) {
    const supabase = await createCommandServerClient();
    await supabase?.auth.signOut();
  }
  await clearSession();
  return NextResponse.json({ ok: true });
}
