import csv, re, json, urllib.request, collections

# 1) Names from the OFAC SDN publication (remarks carry "Digital Currency Address - XXX <addr>")
named = {}
rows = list(csv.reader(open('/tmp/sdn.csv', encoding='latin-1')))
for r in rows:
    if len(r) < 12:
        continue
    name = r[1].strip()
    for _asset, addr in re.findall(r'Digital Currency Address - (\w+)\s+([A-Za-z0-9]+)', r[11]):
        named[addr.lower()] = name

# 2) Full address lists maintained from the same SDN source
allsets = {}
for sym in ["ETH", "BSC", "XBT", "TRX", "SOL", "USDT", "USDC", "ARB", "ETC", "LTC", "BCH"]:
    url = f"https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_{sym}.json"
    try:
        data = json.loads(urllib.request.urlopen(url, timeout=60).read())
    except Exception as e:
        print('skip', sym, e); continue
    allsets[sym] = data

RANSOMWARE = ["LOCKBIT", "CONTI", "TRICKBOT", "RYUK", "REVIL", "POLYANIN", "VASINSKYI", "EVIL CORP", "YAKUBETS", "WIZARD SPIDER"]
DARKNET = ["HYDRA", "GARANTEX", "BLENDER", "SINBAD", "CHATEX", "SUEX", "BITZLATO", "MARKET", "TORNADO"]
TERROR = ["ISIL", "HAMAS", "HIZBALLAH", "AL-QASSAM", "AL-QA'IDA", "QODS", "IRGC", "TERROR", "JAMAL", "MARKAZI", "IRAN"]
DPRK = ["LAZARUS", "KOREA", "SIM, HYON", "KIM, SANG", "CHEIL", "PYONGYANG", "RECONNAISSANCE"]
FRAUD = ["SCAM", "FRAUD", "PONZI", "SECONDEYE"]


def classify(name: str):
    up = (name or "").upper()
    if any(k in up for k in RANSOMWARE):
        return ("Ransomware", 98, "ransomware")
    if any(k in up for k in DPRK):
        return ("Sanctioned", 99, "DPRK-linked (sanctioned)")
    if any(k in up for k in TERROR):
        return ("Sanctioned", 99, "terrorism-financing designation")
    if any(k in up for k in DARKNET):
        return ("Darknet", 97, "darknet / illicit service")
    if any(k in up for k in FRAUD):
        return ("Scam", 95, "fraud network")
    return ("Sanctioned", 96, "OFAC SDN designation")


records = {}
for sym, addrs in allsets.items():
    for a in addrs:
        low = a.lower()
        name = named.get(low)
        etype, risk, note = classify(name or "")
        label = f"{name} (OFAC SDN)" if name else "OFAC sanctioned address"
        records[low] = (label, etype, risk, note)

# also include named addresses that the lists may not cover (e.g. XMR excluded)
for low, name in named.items():
    if low in records:
        continue
    if not re.fullmatch(r'(0x[0-9a-f]{40}|[a-z0-9]{25,64})', low):
        continue
    etype, risk, note = classify(name)
    records[low] = (f"{name} (OFAC SDN)", etype, risk, note)

