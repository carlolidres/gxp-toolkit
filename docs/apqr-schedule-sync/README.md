# APQR 2027 schedule sync

n8n reads the Google Sheet tab `2027 Sched` and posts the rows to the GxP Toolkit MCP server. The sheet is the source of truth for schedule fields. The app keeps report status, client sign-off, batch counts, and delivery fields.

This folder has no credentials, spreadsheet id, or API key. Attach your own Google Sheets credential and your own MCP OAuth credential in n8n. The workflow does not apply itself.

## Import

Import `n8n-apqr-schedule-sync.json`. Set the spreadsheet id on both Google Sheets nodes. The sheet name is `2027 Sched`. Both nodes return every row. The code nodes find the header by the names Client and Product Code, not by a fixed row number. Separate Month and Year columns are joined into `Mon YYYY` on Drafting Month/APQR Generation Date. Reading stops at the first footer or notes row that has no client and no product code. Rows under that are left out.

The schedule trigger is disabled. The weekly path only previews. It does not connect to apply. Apply stays on the manual branch and needs the preview run id plus confirm.

## Approval

1. Run **Preview manually**.
2. Read the preview: insert, update, unchanged, and flag counts, the per-row diff, and the sheet-versus-app counts.
3. Copy `run_id`.
4. Paste it into **Set preview run** in place of `PASTE_PREVIEW_RUN_ID`.
5. Run **Apply after approval** only. That branch reads the sheet again. If the sheet changed, apply stops.

A row that fails is logged. The other rows still apply. Nothing is deleted.

## Columns

The tool reads the header names you post. The default names it recognizes are Client, Product Name, Product Code, Review Coverage, No. of Months Reviewed, Stability Pull-out Date, Drafting Month or APQR Generation Date, Deadline or Commitment Date, and Data Submission to Validation. Pass `columns` when a header is named differently.

Review Coverage is one cell, `dd mm yyyy to dd mm yyyy` (day first). A month name is also accepted. Several product codes in one cell split on a comma, semicolon, slash, pipe, newline, or the word `and`. A space does not split a cell. An unclear cell is flagged. If one existing schedule row for that client and that same coverage has a product code that splits to the same set, that one row is updated and the split codes are not inserted.

A drafting month with no day, such as `Feb 2027`, is stored as the last day of that month on a new row only. `Feb 2028` is 29 February. The preview warns `generation_day_assumed` for that insert. An existing schedule row keeps the generation date already in the app. A difference in that date alone is not an update, and an update of another field does not change it.

`scheduler_remarks` already exists. Data Submission to Validation is added to that list. It is not dropped.

## Before the first run

Apply `supabase/migrations/20261212000000_apqr_schedule_sync.sql` if it is not already applied, then `supabase/migrations/20261212120000_apqr_keep_existing_generation_date.sql`. The second file replaces the apply function so an update cannot write `apqr_generation_date`. The MCP worker does not apply either file. Sign in to the MCP server again and allow limited edits. Preview writes a run log, so a read-only grant cannot preview.

Do not put a service-role key in n8n or in the worker.
