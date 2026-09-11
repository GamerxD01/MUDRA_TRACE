# Rebrand TRACE-X → Mudra Trace

## Goal
Replace every user-facing occurrence of "TRACE-X" with "Mudra Trace" and add the uploaded rupee (₹) logo as the brand mark, while keeping all functionality intact and preserving the existing dark visual style.

## Logo handling
The uploaded logo is a black ₹ symbol on a white background, but the app is a dark-themed interface. So:
1. Edit the uploaded image to a light/white ₹ symbol on a transparent background (fits the dark sidebar).
2. Save the processed mark as `src/assets/mudra-logo.png` (CDN asset if preferred).
3. Derive a square favicon from the same mark into `public/favicon.png` and update `src/routes/__root.tsx` head links (remove the old `favicon.ico`).

## What will change

### 1. Global shell branding
- `src/components/layout/AppShell.tsx`
  - Sidebar logo: replace the `Network` icon tile with the ₹ logo image
  - Logo text: `TRACE-X` → `MUDRA TRACE`
  - Internal command-palette event: `tracex:open-palette` → `mudra:open-palette` (and its listeners)
  - Subtitle/tagline stays "VASP Attribution Engine"

### 2. Root `<head>` metadata
- `src/routes/__root.tsx`
  - `title`, `author`, `og:title`, `og:description`
  - Favicon link updated to the ₹ mark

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
- README (it has no TRACE-X references)
- URL slug or deployment configuration

## Verification
- Run `bunx tsgo --noEmit` to confirm no TypeScript errors.
- Search the `src/` directory for any remaining "TRACE-X" / "tracex" user-facing strings and fix any stragglers.
- Open the preview to confirm the sidebar logo (₹ mark + Mudra Trace) and page titles show the new brand.
