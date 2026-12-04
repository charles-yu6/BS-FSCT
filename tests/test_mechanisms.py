import unittest
from scripts.import_mechanisms import binding_for, match, ratio_at, runtime_bundle
from scripts.compare_bundle_units import compare_units


class MechanismTests(unittest.TestCase):
    def test_inverse_and_independent_formula_check(self):
        good = ratio_at(5,4,3,7.5,9,'=L5*$N$4*0.4')
        self.assertEqual(good['inverse'], 0.4)
        self.assertIsNone(good['issue'])
        self.assertEqual(ratio_at(5,4,3,0,0,'=L5*$N$4*0.4')['ratio'],0.4)
        self.assertEqual(ratio_at(5,4,3,0,0,None)['ratio'],None)
        for formula in ['=L5*$N$3*0.4','=L5*$N$4*0.6']:
            self.assertIsNone(ratio_at(5,4,3,7.5,9,formula)['ratio'])

    def test_price_then_proven_name_without_crossing_channels(self):
        def bundle(id,name,channel):
            return dict(id=id,name=name,channel=channel,headers=[{'rsp':12}])
        bundles=[bundle('a',' Fresh   Set ','Store'),bundle('b','Other Set','Store'),bundle('c','Fresh Set','KOL')]
        self.assertEqual(match('FRESH SET','store',12,bundles)['id'],'a')
        self.assertEqual(match('Set','Store',12,bundles)['candidates'],['a','b'])
        self.assertEqual(match('Fresh Set','Risk',12,bundles)['status'],'missing')
        self.assertEqual(match('Fresh Set','Store',10,bundles)['status'],'missing')
        self.assertEqual(match('Fresh Set','Store',None,bundles)['status'],'missing')
        self.assertEqual(match('Fresh + Blue','Store',12,bundles)['id'],'a')
        self.assertEqual(match('Completely different','Store',12,bundles)['status'],'ambiguous')

    def test_price_follows_the_observed_monthly_name(self):
        a=dict(id='a',name='Moon Set',channel='Store',headers=[dict(month='Feb',rsp=12)])
        b=dict(id='b',name='Winter Moon Set',channel='Store',headers=[dict(month='Jan',rsp=12)])
        result=binding_for('Moon','Store',12,[a,b])
        self.assertEqual(result['id'],'a')
        self.assertEqual(result['monthOverrides'],{'Jan':'b'})

    def test_aggregate_before_rounding_detect_swap_and_keep_empty_nso(self):
        heads, rows = [], []
        for key, rsp, n, amounts in [('a',10,3,[4,4,7]), ('b',20,2,[61]), ('c',5,4,[''])]:
            heads.append(dict(id=key,name=key,channel='Store',headers=[dict(month='Jan',rsp=rsp,checkN=n,row=4)]))
            for j, amount in enumerate(amounts):
                rows.append(dict(bundleId=key,nso=[amount],rsp=rsp,source=dict(replication={},number=j+1)))
        result=compare_units(dict(evidence=heads,plans={'store':rows}))
        by_name={c['name']: c for c in result}
        self.assertEqual(by_name['a']['rounded'],2)
        self.assertEqual(by_name['a']['status'],'equal')
        self.assertEqual(by_name['b']['rounded'],3)
        self.assertIsNone(by_name['c']['delta'])
        heads[0]['headers'][0]['checkN']=5
        rows[-2]['nso']=[100]
        by_name={c['name']:c for c in compare_units(dict(evidence=heads,plans={'store':rows}))}
        self.assertIn('swapWith',by_name['a'])
        self.assertIn('swapWith',by_name['b'])

    def test_multiple_headers_keep_only_common_components(self):
        def line(sku, qty):
            return dict(category='FG',sku=sku,name=sku,qty=qty,ratio=1,literal=1,issue=None,price=5)
        b=dict(id='demo',name='Demo',channel='Store',headers=[
            dict(month='Jun',row=5,rsp=10,checkN=4,lines=[line('A',1),line('B',2)]),
            dict(month='Jun',row=18,rsp=10,checkN=10,lines=[line('A',1),line('B',3)])])
        recipe=runtime_bundle(b)['monthly']['Jun']
        self.assertEqual([x[:4] for x in recipe['lines']],[[0,0,1,1]])
        self.assertEqual(recipe['conflicts'],[1])
