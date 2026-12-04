"""Derive local month-specific recipes and BB bindings from cached XLSX values and the original formulas."""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
import os
from pathlib import Path
import re
import tempfile

from openpyxl import load_workbook
from openpyxl.utils import get_column_letter
from scripts.import_bb import arithmetic, ROOT, KOL_SHEET

MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
CATS = ('FG', 'FOC', 'POSM1', 'POSM2')
RANGES = {'store': [(4, 19), (29, 44), (108, 111)],
          'kol': [(4, 19), (22, 37), (40, 54), (58, 73), (75, 95)]}
SHEETS = {'store': 'Store Product BB-11月更', 'kol': KOL_SHEET}
DEMAND = re.compile(r'=\$?L\$?(\d+)\*\$?N\$?(\d+)(?:\*([\d.]+%?))?', re.I)


def norm(value):
    return ' '.join(str(value or '').casefold().split())


def number(value):
    if value is None or isinstance(value, bool):
        return None
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return n if math.isfinite(n) else None


def write_local(name, data):
    path = ROOT/'data'/name
    with tempfile.NamedTemporaryFile('w', dir=path.parent, suffix='.local.json', delete=False) as file:
        json.dump(data, file, ensure_ascii=False, allow_nan=False, separators=(',', ':'))
    os.replace(file.name, path)


def ratio_at(row, header, l, n, o, formula):
    match = DEMAND.fullmatch(str(formula).replace(' ', ''))
    inverse = o / (l*n) if o is not None and l is not None and n is not None and l*n != 0 else None
    literal = None
    if match:
        factor = match[3] or '1'
        literal = float(factor.rstrip('%')) / (100 if factor.endswith('%') else 1)
    if inverse is not None and abs(o-l*n*inverse) > 1e-6:
        issue = '反解回代失败'
    elif not match:
        issue = '缺可核验乘式'
    elif (int(match[1]),int(match[2])) != (row,header):
        issue = '引用其他 L/N'
    elif o is None or abs(o-(l or 0)*(n or 0)*literal) > 1e-6:
        issue = '公式与缓存不符'
    else:
        issue = None
    return dict(inverse=inverse, literal=literal, ratio=None if issue else inverse if inverse is not None else literal,
                issue=issue, method='O/(L*N)' if inverse is not None else 'formula' if literal is not None else None)


def extract_months(cached, formulas):
    bundles, observed, issues = {}, [], []
    for month in MONTHS:
        active = None
        owner = None
        for row,(v,f) in enumerate(zip(cached[month].values, formulas[month].values),1):
            role = norm(v[9])
            channel = ' '.join(str(v[3] or '').split()).capitalize()
            channel = 'KOL' if channel == 'Kol' else channel
            if role in ('bundle','single'):
                active = None
                owner = {'kind': role, 'row': row}
                if role == 'bundle':
                    name = str(v[4] or '').strip()
                    if not name or not channel:
                        raise ValueError(f'{month} row {row}: missing bundle name/channel')
                    key = norm(name),norm(channel)
                    identity = 'source-' + hashlib.sha256(json.dumps(key,ensure_ascii=False).encode()).hexdigest()[:16]
                    b = bundles.setdefault(key,dict(id=identity,name=name,channel=channel,headers=[],aliases=[]))
                    alias = [v[4],v[3]]
                    if alias not in b['aliases']:
                        b['aliases'].append(alias)
                    active = dict(month=month,row=row,name=v[4],rsp=number(v[12]),checkN=number(v[13]),nFormula=f[13],lines=[])
                    b['headers'].append(active)
                    owner['id'] = identity
                continue
            if v[9] not in CATS:
                continue
            sku = '' if v[8] in (None,'') else str(v[8])
            o = number(v[14])
            observed.append(dict(month=month,row=row,channel=channel,category=v[9],sku=sku,o=o,owner=owner))
            if active is None:
                continue
            l = number(v[11])
            derived = ratio_at(row,active['row'],l,active['checkN'],o,f[14])
            line = dict(row=row,sku=sku,category=v[9],name=str(v[10] or ''),qty=l,price=number(v[12]),o=o,formula=f[14],**derived)
            active['lines'].append(line)
            if derived['issue']:
                issues.append(dict(month=month,row=row,header=active['row'],reason=derived['issue'],formula=f[14]))
    return list(bundles.values()), observed, issues


