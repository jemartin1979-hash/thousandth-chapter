import json, pathlib, shutil, threading, urllib.parse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from playwright.sync_api import sync_playwright

root=pathlib.Path('web-dist').resolve()
fonts=list(root.rglob('GreatVibes_400Regular*.ttf'))
assert len(fonts)==1 and fonts[0].stat().st_size>10000, 'Missing bundled Great Vibes font'
policy=json.loads(pathlib.Path('firebase.json').read_text())['hosting']
assert policy['public']=='web-dist' and '**/node_modules/**' not in policy['ignore']
assert not (root/'node_modules').exists(), 'Raw dependency tree must not be deployed'
html=(root/'index.html').read_text()
font_url='/'+urllib.parse.quote(str(fonts[0].relative_to(root)),safe='/')
assert f'data-ttc-brand-font href="{font_url}"' in html

class Handler(SimpleHTTPRequestHandler):
    def __init__(self,*args,**kwargs): super().__init__(*args,directory=str(root),**kwargs)
    def do_GET(self):
        if self.path.split('?')[0] in ('/claim','/claim/'): self.path='/index.html'
        super().do_GET()

with ThreadingHTTPServer(('127.0.0.1',0),Handler) as server:
    threading.Thread(target=server.serve_forever,daemon=True).start()
    base=f'http://127.0.0.1:{server.server_port}'
    with sync_playwright() as p:
        executable=shutil.which('google-chrome') or shutil.which('chromium')
        assert executable
        browser=p.chromium.launch(executable_path=executable,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
        out=pathlib.Path('header-evidence');out.mkdir(exist_ok=True)
        for width in [320,360,390,430,768,1280]:
            for loaded in [True,False]:
                context=browser.new_context(viewport={'width':width,'height':850},device_scale_factor=1,service_workers='block')
                if not loaded: context.route('**/*GreatVibes_400Regular*.ttf',lambda route:route.abort())
                page=context.new_page()
                page.goto(base+'/',wait_until='domcontentloaded',timeout=60000)
                page.get_by_text('Welcome to Your Library',exact=True).wait_for(timeout=60000)
                title=page.get_by_test_id('ttc-banner-title')
                title.wait_for()
                if loaded:
                    page.wait_for_function("Array.from(document.fonts).some(f=>f.family.replace(/['\"]/g,'')==='GreatVibes' && f.status==='loaded') && getComputedStyle(document.querySelector('[data-testid=ttc-banner-title]')).fontFamily.includes('GreatVibes')",timeout=30000)
                else:
                    page.wait_for_function("getComputedStyle(document.querySelector('[data-testid=ttc-banner-title]')).fontFamily.includes('serif')")
                assert title.inner_text()=='The Thousandth Chapter'
                bounds=title.evaluate("""el=>{const range=document.createRange();range.selectNodeContents(el);const r=range.getBoundingClientRect();const l=document.querySelector('[data-testid=ttc-banner-shelf-left]').getBoundingClientRect();const s=document.querySelector('[data-testid=ttc-banner-shelf-right]').getBoundingClientRect();return {left:r.left,right:r.right,shelfLeft:l.right,shelfRight:s.left,overflow:document.documentElement.scrollWidth>innerWidth,ellipsis:getComputedStyle(el).textOverflow==='ellipsis',font:getComputedStyle(el).fontFamily}}""")
                assert not bounds['overflow'] and not bounds['ellipsis'],bounds
                assert bounds['left']>=bounds['shelfLeft']-1 and bounds['right']<=bounds['shelfRight']+1,bounds
                if width==390: page.screenshot(path=str(out/('390-font.png' if loaded else '390-fallback.png')))
                print(f'PASS {width}px, font {"loaded" if loaded else "blocked"}: {bounds}')
                context.close()
        context=browser.new_context(viewport={'width':390,'height':850},service_workers='block')
        page=context.new_page();page.goto(base+'/claim',wait_until='domcontentloaded');page.get_by_text('Claim Your Approved Account',exact=True).first.wait_for(timeout=60000)
        assert page.get_by_test_id('ttc-banner-title').inner_text()=='The Thousandth Chapter'
        context.close();browser.close()
    server.shutdown()
print('PASS phone/tablet/desktop header and blocked-font fallback; claim header remains intact')
