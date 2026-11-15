-- Sicurezza: lettura e scrittura di global_settings, trigger dei ruoli privilegiati.
-- Preparata il 2026-10-16. Applicata sul remoto (SQL Editor + migration repair);
-- conferma catalogo: AI_AUDIT_PARTNER_INTEGRATIONS_ADMIN_SECURITY.md rev. 14.
-- Catalogo di riferimento: revisione 9 di AI_AUDIT_PARTNER_INTEGRATIONS_ADMIN_SECURITY.md.
    -- Non modifica is_td_admin, is_admin_all, is_service_role, i grant, né i valori delle righe.
    -- Non aggiunge policy su profiles.

    BEGIN;

    -- ---------------------------------------------------------------------------
    -- global_settings — togliere le cinque letture permissive con USING (true)
    -- ---------------------------------------------------------------------------
    DROP POLICY IF EXISTS allow_authenticated_read_global_settings ON public.global_settings;
    DROP POLICY IF EXISTS allow_public_read_global_settings ON public.global_settings;
    DROP POLICY IF EXISTS global_settings_public_read ON public.global_settings;
    DROP POLICY IF EXISTS global_settings_read_policy ON public.global_settings;
    DROP POLICY IF EXISTS public_read_global_settings ON public.global_settings;

    CREATE POLICY global_settings_read_non_reserved
        ON public.global_settings
        FOR SELECT
        TO anon, authenticated
        USING (
            key <> ALL (ARRAY[
                'partner_integrations',
                'prompt_city_audit',
                'prompt_people_suggest',
                'prompt_system_header'
            ]::text[])
        );

    -- Scrittura: le quattro chiavi non passano per un JWT authenticated.
    -- Le altre chiavi restano a is_td_admin o is_service_role, come la policy sostituita.
    -- Il service role di Express aggira la RLS: non gli serve una clausola sulle quattro chiavi.
    DROP POLICY IF EXISTS global_settings_admin_write ON public.global_settings;

    CREATE POLICY global_settings_admin_write
        ON public.global_settings
        FOR ALL
        TO authenticated
        USING (
            key <> ALL (ARRAY[
                'partner_integrations',
                'prompt_city_audit',
                'prompt_people_suggest',
                'prompt_system_header'
            ]::text[])
            AND (public.is_td_admin(auth.uid()) OR public.is_service_role())
        )
        WITH CHECK (
            key <> ALL (ARRAY[
                'partner_integrations',
                'prompt_city_audit',
                'prompt_people_suggest',
                'prompt_system_header'
            ]::text[])
            AND (public.is_td_admin(auth.uid()) OR public.is_service_role())
        );

    -- ---------------------------------------------------------------------------
    -- profiles.role — ruoli privilegiati solo per admin_all o service role.
    -- Un cambio che non tocca admin_all né admin_limited resta quello di oggi:
    -- is_td_admin o service role. Così lo sponsor che assegna business continua,
    -- e un utente ordinario non può assegnarsi business da solo.
    -- ---------------------------------------------------------------------------
    CREATE OR REPLACE FUNCTION public.profiles_guard_role_change()
    RETURNS trigger
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $$
    BEGIN
        IF NEW.role IS NOT DISTINCT FROM OLD.role THEN
            RETURN NEW;
        END IF;

        IF OLD.role IN ('admin_all', 'admin_limited')
        OR NEW.role IN ('admin_all', 'admin_limited') THEN
            IF NOT public.is_service_role()
            AND NOT public.is_admin_all(auth.uid()) THEN
                RAISE EXCEPTION 'FORBIDDEN: cannot change privileged profile role'
                    USING ERRCODE = '42501';
            END IF;
            RETURN NEW;
        END IF;

        IF NOT public.is_service_role()
        AND NOT public.is_td_admin(auth.uid()) THEN
            RAISE EXCEPTION 'FORBIDDEN: cannot change profile role'
                USING ERRCODE = '42501';
        END IF;

        RETURN NEW;
    END;
    $$;

    COMMIT;

    -- ---------------------------------------------------------------------------
    -- ESEMPIO STORICO, NON ESEGUIBILE.
    -- Le righe sotto sono commentate. Non sono una procedura di rollback.
    -- Non decommentarle e non eseguirle: ricreano policy USING (true) e le quattro
    -- chiavi riservate tornano leggibili da anon e authenticated.
    -- Non è un annullamento ordinario della migrazione già applicata.
    -- ---------------------------------------------------------------------------
    -- BEGIN;
    -- DROP POLICY IF EXISTS global_settings_read_non_reserved ON public.global_settings;
    -- CREATE POLICY allow_authenticated_read_global_settings ON public.global_settings
    --     FOR SELECT TO authenticated USING (true);
    -- CREATE POLICY allow_public_read_global_settings ON public.global_settings
    --     FOR SELECT TO anon USING (true);
    -- CREATE POLICY global_settings_public_read ON public.global_settings
    --     FOR SELECT TO anon, authenticated USING (true);
    -- CREATE POLICY global_settings_read_policy ON public.global_settings
    --     FOR SELECT TO anon, authenticated USING (true);
    -- CREATE POLICY public_read_global_settings ON public.global_settings
    --     FOR SELECT TO anon, authenticated USING (true);
    -- DROP POLICY IF EXISTS global_settings_admin_write ON public.global_settings;
    -- CREATE POLICY global_settings_admin_write ON public.global_settings
    --     FOR ALL TO authenticated
    --     USING (public.is_td_admin(auth.uid()) OR public.is_service_role())
    --     WITH CHECK (public.is_td_admin(auth.uid()) OR public.is_service_role());
    -- CREATE OR REPLACE FUNCTION public.profiles_guard_role_change()
    -- RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
    -- SET search_path = public, pg_temp
    -- AS $rollback$
    -- BEGIN
    --     IF NEW.role IS DISTINCT FROM OLD.role
    --        AND NOT public.is_service_role()
    --        AND NOT public.is_td_admin(auth.uid()) THEN
    --         RAISE EXCEPTION 'FORBIDDEN: cannot change profile role'
    --             USING ERRCODE = '42501';
    --     END IF;
    --     RETURN NEW;
    -- END;
    -- $rollback$;
    -- COMMIT;
