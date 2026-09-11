import type { EntityType } from "./types";

export type AddressRole =
  | "hot"
  | "deposit"
  | "mixer"
  | "bridge"
  | "defi"
  | "otc"
  | "sanctioned";

export interface KnownAddress {
  name: string;
  entityId: string;
  type: EntityType;
  /** how the address behaves in the flow graph */
  role: AddressRole;
  /** baseline risk contributed by touching this address */
  risk: number;
  kyc: "STRONG" | "PARTIAL" | "NONE";
  /** free-text provenance note, used for sanctioned / threat listings */
  note?: string;
}

export interface KnownAddressGroup {
  info: Omit<KnownAddress, "note">;
  addresses: string[];
}

export interface SanctionedAddressGroup {
  info: { name: string; type: EntityType; risk: number; note: string };
  addresses: string[];
}
