# Roadmap

- [x] Expand reliable international and Indian VASP address coverage from public datasets without changing working behavior.
- [x] Keep all valid investigator-entered suspect wallets traceable even when no attribution label exists.
- [x] De-duplicate additions and keep conflicting source records out of automatic attribution.
- [x] Refine nearest-VASP identification, tagging, confidence, graph-path evidence, and SAHYOG routing.
- [x] Preserve and verify multi-chain tracing, flow visualization, risk, typologies, alerts, reports, wallet tracking, cases, and bulk analysis.
- [x] Keep data preparation internal; add no import, conflict-review, or maintenance screens for investigators.
- [x] Verify broader VASP identification and summarize the resulting coverage.
- [x] Adopt PublicAML as the primary data source for Bitcoin, Ethereum, BNB Chain and Tron tracing, with silent fallback to the existing direct providers.
- [ ] Solana needs a dedicated RPC provider — the public JSON-RPC endpoint is unreliable for account history, so the UI shows seeded demo data with a "Demo data" badge whenever the live RPC call fails.

## Security / data-access notes

- The Supabase project uses **open Row Level Security (RLS) policies** on the public tables (`cases`, `notes`, `transactions`, `tracked_wallets`, `preservation_requests`, `case_preservation_links`). These policies allow `anon` read/write access because the application currently relies on the project URL and anon key for operational data persistence, without per-user Supabase authentication. This was an intentional early design choice to keep the prototype usable without individual user accounts; be aware that anyone with the public URL can read or modify data in these tables.
- No personally identifying case data should be stored in these tables without first enabling authenticated RLS policies and migrating user identity to Supabase Auth.
- Live chain API keys are read server-side only inside `createServerFn` handlers; they are not shipped to the browser.