# 3) Supplemental: OFAC-designated smart contracts that the per-asset JSON lists
# omit because the SDN remarks carry them as contract addresses rather than
# "Digital Currency Address" entries. Tornado Cash (designated 2022-08-08,
# re-designated with the DPRK/Lazarus nexus 2022-11-08) is the most cited gap.
SUPPLEMENTAL = {
    (
        "Tornado Cash (OFAC SDN)",
        "Mixer",
        99,
        "OFAC SDN designation 2022-08-08 / 2022-11-08 — sanctioned mixer, router, pool contracts and relayers",
    ): [
        "0x8589427373d6d84e98730d7795d8f6f8731fda16",
        "0x722122df12d4e14e13ac3b6895a86e84145b6967",
        "0xdd4c48c0b24039969fc16d1cdf626eab821d3384",
        "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b",
        "0xd96f2b1c14db8458374d9aca76e26c3d18364307",
        "0x4736dcf1b7a3d580672cce6e7c65cd5cc9cfba9d",
        "0xd4b88df4d29f5cedd6857912842cff3b20c8cfa3",
        "0x910cbd523d972eb0a6f4cae4618ad62622b39dbf",
        "0xa160cdab225685da1d56aa342ad8841c3b53f291",
        "0xfd8610d20aa15b7b2e3be39b396a1bc3516c7144",
        "0xf60dd140cff0706bae9cd734ac3ae76ad9ebc32a",
        "0x22aaa7720ddd5388a3c0a3333430953c68f1849b",
        "0xba214c1c1928a32bffe790263e38b4af9bfcd659",
        "0xb1c8094b234dce6e03f10a5b673c1d8c69739a00",
        "0x527653ea119f3e6a1f5bd18fbf4714081d7b31ce",
        "0x58e8dcc13be9780fc42e8723d8ead4cf46943df2",
        "0xd691f27f38b395864ea86cfc7253969b409c362d",
        "0xaeaac358560e11f52454d997aaff2c5731b6f8a6",
        "0x1356c899d8c9467c7f71c195612f8a395abf2f0a",
        "0xa60c772958a3ed56c1f15dd055ba37ac8e523a0d",
        "0x169ad27a470d064dede56a2d3ff727986b15d52b",
        "0x0836222f2b2b24a3f36f98668ed8f0b38d1a872f",
        "0xf67721a2d8f736e75a49fdd7fad2e31d8676542a",
        "0x9ad122c22b14202b4490edaf288fdb3c7cb3ff5e",
        "0x905b63fff465b9ffbf41dea908ceb12478ec7601",
        "0x07687e702b410fa43f4cb4af7fa097918ffd2730",
        "0x94a1b5cdb22c43faab4abeb5c74999895464ddaf",
        "0xb541fc07bc7619fd4062a54d96268525cbc6ffef",
        "0x12d66f87a04a9e220743712ce6d9bb1b5616b8fc",
        "0x47ce0c6ed5b0ce3d3a51fdb1c52dc66a7c3c2936",
        "0x23773e65ed146a459791799d01336db287f25334",
        "0xd21be7248e0197ee08e0c20d4a96debdac3d20af",
        "0x610b717796ad172b316836ac95a2ffad065ceab4",
        "0x178169b423a011fff22b9e3f3abea13414ddd0f1",
        "0xbb93e510bbcd0b7beb5a853875f9ec60275cf498",
        "0x2717c5e28cf931547b621a5dddb772ab6a35b701",
        "0x03893a7c7463ae47d46bc7f091665f1893656003",
        "0xca0840578f57fe71599d29375e16783424023357",
        "0x2f50508a8a3d323b91336fa3ea6ae50e55f32185",
        "0x8281aa6795ade17c8973e1aedca380258bc124f9",
        "0x57b2b8c82f065de8ef5573f9730fc1449b403c9f",
        "0x51142c3a52322aa066b8ce4d5c39e5d3ce2f4b09",
        "0x3cffd56b47b7b41c56258d9c7731abadc360e073",
        "0x098b716b8aaf21512996dc57eb0615e2383e2f96",
        "0xa0e1c89ef1a489c9c7de96311ed5ce5d32c20e4b",
        "0x3cbded43efdaf0fc77b9c55f6fc9988fcc9b757d",
        "0x67d40ee1a85bf4a4bb7ffae16de985e8427b6b45",
        "0x6f1ca141a28907f78ebaa64fb83a9088b02a8352",
        "0x6acdfba02d390b97ac2b2d42a63e85293bcc160e",
        "0x48549a34ae37b12f6a30566245176994e17c6b4a",
        "0x5512d943ed1f7c8a43f3435c85f7ab68b30121b0",
        "0xc455f7fd3e0e12afd51fba5c106909934d8a0e4a",
    ],
}
for meta, addrs in SUPPLEMENTAL.items():
    for a in addrs:
        records[a.lower()] = meta


groups = collections.OrderedDict()
for addr, meta in records.items():
    groups.setdefault(meta, []).append(addr)

lines = [
    '/* eslint-disable */',
    '// AUTO-GENERATED — do not edit by hand.',
    '// Source: US Treasury OFAC SDN list (treasury.gov sdn.csv) plus the maintained',
    '// per-asset extraction at github.com/0xB10C/ofac-sanctioned-digital-currency-addresses.',
    '// Covers ransomware operators, darknet markets, sanctioned mixers/exchanges,',
    '// DPRK-linked and terrorism-financing designations.',
    'import type { SanctionedAddressGroup } from "./known-addresses-types";',
    '',
    'export const SANCTIONED_GROUPS: SanctionedAddressGroup[] = [',
]
for (label, etype, risk, note), addrs in groups.items():
    lines.append('  {')
    lines.append(f'    info: {{ name: {json.dumps(label)}, type: {json.dumps(etype)}, risk: {risk}, note: {json.dumps(note)} }},')
    lines.append('    addresses: [' + ','.join(json.dumps(a) for a in addrs) + '],')
    lines.append('  },')
lines.append('];')
lines.append('')
open('/dev-server/src/lib/intel/sanctioned-addresses.generated.ts', 'w').write('\n'.join(lines))
print('sanctioned', len(records), 'groups', len(groups))
