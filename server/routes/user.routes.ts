import type { Request } from 'express';
import { Router } from 'express';
import { supabaseAdmin } from '../supabaseAdmin';

const router = Router();
const ME_PROFILE_COLUMNS =
  'id, name, email, role, status, is_test_account, nation, city, vat_number, company_name, avatar_url, xp, unlocked_rewards, created_at, last_access, referral_code, referred_by, slug';
const REFERRAL_PROFILE_COLUMNS = 'id, name, avatar_url, created_at';

async function userIdFromBearer(req: Request): Promise<string | null> {
  if (!supabaseAdmin) return null;
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) return null;
  const {
    data: { user },
    error,
  } = await supabaseAdmin.auth.getUser(token);
  if (error || !user) return null;
  return user.id;
}

// GET CURRENT USER PROFILE (Bypass RLS using Service Role)
router.get('/me', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: 'Supabase Admin not initialized' });
    }

    const userId = await userIdFromBearer(req);
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Invalid token' });
    }

    console.log(`[api/user/me] Token valid for userId: ${userId}`);

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select(ME_PROFILE_COLUMNS)
      .eq('id', userId)
      .maybeSingle();

    if (profileError) {
      console.error('[api/user/me] Profile Error:', profileError);
      return res.status(500).json({ success: false, error: 'Failed to fetch profile' });
    }

    if (!profile) {
      console.warn(`[api/user/me] Profile not found for userId: ${userId}.`);
      return res.status(404).json({
        success: false,
        error:
          'Profilo non disponibile. Le funzioni che richiedono un profilo valido sono bloccate.',
      });
    }

    console.log('[api/user/me] Profile found');
    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, user: profile });
  } catch {
    console.error('[api/user/me] Crash');
    res.status(500).json({ success: false, error: 'Failed to fetch profile' });
  }
});

router.get('/referrals', async (req, res) => {
  try {
    if (!supabaseAdmin) {
      return res.status(500).json({ success: false, error: 'Supabase Admin not initialized' });
    }
    const userId = await userIdFromBearer(req);
    if (!userId) {
      return res.status(401).json({ success: false, error: 'Invalid token' });
    }

    const { data: me, error: meError } = await supabaseAdmin
      .from('profiles')
      .select('referred_by')
      .eq('id', userId)
      .maybeSingle();
    if (meError) throw meError;
    if (!me) {
      return res.status(404).json({
        success: false,
        error:
          'Profilo non disponibile. Le funzioni che richiedono un profilo valido sono bloccate.',
      });
    }

    const { data: referrals, error: referralsError } = await supabaseAdmin
      .from('profiles')
      .select(REFERRAL_PROFILE_COLUMNS)
      .eq('referred_by', userId);
    if (referralsError) throw referralsError;

    let referrer: {
      id: string;
      name: string | null;
      avatar_url: string | null;
      created_at: string | null;
    } | null = null;
    if (me?.referred_by) {
      const { data, error } = await supabaseAdmin
        .from('profiles')
        .select(REFERRAL_PROFILE_COLUMNS)
        .eq('id', me.referred_by)
        .maybeSingle();
      if (error) throw error;
      referrer = data;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({ success: true, referrals: referrals || [], referrer });
  } catch {
    console.error('[api/user/referrals] lettura non riuscita');
    res.status(500).json({ success: false, error: 'Lettura referral non disponibile.' });
  }
});

export default router;
