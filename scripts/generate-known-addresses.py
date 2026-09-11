import json, re, collections

accounts = json.load(open('/tmp/accounts.json'))

# entity prefix -> (display name, entityId, type, role, risk, kyc)
E = [
    ("binance us", "Binance.US", "binanceus", "VASP", 22, "STRONG"),
    ("binance", "Binance", "binance", "VASP", 20, "STRONG"),
    ("coinbase", "Coinbase", "coinbase", "VASP", 16, "STRONG"),
    ("kraken", "Kraken", "kraken", "VASP", 18, "STRONG"),
    ("okx", "OKX", "okx", "VASP", 24, "STRONG"),
    ("bybit", "Bybit", "bybit", "VASP", 28, "PARTIAL"),
    ("htx", "HTX (Huobi)", "htx", "VASP", 34, "PARTIAL"),
    ("huobi", "HTX (Huobi)", "htx", "VASP", 34, "PARTIAL"),
    ("gate.io", "Gate.io", "gateio", "VASP", 32, "PARTIAL"),
    ("kucoin", "KuCoin", "kucoin", "VASP", 33, "PARTIAL"),
    ("gemini", "Gemini", "gemini", "VASP", 15, "STRONG"),
    ("crypto.com", "Crypto.com", "cryptocom", "VASP", 20, "STRONG"),
    ("bitfinex", "Bitfinex", "bitfinex", "VASP", 26, "PARTIAL"),
    ("bitstamp", "Bitstamp", "bitstamp", "VASP", 18, "STRONG"),
    ("mexc", "MEXC", "mexc", "VASP", 38, "PARTIAL"),
    ("upbit", "Upbit", "upbit", "VASP", 20, "STRONG"),
    ("bithumb", "Bithumb", "bithumb", "VASP", 22, "STRONG"),
    ("korbit", "Korbit", "korbit", "VASP", 22, "STRONG"),
    ("coinone", "Coinone", "coinone", "VASP", 24, "STRONG"),
    ("deribit", "Deribit", "deribit", "VASP", 30, "PARTIAL"),
    ("bitmex", "BitMEX", "bitmex", "VASP", 32, "PARTIAL"),
    ("bitget", "Bitget", "bitget", "VASP", 36, "PARTIAL"),
    ("lbank", "LBank", "lbank", "VASP", 42, "NONE"),
    ("whitebit", "WhiteBIT", "whitebit", "VASP", 34, "PARTIAL"),
    ("bingx", "BingX", "bingx", "VASP", 38, "PARTIAL"),
    ("phemex", "Phemex", "phemex", "VASP", 38, "PARTIAL"),
    ("xt.com", "XT.com", "xtcom", "VASP", 44, "NONE"),
    ("coinex", "CoinEx", "coinex", "VASP", 40, "PARTIAL"),
    ("btcturk", "BtcTurk", "btcturk", "VASP", 26, "STRONG"),
    ("paribu", "Paribu", "paribu", "VASP", 28, "STRONG"),
    ("luno", "Luno", "luno", "VASP", 24, "STRONG"),
    ("bitso", "Bitso", "bitso", "VASP", 24, "STRONG"),
    ("robinhood", "Robinhood", "robinhood", "VASP", 18, "STRONG"),
    ("revolut", "Revolut", "revolut", "VASP", 18, "STRONG"),
    ("nexo", "Nexo", "nexo", "VASP", 30, "PARTIAL"),
    ("bitrue", "Bitrue", "bitrue", "VASP", 40, "PARTIAL"),
    ("poloniex", "Poloniex", "poloniex", "VASP", 36, "PARTIAL"),
    ("bitflyer", "bitFlyer", "bitflyer", "VASP", 20, "STRONG"),
    ("coincheck", "Coincheck", "coincheck", "VASP", 24, "STRONG"),
    ("indodax", "Indodax", "indodax", "VASP", 30, "PARTIAL"),
    ("bitmart", "BitMart", "bitmart", "VASP", 42, "PARTIAL"),
    ("digifinex", "DigiFinex", "digifinex", "VASP", 42, "PARTIAL"),
    ("hotbit", "Hotbit", "hotbit", "VASP", 46, "NONE"),
    ("bitvavo", "Bitvavo", "bitvavo", "VASP", 20, "STRONG"),
    ("bitpanda", "Bitpanda", "bitpanda", "VASP", 20, "STRONG"),
    ("swissborg", "SwissBorg", "swissborg", "VASP", 24, "STRONG"),
    ("okcoin", "OKCoin", "okcoin", "VASP", 26, "STRONG"),
    ("ftx", "FTX (defunct)", "ftx", "VASP", 48, "PARTIAL"),
    ("celsius", "Celsius (defunct)", "celsius", "VASP", 46, "PARTIAL"),
    # India
    ("wazirx", "WazirX (India)", "wazirx", "VASP", 30, "STRONG"),
    ("coindcx", "CoinDCX (India)", "coindcx", "VASP", 26, "STRONG"),
    ("bitbns", "Bitbns (India)", "bitbns", "VASP", 30, "STRONG"),
    ("zebpay", "ZebPay (India)", "zebpay", "VASP", 28, "STRONG"),
    ("unocoin", "Unocoin (India)", "unocoin", "VASP", 28, "STRONG"),
    ("coinswitch", "CoinSwitch (India)", "coinswitch", "VASP", 28, "STRONG"),
    ("giottus", "Giottus (India)", "giottus", "VASP", 30, "STRONG"),
    ("mudrex", "Mudrex (India)", "mudrex", "VASP", 30, "STRONG"),
    ("buyucoin", "BuyUcoin (India)", "buyucoin", "VASP", 32, "PARTIAL"),
    # payments / on-ramps
    ("moonpay", "MoonPay", "moonpay", "VASP", 22, "STRONG"),
    ("transak", "Transak", "transak", "VASP", 22, "STRONG"),
    ("banxa", "Banxa", "banxa", "VASP", 24, "STRONG"),
    ("bitpay", "BitPay", "bitpay", "VASP", 24, "STRONG"),
    # OTC desks
    ("wintermute", "Wintermute (OTC)", "wintermute", "OTC", 34, "PARTIAL"),
    ("cumberland", "Cumberland (OTC)", "cumberland", "OTC", 32, "PARTIAL"),
    # stablecoin issuers
    ("tether", "Tether Treasury", "tether", "Custodial Wallet", 12, "STRONG"),
    ("circle", "Circle / USDC", "circle", "Custodial Wallet", 12, "STRONG"),
    # mixers & no-KYC swap services
    ("tornado.cash", "Tornado Cash", "tornado-cash", "Mixer", 97, "NONE"),
    ("fixedfloat", "FixedFloat (no-KYC swap)", "fixedfloat", "Mixer", 78, "NONE"),
    ("changenow", "ChangeNOW (no-KYC swap)", "changenow", "Mixer", 70, "NONE"),
    ("sideshift", "SideShift (no-KYC swap)", "sideshift", "Mixer", 72, "NONE"),
    ("simpleswap", "SimpleSwap (no-KYC swap)", "simpleswap", "Mixer", 70, "NONE"),
    # bridges
    ("wormhole", "Wormhole Bridge", "wormhole", "Bridge", 55, "NONE"),
    ("stargate", "Stargate Bridge", "stargate", "Bridge", 52, "NONE"),
    ("multichain", "Multichain (Anyswap) Bridge", "multichain", "Bridge", 66, "NONE"),
    ("across", "Across Bridge", "across", "Bridge", 52, "NONE"),
    ("synapse", "Synapse Bridge", "synapse", "Bridge", 54, "NONE"),
    ("hop protocol", "Hop Bridge", "hop", "Bridge", 52, "NONE"),
    ("celer", "Celer cBridge", "celer", "Bridge", 54, "NONE"),
    ("arbitrum", "Arbitrum Bridge", "arbitrumbridge", "Bridge", 40, "NONE"),
    ("optimism", "Optimism Gateway", "optimismbridge", "Bridge", 40, "NONE"),
    ("polygon", "Polygon PoS Bridge", "polygonbridge", "Bridge", 40, "NONE"),
    # DeFi routers
    ("uniswap", "Uniswap Router", "uniswap", "DeFi", 38, "NONE"),
    ("pancakeswap", "PancakeSwap Router", "pancakeswap", "DeFi", 40, "NONE"),
    ("sushiswap", "SushiSwap Router", "sushiswap", "DeFi", 40, "NONE"),
    ("1inch", "1inch Router", "1inch", "DeFi", 38, "NONE"),
    ("0x", "0x Protocol Router", "0x", "DeFi", 38, "NONE"),
    ("curve.fi", "Curve Router", "curve", "DeFi", 36, "NONE"),
]

