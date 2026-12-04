"""Extract BB inputs from the specified workbook. Only local, ignored output is written."""
import argparse
import ast
from collections import Counter
import json
import math
import operator
import os
from pathlib import Path
import posixpath
import re
import tempfile
from xml.etree import ElementTree as ET
from zipfile import ZipFile

NS = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
RID = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id'
COLUMNS = list('BCDEGHIJKLMNOPQR')
UNIT_COLUMNS = 'T U V W X Y Z AA AB AC AD AE'.split()
KOL_SHEET = 'KOL Product BB-11月更'
OPS = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul, ast.Div: operator.truediv}
ROOT = Path(__file__).resolve().parents[1]


def arithmetic(expression):
    """Recognize only numeric Excel arithmetic. Never evaluate names or references."""
    if not re.fullmatch(r'[\d.eE+*/()\-\s]+', expression):
        raise ValueError
    def visit(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return node.value
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.UAdd, ast.USub)):
            return visit(node.operand) * (-1 if isinstance(node.op, ast.USub) else 1)
        if isinstance(node, ast.BinOp) and type(node.op) in OPS:
            return OPS[type(node.op)](visit(node.left), visit(node.right))
        raise ValueError
    return visit(ast.parse(expression.strip(), mode='eval').body)


def read_cell(cell, shared):
    value = cell.findtext(NS+'v')
    formula = cell.find(NS+'f')
    if formula is not None:
        try:
            result = arithmetic(formula.text or '')
        except (ValueError, SyntaxError):
            return '', 'reference'
        if not math.isfinite(result):
            raise ValueError('Nonfinite arithmetic at '+cell.get('r'))
        return result, 'arithmetic'
    kind = cell.get('t', 'n')
    if kind == 'inlineStr':
        return ''.join(e.text or '' for e in cell.iter(NS+'t')), 'constant'
    if value is None:
        return '', ''
    if kind == 's':
        return shared[int(value)], 'constant'
    if kind in ('str','e'):
        return value, 'constant'
    n = float(value)
    return (int(n) if n.is_integer() else n), 'constant'


def sheet_xml(archive, sheet):
    workbook = ET.fromstring(archive.read('xl/workbook.xml'))
    sheet_id = next(s.get(RID) for s in workbook.iter(NS+'sheet') if s.get('name') == sheet)
    links = ET.fromstring(archive.read('xl/_rels/workbook.xml.rels'))
    target = next(link.get('Target') for link in links if link.get('Id') == sheet_id)
    return ET.fromstring(archive.read(posixpath.normpath(posixpath.join('xl',target)).lstrip('/')))


def fg_specs(xml, shared):
    """Use the saved SKU's FG description and price to substantiate an explicit BB size."""
    specs = {}
    for row in xml.iter(NS+'row'):
        fields = {}
        for cell in row.findall(NS+'c'):
            col = re.match('[A-Z]+',cell.get('r'))[0]
            if col not in ('D','F','G'):
                continue
            # This lookup is separate from manual BB input. FG description/price can be cached lookups.
            v = cell.findtext(NS+'v')
            fields[col] = shared[int(v)] if v and cell.get('t')=='s' else v
        sku=fields.get('D')
        if sku and fields.get('F') and fields.get('G'):
            try:
                price=float(fields['G'])
            except ValueError:
                continue
            sizes = re.findall(r'(\d+(?:\.\d+)?)\s*ml',fields['F'],re.I)
            if len(sizes)==1:
                specs.setdefault(sku,set()).add((float(sizes[0]),price,row.get('r')))
    return specs


def bind(name,channel,kind,price,library,specs):
    norm=lambda v:' '.join(str(v).casefold().split())
    wanted=norm(name)
    sized=re.fullmatch(r'(.+?)\s+(\d+(?:\.\d+)?)\s*ml',wanted)
    matches=[]
    for b in library:
        if b['channel']!=channel or b['rsp']!=price or (kind and b['kind']!=kind):
            continue
        if norm(b['name'])==wanted:
            matches.append((b['id'],'同渠道、同价、同名'))
        elif sized and b['kind']=='单品' and norm(b['name'])==sized[1]:
            skus={c['sku'] for c in b['components'] if c['category']=='FG'}
            if len(skus)==1:
                evidence=specs.get(next(iter(skus)),set())
                if len(evidence)==1:
                    size,rsp,row=next(iter(evidence))
                    if size==float(sized[2]) and rsp==price:
                        matches.append((b['id'],f'同渠道、同价、品名相同；唯一正装 SKU 容量由 FG!D{row}:G{row} 核实'))
    return matches[0] if len(matches)==1 else ('','多个候选机制' if matches else '缺同渠道、同价及可核准品名的机制')