def runtime_bundle(b):
    index, components, recipes, stability = {}, [], {}, {}
    history = defaultdict(lambda: defaultdict(list))
    for header in b['headers']:
        for line in header['lines']:
            key = line['category'],line['sku']
            if key not in index:
                i = len(components)
                index[key] = i
                components.append(dict(id=str(i),category=key[0],sku=key[1],name=line['name'],qty=None,price=None,variant=''))
            if line['sku']:
                history[line['sku']][header['month']].append((line['qty'],line['ratio']))
    def fingerprint(lines):
        # Compare independent formula literals, so float noise from inversion cannot create a conflict.
        return sorted((str(x['qty']),str(x['literal']),str(x['issue']),str(x['price'])) for x in lines)
    for month in MONTHS:
        headers = [h for h in b['headers'] if h['month']==month]
        if not headers:
            continue
        choices = []
        for h in headers:
            groups = defaultdict(list)
            for line in h['lines']:
                groups[index[line['category'],line['sku']]].append(line)
            choices.append(groups)
        lines, conflicts = [], []
        for i in sorted(set().union(*(g.keys() for g in choices))):
            variants = [g.get(i,[]) for g in choices]
            if any(fingerprint(v) != fingerprint(variants[0]) for v in variants[1:]):
                conflicts.append(i)
                continue
            for slot,x in enumerate(variants[0]):
                lines.append([i,slot,x['qty'],x['ratio'],x['price'],x['name']])
        prices = {h['rsp'] for h in headers}
        recipes[month] = dict(rsp=prices.pop() if len(prices)==1 else None,lines=lines,conflicts=conflicts,
                              headers=[h['row'] for h in headers])
    def stable(month_sets):
        complete = [s for s in month_sets if None not in s]
        if len(set(complete)) > 1:
            return False
        return True if len(complete) >= 2 and len(complete)==len(month_sets) else None
    for sku, by_month in history.items():
        ls = [frozenset(l for l,r in values) for values in by_month.values()]
        # Only stability comparisons tolerate floating point noise; keep all original parameters.
        ratios = [frozenset(None if r is None else round(r,10) for l,r in values)
                  for values in by_month.values()]
        stability[sku] = dict(months=list(by_month), stableL=stable(ls), stableRatio=stable(ratios))
    b['stability'] = stability
    prices = {h['rsp'] for h in b['headers'] if h['rsp'] is not None}
    return dict(id=b['id'],name=b['name'],channel=b['channel'],kind='套组',rsp=next(iter(prices)) if len(prices)==1 else None,
                variants=[],components=components,monthly=recipes)


def match(name, channel, price, bundles, month=None):
    pool = [b for b in bundles if norm(b['channel'])==norm(channel)]
    priced = [b for b in pool if price is not None and price > 0 and
              any(h['rsp']==price and (month is None or h['month']==month) for h in b['headers'])]
    exact = [b for b in priced if norm(b['name'])==norm(name)]
    tokens = lambda text: set(re.findall(r'[^\W_]+',norm(text)))
    wanted = tokens(name)
    overlap = {b['id']: len(wanted & tokens(b['name'])) / max(1,len(wanted | tokens(b['name']))) for b in priced}
    best = max(overlap.values(), default=0)
    finalists = exact or [b for b in priced if overlap[b['id']]==best]
    return dict(status='mapped' if len(finalists)==1 else 'ambiguous' if finalists else 'missing',
                id=finalists[0]['id'] if len(finalists)==1 else '',
                basis='RSP / 同名' if exact else 'RSP / 词元重合度' if len(priced)>1 and best>0 else 'RSP' if priced else '',
                candidates=[b['id'] for b in finalists],priceCandidates=[b['id'] for b in priced],tokenOverlap=overlap)


