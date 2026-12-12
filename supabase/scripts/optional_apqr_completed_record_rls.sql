-- OPTIONAL. NOT APPLIED. Off by default.
-- Running this file does not create a policy. The statement below is the only
-- executable SQL. Uncomment the block in a later reviewed migration if the
-- owner wants the database to reject edits to completed APQR rows.
--
-- That policy would be RESTRICTIVE and would sit beside the current
-- USING (true) policies. It would not replace them. It would block UPDATE and
-- DELETE when a schedule row or its record is completed:
--   commitment_schedule_status = 'Client Approved'
--   OR apqr_report_status = 'Client Approved'
--   OR date_client_signed IS NOT NULL
-- Inserts of new rows would still be allowed. Do not enable it in the same
-- step as the schedule-sync migration.

SELECT 'optional APQR completed-record policy is not applied' AS apqr_completed_rls;

/*
CREATE POLICY apqr_scheduler_no_completed_update
  ON public.apqr_scheduler_entries
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (
    commitment_schedule_status IS DISTINCT FROM 'Client Approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.apqr_records AS record
      WHERE record.scheduler_entry_id = apqr_scheduler_entries.id
        AND (
          record.apqr_report_status = 'Client Approved'
          OR record.date_client_signed IS NOT NULL
        )
    )
  )
  WITH CHECK (
    commitment_schedule_status IS DISTINCT FROM 'Client Approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.apqr_records AS record
      WHERE record.scheduler_entry_id = apqr_scheduler_entries.id
        AND (
          record.apqr_report_status = 'Client Approved'
          OR record.date_client_signed IS NOT NULL
        )
    )
  );

CREATE POLICY apqr_scheduler_no_completed_delete
  ON public.apqr_scheduler_entries
  AS RESTRICTIVE
  FOR DELETE
  TO authenticated
  USING (
    commitment_schedule_status IS DISTINCT FROM 'Client Approved'
    AND NOT EXISTS (
      SELECT 1 FROM public.apqr_records AS record
      WHERE record.scheduler_entry_id = apqr_scheduler_entries.id
        AND (
          record.apqr_report_status = 'Client Approved'
          OR record.date_client_signed IS NOT NULL
        )
    )
  );

CREATE POLICY apqr_records_no_completed_update
  ON public.apqr_records
  AS RESTRICTIVE
  FOR UPDATE
  TO authenticated
  USING (
    apqr_report_status IS DISTINCT FROM 'Client Approved'
    AND date_client_signed IS NULL
  )
  WITH CHECK (
    apqr_report_status IS DISTINCT FROM 'Client Approved'
    AND date_client_signed IS NULL
  );
*/