def extract(path, library, sheet='Store Product BB-11月更'):
    kol = sheet == KOL_SHEET
    columns = COLUMNS + UNIT_COLUMNS if kol else COLUMNS
    with ZipFile(path) as archive:
        xml = sheet_xml(archive,sheet)
        shared = []
        if 'xl/sharedStrings.xml' in archive.namelist():
            shared = [''.join(n.text or '' for n in si.iter(NS+'t')) for si in ET.fromstring(archive.read('xl/sharedStrings.xml'))]
        specs = {} if kol else fg_specs(sheet_xml(archive,"FG"),shared)
    values, marks, spans = {}, {}, {}
    last = 0
    for row in xml.iter(NS+'row'):
        last = max(last, int(row.get('r')))
        for cell in row.findall(NS+'c'):
            col, num = re.fullmatch(r'([A-Z]+)(\d+)',cell.get('r')).groups()
            if col not in columns:
                continue
            key = (int(num), col)
            value, mark = read_cell(cell,shared)
            if mark and not (kol and mark == 'constant' and isinstance(value,str) and not value.strip()):
                values[key], marks[key] = value, mark
    for merge in xml.iter(NS+'mergeCell'):
        match = re.fullmatch(r'([BC])(\d+):\1(\d+)',merge.get('ref'))
        if match:
            col, first, end = match.groups()
            for n in range(int(first),int(end)+1):
                spans[n,col] = (int(first), int(end)-int(first)+1 if n==int(first) else 0)
    rows, account_counts = [], {}
    norm = lambda x: ' '.join(str(x).casefold().split())
    for n in range(1,last+1):
        def value(col):
            anchor = spans.get((n,col),(n,1))[0]
            return values.get((anchor,col),'')
        account, kind, name, rsp = (value(c) for c in 'BCDE')
        channel = 'Risk' if 'risk' in norm(account) else 'KOL' if 'kol' in norm(account) else 'Store' if 'store' in norm(account) else ''
        role = ('product' if name else 'slot') if channel else 'reference'
        binding,reason = bind(name,channel,kind,rsp,library,specs) if not kol and role=='product' else ('','')
        row_marks = {c:marks[n,c] for c in columns if (n,c) in marks}
        src = dict(number=n, role=role, name=name, channel=channel, marks=row_marks, mapping=reason,
                   spans={c:spans.get((n,c),(n,1))[1] for c in 'BC'})
        row = dict(id=f'bb-{n}',account=account,kind=kind,bundleId=binding,rsp=rsp,memo='',
                   nso=[value(c) for c in COLUMNS[4:]],source=src)
        if kol:
            row['id'] = f'kol-bb-{n}'
            src['dataset'] = 'kol'
            if role in ('product','slot'):
                counts = account_counts.setdefault(' '.join(account.split()), Counter())
                for col in ['E', *COLUMNS[4:], *UNIT_COLUMNS]:
                    mark = row_marks.get(col)
                    if not mark:
                        continue
                    metric = 'rsp' if col == 'E' else 'unit' if col in UNIT_COLUMNS else 'nso'
                    if mark != 'reference' and not isinstance(value(col),(int,float)):
                        src.setdefault('notes', {})[col] = value(col)
                        counts['text'] += 1
                    else:
                        counts[metric+'_'+mark] += 1
                notes = src.get('notes', {})
                row['nso'] = [value(c) if c not in notes else '' for c in COLUMNS[4:]]
                if channel in ('Risk','KOL'):
                    row['inputMode'] = 'units'
                    row['inputUnits'] = [value(c) if c not in notes else '' for c in UNIT_COLUMNS]
            else:
                src['referenceUnits'] = [value(c) for c in UNIT_COLUMNS]
        rows.append(row)
    stats = Counter(marks.values())
    result = {'sheet':sheet,'rows':rows,'counts':dict(stats)}
    if kol:
        result['accounts'] = account_counts
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('workbook',type=Path)
    parser.add_argument('--source',choices=['store','kol'],default='store')
    args = parser.parse_args()
    folder = ROOT/'data'
    library = json.loads((folder/'seed.local.json').read_text())
    result = extract(args.workbook,library,KOL_SHEET) if args.source == 'kol' else extract(args.workbook,library)
    with tempfile.NamedTemporaryFile(mode='w',dir=folder,delete=False,encoding='utf-8') as receipt:
        json.dump(result,receipt,ensure_ascii=False,allow_nan=False)
    os.replace(receipt.name,folder/('kol-bb.local.json' if args.source == 'kol' else 'bb.local.json'))
    print(len(result['rows']), 'rows;',result['counts'])