def binding_for(name, channel, price, bundles):
    binding = match(name, channel, price, bundles)
    if binding['id']:
        selected = next(b for b in bundles if b['id']==binding['id'])
        overrides = {}
        for month in MONTHS:
            resolved = match(name, channel, price, bundles, month)
            default = binding['id'] if any(h['month']==month for h in selected['headers']) else ''
            if resolved['id'] != default:
                overrides[month] = resolved['id']
        if overrides:
            binding['monthOverrides'] = overrides
    return binding


def bb_plans(cached, formulas, bundles):
    plans = {}
    for source,ranges in RANGES.items():
        sheet = SHEETS[source]
        data, expr = list(cached[sheet].values), list(formulas[sheet].values)
        records = []
        for start,end in ranges:
            account = ' '.join(str(data[start-1][1]).split())
            channel = 'Risk' if 'risk' in norm(account) else 'KOL' if 'kol' in norm(account) else 'Store'
            kind = ''
            for row in range(start,end+1):
                v,f = data[row-1],expr[row-1]
                if v[2]: kind = str(v[2])
                if not v[3]: continue
                rsp = number(v[4])
                if rsp is None and isinstance(f[4],str) and f[4].startswith('='):
                    try: rsp = arithmetic(f[4][1:])
                    except (ValueError,SyntaxError,ArithmeticError): pass
                binding = binding_for(v[3],channel,rsp,bundles)
                inputs,marks,evidence = [],{},[]
                if f[4] is not None:
                    marks['E'] = ('arithmetic' if isinstance(f[4],str) and f[4].startswith('=')
                                  and not re.search('[A-Z]',f[4],re.I) else 'cached'
                                  if isinstance(f[4],str) and f[4].startswith('=') else 'constant')
                for j in range(6,18):
                    value, formula = number(v[j]),f[j]
                    col = get_column_letter(j+1)
                    if isinstance(formula,str) and formula.startswith('='):
                        # The BB NSO cache is read from the supplied sheet, including its local units × RSP links.
                        mark = 'cached' if re.search('[A-Z]',formula,re.I) else 'arithmetic'
                        unit_ref = get_column_letter(j+14) + str(row)
                        product = formula[1:].replace('$','').upper().split('*')
                        if sorted(product) == sorted([unit_ref,'E'+str(row)]) and v[j+13] in (None,''):
                            value = None
                    else: mark = 'constant' if value is not None else ''
                    if mark: marks[col]=mark
                    inputs.append(value if value is not None else '')
                    evidence.append(formula if isinstance(formula,str) and formula.startswith('=') else None)
                info=dict(number=row,dataset=source,role='product',name=str(v[3]),channel=channel,
                          marks=marks,spans={'B':1,'C':1},rspCell=f[4],replication=binding)
                records.append(dict(id=f'{source}-source-{row}',account=account,kind=kind,bundleId=binding['id'],
                                    rsp=rsp if rsp is not None else '',nso=inputs,memo='',source=info,nsoFormula=evidence))
        plans[source]=records
    return plans


def extract(path):
    cached = load_workbook(path,read_only=True,data_only=True,keep_links=False)
    formulas = load_workbook(path,read_only=True,data_only=False,keep_links=False)
    try:
        evidence,obs,issues = extract_months(cached,formulas)
        library = [runtime_bundle(b) for b in evidence]
        plans = bb_plans(cached,formulas,evidence)
        return dict(mappingVersion=2,workbook=path.name,sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                    library=library,plans=plans,evidence=evidence,issues=issues,observed=obs)
    finally:
        cached.close()
        formulas.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook',type=Path)
    pack=extract(parser.parse_args().workbook)
    write_local('mechanisms.local.json',pack)
    print('data/mechanisms.local.json:',len(pack['library']),'mechanisms')
    for source,rows in pack['plans'].items():
        print(source,dict(Counter(r['source']['replication']['status'] for r in rows)))
