DELETE FROM public.case_transactions WHERE case_id IS NOT NULL;
DELETE FROM public.case_notes WHERE case_id IS NOT NULL;
DELETE FROM public.vasp_requests WHERE id IS NOT NULL;
DELETE FROM public.alert_acks WHERE alert_id IS NOT NULL;
DELETE FROM public.cases WHERE id IS NOT NULL;

CREATE TABLE public.tracked_wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id text NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  address text NOT NULL,
  chain text NOT NULL,
  label text,
  active boolean NOT NULL DEFAULT true,
  last_checked timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (case_id, address)
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.tracked_wallets TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tracked_wallets TO authenticated;
GRANT ALL ON public.tracked_wallets TO service_role;

ALTER TABLE public.tracked_wallets ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Open workspace access to tracked wallets"
ON public.tracked_wallets FOR ALL
TO anon, authenticated
USING (true) WITH CHECK (true);

CREATE INDEX tracked_wallets_case_idx ON public.tracked_wallets (case_id);

CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS TRIGGER AS $$ BEGIN NEW.updated_at = now(); RETURN NEW; END; $$
LANGUAGE plpgsql SET search_path = public;

CREATE TRIGGER update_tracked_wallets_updated_at
BEFORE UPDATE ON public.tracked_wallets
FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();