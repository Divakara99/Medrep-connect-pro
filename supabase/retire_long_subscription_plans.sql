-- Keep previous billing history and entitlements intact, but stop offering
-- the 3-month, 6-month, and 12-month subscription passes to new purchasers.
BEGIN;

UPDATE public.billing_plans
SET active = false, updated_at = now()
WHERE days IN (90, 180, 365)
  AND active = true;

NOTIFY pgrst, 'reload schema';
COMMIT;
