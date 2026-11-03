-- NOT A MIGRATION. Blocca la riga con una unità flash, poi consuma flash.
\set ON_ERROR_STOP on
BEGIN;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);
DO $$
DECLARE
  v_id uuid;
BEGIN
  SELECT id INTO v_id
  FROM public.user_ai_credits
  WHERE id = '88888888-8888-4888-8888-888888888888'
    AND user_id = '77777777-7777-4777-8777-777777777777'
    AND flash_remaining = 1
    AND pro_remaining = 0
    AND source = 'purchase'
  FOR UPDATE;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'QD_CREDIT_LOCK_MISSED';
  END IF;
  PERFORM pg_sleep(25);
END $$;
SELECT public.consume_ai_credits(
  '77777777-7777-4777-8777-777777777777',
  'flash',
  'qd_cc',
  NULL
);
COMMIT;
