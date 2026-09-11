# Rebrand TRACE-X → Mudra Trace

## Goal
Replace every user-facing occurrence of "TRACE-X" with "Mudra Trace" while keeping all functionality intact and preserving the existing visual style (upper-cased logo, tracking, etc.).

## What will change

### 1. Global shell branding
- `src/components/layout/AppShell.tsx`
  - Logo text: `TRACE-X` → `MUDRA TRACE`
  - Internal command-palette event: `tracex:open-palette` → `mudra:open-palette` (and its listeners)
  - Subtitle/tagline stays "VASP Attribution Engine"

### 2. Root `<head>` metadata
- `src/routes/__root.tsx`
  - `title`, `author`, `og:title`, `og:description`

### 3. Route page metadata & descriptions
All route files that include "TRACE-X" in `head()`:
- `src/routes/index.tsx`
- `src/routes/alerts.tsx`
- `src/routes/attribution.tsx`
- `src/routes/bulk.tsx`
- `src/routes/cross-chain.tsx`
- `src/routes/entities.tsx`
- `src/routes/graph.tsx`
- `src/routes/integrations.tsx`
- `src/routes/reports.tsx`
- `src/routes/requests.tsx`
- `src/routes/risk.tsx`
- `src/routes/settings.tsx`
- `src/routes/transactions.tsx`
- `src/routes/wallet.tsx`
- `src/routes/investigations/index.tsx`
- `src/routes/investigations/$caseId.tsx`

### 4. In-app help / empty-state copy
- `src/components/intel/EmptyState.tsx`
- `src/components/intel/NewInvestigation.tsx`
- `src/routes/index.tsx` command-center detail text
- `src/routes/integrations.tsx` explanatory copy
- `src/routes/reports.tsx` report disclaimer text
- `src/routes/requests.tsx` request body text
- `src/routes/wallet.tsx` description text
- `src/lib/intel/live/build.ts` case summary text

### 5. PDF report
- `src/lib/intel/report-pdf.ts`
  - Cover header text
  - Disclaimer footer
  - Download filename

### 6. Code comments
- `src/lib/intel/data.ts` comment header (non-functional, for consistency)

## What will NOT change
- Archived plan files under `.lovable/plan/`
- Technical identifiers, API keys, chain logic, data models, or RLS policies
- Favicon / README (README has no TRACE-X references)
- URL slug or deployment configuration

## Verification
- Run `bunx tsgo --noEmit` to confirm no TypeScript errors.
- Search the `src/` directory for any remaining "TRACE-X" / "tracex" user-facing strings and fix any stragglers.
- Open the preview to confirm the sidebar logo and page titles show Mudra Trace.
