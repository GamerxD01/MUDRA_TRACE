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
