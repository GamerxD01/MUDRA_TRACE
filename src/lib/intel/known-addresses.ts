import type { EntityType } from "./types";

export interface KnownAddress {
  name: string;
  entityId: string;
  type: EntityType;
  /** how the address behaves in the flow graph */
  role: "hot" | "deposit" | "mixer" | "bridge" | "defi" | "otc";
  /** baseline risk contributed by touching this address */
  risk: number;
  kyc: "STRONG" | "PARTIAL" | "NONE";
}

/**
 * Curated public attribution list. These are widely published addresses
 * (exchange hot wallets, sanctioned mixers, major bridges and routers).
 * Everything not present here is reported as an unattributed cluster.
 */
const RAW: Record<string, KnownAddress> = {};

function add(addresses: string[], info: KnownAddress) {
  for (const a of addresses) RAW[a.toLowerCase()] = info;
}

/* ---------------- Exchanges / VASPs (EVM) ---------------- */

add(
  [
    "0x28c6c06298d514db089934071355e5743bf21d60",
    "0x21a31ee1afc51d94c2efccaa2092ad1028285549",
    "0xdfd5293d8e347dfe59e90efd55b2956a1343963d",
    "0x56eddb7aa87536c09ccc2793473599fd21a8b17f",
    "0x9696f59e4d72e237be84ffd425dcad154bf96976",
    "0x4976a4a02f38326660d17bf34b431dc6e2eb2327",
    "0xf977814e90da44bfa03b6295a0616a897441acec",
    "0xbe0eb53f46cd790cd13851d5eff43d12404d33e8",
    "0x3f5ce5fbfe3e9af3971dd833d26ba9b5c936f0be",
    "0xd551234ae421e3bcba99a0da6d736074f22192ff",
  ],
  { name: "Binance", entityId: "binance", type: "VASP", role: "hot", risk: 20, kyc: "STRONG" },
);

add(
  [
    "0x71660c4005ba85c37ccec55d0c4493e66fe775d3",
    "0x503828976d22510aad0201ac7ec88293211d23da",
    "0xddfabcdc4d8ffc6d5beaf154f18b778f892a0740",
    "0x3cd751e6b0078be393132286c442345e5dc49699",
    "0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43",
    "0xeb2629a2734e272bcc07bda959863f316f4bd4cf",
  ],
  { name: "Coinbase", entityId: "coinbase", type: "VASP", role: "hot", risk: 16, kyc: "STRONG" },
);

add(
  [
    "0x2910543af39aba0cd09dbb2d50200b3e800a63d2",
    "0x0a869d79a7052c7f1b55a8ebabbea3420f0d1e13",
    "0xe853c56864a2ebe4576a807d26fdc4a0ada51919",
    "0xfa52274dd61e1643d2205169732f29114bc240b3",
    "0x267be1c1d684f78cb4f6a176c4911b741e4ffdc0",
  ],
  { name: "Kraken", entityId: "kraken", type: "VASP", role: "hot", risk: 18, kyc: "STRONG" },
);

add(
  [
    "0x6cc5f688a315f3dc28a7781717a9a798a59fda7b",
    "0x236f9f97e0e62388479bf9e5ba4889e46b0273c3",
    "0x5041ed759dd4afc3a72b8192c143f72f4724081a",
    "0xa7efae728d2936e78bda97dc267687568dd593f3",
  ],
  { name: "OKX", entityId: "okx", type: "VASP", role: "hot", risk: 24, kyc: "STRONG" },
);

add(
  [
    "0xf89d7b9c864f589bbf53a82105107622b35eaa40",
    "0xa7a93fd0a276fc1c0197a5b5623ed117786eed06",
    "0x1b3fb4dd9671b9d1e2d34e6ab53106c8b8fe6ea1",
  ],
  { name: "Bybit", entityId: "bybit", type: "VASP", role: "hot", risk: 28, kyc: "PARTIAL" },
);

add(
  [
    "0xab5c66752a9e8167967685f1450532fb96d5d24f",
    "0xe93381fb4c4f14bda253907b18fad305d799241a",
    "0x46340b20830761efd32832a74d7169b29feb9758",
    "0x5c985e89dde482efe97ea9f1950ad149eb73829b",
  ],
  { name: "HTX (Huobi)", entityId: "htx", type: "VASP", role: "hot", risk: 34, kyc: "PARTIAL" },
);

add(
  ["0x0d0707963952f2fba59dd06f2b425ace40b492fe", "0xf60c2ea62edbfe808163751dd0d8693dcb30019c"],
  { name: "Gate.io", entityId: "gateio", type: "VASP", role: "hot", risk: 32, kyc: "PARTIAL" },
);

