"""Price source order/default + Digger lists across PAF parts (saved when switching tabs; lots used in another part are not offered)."""
import sys, urllib.request
from playwright.sync_api import sync_playwright
urllib.request.urlopen('http://127.0.0.1:54321/__reset').read()
B='http://127.0.0.1:8081'; ok=True
def check(n,c,x=''):
    global ok; print(('PASS ' if c else 'FAIL ')+n+('' if c else ' '+str(x))); ok=ok and c
def route(r):
    u=r.request.url
    if 'exceljs' in u: r.fulfill(path='/tmp/xl/node_modules/exceljs/dist/exceljs.min.js',content_type='text/javascript')
    elif u.startswith('http://127.0.0.1'): r.continue_()
    else: r.abort()
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(viewport={'width':1400,'height':1000}); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.route('**/*',route)
    pg.goto(B+'/'); pg.fill('#em','bob@ei6.test'); pg.fill('#pw','bob-pass'); pg.click('#go'); pg.wait_for_url('**/app'); pg.wait_for_timeout(800)
    pg.click('button[data-ls=new]'); pg.wait_for_timeout(400)
    # fill the PAF cover: part 1 + add part 2
    pg.evaluate("""()=>{PAF.parts[0].desc='A';PAF.parts[0].no='P1';PAF.parts.push({desc:'B',grade:'',quoted:'',no:'P2',snap:jclone(S0)});pafView()}""")
    pg.click('#pafnav button[data-pg="0"]'); pg.wait_for_timeout(500)
    # price source: order and default
    vals=pg.evaluate("()=>[...document.querySelectorAll('input[name=psrc-BL]')].map(i=>i.value)")
    check('Material from Trading is listed first, Feedstock price second',vals[:2]==['list','feed'],vals)
    i=pg.evaluate("()=>DIGGER_DATA.findIndex(r=>r[0]===0&&r[1]==='BL')")
    pg.evaluate("""(i)=>{DG.applied={cat:'BL',i,ids:[],vals:[]};DG.lot.BL=false;DG.combo=DG.combo||{};DG.combo.BL=[{i,n:1}];DG.mf=DG.mf||{};DG.mf.BL=[{i,n:1,lot:DIGGER_DATA[i][3]}];render()}""",i)
    lot=pg.evaluate("(i)=>DIGGER_DATA[i][3]",i)
    check('with a Digger lot loaded the standard stays Material from Trading',pg.evaluate("()=>psMode('BL')")!='feed')
    pg.evaluate("()=>{manSt('BL').fs=true}")
    check('Feedstock price only when chosen (combined Feedstock)',pg.evaluate("()=>mfAvg('BL')==null||psMode('BL')==='feed'"))
    pg.evaluate("()=>{manSt('BL').fs=false}")
    # switch parts and come back
    pg.click('#pafnav button[data-pg="1"]'); pg.wait_for_timeout(500)
    used=pg.evaluate("()=>[...lotsUsedElsewhere('BL')]")
    check('lot used in part 1 is flagged as used for part 2',lot in used,(lot,used))
    check('part 2 starts with an empty list',pg.evaluate("()=>(DG.combo.BL||[]).length")==0)
    pg.click('#pafnav button[data-pg="0"]'); pg.wait_for_timeout(500)
    st=pg.evaluate("()=>({c:(DG.combo.BL||[]).length,mf:(DG.mf.BL||[]).length,a:DG.applied&&DG.applied.i})")
    check('part 1 list kept after switching tabs',st['c']==1 and st['a']==i,st)
    check('own lot is not hidden in its own part',lot not in pg.evaluate("()=>[...lotsUsedElsewhere('BL')]"))
    check('no page errors',not errs,errs)
    b.close()
print('ALL PASSED' if ok else 'FAILED'); sys.exit(0 if ok else 1)