CAP = 600           # per entity+role cap keeps the bundle bounded
DEPOSIT_CAP = 400

out = {}
counts = collections.Counter()

def match(nt):
    low = nt.lower()
    for prefix, name, eid, etype, risk, kyc in E:
        if low == prefix or low.startswith(prefix + " ") or low.startswith(prefix + ":"):
            return (name, eid, etype, risk, kyc)
    return None

for a in accounts:
    nt = (a.get('nameTag') or '').strip()
    if not nt:
        continue
    m = match(nt)
    if not m:
        continue
    name, eid, etype, risk, kyc = m
    low = nt.lower()
    if etype == 'Mixer':
        role = 'mixer'
    elif etype == 'Bridge':
        role = 'bridge'
    elif etype == 'DeFi':
        role = 'defi'
    elif etype == 'OTC':
        role = 'otc'
    elif ' dep' in low or 'deposit' in low:
        role = 'deposit'
    else:
        role = 'hot'
    key = (eid, role)
    cap = DEPOSIT_CAP if role == 'deposit' else CAP
    if counts[key] >= cap:
        continue
    counts[key] += 1
    addr = a['address'].lower()
    if addr in out:
        continue
    out[addr] = (name, eid, etype, role, risk, kyc, nt)

# group addresses by identical metadata for compact output
groups = collections.OrderedDict()
for addr, meta in out.items():
    k = meta[:6]
    groups.setdefault(k, []).append(addr)

lines = []
lines.append('/* eslint-disable */')
lines.append('// AUTO-GENERATED — do not edit by hand.')
lines.append('// Source: Etherscan public name tags aggregated by github.com/dawsbot/eth-labels')
lines.append('// (data/json/accounts.json, chains: Ethereum, BNB Chain, Base, Arbitrum, Optimism,')
lines.append('// Avalanche, Celo, Gnosis). Regenerated with scripts/generate-known-addresses.py.')
lines.append('import type { KnownAddressGroup } from "./known-addresses-types";')
lines.append('')
lines.append('export const LABELLED_GROUPS: KnownAddressGroup[] = [')
for (name, eid, etype, role, risk, kyc), addrs in groups.items():
    lines.append('  {')
    lines.append(f'    info: {{ name: {json.dumps(name)}, entityId: {json.dumps(eid)}, type: {json.dumps(etype)}, role: {json.dumps(role)}, risk: {risk}, kyc: {json.dumps(kyc)} }},')
    lines.append('    addresses: [' + ','.join(json.dumps(a) for a in addrs) + '],')
    lines.append('  },')
lines.append('];')
lines.append('')

open('/dev-server/src/lib/intel/known-addresses.generated.ts', 'w').write('\n'.join(lines))
print('addresses', len(out), 'groups', len(groups))
print(counts.most_common(20))
