-- Undoing a scan takes back the pay line that scan wrote. Everything else stays
-- append-only: no line can be changed, and none can be deleted unless the undo
-- asks for it (app.undo, for that transaction only) within 15 minutes of writing it.
CREATE OR REPLACE FUNCTION "pay_lines_append_only"() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE'
    AND current_setting('app.undo', true) = 'on'
    AND OLD."orderDbId" IS NOT NULL
    AND OLD."at" > (now() AT TIME ZONE 'UTC') - interval '15 minutes' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'pay_lines are append-only: record a correction instead';
END;
$$ LANGUAGE plpgsql;
