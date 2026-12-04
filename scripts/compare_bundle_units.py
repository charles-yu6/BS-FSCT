"""Audit historical Store Bundle N and publish the BB-to-monthly name crosswalk locally."""
import argparse
from collections import defaultdict
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
import json
import os

from openpyxl.utils import get_column_letter
from scripts.import_mechanisms import MONTHS, ROOT, write_local


def month_id(row, month):
    binding = row['source']['replication']
    return binding.get('monthOverrides', {}).get(month, row['bundleId'])


def compare_units(pack):
    cells = []
    for bundle in pack['evidence']:
        if bundle['channel'] != 'Store':
            continue
        groups = defaultdict(list)
        for h in bundle['headers']:
            groups[h['month'], h['rsp']].append(h)
        for (month, price), headers in groups.items():
            n_values = [h['checkN'] for h in headers if h['checkN'] is not None]
            if not n_values or sum(n_values) <= 0 or not price:
                continue
            rows = [r for r in pack['plans']['store'] if r['rsp'] == price and month_id(r, month) == bundle['id']]
            if not rows:
                continue
            i = MONTHS.index(month)
            # Equal RSP in the group allows exact decimal NSO addition before division and rounding.
            nsos = [Decimal(str(r['nso'][i])) for r in rows if r['nso'][i] not in ('', None)]
            units = sum(nsos) / Decimal(str(price)) if nsos else None
            rounded = int(units.to_integral_value(rounding=ROUND_HALF_UP)) if units is not None else None
            source = sum(n_values)
            delta = source - rounded if rounded is not None else None
            names = dict.fromkeys(h.get('name', bundle['name']).strip() for h in headers)
            cells.append(dict(month=month, name=' / '.join(names), rsp=price, source=source,
                              bb=float(units) if nsos else None, rounded=rounded, delta=delta,
                              status='blank' if delta is None else 'equal' if abs(delta)<=1 else 'different',
                              sourceRefs=[f"{month}!N{h['row']}" for h in headers],
                              bbRefs=[get_column_letter(7+i)+str(r['source']['number']) for r in rows]))
    for cell in cells:
        if cell['status'] != 'different':
            continue
        partners = [c for c in cells if c['status']=='different' and c['month']==cell['month']
                    and c['rounded']==cell['source'] and c['source']==cell['rounded']]
        if len(partners) == 1:
            cell['swapWith'] = partners[0]['sourceRefs']
    return sorted(cells, key=lambda c: (MONTHS.index(c['month']), c['rsp'], c['name']))


def clean(value):
    return ' '.join(str(value).split()).replace('|',r'\|')


def names_report(pack):
    lines = ['# BB 名称 ↔ 月度 Bundle 名称 ↔ RSP', '',
             '逐行保留两个 BB 版本的账号与 D 行号。月度栏列出实际可用的月份、源名及 E 单元格。'
             '空月份缺可用配方。相同价格先限定渠道，再比较规范化名称和词元交并比。', '']
    bundles = {b['id']: b for b in pack['evidence']}
    for dataset, rows in pack['plans'].items():
        lines.extend([f'## {dataset.upper()} BB · {len(rows)} 行', '',
                      '| BB 行 | 账号 / 渠道 | BB 名 | RSP | 状态 / 依据 | 月度 Bundle 名 ↔ 源行 |',
                      '|---|---|---|---:|---|---|'])
        for r in rows:
            src = r['source']
            binding = src['replication']
            refs = defaultdict(list)
            for m in MONTHS:
                b = bundles.get(month_id(r, m))
                if b:
                    for h in b['headers']:
                        if h['month']==m and h['rsp']==r['rsp']:
                            refs[h['name']].append(f"{m}!E{h['row']}")
            detail = '<br>'.join(f'{clean(name)}（{"、".join(points)}）' for name,points in refs.items() if points)
            if binding['status']=='ambiguous':
                detail = '候选 ' + ' / '.join(clean(bundles[k]['name']) for k in binding['candidates'])
            label = {'mapped':'已映射','ambiguous':'多义','missing':'无同渠同价候选'}[binding['status']]
            lines.append(f"| D{src['number']} | {clean(r['account'])} / {src['channel']} | {clean(src['name'])} | {r['rsp']} | {label} {binding['basis']} | {detail} |")
        lines.append('')
    return '\n'.join(lines)


def number(value):
    if value is None:
        return '空'
    return f'{value:,.6f}'.rstrip('0').rstrip('.')


def units_report(cells):
    good = sum(c['status']=='equal' for c in cells)
    lines = ['# Store BB 月度 Bundle 套数对账', '',
             f'源 N 为正且可关联 BB 行的 {len(cells)} 格中，{good} 格在 ±1 套内。',
             '源 N 按同月、同渠道、同机制、同 RSP 加总。BB 汇总主号、矩阵号及追加块的未取整单位数后四舍五入。'
             '差值方向为源 N 减 BB 取整值。整组 NSO 为空时保留空，仅计为覆盖缺口。', '']
    for title, records in [('超出容差或整组 BB 无输入', [c for c in cells if c['status']!='equal']),
                           ('全部核对位置', cells)]:
        lines.extend(['## '+title, '', '| 月 | 名称 | RSP | BB 原始套数¹ | BB 取整 | 源 N | 差值 | 原件 N / BB NSO 格 | 解释 |',
                      '|---|---|---:|---:|---:|---:|---:|---|---|'])
        for c in records:
            reason = ('与 '+'、'.join(c['swapWith'])+' 双向对调' if 'swapWith' in c else
                      'BB 全空，源表有套数' if c['status']=='blank' else '疑似版本或抄录漂移' if c['status']=='different' else '容差内')
            lines.append(f"| {c['month']} | {clean(c['name'])} | {number(c['rsp'])} | {number(c['bb'])} | {number(c['rounded'])} | {number(c['source'])} | {number(c['delta'])} | {', '.join(c['sourceRefs'])} / {', '.join(c['bbRefs'])} | {reason} |")
        lines.append('')
    lines.append('¹ 表格最多展示六位小数。计算保留未取整套数。源 N 仅作核对。')
    return '\n'.join(lines)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report-dir', type=Path, help='private report directory outside the repository')
    args = parser.parse_args()
    pack = json.loads((ROOT/'data/mechanisms.local.json').read_text())
    cells = compare_units(pack)
    write_local('bundle-units.local.json', dict(workbook=pack['workbook'], sha256=pack['sha256'], cells=cells))
    if args.report_dir:
        directory = args.report_dir.expanduser().resolve()
        if directory == ROOT or ROOT in directory.parents:
            parser.error('use a private directory outside the repository')
        directory.mkdir(parents=True, exist_ok=True)
        for filename, content in [('bb-bundle-crosswalk.md', names_report(pack)), ('bundle-unit-check.md', units_report(cells))]:
            path = directory/filename
            with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
                f.write(content+'\n')
    print('Within ±1 / total:', sum(c['status']=='equal' for c in cells), '/', len(cells),
          'numeric differences:',sum(c['status']=='different' for c in cells), 'missing input:',sum(c['status']=='blank' for c in cells))
