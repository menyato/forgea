-- A print run all from the client's own filament (every colour of its 3MF line is theirs) prints
-- from none of our reels. Scheduled, printing or done, a run is always on a printer, and from a
-- reel unless all its filament is the client's.
ALTER TABLE "print_jobs" DROP CONSTRAINT "print_jobs_ready";
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_ready" CHECK (
  "status" NOT IN ('SCHEDULED', 'PRINTING', 'DONE')
  OR "printerId" IS NOT NULL
);

CREATE FUNCTION refuse_print_job_without_reel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."status" IN ('SCHEDULED', 'PRINTING', 'DONE')
    AND NEW."stockItemId" IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM "order_items" i
      WHERE i."id" = NEW."orderItemId"
        AND jsonb_typeof(i."printFile" -> 'colours') = 'array'
        AND jsonb_array_length(i."printFile" -> 'colours') > 0
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(i."printFile" -> 'colours') AS c
          WHERE (c ->> 'client') IS DISTINCT FROM 'true'
        )
    )
  THEN
    RAISE EXCEPTION 'a print run on a printer needs a reel, unless all its filament is the client''s'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'print_jobs_ready';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER print_jobs_reel BEFORE INSERT OR UPDATE OF "status", "stockItemId" ON "print_jobs"
  FOR EACH ROW EXECUTE FUNCTION refuse_print_job_without_reel();
