"""usage: python3 tests/dep_lots.py <Depreciation workbook.xlsx>  (needs the local servers: tests/run_servers.sh)
Checks depBlock/depLen of the app against the per-lot 'Model $/lb' column of the workbook."""
# check app depBlock/depIso/depLen against the workbook's per-lot "Model $/lb" column (v5, v6 and v7 files)
import openpyxl, json, sys
from playwright.sync_api import sync_playwright
F=sys.argv[1]
wb=openpyxl.load_workbook(F,data_only=True)
lots=[]
for name in ['PRD-N','PDF-N']:
    ws=wb[name]
    for r in range(78,ws.max_row+1):
        if ws.cell(r,1).value is None: continue
        kind,od,L,od2,L2,days=[ws.cell(r,c).value for c in (2,3,4,5,6,8)]
        if ws.cell(r,18).value not in (None,''): continue
        if not isinstance(od,(int,float)): continue
        lots.append(dict(sheet=name,kind=kind,od=od,L=L,od2=od2,L2=L2,days=days or 0,m=ws.cell(r,14).value))
def hdr_row(ws):
    for r in range(1,ws.max_row+1):
        if ws.cell(r,1).value=='Lot': return r
    raise SystemExit('lot table not found in '+ws.title)
ws=wb['PFR']; h=hdr_row(ws); wcol=[c for c in range(1,40) if ws.cell(h,c).value=='Piece weight (lb)']   # v7 workbook: piece weight column (weight rules)
for r in range(h+1,ws.max_row+1):
    d=[ws.cell(r,c).value for c in (3,4,5)]
    if ws.cell(r,1).value is None or ws.cell(r,18).value not in (None,''): continue
    if not all(isinstance(x,(int,float)) for x in d): continue
    lots.append(dict(sheet='PFR',dims=d,m=ws.cell(r,14).value,lb=ws.cell(r,wcol[0]).value if wcol else None))
if 'ISO' in wb.sheetnames:
    ws=wb['ISO']; h=hdr_row(ws); hd={ws.cell(h,c).value:c for c in range(1,40)}
    for r in range(h+1,ws.max_row+1):
        d=[ws.cell(r,c).value for c in (3,4,5)]
        if ws.cell(r,1).value is None or ws.cell(r,hd['Manual override ($/lb)']).value not in (None,''): continue
        if not all(isinstance(x,(int,float)) for x in d): continue
        lots.append(dict(sheet='ISO',dims=d,grade=ws.cell(r,hd['Grade']).value,days=ws.cell(r,hd['Days aged']).value or 0,lb=ws.cell(r,hd['Piece weight (lb)']).value,m=ws.cell(r,hd['Model $/lb']).value))
print(len(lots),'lots')
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page()
    B='http://127.0.0.1:8081'
    pg.route('**/*',lambda r:(r.fulfill(path='/tmp/xl/node_modules/exceljs/dist/exceljs.min.js',content_type='text/javascript') if 'exceljs' in r.request.url else r.continue_() if r.request.url.startswith('http://127.0.0.1') else r.abort()))
    pg.goto(B+'/'); pg.fill('#em','bob@ei6.test'); pg.fill('#pw','bob-pass'); pg.click('#go'); pg.wait_for_url('**/app'); pg.wait_for_timeout(800)
    res=pg.evaluate("""(lots)=>lots.map(l=>{
      if(l.sheet==='PFR'){state.mat=PRICES.findIndex(p=>p.grp!=='ISO Blocks'); return depBlock(l.dims,l.lb?l.lb/LB2KG:undefined).v}
      if(l.sheet==='ISO'){   // pick an ISO Blocks price line whose name carries the lot's grade (unknown grade: a line without any grade of the table)
        const gs=DEP.iso.grades.slice(1).map(g=>g[0].toUpperCase()), iso=PRICES.map((p,i)=>[p,i]).filter(x=>x[0].grp==='ISO Blocks');
        const hit=(gs.includes(String(l.grade).toUpperCase())?iso.find(x=>x[0].name.toUpperCase().includes(String(l.grade).toUpperCase())):null)||iso.find(x=>!gs.some(g=>x[0].name.toUpperCase().includes(g)));
        if(!hit){iso[0][0].name='ISO TEST BLOCK'}   // every ISO line of the price list names a grade: relabel one to exercise the default price
        state.mat=hit?hit[1]:iso[0][1]; return depBlock(l.dims,l.lb/LB2KG).v}
      const p=l.sheet==='PRD-N'?DEP.rods:DEP.rounds;
      return l.kind==='Collar'?depLen(p,l.od,l.L,l.od2,l.L2).v:depLen(p,l.od,l.L).v;})""",lots)
    bad=[(l,v) for l,v in zip(lots,res) if abs(v-l['m'])>1e-6]
    aged=[x for x in bad if x[0].get('days',0)>=730]   # workbook applies the AGED retention to old lots; the tool values new Offall (age 0), so only those may differ
    print('mismatches',len(bad),'(aged lots:',len(aged),')'); print('non-aged mismatches:',[x for x in bad if x[0].get('days',0)<730]); pass
    sys.exit(0 if len(bad)==len(aged) else 1)
