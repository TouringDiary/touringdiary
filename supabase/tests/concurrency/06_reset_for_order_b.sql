-- NOT A MIGRATION. Ripristina l'asset admin senza assegnazioni. Non riusa l'esito di A.
\set ON_ERROR_STOP on
BEGIN;
DELETE FROM public.entity_image_assignments
WHERE media_asset_id = '33333333-3333-4333-8333-333333333333';
UPDATE public.media_assets
SET origin_type = 'admin'
WHERE id = '33333333-3333-4333-8333-333333333333';
COMMIT;
\ir 02_assert_initial.sql
