import { Router } from 'express';
import { isDevQuickLoginAllowed } from '../auth/devQuickLogin';
import { supabaseAdmin, supabaseClient } from '../supabaseAdmin';

const router = Router();

// Collaudo rapido: la decisione è a ogni richiesta, non all'import del modulo.
router.post('/login', async (req, res) => {
  if (!isDevQuickLoginAllowed()) {
    res.status(403).json({ success: false, error: 'Endpoint non disponibile in produzione.' });
    return;
  }

  try {
    const rawEmail = req.body?.email;
    if (!rawEmail || typeof rawEmail !== 'string') {
      return res.status(400).json({ success: false, error: 'Email is required' });
    }
    const email = rawEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ success: false, error: 'Email is required' });
    }

    if (!supabaseAdmin) {
      console.error('[devLogin] ERRORE: SUPABASE_SERVICE_ROLE_KEY non trovata.');
      return res.status(500).json({ success: false, error: 'Missing SUPABASE_SERVICE_ROLE_KEY.' });
    }

    const { data: testProfile, error: testProfileError } = await supabaseAdmin
      .from('profiles')
      .select('is_test_account, status')
      .eq('email', email)
      .maybeSingle();
    if (testProfileError) {
      console.error('[devLogin] lettura profilo non riuscita');
      return res.status(500).json({ success: false, error: 'Collaudo non disponibile.' });
    }
    if (testProfile?.status !== 'active') {
      return res.status(403).json({
        success: false,
        error: 'Il collaudo rapido è riservato alle utenze di prova.',
      });
    }
    if (!testProfile?.is_test_account) {
      return res.status(403).json({
        success: false,
        error: 'Il collaudo rapido è riservato alle utenze di prova.',
      });
    }

    let found = false;
    for (let page = 1; page <= 50; page += 1) {
      const listed = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
      if (listed.error) {
        console.error('[devLogin] elenco utenti non riuscito');
        return res.status(500).json({ success: false, error: 'Collaudo non disponibile.' });
      }
      const users = listed.data.users;
      if (users.some((user) => user.email?.toLowerCase() === email)) {
        found = true;
        break;
      }
      if (users.length < 200) break;
    }

    if (!found) {
      const { error: createError } = await supabaseAdmin.auth.admin.createUser({
        email,
        email_confirm: true,
      });
      const alreadyExists =
        createError?.code === 'email_exists' ||
        createError?.message.includes('already been registered') === true;
      if (createError && !alreadyExists) {
        console.error('[devLogin] creazione utente non riuscita');
        return res.status(500).json({ success: false, error: 'Collaudo non disponibile.' });
      }
    }

    // 3. Genera Magic Link (OTP) via Admin
    console.log('[devLogin] Generazione magiclink');
    const { data: linkData, error: linkError } = await supabaseAdmin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });

    if (linkError || !linkData.properties?.email_otp) {
      console.error('[devLogin] generazione link non riuscita');
      return res.status(500).json({ success: false, error: 'Collaudo non disponibile.' });
    }

    // 4. Scambio OTP -> Sessione reale via Anon Client
    const { data: sessionData, error: verifyError } = await supabaseClient.auth.verifyOtp({
      email,
      token: linkData.properties.email_otp,
      type: 'magiclink',
    });

    if (verifyError || !sessionData.session) {
      console.error('[devLogin] OTP Verification error:', verifyError);
      return res.status(500).json({ success: false, error: 'Verification failed' });
    }

    console.log('[devLogin] sessione ottenuta');

    // 5. Response compatibile con frontend setSession()
    return res.json({
      success: true,
      access_token: sessionData.session.access_token,
      refresh_token: sessionData.session.refresh_token,
      user: sessionData.session.user,
    });
  } catch {
    console.error('[devLogin] errore imprevisto');
    res.status(500).json({ success: false, error: 'Collaudo non disponibile.' });
  }
});

export default router;
