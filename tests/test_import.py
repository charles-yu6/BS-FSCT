import unittest
from tempfile import TemporaryDirectory
from pathlib import Path
from zipfile import ZipFile
from xml.etree import ElementTree as ET

from scripts.import_bb import read_cell, bind, NS, extract, KOL_SHEET


class ImportTest(unittest.TestCase):
    def cell(self, xml):
        return read_cell(ET.fromstring('<c xmlns="'+NS[1:-1]+'">'+xml+'</c>'),[])

    def test_classify_formula_without_copying_reference_cache(self):
        self.assertEqual(self.cell('<f>20+(3*4)-2</f><v>111</v>'),(30,'arithmetic'))
        self.assertEqual(self.cell('<f>E4*T4</f><v>999</v>'),('','reference'))
        self.assertEqual(self.cell("<f>Other!G5</f><v>888</v>"),('','reference'))
        self.assertEqual(self.cell('<v>0</v>'),(0,'constant'))
        self.assertEqual(self.cell(''),('',''))

    def test_require_one_channel_and_size_match(self):
        item=dict(id='s',name='Item',kind='单品',channel='Store',rsp=10,components=[dict(sku='001',category='FG')])
        evidence={'001':{(20,10,'7')}}
        self.assertEqual(bind('ITEM 20ml','Store','',10,[item],evidence)[0],'s')
        for args in [('Item 30ml','Store',[item],evidence),('Item 20ml','Risk',[item],evidence),
                     ('Item 20ml','Store',[item],{}),('Item 20ml','Store',[item,dict(item,id='t')],evidence)]:
            name,channel,lib,spec=args
            self.assertFalse(bind(name,channel,'',10,lib,spec)[0])

    def test_sheet_keeps_merged_and_blank_rows_and_never_imports_units(self):
        root = NS[1:-1]
        workbook = f'<workbook xmlns="{root}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="BB" r:id="r1"/><sheet name="FG" r:id="r2"/></sheets></workbook>'
        relation = '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>'
        xml = f'''<worksheet xmlns="{root}"><sheetData>
        <row r="1"><c r="B1" t="inlineStr"><is><t>Store</t></is></c><c r="D1" t="inlineStr"><is><t>Item</t></is></c><c r="E1"><v>10</v></c><c r="G1"><f>2+3</f><v>5</v></c><c r="H1"><f>T1*E1</f><v>700</v></c><c r="T1"><v>987654321</v></c></row>
        <row r="2"/><row r="4"><c r="G4"><v>0</v></c></row>
        </sheetData><mergeCells><mergeCell ref="B1:B2"/><mergeCell ref="C1:C2"/></mergeCells></worksheet>'''
        with TemporaryDirectory() as folder:
            file = Path(folder)/'fixture.xlsx'
            with ZipFile(file,'w') as z:
                z.writestr('xl/workbook.xml',workbook)
                z.writestr('xl/_rels/workbook.xml.rels',relation)
                z.writestr('xl/worksheets/sheet1.xml',xml)
                z.writestr('xl/worksheets/sheet2.xml',f'<worksheet xmlns="{root}"><sheetData/></worksheet>')
            data=extract(file,[],'BB')
        rows=data['rows']
        self.assertEqual(len(rows),4)
        self.assertEqual(rows[1]['account'],'Store')
        self.assertEqual(rows[1]['source']['spans'],{'B':0,'C':0})
        self.assertEqual(rows[1]['kind'],'')
        self.assertEqual(rows[0]['nso'][:2],[5,''])
        self.assertEqual(rows[2]['source']['marks'],{})
        self.assertEqual(rows[3]['nso'][0],0)
        self.assertNotIn('987654321',str(data))

    def test_kol_inputs_skip_lookup_caches_and_keep_nonnumeric_notes(self):
        root = NS[1:-1]
        workbook = f'<workbook xmlns="{root}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="{KOL_SHEET}" r:id="r1"/></sheets></workbook>'
        xml = f'''<worksheet xmlns="{root}"><sheetData><row r="40">
        <c r="B40" t="inlineStr"><is><t>Y27 KOL</t></is></c>
        <c r="D40" t="inlineStr"><is><t>Example</t></is></c>
        <c r="E40"><f>5+6</f><v>11</v></c><c r="G40"><f>E40*T40</f><v>999</v></c>
        <c r="T40"><f>7-2.5</f><v>4.5</v></c><c r="U40"><f>SUM(T40:T41)</f><v>888</v></c>
        <c r="V40" t="inlineStr"><is><t>　</t></is></c><c r="W40" t="inlineStr"><is><t>备注</t></is></c>
        </row></sheetData></worksheet>'''
        with TemporaryDirectory() as folder:
            file = Path(folder)/'example.xlsx'
            with ZipFile(file,'w') as z:
                z.writestr('xl/workbook.xml',workbook)
                z.writestr('xl/_rels/workbook.xml.rels','<Relationships><Relationship Id="r1" Target="worksheets/s.xml"/></Relationships>')
                z.writestr('xl/worksheets/s.xml',xml)
            result = extract(file,[],KOL_SHEET)
        row=result['rows'][-1]
        self.assertEqual((row['rsp'],row['inputUnits'][:4],row['nso'][0]),(11,[4.5,'','',''],''))
        self.assertEqual(row['source']['notes'],{'W':'备注'})
        self.assertEqual(result['accounts']['Y27 KOL'],dict(rsp_arithmetic=1,unit_arithmetic=1,unit_reference=1,nso_reference=1,text=1))