add(
  ["0x77696bb39917c91a0c3908d577d5e322095425ca", "0x7ef35bb398e0416b81b019fea395219b65c52164"],
  { name: "KuCoin", entityId: "kucoin", type: "VASP", role: "hot", risk: 33, kyc: "PARTIAL" },
);

add(["0xd24400ae8bfebb18ca49be86258a3c749cf46853"], {
  name: "Gemini",
  entityId: "gemini",
  type: "VASP",
  role: "hot",
  risk: 15,
  kyc: "STRONG",
});

add(["0x2b5634c42055806a59e9107ed44d43c426e58258"], {
  name: "KuCoin",
  entityId: "kucoin",
  type: "VASP",
  role: "hot",
  risk: 33,
  kyc: "PARTIAL",
});

/* ---------------- Mixers / sanctioned ---------------- */

add(
  [
    "0x12d66f87a04a9e220743712ce6d9bb1b5616b8fc",
    "0x47ce0c6ed5b0ce3d3a51fdb1c52dc66a7c3c2936",
    "0x910cbd523d972eb0a6f4cae4618ad62622b39dbf",
    "0xa160cdab225685da1d56aa342ad8841c3b53f291",
    "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b",
    "0x722122df12d4e14e13ac3b6895a86e84145b6967",
    "0xdd4c48c0b24039969fc16d1cdf626eab821d3384",
    "0x8589427373d6d84e98730d7795d8f6f8731fda16",
  ],
  { name: "Tornado Cash", entityId: "tornado-cash", type: "Mixer", role: "mixer", risk: 97, kyc: "NONE" },
);

/* ---------------- Bridges ---------------- */

add(
  [
    "0x3ee18b2214aff97000d974cf647e7c347e8fa585",
    "0xa0c68c638235ee32657e8f720a23cec1bfc77c77",
    "0x8484ef722627bf18ca5ae6bcf031c23e6e922b30",
    "0x40ec5b33f54e0e8a33a975908c5ba1c14e5bbbdf",
    "0xf3be1a4a47576208c1592cc027087ce154b00672",
  ],
  { name: "Cross-chain Bridge", entityId: "bridge", type: "Bridge", role: "bridge", risk: 58, kyc: "NONE" },
);

/* ---------------- DeFi routers ---------------- */

add(
  [
    "0x7a250d5630b4cf539739df2c5dacb4c659f2488d",
    "0x68b3465833fb72a70ecdf485e0e4c7bd8665fc45",
    "0xe592427a0aece92de3edee1f18e0157c05861564",
    "0x1111111254eeb25477b68fb85ed929f73a960582",
    "0x11111112542d85b3ef69ae05771c2dccff4faa26",
    "0xdef1c0ded9bec7f1a1670819833240f027b25eff",
  ],
  { name: "DEX Router", entityId: "dex", type: "DeFi", role: "defi", risk: 42, kyc: "NONE" },
);

/* ---------------- Tron ---------------- */

add(
  [
    "TAUN6FwrnwwmaEqYcckffC7wYmbaS6cBiX",
    "TWd4WrZ9wn84f5x1hZhL4DHvk738ns5jwb",
    "TVDGpn4hCSzX1eS3d1WFTHFyxSbcRnZxmn",
    "TNXoiAJ3dct8Fjg4M9fkLFh9S2v9TXc32G",
    "TMuA6YqfCeX8EhbfYEg5y7S4DqzSJireY9",
    "TQrY8tryqsYVnoPZerV6TmDfeHNiVUZQ63",
  ],
  { name: "Binance", entityId: "binance", type: "VASP", role: "hot", risk: 20, kyc: "STRONG" },
);

add(["THPvaUhoh2Qn2y9THCZML3H815hhFhn5YC", "TSSMHYeV2uE9qYH95DqyoCuNCzEL1NvU3S"], {
  name: "HTX (Huobi)",
  entityId: "htx",
  type: "VASP",
  role: "hot",
  risk: 34,
  kyc: "PARTIAL",
});

add(["TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"], {
  name: "Tether USDT (TRC-20 contract)",
  entityId: "tether",
  type: "Custodial Wallet",
  role: "defi",
  risk: 10,
  kyc: "STRONG",
});

add(["TXFBqBbqJommqZf7BV8NNYzePh97UmJodJ", "TJDENsfBJs4RFETt1X1W8wMDc8M5XnJhCe"], {
  name: "Poloniex",
  entityId: "poloniex",
  type: "VASP",
  role: "hot",
  risk: 36,
  kyc: "PARTIAL",
});

export const KNOWN_ADDRESSES = RAW;

export function lookupKnown(address: string): KnownAddress | undefined {
  return RAW[address.toLowerCase()];
}

export const KNOWN_ADDRESS_COUNT = Object.keys(RAW).length;
