import { createFileRoute } from "@tanstack/react-router";
import { PageHeader } from "@/components/intel/primitives";
import { BulkIntake } from "@/components/intel/BulkIntake";

export const Route = createFileRoute("/bulk")({
  head: () => ({
    meta: [
      { title: "Bulk Wallet Intake — Mudra Trace" },
      {
        name: "description",
        content:
          "Feed an entire seizure list of wallet addresses into Mudra Trace, trace them against live chain data and open a case for each.",
      },
      { property: "og:title", content: "Mudra Trace Bulk Wallet Intake" },
      {
        property: "og:description",
        content: "Trace dozens of suspect wallets in one batch with live chain data and VASP attribution.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: BulkPage,
});

function BulkPage() {
  return (
    <>
      <PageHeader
        eyebrow="Intake"
        title="Bulk Wallet Intake"
        description="Paste or upload a list of suspect wallet addresses from an FIR annexure, seizure memo or exchange response. Each address is traced against live chain data and opened as its own case in the shared workspace."
      />
      <BulkIntake />
    </>
  );
}
