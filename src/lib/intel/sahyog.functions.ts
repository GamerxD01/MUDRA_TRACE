import { createServerFn } from "@tanstack/react-start";

export interface SahyogPacket {
  requestId: string;
  caseId: string;
  /** Only DISCLOSURE (Sec. 94 BNSS) packets are actually transmitted via
   *  SAHYOG — see VaspRequest for why ATTACHMENT and CERTIFICATE are not. */
  kind: "DISCLOSURE" | "ATTACHMENT" | "CERTIFICATE";
  vasp: string;
  depositAddress: string;
  subjectWallet: string;
  chain: string;
  amountUsd: number;
  txHashes: string[];
  legalReference: string;
  reason: string;
  requestedInformation: string;
  officer: string;
  attributionConfidence: number | null;
}

export interface SahyogResult {
  delivered: boolean;
  reference: string | null;
  message: string;
}

/**
 * Transmits a lawful disclosure/freeze packet to the SAHYOG portal endpoint.
 * The endpoint and credential are supplied as project secrets; when they are
 * absent the packet is returned as export-only so nothing is faked.
 */
export const submitToSahyog = createServerFn({ method: "POST" })
  .validator((input: SahyogPacket) => {
    if (!input?.caseId || !input?.vasp) throw new Error("Incomplete request packet");
    return input;
  })
  .handler(async ({ data }): Promise<SahyogResult> => {
    const url = process.env["SAHYOG_API_URL"];
    const key = process.env["SAHYOG_API_KEY"];
    if (!url) {
      return {
        delivered: false,
        reference: null,
        message:
          "No SAHYOG endpoint is configured on this deployment. The packet is ready for export and manual upload.",
      };
    }
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(key ? { authorization: `Bearer ${key}` } : {}),
        },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await res.text();
      if (!res.ok) {
        return {
          delivered: false,
          reference: null,
          message: `SAHYOG rejected the packet (${res.status}): ${text.slice(0, 200)}`,
        };
      }
      let reference: string | null = null;
      try {
        reference = (JSON.parse(text) as { reference?: string }).reference ?? null;
      } catch {
        reference = text.trim().slice(0, 64) || null;
      }
      return { delivered: true, reference, message: "Packet accepted by SAHYOG." };
    } catch (e) {
      return {
        delivered: false,
        reference: null,
        message: e instanceof Error ? e.message : "SAHYOG transmission failed",
      };
    }
  });
