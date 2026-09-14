#!/usr/bin/env python3
"""Build the compact runtime VASP registry from pinned public datasets.

Internal build tool only: it never runs in the investigator interface. It does
not infer addresses; malformed, unnamed, generic, and unrelated labels are
excluded. Existing curated threat/bridge/mixer records retain runtime priority.
"""
import collections, csv, hashlib, io, json, re, urllib.request
from dataclasses import dataclass

TODAY = "2026-09-11"
OUTPUT = "/dev-server/src/lib/intel/known-addresses.generated.ts"
SOURCES = {
 "daws": ("dawsbot/eth-labels (Etherscan-family public tags)", "high", "https://raw.githubusercontent.com/dawsbot/eth-labels/3a9e42dd8e68c9fba78de8d1cb2c8e60ec34f73e/data/csv/accounts.csv"),
 "sol": ("ImMike/crypto-wallet-address-labels (Solana CEX labels)", "medium", "https://raw.githubusercontent.com/ImMike/crypto-wallet-address-labels/ba96d497075fe25d98100eefba85b3e9ce7aada0/datasets/solana-wallet-and-program-labels/solana_cex_labels.csv"),
 "multi": ("ImMike/crypto-wallet-address-labels (multi-chain labels)", "medium", "https://raw.githubusercontent.com/ImMike/crypto-wallet-address-labels/ba96d497075fe25d98100eefba85b3e9ce7aada0/datasets/multi-chain-crypto-address-labels/BTC_ETH_BCH.json"),
 "eth": ("ImMike/crypto-wallet-address-labels (Ethereum exchange labels)", "medium", "https://raw.githubusercontent.com/ImMike/crypto-wallet-address-labels/ba96d497075fe25d98100eefba85b3e9ce7aada0/datasets/ethereum-exchange-and-dex-labels/exchange.csv"),
}
# canonical name: display name, risk, KYC. These are entity metadata, never address claims.
VASP = {
 "binance":("Binance",20,"STRONG"),"binance us":("Binance.US",22,"STRONG"),"coinbase":("Coinbase",16,"STRONG"),"coinbase prime":("Coinbase Prime",16,"STRONG"),
 "kraken":("Kraken",18,"STRONG"),"okx":("OKX",24,"STRONG"),"okex":("OKX",24,"STRONG"),"bybit":("Bybit",28,"PARTIAL"),"htx":("HTX (Huobi)",34,"PARTIAL"),"huobi":("HTX (Huobi)",34,"PARTIAL"),
 "gate":("Gate.io",32,"PARTIAL"),"gate.io":("Gate.io",32,"PARTIAL"),"kucoin":("KuCoin",33,"PARTIAL"),"gemini":("Gemini",15,"STRONG"),"crypto.com":("Crypto.com",20,"STRONG"),
 "bitfinex":("Bitfinex",26,"PARTIAL"),"bitstamp":("Bitstamp",18,"STRONG"),"mexc":("MEXC",38,"PARTIAL"),"upbit":("Upbit",20,"STRONG"),"bithumb":("Bithumb",22,"STRONG"),
 "korbit":("Korbit",22,"STRONG"),"coinone":("Coinone",24,"STRONG"),"deribit":("Deribit",30,"PARTIAL"),"bitmex":("BitMEX",32,"PARTIAL"),"bitget":("Bitget",36,"PARTIAL"),
 "lbank":("LBank",42,"NONE"),"whitebit":("WhiteBIT",34,"PARTIAL"),"bingx":("BingX",38,"PARTIAL"),"phemex":("Phemex",38,"PARTIAL"),"xt.com":("XT.com",44,"NONE"),
 "coinex":("CoinEx",40,"PARTIAL"),"btcturk":("BtcTurk",26,"STRONG"),"paribu":("Paribu",28,"STRONG"),"luno":("Luno",24,"STRONG"),"bitso":("Bitso",24,"STRONG"),
 "robinhood":("Robinhood",18,"STRONG"),"revolut":("Revolut",18,"STRONG"),"nexo":("Nexo",30,"PARTIAL"),"bitrue":("Bitrue",40,"PARTIAL"),"poloniex":("Poloniex",36,"PARTIAL"),
 "bitflyer":("bitFlyer",20,"STRONG"),"coincheck":("Coincheck",24,"STRONG"),"indodax":("Indodax",30,"PARTIAL"),"bitmart":("BitMart",42,"PARTIAL"),"digifinex":("DigiFinex",42,"PARTIAL"),
 "hotbit":("Hotbit",46,"NONE"),"bitvavo":("Bitvavo",20,"STRONG"),"bitpanda":("Bitpanda",20,"STRONG"),"swissborg":("SwissBorg",24,"STRONG"),"okcoin":("OKCoin",26,"STRONG"),
 "ftx":("FTX (defunct)",48,"PARTIAL"),"ftx.us":("FTX.US (defunct)",48,"PARTIAL"),"celsius":("Celsius (defunct)",46,"PARTIAL"),"celsius network":("Celsius (defunct)",46,"PARTIAL"),
 "bittrex":("Bittrex (defunct)",36,"PARTIAL"),"hitbtc":("HitBTC",42,"PARTIAL"),"bitgo":("BitGo",20,"STRONG"),"bitkub":("Bitkub",26,"STRONG"),"bitpay":("BitPay",24,"STRONG"),
 "paxos":("Paxos",16,"STRONG"),"ceffu":("Ceffu",20,"STRONG"),"ascendex":("AscendEX",36,"PARTIAL"),"tokocrypto":("Tokocrypto",28,"STRONG"),"coinmetro":("CoinMetro",28,"STRONG"),
 "coinhako":("Coinhako",26,"STRONG"),"bitopro":("BitoPro",30,"PARTIAL"),"coins.ph":("Coins.ph",24,"STRONG"),"coinsquare":("Coinsquare",24,"STRONG"),"coinspot":("CoinSpot",24,"STRONG"),
 "backpack exchange":("Backpack Exchange",30,"PARTIAL"),"circle":("Circle",12,"STRONG"),"wazirx":("WazirX (India)",30,"STRONG"),"coindcx":("CoinDCX (India)",26,"STRONG"),
 "bitbns":("Bitbns (India)",30,"STRONG"),"zebpay":("ZebPay (India)",28,"STRONG"),"unocoin":("Unocoin (India)",28,"STRONG"),"coinswitch":("CoinSwitch (India)",28,"STRONG"),
 "giottus":("Giottus (India)",30,"STRONG"),"mudrex":("Mudrex (India)",30,"STRONG"),"buyucoin":("BuyUcoin (India)",32,"PARTIAL"),"delta exchange":("Delta Exchange",30,"PARTIAL"),
 "moonpay":("MoonPay",22,"STRONG"),"transak":("Transak",22,"STRONG"),"banxa":("Banxa",24,"STRONG"),"anchorage digital":("Anchorage Digital",16,"STRONG"),"copper":("Copper",20,"STRONG"),
 "cobo":("Cobo",28,"PARTIAL"),"wintermute":("Wintermute",34,"PARTIAL"),"cumberland":("Cumberland",32,"PARTIAL"),
}
# Non-exchange service entities: canonical name -> display, risk, KYC, graph role, entity type.
# Hand-written entity metadata only; addresses still come solely from the pinned datasets.
ENTITY = {
 # payment processors / fiat on-ramps
 "coinpayments":("CoinPayments",30,"PARTIAL","hot","VASP"),"simplex":("Simplex",22,"STRONG","hot","VASP"),
 "ramp network":("Ramp Network",22,"STRONG","hot","VASP"),"mercuryo":("Mercuryo",24,"STRONG","hot","VASP"),
 "wyre":("Wyre",26,"STRONG","hot","VASP"),"nowpayments":("NOWPayments",34,"PARTIAL","hot","VASP"),
 "alchemy pay":("Alchemy Pay",30,"PARTIAL","hot","VASP"),"coingate":("CoinGate",28,"STRONG","hot","VASP"),
 # bridges
 "wormhole":("Wormhole Bridge",36,"NONE","bridge","Bridge"),"multichain":("Multichain Bridge",44,"NONE","bridge","Bridge"),
 "anyswap":("Multichain Bridge",44,"NONE","bridge","Bridge"),"polygon bridge":("Polygon Bridge",28,"NONE","bridge","Bridge"),
 "arbitrum bridge":("Arbitrum Bridge",26,"NONE","bridge","Bridge"),"optimism gateway":("Optimism Gateway",26,"NONE","bridge","Bridge"),
 "stargate":("Stargate Bridge",32,"NONE","bridge","Bridge"),"hop protocol":("Hop Protocol",32,"NONE","bridge","Bridge"),
 "synapse":("Synapse Bridge",34,"NONE","bridge","Bridge"),"celer":("Celer cBridge",34,"NONE","bridge","Bridge"),
 "across protocol":("Across Protocol",30,"NONE","bridge","Bridge"),"orbiter finance":("Orbiter Finance",36,"NONE","bridge","Bridge"),
 "avalanche bridge":("Avalanche Bridge",28,"NONE","bridge","Bridge"),"ronin bridge":("Ronin Bridge",34,"NONE","bridge","Bridge"),
 # OTC desks / market makers
 "gsr":("GSR Markets",32,"PARTIAL","otc","VASP"),"b2c2":("B2C2",28,"STRONG","otc","VASP"),
 "genesis trading":("Genesis Trading",30,"STRONG","otc","VASP"),"jump trading":("Jump Trading",30,"PARTIAL","otc","VASP"),
 "alameda research":("Alameda Research (defunct)",48,"NONE","otc","VASP"),"amber group":("Amber Group",32,"PARTIAL","otc","VASP"),
 "qcp capital":("QCP Capital",32,"PARTIAL","otc","VASP"),"flow traders":("Flow Traders",26,"STRONG","otc","VASP"),
 # custodians
 "fireblocks":("Fireblocks",18,"STRONG","hot","Custodial Wallet"),"komainu":("Komainu",18,"STRONG","hot","Custodial Wallet"),
 "zodia custody":("Zodia Custody",18,"STRONG","hot","Custodial Wallet"),"hex trust":("Hex Trust",20,"STRONG","hot","Custodial Wallet"),
 "bitgo trust":("BitGo Trust",20,"STRONG","hot","Custodial Wallet"),"liminal custody":("Liminal Custody",22,"STRONG","hot","Custodial Wallet"),
}
# Roles that carry entity metadata but must never claim a sanctions designation.
MAX_PER_GROUP = 1500  # long deposit-wallet tails are capped; every distinct entity is kept
CHAIN_ID={"1":"Ethereum","56":"BNB Chain","137":"Polygon"}; B58="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
def fetch(url): return urllib.request.urlopen(urllib.request.Request(url,headers={"User-Agent":"Mudra-Trace-builder"}),timeout=180).read().decode("utf-8-sig")
def b58(s):
 n=0
 for c in s:
  if c not in B58:return b""
  n=n*58+B58.index(c)
 return b"\0"*(len(s)-len(s.lstrip("1")))+(n.to_bytes((n.bit_length()+7)//8,"big") if n else b"")
def valid_evm(a): return bool(re.fullmatch(r"0x[0-9a-fA-F]{40}",a))
def valid_sol(a): return 32<=len(a)<=44 and len(b58(a))==32
def valid_btc(a):
 if a.startswith(("1","3")):
  raw=b58(a); return len(raw)==25 and hashlib.sha256(hashlib.sha256(raw[:-4]).digest()).digest()[:4]==raw[-4:]
 if a.lower()!=a and a.upper()!=a:return False
 a=a.lower()
 if not a.startswith("bc1") or len(a)>90:return False
 chars="qpzry9x8gf2tvdw0s3jn54khce6mua7l"
 try: vals=[chars.index(c) for c in a[a.rfind("1")+1:]]
 except ValueError:return False
 chk=1
 for v in [3,3,0]+vals:
  top=chk>>25;chk=((chk&0x1ffffff)<<5)^v
  for i,g in enumerate([0x3b6a57b2,0x26508e6d,0x1ea119fa,0x3d4233dd,0x2a1462b3]):
   if(top>>i)&1:chk^=g
 return chk in (1,0x2bc830a3)
def slug(s):return re.sub(r"[^a-z0-9]","",s.lower())
def entity_key(raw):
 s=raw.strip().lower().replace("huobi global","huobi")
 s=re.sub(r"\s*:\s*.*$","",s);s=re.sub(r"\s+(?:deposit(?: wallet)?|dep|hot|cold|wallet|exchange|account|intermediary|funder)(?:\s+\d+)?$","",s)
 s=re.sub(r"\s+\d+$","",s).strip(" -_")
 for key in sorted(list(VASP)+list(ENTITY),key=len,reverse=True):
  if s==key or s.startswith(key+" "):return key
 return None
@dataclass(frozen=True)
class Meta: chain:str;name:str;eid:str;role:str;etype:str;risk:int;kyc:str;source:str;confidence:str
records={};conflicts=[]
def resolve(key,role):
 """Entity metadata for a matched label. ENTITY wins over the exchange table and fixes its own role/type."""
 if key in ENTITY:
  display,risk,kyc,erole,etype=ENTITY[key];return display,risk,kyc,erole,etype
 display,risk,kyc=VASP[key];return display,risk,kyc,("deposit" if role=="deposit" else "hot"),"VASP"
def add(address,chain,raw_name,role,source_key):
 address=address.strip();key=entity_key(raw_name)
 valid=valid_evm(address) if chain in ("Ethereum","BNB Chain","Polygon") else valid_sol(address) if chain=="Solana" else valid_btc(address)
 if not valid or not key:return
 display,risk,kyc,frole,etype=resolve(key,role);source,confidence,_=SOURCES[source_key]
 meta=Meta(chain,display,slug(key),frole,etype,risk,kyc,source,confidence);identity=(chain,address.lower())
 old=records.get(identity)
 if old and (old.eid!=meta.eid or old.role!=meta.role):conflicts.append((identity,old,meta));return
 records.setdefault(identity,meta)
for row in csv.DictReader(io.StringIO(fetch(SOURCES["daws"][2]))):
 chain=CHAIN_ID.get(row.get("chainId",""));label=(row.get("label") or "").lower();tag=(row.get("nameTag") or "").strip()
 key=entity_key(tag) or (label if label in VASP or label in ENTITY else None)
 if not chain or not key:continue
 if not (label in VASP or label in ENTITY or key in ENTITY or label in {"exchange","hot-wallet","cold-wallet","otc","fiat-gateway","bridge","payments"}):continue
 add(row.get("address",""),chain,key,"deposit" if re.search(r"\b(dep|deposit)\b",tag,re.I) else "hot","daws")
for row in csv.DictReader(io.StringIO(fetch(SOURCES["sol"][2]))):
 if (row.get("LABEL_TYPE") or "").lower()=="cex":add(row.get("ADDRESS",""),"Solana",row.get("PROJECT_NAME",""),"deposit","sol")
multi=json.loads(fetch(SOURCES["multi"][2]))
for sc,chain in (("BTC","Bitcoin"),("ETH","Ethereum")):
 for address,item in multi.get(sc,{}).items():
  name=item.get("entity") or item.get("name") or ""
  if entity_key(name):add(address,chain,name,"hot","multi")
for row in csv.reader(io.StringIO(fetch(SOURCES["eth"][2]))):
 if len(row)>=2:add(row[0],"Ethereum",row[1],"hot","eth")
groups=collections.defaultdict(list)
for (chain,address),meta in sorted(records.items()):groups[meta].append(address)
capped={};kept=0
for m,addresses in groups.items():
 capped[m]=addresses[:MAX_PER_GROUP];kept+=len(capped[m])
dropped=len(records)-kept
lines=["/* eslint-disable */","// AUTO-GENERATED — do not edit by hand.","// Pinned public service labels (exchanges, payment processors, bridges, OTC desks,","// custodians); unrelated, unnamed, generic and malformed records are excluded.",f"// Long deposit-wallet tails are capped at {MAX_PER_GROUP} addresses per entity/chain/role group.",'import type { KnownAddressGroup } from "./known-addresses-types";',"","export const LABELLED_GROUPS: KnownAddressGroup[] = ["]
for m,addresses in sorted(capped.items(),key=lambda x:(x[0].name,x[0].chain,x[0].role)):
 info={"name":m.name,"entityId":m.eid,"type":m.etype,"role":m.role,"risk":m.risk,"kyc":m.kyc,"source":m.source,"confidence":m.confidence,"dateAdded":TODAY}
 lines += ["  {",f"    chain: {json.dumps(m.chain)},",f"    info: {json.dumps(info,separators=(',',':'))},","    addresses: "+json.dumps(addresses,separators=(',',':'))+",","  },"]
lines += ["];"];open(OUTPUT,"w").write("\n".join(lines)+"\n")

# ---------------- coverage report ----------------
def short_source(s):return s.split("(")[0].strip()
by_chain=collections.Counter();by_source=collections.Counter();by_role=collections.Counter();by_type=collections.Counter()
src_entities=collections.defaultdict(set);entities=set()
for m,addresses in capped.items():
 n=len(addresses);by_chain[m.chain]+=n;by_source[short_source(m.source)]+=n;by_role[m.role]+=n;by_type[m.etype]+=n
 src_entities[short_source(m.source)].add(m.name);entities.add(m.name)
indian=sorted(e for e in entities if "(India)" in e)
def table(title,counter):
 return [f"### {title}",""]+[f"- {k}: {v:,}" for k,v in counter.most_common()]+[""]
report=[f"# Known-address coverage report",""
 ,f"Generated {TODAY} by `scripts/generate-known-addresses.py`. Counts describe the emitted registry"
 ,f"(`src/lib/intel/known-addresses.generated.ts`) after the per-group cap.",""
 ,f"- Addresses emitted: {kept:,} (of {len(records):,} matched; {dropped:,} trimmed by the {MAX_PER_GROUP:,}/group cap)"
 ,f"- Groups: {len(capped):,}"
 ,f"- Distinct entities: {len(entities):,}"
 ,f"- Label conflicts rejected: {len(conflicts):,}",""]
report+=table("By chain",by_chain)+table("By source",by_source)+table("By graph role",by_role)+table("By entity type",by_type)
report+=["### Entities per source",""]+[f"- {k}: {len(v):,}" for k,v in sorted(src_entities.items())]+[""]
report+=["### Indian VASP coverage","",
 "Entities carrying an explicit India designation in the entity table. Absence here means the",
 "public datasets carry no tagged address for that exchange — not that the exchange is unknown.",""]
report+=([f"- {e}" for e in indian] if indian else ["- none present in the current datasets"])+[""]
report+=["### Entity list",""]+[f"- {e}" for e in sorted(entities)]+[""]
open("/dev-server/scripts/known-addresses-report.md","w").write("\n".join(report))
print(json.dumps({"addresses_emitted":kept,"addresses_matched":len(records),"trimmed_by_cap":dropped,"groups":len(capped),"entities":len(entities),"chains":by_chain,"roles":by_role,"types":by_type,"indian_vasps":indian,"conflicts":len(conflicts)},indent=2))
