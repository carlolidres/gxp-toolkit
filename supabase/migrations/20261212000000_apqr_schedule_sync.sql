-- APQR 2027 schedule sync log, review flags, and an invoker-only audit writer.
-- File only. Do not apply this from the MCP worker, CI, or a production session
-- until the owner reviews it. No service-role grant. Existing RLS policies are
-- not changed. The optional completed-record policy is not created here.

ALTER TABLE public.apqr_scheduler_entries
  ADD COLUMN IF NOT EXISTS source_hash TEXT;

ALTER TABLE public.apqr_scheduler_entries
  DROP CONSTRAINT IF EXISTS apqr_scheduler_source_hash_hex;

ALTER TABLE public.apqr_scheduler_entries
  ADD CONSTRAINT apqr_scheduler_source_hash_hex
  CHECK (source_hash IS NULL OR source_hash ~ '^[0-9a-f]{64}$');

CREATE TABLE IF NOT EXISTS public.apqr_sync_runs (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  actor_user_id UUID NOT NULL,
  actor_profile_id TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  source_ref TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('preview', 'applying', 'applied', 'failed')),
  payload_hash TEXT NOT NULL,
  plan_hash TEXT,
  blocking_error TEXT,
  cycle_end_from DATE NOT NULL,
  cycle_end_to DATE NOT NULL,
  sheet_row_count INTEGER NOT NULL DEFAULT 0 CHECK (sheet_row_count >= 0),
  app_entry_count INTEGER NOT NULL DEFAULT 0 CHECK (app_entry_count >= 0),
  insert_count INTEGER NOT NULL DEFAULT 0 CHECK (insert_count >= 0),
  update_count INTEGER NOT NULL DEFAULT 0 CHECK (update_count >= 0),
  unchanged_count INTEGER NOT NULL DEFAULT 0 CHECK (unchanged_count >= 0),
  flag_count INTEGER NOT NULL DEFAULT 0 CHECK (flag_count >= 0),
  warning_count INTEGER NOT NULL DEFAULT 0 CHECK (warning_count >= 0),
  error_count INTEGER NOT NULL DEFAULT 0 CHECK (error_count >= 0),
  errors JSONB NOT NULL DEFAULT '[]'::jsonb,
  CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  CHECK (plan_hash IS NULL OR plan_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX IF NOT EXISTS idx_apqr_sync_runs_actor
  ON public.apqr_sync_runs (actor_user_id, started_at DESC);

CREATE TABLE IF NOT EXISTS public.apqr_sync_flags (
  id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  run_id TEXT NOT NULL REFERENCES public.apqr_sync_runs(id),
  row_ref TEXT NOT NULL,
  entry_key TEXT NOT NULL,
  reason TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  detail TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  CHECK (char_length(reason) BETWEEN 1 AND 80)
);

CREATE INDEX IF NOT EXISTS idx_apqr_sync_flags_run
  ON public.apqr_sync_flags (run_id);

CREATE INDEX IF NOT EXISTS idx_apqr_sync_flags_status
  ON public.apqr_sync_flags (status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_apqr_sync_flags_open_key
  ON public.apqr_sync_flags (entry_key, reason)
  WHERE status = 'open';

ALTER TABLE public.apqr_sync_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.apqr_sync_flags ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS apqr_sync_runs_select ON public.apqr_sync_runs;
CREATE POLICY apqr_sync_runs_select ON public.apqr_sync_runs
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS apqr_sync_runs_insert ON public.apqr_sync_runs;
CREATE POLICY apqr_sync_runs_insert ON public.apqr_sync_runs
  FOR INSERT TO authenticated
  WITH CHECK (actor_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS apqr_sync_runs_update ON public.apqr_sync_runs;
CREATE POLICY apqr_sync_runs_update ON public.apqr_sync_runs
  FOR UPDATE TO authenticated
  USING (actor_user_id = (SELECT auth.uid()))
  WITH CHECK (actor_user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS apqr_sync_flags_select ON public.apqr_sync_flags;
CREATE POLICY apqr_sync_flags_select ON public.apqr_sync_flags
  FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS apqr_sync_flags_insert ON public.apqr_sync_flags;
CREATE POLICY apqr_sync_flags_insert ON public.apqr_sync_flags
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.apqr_sync_runs AS run
      WHERE run.id = run_id AND run.actor_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS apqr_sync_flags_update ON public.apqr_sync_flags;
CREATE POLICY apqr_sync_flags_update ON public.apqr_sync_flags
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Explicit grants. New public tables are not exposed to the Data API unless
-- granted. anon is not granted. DELETE is not granted.
REVOKE ALL ON TABLE public.apqr_sync_runs FROM PUBLIC, anon, service_role;
REVOKE ALL ON TABLE public.apqr_sync_flags FROM PUBLIC, anon, service_role;
GRANT SELECT, INSERT, UPDATE ON TABLE public.apqr_sync_runs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.apqr_sync_flags TO authenticated;

-- One audit row for a sync field change. The actor is auth.uid()'s profile.
-- SECURITY INVOKER so the caller's row-level security still applies.
CREATE OR REPLACE FUNCTION public.apqr_record_sync_audit(
  p_entity_id TEXT,
  p_entity_label TEXT,
  p_action_type TEXT,
  p_field_name TEXT,
  p_old_value TEXT,
  p_new_value TEXT,
  p_reason TEXT,
  p_run_id TEXT
) RETURNS TEXT
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_profile_id TEXT;
  v_name TEXT;
  v_id TEXT;
  v_description TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_action_type NOT IN ('sync_insert', 'sync_update', 'sync_flag') THEN
    RAISE EXCEPTION 'That audit action is not available';
  END IF;
  IF p_entity_id IS NULL OR btrim(p_entity_id) = '' THEN
    RAISE EXCEPTION 'Audit entity is required';
  END IF;
  IF p_old_value IS NOT DISTINCT FROM p_new_value THEN
    RETURN NULL;
  END IF;

  SELECT p.id, COALESCE(NULLIF(btrim(p.display_name), ''), NULLIF(btrim(p.email), ''), 'Signed-in user')
    INTO v_profile_id, v_name
  FROM public.profiles AS p
  WHERE p.auth_user_id = auth.uid()
    AND p.active IS TRUE
  ORDER BY p.id
  LIMIT 1;

  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'No active profile';
  END IF;

  v_id := gen_random_uuid()::text;
  v_description := left(format(
    'Sync run %s. %s (%s) %s %s on %s from %s to %s.',
    COALESCE(p_run_id, ''),
    v_name,
    auth.uid()::text,
    p_action_type,
    COALESCE(p_field_name, 'record'),
    COALESCE(p_entity_label, p_entity_id),
    COALESCE(left(p_old_value, 500), '(empty)'),
    COALESCE(left(p_new_value, 500), '(empty)')
  ), 2000);

  INSERT INTO public.apqr_audit_events (
    id, entity_type, entity_id, entity_label, field_name,
    old_value, new_value, action_type, description, reason,
    performed_by, performed_by_name, performed_at
  ) VALUES (
    v_id,
    'scheduler',
    left(p_entity_id, 200),
    left(p_entity_label, 200),
    left(p_field_name, 80),
    left(p_old_value, 2000),
    left(p_new_value, 2000),
    p_action_type,
    v_description,
    left(p_reason, 500),
    v_profile_id,
    left(v_name, 200),
    now()
  );
  RETURN v_id;
END;
$$;

-- Applies one previewed plan. Each action is its own subtransaction: a failed
-- row is logged and the other rows continue. Schedule columns only. Existing
-- apqr_records rows are never updated. A new schedule row gets an empty record
-- shell so the scheduler and the record stay paired. Completed and inactive
-- rows are rejected here as well as in the planner.
CREATE OR REPLACE FUNCTION public.apqr_apply_schedule_sync(
  p_run_id TEXT,
  p_payload_hash TEXT,
  p_plan_hash TEXT,
  p_confirm BOOLEAN,
  p_unchanged INTEGER,
  p_actions JSONB
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_run public.apqr_sync_runs%ROWTYPE;
  v_profile_id TEXT;
  v_action JSONB;
  v_fields JSONB;
  v_op TEXT;
  v_row_ref TEXT;
  v_row public.apqr_scheduler_entries%ROWTYPE;
  v_new public.apqr_scheduler_entries%ROWTYPE;
  v_id TEXT;
  v_apqr_id TEXT;
  v_code TEXT;
  v_client TEXT;
  v_start DATE;
  v_end DATE;
  v_commit DATE;
  v_pull DATE;
  v_gen DATE;
  v_reason CONSTANT TEXT := 'Synced from APR Sheet as written';
  v_flag_id TEXT;
  v_results JSONB := '[]'::jsonb;
  v_errors JSONB := '[]'::jsonb;
  v_ok_insert INTEGER := 0;
  v_ok_update INTEGER := 0;
  v_ok_flag INTEGER := 0;
  v_failed INTEGER := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;
  IF p_confirm IS NOT TRUE THEN
    RAISE EXCEPTION 'confirm is required';
  END IF;
  IF p_payload_hash !~ '^[0-9a-f]{64}$' OR p_plan_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'preview hash is invalid';
  END IF;
  IF p_unchanged IS NULL OR p_unchanged < 0 OR p_unchanged > 10000 THEN
    RAISE EXCEPTION 'unchanged count is invalid';
  END IF;
  IF jsonb_typeof(p_actions) IS DISTINCT FROM 'array' OR jsonb_array_length(p_actions) > 4000 THEN
    RAISE EXCEPTION 'actions must be a list';
  END IF;

  SELECT p.id INTO v_profile_id
  FROM public.profiles AS p
  WHERE p.auth_user_id = auth.uid() AND p.active IS TRUE
  ORDER BY p.id
  LIMIT 1;
  IF v_profile_id IS NULL THEN
    RAISE EXCEPTION 'No active profile';
  END IF;

  SELECT * INTO v_run
  FROM public.apqr_sync_runs
  WHERE id = p_run_id
    AND actor_user_id = auth.uid()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'preview run was not found';
  END IF;
  IF v_run.blocking_error IS NOT NULL THEN
    RAISE EXCEPTION 'This preview cannot be applied.';
  END IF;
  IF v_run.status = 'applied'
     AND v_run.payload_hash = p_payload_hash
     AND v_run.plan_hash = p_plan_hash THEN
    RETURN jsonb_build_object('idempotent', true, 'results', '[]'::jsonb);
  END IF;
  IF v_run.status IS DISTINCT FROM 'preview'
     OR v_run.payload_hash IS DISTINCT FROM p_payload_hash
     OR v_run.plan_hash IS DISTINCT FROM p_plan_hash THEN
    RAISE EXCEPTION 'This preview cannot be applied.';
  END IF;

  FOR v_action IN SELECT value FROM jsonb_array_elements(p_actions)
  LOOP
    v_op := COALESCE(v_action->>'op', '');
    v_row_ref := COALESCE(v_action->>'row_ref', '');
    BEGIN
      IF v_row_ref = '' OR char_length(v_row_ref) > 120 THEN
        RAISE EXCEPTION 'row ref is invalid';
      END IF;
      IF EXISTS (
        SELECT 1 FROM jsonb_object_keys(v_action) AS key
        WHERE key NOT IN (
          'op', 'row_ref', 'entry_key', 'id', 'client_id', 'product_name', 'product_code',
          'review_coverage_start', 'review_coverage_end', 'commitment_schedule',
          'stability_pull_out_date', 'apqr_generation_date', 'scheduler_remarks',
          'set_coverage_reason', 'source_hash', 'fields', 'reason', 'payload_hash', 'detail'
        )
      ) THEN
        RAISE EXCEPTION 'action has an unsupported field';
      END IF;

      IF v_op = 'insert' THEN
        v_client := v_action->>'client_id';
        v_code := upper(btrim(v_action->>'product_code'));
        IF v_code !~ '^[A-Z0-9][A-Z0-9._-]{0,40}$' THEN
          RAISE EXCEPTION 'product code is not a single code';
        END IF;
        IF NOT EXISTS (
          SELECT 1 FROM public.apqr_clients AS c
          WHERE c.id = v_client AND c.status = 'active'
        ) THEN
          RAISE EXCEPTION 'unknown client';
        END IF;
        v_start := (v_action->>'review_coverage_start')::date;
        v_end := (v_action->>'review_coverage_end')::date;
        v_commit := (v_action->>'commitment_schedule')::date;
        IF v_end < v_start OR v_end < DATE '2026-10-31' OR v_end > DATE '2027-10-31' THEN
          RAISE EXCEPTION 'coverage is outside the sync window';
        END IF;
        IF NULLIF(v_action->>'stability_pull_out_date', '') IS NULL THEN
          v_pull := NULL;
        ELSE
          v_pull := (v_action->>'stability_pull_out_date')::date;
        END IF;
        IF NULLIF(v_action->>'apqr_generation_date', '') IS NULL THEN
          v_gen := NULL;
        ELSE
          v_gen := (v_action->>'apqr_generation_date')::date;
        END IF;
        IF COALESCE(v_action->>'source_hash', '') !~ '^[0-9a-f]{64}$' THEN
          RAISE EXCEPTION 'source hash is invalid';
        END IF;
        IF char_length(COALESCE(v_action->>'product_name', '')) = 0
           OR char_length(v_action->>'product_name') > 200 THEN
          RAISE EXCEPTION 'product name is invalid';
        END IF;
        IF EXISTS (
          SELECT 1 FROM public.apqr_scheduler_entries AS s
          WHERE s.client_id = v_client
            AND upper(s.product_code) = v_code
            AND s.review_coverage_start = v_start
            AND s.review_coverage_end = v_end
        ) THEN
          RAISE EXCEPTION 'schedule row already exists';
        END IF;

        v_id := gen_random_uuid()::text;
        v_apqr_id := public.apqr_next_id(EXTRACT(YEAR FROM now())::integer);
        INSERT INTO public.apqr_scheduler_entries (
          id, apqr_id, client_id, product_name, product_code,
          review_coverage_start, review_coverage_end, review_coverage_adjustment_reason,
          commitment_schedule, commitment_schedule_adjustment_reason,
          stability_pull_out_date, stability_pull_out_adjustment_reason,
          apqr_generation_date, apqr_generation_adjustment_reason,
          scheduler_remarks, source_hash, created_by, updated_by
        ) VALUES (
          v_id, v_apqr_id, v_client, btrim(v_action->>'product_name'), v_code,
          v_start, v_end,
          CASE WHEN COALESCE((v_action->>'set_coverage_reason')::boolean, false) THEN v_reason ELSE NULL END,
          v_commit, v_reason,
          v_pull, CASE WHEN v_pull IS NULL THEN NULL ELSE v_reason END,
          v_gen, CASE WHEN v_gen IS NULL THEN NULL ELSE v_reason END,
          NULLIF(v_action->>'scheduler_remarks', ''),
          v_action->>'source_hash',
          v_profile_id, v_profile_id
        );
        INSERT INTO public.apqr_records (scheduler_entry_id, record_status, updated_by)
        VALUES (v_id, 'active', v_profile_id);

        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'product_name', NULL, btrim(v_action->>'product_name'), v_reason, p_run_id);
        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'product_code', NULL, v_code, v_reason, p_run_id);
        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'review_coverage_start', NULL, v_start::text, v_reason, p_run_id);
        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'review_coverage_end', NULL, v_end::text, v_reason, p_run_id);
        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'commitment_schedule', NULL, v_commit::text, v_reason, p_run_id);
        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'stability_pull_out_date', NULL, v_pull::text, v_reason, p_run_id);
        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'apqr_generation_date', NULL, v_gen::text, v_reason, p_run_id);
        PERFORM public.apqr_record_sync_audit(v_id, v_apqr_id, 'sync_insert', 'scheduler_remarks', NULL, NULLIF(v_action->>'scheduler_remarks', ''), v_reason, p_run_id);
        v_ok_insert := v_ok_insert + 1;
        v_results := v_results || jsonb_build_object('op', 'insert', 'row_ref', v_row_ref, 'ok', true, 'id', v_id, 'apqr_id', v_apqr_id);

      ELSIF v_op = 'update' THEN
        SELECT * INTO v_row
        FROM public.apqr_scheduler_entries
        WHERE id = v_action->>'id'
        FOR UPDATE;
        IF NOT FOUND THEN
          RAISE EXCEPTION 'schedule row was not found';
        END IF;
        IF v_row.is_active IS NOT TRUE OR v_row.archived_at IS NOT NULL THEN
          RAISE EXCEPTION 'inactive schedule row';
        END IF;
        IF v_row.commitment_schedule_status = 'Client Approved'
           OR EXISTS (
             SELECT 1 FROM public.apqr_records AS r
             WHERE r.scheduler_entry_id = v_row.id
               AND (r.apqr_report_status = 'Client Approved' OR r.date_client_signed IS NOT NULL)
           ) THEN
          RAISE EXCEPTION 'completed record';
        END IF;
        IF v_row.client_id IS DISTINCT FROM v_action->>'client_id'
           OR upper(btrim(v_row.product_code)) IS DISTINCT FROM upper(btrim(v_action->>'product_code')) THEN
          RAISE EXCEPTION 'client and product code cannot change';
        END IF;
        v_fields := v_action->'fields';
        IF v_fields IS NULL OR jsonb_typeof(v_fields) IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'missing fields';
        END IF;
        IF EXISTS (
          SELECT 1 FROM jsonb_object_keys(v_fields) AS key
          WHERE key NOT IN (
            'product_name', 'review_coverage_start', 'review_coverage_end', 'commitment_schedule',
            'stability_pull_out_date', 'apqr_generation_date', 'scheduler_remarks', 'set_coverage_reason'
          )
        ) THEN
          RAISE EXCEPTION 'field is not a schedule field';
        END IF;
        IF COALESCE(v_action->>'source_hash', '') !~ '^[0-9a-f]{64}$' THEN
          RAISE EXCEPTION 'source hash is invalid';
        END IF;
        v_start := CASE
          WHEN v_fields ? 'review_coverage_start' THEN (v_fields->>'review_coverage_start')::date
          ELSE v_row.review_coverage_start
        END;
        v_end := CASE
          WHEN v_fields ? 'review_coverage_end' THEN (v_fields->>'review_coverage_end')::date
          ELSE v_row.review_coverage_end
        END;
        IF v_end < v_start OR v_end < DATE '2026-10-31' OR v_end > DATE '2027-10-31' THEN
          RAISE EXCEPTION 'coverage is outside the sync window';
        END IF;

        UPDATE public.apqr_scheduler_entries SET
          product_name = CASE
            WHEN v_fields ? 'product_name' THEN btrim(v_fields->>'product_name')
            ELSE product_name
          END,
          review_coverage_start = v_start,
          review_coverage_end = v_end,
          review_coverage_adjustment_reason = CASE
            WHEN COALESCE((v_fields->>'set_coverage_reason')::boolean, false) THEN v_reason
            ELSE review_coverage_adjustment_reason
          END,
          commitment_schedule = CASE
            WHEN v_fields ? 'commitment_schedule' THEN (v_fields->>'commitment_schedule')::date
            ELSE commitment_schedule
          END,
          commitment_schedule_adjustment_reason = CASE
            WHEN v_fields ? 'commitment_schedule' THEN v_reason
            ELSE commitment_schedule_adjustment_reason
          END,
          stability_pull_out_date = CASE
            WHEN v_fields ? 'stability_pull_out_date' THEN NULLIF(v_fields->>'stability_pull_out_date', '')::date
            ELSE stability_pull_out_date
          END,
          stability_pull_out_adjustment_reason = CASE
            WHEN v_fields ? 'stability_pull_out_date' AND NULLIF(v_fields->>'stability_pull_out_date', '') IS NOT NULL THEN v_reason
            WHEN v_fields ? 'stability_pull_out_date' THEN NULL
            ELSE stability_pull_out_adjustment_reason
          END,
          apqr_generation_date = CASE
            WHEN v_fields ? 'apqr_generation_date' THEN NULLIF(v_fields->>'apqr_generation_date', '')::date
            ELSE apqr_generation_date
          END,
          apqr_generation_adjustment_reason = CASE
            WHEN v_fields ? 'apqr_generation_date' AND NULLIF(v_fields->>'apqr_generation_date', '') IS NOT NULL THEN v_reason
            WHEN v_fields ? 'apqr_generation_date' THEN NULL
            ELSE apqr_generation_adjustment_reason
          END,
          scheduler_remarks = CASE
            WHEN v_fields ? 'scheduler_remarks' THEN NULLIF(v_fields->>'scheduler_remarks', '')
            ELSE scheduler_remarks
          END,
          source_hash = v_action->>'source_hash',
          updated_at = now(),
          updated_by = v_profile_id
        WHERE id = v_row.id
        RETURNING * INTO v_new;

        IF v_row.product_name IS DISTINCT FROM v_new.product_name THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'product_name', v_row.product_name, v_new.product_name, v_reason, p_run_id);
        END IF;
        IF v_row.review_coverage_start IS DISTINCT FROM v_new.review_coverage_start THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'review_coverage_start', v_row.review_coverage_start::text, v_new.review_coverage_start::text, v_reason, p_run_id);
        END IF;
        IF v_row.review_coverage_end IS DISTINCT FROM v_new.review_coverage_end THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'review_coverage_end', v_row.review_coverage_end::text, v_new.review_coverage_end::text, v_reason, p_run_id);
        END IF;
        IF v_row.review_coverage_adjustment_reason IS DISTINCT FROM v_new.review_coverage_adjustment_reason THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'review_coverage_adjustment_reason', v_row.review_coverage_adjustment_reason, v_new.review_coverage_adjustment_reason, v_reason, p_run_id);
        END IF;
        IF v_row.commitment_schedule IS DISTINCT FROM v_new.commitment_schedule THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'commitment_schedule', v_row.commitment_schedule::text, v_new.commitment_schedule::text, v_reason, p_run_id);
        END IF;
        IF v_row.commitment_schedule_adjustment_reason IS DISTINCT FROM v_new.commitment_schedule_adjustment_reason THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'commitment_schedule_adjustment_reason', v_row.commitment_schedule_adjustment_reason, v_new.commitment_schedule_adjustment_reason, v_reason, p_run_id);
        END IF;
        IF v_row.stability_pull_out_date IS DISTINCT FROM v_new.stability_pull_out_date THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'stability_pull_out_date', v_row.stability_pull_out_date::text, v_new.stability_pull_out_date::text, v_reason, p_run_id);
        END IF;
        IF v_row.stability_pull_out_adjustment_reason IS DISTINCT FROM v_new.stability_pull_out_adjustment_reason THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'stability_pull_out_adjustment_reason', v_row.stability_pull_out_adjustment_reason, v_new.stability_pull_out_adjustment_reason, v_reason, p_run_id);
        END IF;
        IF v_row.apqr_generation_date IS DISTINCT FROM v_new.apqr_generation_date THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'apqr_generation_date', v_row.apqr_generation_date::text, v_new.apqr_generation_date::text, v_reason, p_run_id);
        END IF;
        IF v_row.apqr_generation_adjustment_reason IS DISTINCT FROM v_new.apqr_generation_adjustment_reason THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'apqr_generation_adjustment_reason', v_row.apqr_generation_adjustment_reason, v_new.apqr_generation_adjustment_reason, v_reason, p_run_id);
        END IF;
        IF v_row.scheduler_remarks IS DISTINCT FROM v_new.scheduler_remarks THEN
          PERFORM public.apqr_record_sync_audit(v_row.id, v_row.apqr_id, 'sync_update', 'scheduler_remarks', v_row.scheduler_remarks, v_new.scheduler_remarks, v_reason, p_run_id);
        END IF;
        v_ok_update := v_ok_update + 1;
        v_results := v_results || jsonb_build_object('op', 'update', 'row_ref', v_row_ref, 'ok', true, 'id', v_row.id, 'apqr_id', v_row.apqr_id);

      ELSIF v_op = 'flag' THEN
        IF COALESCE(v_action->>'reason', '') !~ '^[a-z0-9_]{1,80}$' THEN
          RAISE EXCEPTION 'flag reason is invalid';
        END IF;
        IF COALESCE(v_action->>'payload_hash', '') !~ '^[0-9a-f]{64}$' THEN
          RAISE EXCEPTION 'payload hash is invalid';
        END IF;
        IF COALESCE(v_action->>'entry_key', '') = '' THEN
          RAISE EXCEPTION 'flag key is invalid';
        END IF;
        v_flag_id := NULL;
        INSERT INTO public.apqr_sync_flags (id, run_id, row_ref, entry_key, reason, payload_hash, detail, status)
        VALUES (
          gen_random_uuid()::text,
          p_run_id,
          v_row_ref,
          left(v_action->>'entry_key', 300),
          v_action->>'reason',
          v_action->>'payload_hash',
          left(COALESCE(v_action->>'detail', ''), 300),
          'open'
        )
        ON CONFLICT (entry_key, reason) WHERE status = 'open' DO NOTHING
        RETURNING id INTO v_flag_id;
        IF v_flag_id IS NOT NULL THEN
          PERFORM public.apqr_record_sync_audit(
            left(v_action->>'entry_key', 200),
            v_row_ref,
            'sync_flag',
            'sync_flag',
            NULL,
            v_action->>'reason',
            left(COALESCE(v_action->>'detail', v_action->>'reason'), 500),
            p_run_id
          );
        END IF;
        v_ok_flag := v_ok_flag + 1;
        v_results := v_results || jsonb_build_object('op', 'flag', 'row_ref', v_row_ref, 'ok', true, 'inserted', v_flag_id IS NOT NULL);

      ELSE
        RAISE EXCEPTION 'Unknown sync action';
      END IF;
    EXCEPTION
      WHEN OTHERS THEN
        v_failed := v_failed + 1;
        v_errors := v_errors || jsonb_build_object('row_ref', v_row_ref, 'op', v_op, 'error', left(SQLERRM, 200));
        v_results := v_results || jsonb_build_object('op', v_op, 'row_ref', v_row_ref, 'ok', false, 'error', left(SQLERRM, 200));
    END;
  END LOOP;

  UPDATE public.apqr_sync_runs SET
    status = 'applied',
    ended_at = now(),
    insert_count = v_ok_insert,
    update_count = v_ok_update,
    unchanged_count = p_unchanged,
    flag_count = v_ok_flag,
    error_count = v_failed,
    errors = v_errors
  WHERE id = p_run_id;

  RETURN jsonb_build_object('idempotent', false, 'results', v_results);
END;
$$;

REVOKE ALL ON FUNCTION public.apqr_record_sync_audit(text, text, text, text, text, text, text, text) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.apqr_apply_schedule_sync(text, text, text, boolean, integer, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.apqr_record_sync_audit(text, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.apqr_apply_schedule_sync(text, text, text, boolean, integer, jsonb) TO authenticated;

-- The completed-record policy is intentionally not created.
-- See supabase/scripts/optional_apqr_completed_record_rls.sql
