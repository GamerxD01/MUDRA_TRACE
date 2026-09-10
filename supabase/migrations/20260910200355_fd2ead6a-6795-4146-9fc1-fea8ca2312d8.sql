CREATE TABLE public.cases (
  id text PRIMARY KEY,
  chain text NOT NULL,
  primary_wallet text NOT NULL,
  status text NOT NULL,
  priority text,
  investigator text,
  opened timestamptz NOT NULL DEFAULT now(),
  updated timestamptz NOT NULL DEFAULT now(),
  amount_usd numeric NOT NULL DEFAULT 0,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cases TO anon, authenticated;
GRANT ALL ON public.cases TO service_role;
ALTER TABLE public.cases ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Shared workspace access to cases" ON public.cases FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE INDEX cases_updated_idx ON public.cases (updated DESC);
CREATE INDEX cases_wallet_idx ON public.cases (lower(primary_wallet));

CREATE TABLE public.case_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id text NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  tx_id text NOT NULL,
  hash text NOT NULL,
  ts timestamptz NOT NULL,
  direction text NOT NULL,
  from_address text NOT NULL,
  to_address text NOT NULL,
  counterparty text NOT NULL,
  counterparty_label text,
  amount numeric NOT NULL DEFAULT 0,
  asset text NOT NULL,
  usd numeric NOT NULL DEFAULT 0,
  block bigint NOT NULL DEFAULT 0,
  chain text NOT NULL,
  risk integer NOT NULL DEFAULT 0,
  entity text,
  vasp text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.case_transactions TO anon, authenticated;
GRANT ALL ON public.case_transactions TO service_role;
ALTER TABLE public.case_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Shared workspace access to case transactions" ON public.case_transactions FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE INDEX case_transactions_case_idx ON public.case_transactions (case_id, ts DESC);
CREATE INDEX case_transactions_counterparty_idx ON public.case_transactions (lower(counterparty));
CREATE INDEX case_transactions_usd_idx ON public.case_transactions (usd DESC);

CREATE TABLE public.case_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id text NOT NULL REFERENCES public.cases(id) ON DELETE CASCADE,
  author text NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.case_notes TO anon, authenticated;
GRANT ALL ON public.case_notes TO service_role;
ALTER TABLE public.case_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Shared workspace access to case notes" ON public.case_notes FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE INDEX case_notes_case_idx ON public.case_notes (case_id, created_at);

CREATE TABLE public.vasp_requests (
  id text PRIMARY KEY,
  case_id text,
  status text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.vasp_requests TO anon, authenticated;
GRANT ALL ON public.vasp_requests TO service_role;
ALTER TABLE public.vasp_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Shared workspace access to vasp requests" ON public.vasp_requests FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);
CREATE INDEX vasp_requests_created_idx ON public.vasp_requests (created_at DESC);

CREATE TABLE public.alert_acks (
  alert_id text PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.alert_acks TO anon, authenticated;
GRANT ALL ON public.alert_acks TO service_role;
ALTER TABLE public.alert_acks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Shared workspace access to alert acks" ON public.alert_acks FOR ALL TO anon, authenticated USING (true) WITH CHECK (true);