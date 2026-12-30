"""CLMS wiring against a stand-in SDK (start tests/preview-server.js first)."""
from playwright.sync_api import sync_playwright
BASE = "http://127.0.0.1:5055/pp-esg/"
STUB = """window.CLMS={init(){const m=localStorage.getItem('mode');document.documentElement.dataset.clmsMode=m;
document.dispatchEvent(new CustomEvent('clms:status',{detail:{status:m==='active'?'active':'expired',expiryDate:'2027-03-31',badge:{enabled:true,color:'#15803d',text:m,shortText:m}}}));return{ready:Promise.resolve(true)}}};"""
def handle(route):
    cors = {"Access-Control-Allow-Origin": "*"}
    if route.request.url.endswith(".js"): route.fulfill(content_type="text/javascript", body=STUB)
    else: route.fulfill(content_type="application/json", body="{}", headers=cors)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
    for mode in ["active", "read_only"]:
        page = b.new_page(); page.route("https://skr-clms.web.app/**", handle)
        page.goto(BASE); page.evaluate(f"localStorage.setItem('mode','{mode}')"); page.reload()
        page.fill("[name=email]", "admin@preview.test"); page.fill("[name=password]", "local-preview-only"); page.click("text=Sign in")
        page.wait_for_selector("#clmsStatus:has-text('LICENSE')")
        page.click("aside a[data-view=plants]"); page.click("#view [data-edit='']")
        page.fill("#drawer [name=name]", f"Plant {mode}"); page.fill("#drawer [name=code]", mode); page.fill("#drawer [name=location]", "Pune")
        page.click("#drawer >> text=Save")
        expect = "Saved." if mode == "active" else "license is not active"
        page.wait_for_selector(f".toast:has-text('{expect}')")
        print(mode, "->", expect, "| status:", page.inner_text("#clmsStatus"))
        page.close()
    b.close()
