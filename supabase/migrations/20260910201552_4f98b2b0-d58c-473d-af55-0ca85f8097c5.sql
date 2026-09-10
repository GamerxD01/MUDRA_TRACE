CREATE OR REPLACE FUNCTION public.workspace_stats()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'cases', (SELECT count(*) FROM public.cases),
    'transactions', (SELECT count(*) FROM public.case_transactions),
    'total_usd', (SELECT COALESCE(sum(usd), 0) FROM public.case_transactions),
    'high_risk_transactions', (SELECT count(*) FROM public.case_transactions WHERE risk >= 75),
    'counterparties', (SELECT count(DISTINCT lower(counterparty)) FROM public.case_transactions),
    'chains', (SELECT COALESCE(jsonb_agg(c ORDER BY c), '[]'::jsonb) FROM (SELECT DISTINCT chain AS c FROM public.cases) s),
    'last_activity', (SELECT max(ts) FROM public.case_transactions)
  );
$$;

CREATE OR REPLACE FUNCTION public.case_stats(p_case_id text)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'transactions', count(*),
    'total_usd', COALESCE(sum(usd), 0),
    'inflow_usd', COALESCE(sum(usd) FILTER (WHERE direction = 'IN'), 0),
    'outflow_usd', COALESCE(sum(usd) FILTER (WHERE direction = 'OUT'), 0),
    'counterparties', count(DISTINCT lower(counterparty)),
    'high_risk_transactions', count(*) FILTER (WHERE risk >= 75),
    'first_seen', min(ts),
    'last_seen', max(ts)
  )
  FROM public.case_transactions
  WHERE case_id = p_case_id;
$$;

CREATE OR REPLACE FUNCTION public.top_counterparties(p_case_id text, p_limit integer DEFAULT 20)
RETURNS TABLE (
  counterparty text,
  label text,
  entity text,
  vasp text,
  transfers bigint,
  total_usd numeric,
  top_risk integer,
  last_seen timestamptz
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public
AS $$
  SELECT
    lower(t.counterparty) AS counterparty,
    max(t.counterparty_label) AS label,
    max(t.entity) AS entity,
    max(t.vasp) AS vasp,
    count(*) AS transfers,
    sum(t.usd) AS total_usd,
    max(t.risk) AS top_risk,
    max(t.ts) AS last_seen
  FROM public.case_transactions t
  WHERE (p_case_id IS NULL OR t.case_id = p_case_id)
  GROUP BY lower(t.counterparty)
  ORDER BY sum(t.usd) DESC
  LIMIT GREATEST(p_limit, 1);
$$;

GRANT EXECUTE ON FUNCTION public.workspace_stats() TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.case_stats(text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.top_counterparties(text, integer) TO anon, authenticated, service_role;