# UI polish, real PDF reports, and a requirements check

Three things: tighten the interface so it reads as a built product rather than a generated one, make report export produce a genuine PDF file instead of a browser print of the page, and answer where the prototype stands against the problem statement.

## 1. Interface pass (no behaviour changes)

Concrete problems visible today:

- The same "Start New Investigation" button appears twice on the dashboard (top bar and page header).
- Seven stat cards in one row squash their labels onto three lines at some widths.
- Empty panels collapse to different heights, so the lower half of the dashboard looks ragged.
- The grid backdrop competes with content; borders, panel padding and type sizes vary slightly between screens.
- Uppercase tracking is used on almost everything, which flattens the hierarchy.

Fixes:

- One primary action per screen; the top bar keeps the global one, page headers drop the duplicate.
- Stat strip becomes a responsive grid (2 / 4 / 7 across breakpoints) with a fixed card height, single-line labels and consistent number scale.
- Shared min-height and vertical centring for empty panel states so rows line up.
- Calm the background: lower grid contrast, keep the top-left glow subtler, add a faint panel border highlight so cards separate from the page instead of relying on the grid.
- Consistent spacing scale across pages (page header, section gap, panel padding), consistent table row height, one hover treatment for rows and one for cards.
- Restrict uppercase micro-labels to panel headers and eyebrows; table headers and metadata go sentence case at a readable size.
- Sidebar: active item gets a left accent bar and stronger contrast; inactive items get a hover surface; group the nav into Investigate / Intelligence / Operations sections.
- Tighter focus rings, keyboard-visible states, and mobile behaviour checked at narrow widths.

All of this is presentation only — data flow, store, server functions and routes stay as they are.

## 2. Real PDF export on Reports

Today the export button calls the browser print dialog on the live page, so it carries the app chrome and depends on the user's print settings.

Change to generating an actual PDF document in the browser:

- Add `jspdf` and build the report document from the case data directly: cover block (case ID, FIR, classification, generated timestamp), then the twelve numbered sections already in the report, laid out with real page breaks, page numbers, header/footer rules and a monospace block for addresses and hashes.
- Filename `TRACE-X_<caseId>_investigation_report.pdf`.
- The graph section embeds the fund-flow diagram by rasterising the on-page SVG to a PNG and placing it in the document.
- The on-screen report stays as the preview of that document; a dedicated print stylesheet is kept as a fallback so Ctrl+P also yields a clean page.

## 3. Where the prototype stands against the problem statement

Met, with live chain data:

- Automated wallet analysis and multi-hop tracing to the nearest deposit-accepting exchange.
- Bitcoin, Ethereum, Tron, BNB Chain, Solana and Polygon supported through Etherscan V2, TronGrid, mempool.space and Solana RPC.
- Identification of exchange hot/deposit wallets, mixers, bridges, DEX and swap services against a curated public address registry.
- Confidence scoring and automated tagging for suspected VASPs.
- Fund-flow visualisation, cross-chain mapping, risk scoring, laundering typologies and high-risk alerting.
- Investigation-ready reports and LEA dashboard with case analytics.
- Lawful disclosure and freeze request routing, addressed to the attributed VASP.

Partially met / honest gaps to state in any demo:

- **SAHYOG integration**: the packet, routing and submit path exist and post to a real endpoint when `SAHYOG_API_URL` is set, but there is no public SAHYOG API to test against, so today it exports a packet for manual upload.
- **BNB Chain**: the code path is complete, but the provided Etherscan key's free tier excludes chain 56, so it reports as plan-limited rather than working. A paid key or a BscScan key switches it on.
- **Attribution depth**: entity naming comes from a curated public address list, not a commercial intelligence feed, so coverage is strong for major exchanges and thin for long-tail services.
- **Scalability**: the engine is stateless server functions with per-address caching, which is the right shape, but results live in the browser rather than a shared database, so there is no multi-officer case store, no queue for bulk address ingestion and no historical index. This is the largest gap against "large-volume analysis".

If you want the scalability point closed, the next step is a backend with a cases/wallets/transfers store, a job queue for bulk traces and a cached address-label table — that is a separate piece of work from this plan.

## Steps

1. Interface pass across shared primitives, shell, sidebar and every route.
2. Add jsPDF report generation with graph image embedding and print fallback.
3. Screenshot-verify every screen empty and with a live trace, and re-run the typecheck.
