// Public browser configuration only. Access is resolved by the signed-in JWT in parbon.
export const CONFIG = {
  SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://jgzuzexuvlvmahbvkokc.supabase.co',
  SUPABASE_KEY:
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_g40Ah1NUOZ-gkb9FDsEQJg_LnYrpcxT',
};
