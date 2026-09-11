# Expand VASP coverage (incl. Indian exchanges) + fix live tracking

Two parts: widen the attribution list so far more exchanges/custodians get named in traces, and fix the live wallet-tracking failures so every feature runs on real chain data.

## 1. Much wider VASP / custodian attribution

Today the curated list covers Binance, Coinbase, Kraken, OKX, Bybit, HTX, Gate.io, KuCoin, Gemini, Poloniex, Tornado Cash, generic bridges, DEX routers and Tether TRC-20.

Expand it substantially:

**Global exchanges / custodians (EVM + Tron where public):**
Crypto.com, Bitfinex, Bitstamp, MEXC, Upbit, Bithumb, Korbit, Coinone, Deribit, BitMEX, Bitget, LBank, WhiteBIT, BingX, Phemex, XT.com, CoinEx, BtcTurk, Luno, Bitso, Robinhood, Revolut, Nexo, Wintermute/Cumberland-style OTC desks.

**Indian VASPs (FIU-IND registered where public addresses exist):**
WazirX, CoinDCX, ZebPay, Bitbns, Giottus, Unocoin, CoinSwitch Kuber, Mudrex, Krypto, BuyUcoin, Zebpay treasury, plus Binance/KuCoin India-facing deposit clusters where documented.

**Stablecoin / issuer treasuries:** Tether Treasury, Circle USDC mint/treasury, Binance-Peg issuers.

**Mixers / high risk:** additional Tornado Cash router and relayer addresses, Sinbad/Blender-style sanctioned services, ChipMixer where published.

**Bridges:** name them individually instead of one generic label — Wormhole, Multichain, Stargate, Polygon PoS bridge, Arbitrum/Optimism gateways, Across, Synapse.

Only addresses with a verifiable public source get added (official exchange proof-of-reserves pages, Etherscan public entity tags, OFAC SDN crypto listings, open attribution repositories). Each group carries a source comment.

Note: Trust Wallet, MetaMask and Phantom are self-custodial software wallets with no fixed service addresses, so they cannot be attributed by address. The UI will say this explicitly instead of implying coverage.

Attribution stays a runtime lookup — no database migration needed.

## 2. Fix live wallet tracking

Problems to address:

- Tracking a wallet whose case is not yet saved fails against the database (case reference required). Ensure the case exists before the tracking record is written, and surface a clear message if it does not.
- "Tracking is not available for <chain>" fires for counterparty nodes whose chain is unknown or for BNB Chain. Inherit the case chain when a node has none, and hide/disable the track control with an explanation instead of an error toast for genuinely unsupported chains.
- Database write errors are currently swallowed, so tracking silently stops persisting. Report failures and retry.
- First-check cutoff uses the moment of tracking, which can miss or duplicate movements. Use the latest observed transfer timestamp as the baseline and de-duplicate by transaction hash.
- Manual "check now" and the 60-second sweep should report per-wallet provider errors (rate limit, unsupported chain) rather than failing silently.

## 3. BNB Chain

BNB is the only chain reporting OFFLINE — the current Etherscan key's plan does not include chain 56. Add a public BNB fallback provider (public BSC RPC plus a free explorer API) so BNB traces work without a paid plan, and keep the health panel honest about which provider is serving it.

## 4. Laundering typologies, high-risk alerting and nearest-VASP routing

Strengthen the detection layer so it runs off real traced transfers:

- **Typologies** — peel chains, layering/rapid hop chains, structuring/smurfing below thresholds, mixer entry and exit, cross-chain bridge hops, chain-hopping through swaps, dormant-then-burst activity, fan-out/fan-in consolidation, round-amount transfers, and direct exchange deposit-address funding. Each detection reports the transfers that triggered it, a confidence and a severity.
- **Threat-ecosystem tagging** — extend the curated list with sanctioned and reported addresses for ransomware families, darknet markets, terrorism-financing designations (OFAC SDN crypto entries and comparable public listings) and known fraud/ponzi clusters. Exposure to any of these, direct or one hop away, raises risk sharply.
- **High-risk alerts** — generate alerts automatically when a trace or a tracked-wallet sweep touches a sanctioned, ransomware, darknet, terror-financing or fraud address, crosses a mixer, or moves a large value in a short window. Alerts carry severity, the triggering evidence, the case and the address, and appear on the Alerts screen and dashboard.
- **Nearest VASP routing** — for any unattributed wallet, walk the real transfer graph outward hop by hop and report the closest exchange/custodial address reached, the hop count, the path, the deposit address used and a confidence score, then pre-fill the SAHYOG disclosure/freeze request against that VASP.

## 5. Real-data audit

Sweep the app for anything still simulated or placeholder — labels, counts, sample text, fallback values — and either wire it to live data or remove it. Confirm all screens render correctly with zero cases (empty state) and with a large live trace.

## Verification

- Live traces on Ethereum, Polygon, Bitcoin, Tron, Solana and BNB return real balances, transfers, counterparties and graph.
- A trace touching one of the newly added exchange addresses (including an Indian exchange) shows the entity name, KYC posture and risk in wallet, transactions, graph, attribution and Entity Intelligence screens.
- Track a wallet, run a manual check, confirm no error toast, that the record persists across reload, and that a real new movement appears in activity.
- Health panel shows every supported chain connected.
- A wallet with mixer or sanctioned exposure raises the matching typologies and a high-risk alert; an unattributed wallet reports its nearest VASP, hop count and path, and drafts the SAHYOG request against it.
- Browser run over dashboard, investigations, case detail, graph, entities, bulk and reports with no console errors; TypeScript and build pass.
