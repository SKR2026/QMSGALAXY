"""Browser checks: badge never overlaps or moves content; SDK end to end; admin panel renders."""
import os, subprocess, sys
from playwright.sync_api import sync_playwright

BASE = "http://127.0.0.1:4599"
env = dict(os.environ, CLMS_FAKE="1")
subprocess.run(["node", "build.js"], check=True, env=env)
server = subprocess.Popen(["node", "tests/server.js"], stdout=subprocess.PIPE, text=True)
assert server.stdout.readline().strip() == "ready"
failures = []

def check(ok, label):
    print(("PASS " if ok else "FAIL ") + label)
    if not ok:
        failures.append(label)

nav = "".join(f"<a href='#'>Menu item {i}</a> " for i in range(4))
HEADERS = {
    "space-between": f"<header style='display:flex;justify-content:space-between;align-items:center;padding:12px;background:#123;color:#fff'><b>ACME Quality Portal</b><button>Logout</button></header>",
    "block-with-nav": f"<header style='padding:10px;border-bottom:1px solid #ccc'><img alt='logo' width=80 height=30> <nav style='display:inline'>{nav}</nav></header>",
    "two-rows": f"<header style='padding:8px'><div><b>Company Name Limited - Production Monitoring</b></div><div>{nav}</div></header>",
    "crowded": "<header style='display:flex;height:40px'>" + "<button style='flex:1'>Btn</button>" * 6 + "</header>",
    "sticky": "<header style='position:sticky;top:0;z-index:50;background:#fff;height:56px;display:flex;align-items:center'><b>Sticky App</b></header><main style='height:2000px'>body</main>",
    "slot": "<header style='display:flex;align-items:center;height:56px;gap:8px'><b>Logo</b><div data-clms-badge-slot style='flex:1;text-align:right'></div><button>User</button></header>",
    "full-slot": "<header style='display:flex;height:40px'><b style='flex:1'>A very long application title that takes the space</b><span data-clms-badge-slot></span><button style='width:220px'>Profile</button></header>",
}
RECTS = """() => [...document.querySelectorAll('header, header *:not(clms-badge)')].filter(e => !e.hasAttribute('data-clms-badge-slot'))
  .map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })"""
OVERLAP = """() => {
  const b = document.querySelector('clms-badge'); if (!b) return { visible: false };
  const r = b.getBoundingClientRect(), hits = [];
  const test = q => { if (r.left < q.right - .5 && r.right > q.left + .5 && r.top < q.bottom - .5 && r.bottom > q.top + .5) hits.push(1) };
  const w = document.createTreeWalker(document.querySelector('header'), NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { if (!n.textContent.trim()) continue; const g = document.createRange(); g.selectNodeContents(n); [...g.getClientRects()].forEach(test) }
  document.querySelectorAll('header a, header button, header img').forEach(e => test(e.getBoundingClientRect()));
  return { visible: true, hits: hits.length, offscreen: r.left < 0 || r.right > document.documentElement.clientWidth };
}"""

try:
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for width, device in [(1366, "desktop"), (768, "tablet"), (375, "mobile")]:
            page = browser.new_page(viewport={"width": width, "height": 700})
            page.goto(BASE + "/blank")
            cfg = page.evaluate("fetch('/__test/config').then(r => r.json())")
            for name, html in HEADERS.items():
                page.goto(BASE + "/blank")
                page.set_content("<!doctype html><body style='margin:0;font-family:sans-serif'>" + html + "</body>")
                before = page.evaluate(RECTS)
                page.add_script_tag(url=BASE + "/sdk/clms-sdk.js")
                page.evaluate("""c => { window.sdk = CLMS.init({ apiBase: '/api', applicationId: 'qms-galaxy', ...c }); return sdk.ready }""", cfg)
                page.wait_for_timeout(150)
                o = page.evaluate(OVERLAP)
                safe = not o["visible"] or (o["hits"] == 0 and not o["offscreen"])
                check(safe and before == page.evaluate(RECTS), f"{device:7} {name:14} {'shown' if o['visible'] else 'hidden'}; no overlap, layout unchanged")
                if name in ("space-between", "slot"):
                    check(o["visible"], f"{device:7} {name:14} badge is shown where there is room")
                if name == "crowded":
                    check(not o["visible"], f"{device:7} crowded header keeps badge hidden")
                if device == "desktop" and name == "space-between":
                    page.screenshot(path="/tmp/badge.png", clip={"x": 0, "y": 0, "width": width, "height": 70})
                    check(page.evaluate("sdk.getStatus().remainingDays") in (11, 12, 13), "SDK returns verified days remaining")
                    page.evaluate("""() => { const m = document.createElement('div'); m.id='modal'; m.style.cssText='position:fixed;inset:0;background:#0008;z-index:10'; document.body.appendChild(m) }""")
                    page.wait_for_timeout(200)
                    check(page.locator("clms-badge").count() == 0, "badge hides behind a modal instead of covering it")
                    page.evaluate("document.getElementById('modal').remove()")
                    page.wait_for_timeout(200)
                    check(page.locator("clms-badge").count() == 1, "badge returns when the modal closes")
                    page.route("**/api/**", lambda r: r.abort())
                    page.evaluate("sdk.refresh()")
                    check(page.evaluate("sdk.getStatus().source") == "cache", "network failure falls back to signed cache")
                    page.unroute("**/api/**")
            page.close()

        page = browser.new_page(viewport={"width": 1366, "height": 900})
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("dialog", lambda d: d.accept())
        page.goto(BASE + "/#/dashboard")
        page.wait_for_selector("text=Total Companies")
        page.screenshot(path="/tmp/dashboard.png")
        check(page.evaluate("!window.pwned"), "application names are not executed as HTML")
        for route, text in [("companies", "New company"), ("apps", "Register a new application"), ("reports", "Company-wise"), ("users", "Add or update"), ("settings", "Email sender"), ("audit", "Latest 500")]:
            page.goto(f"{BASE}/#/{route}")
            page.wait_for_selector(f"h3:has-text('{text}')")
            check(True, f"panel: {route} renders")
        page.goto(BASE + "/#/apps")
        page.wait_for_selector("text=Register a new application")
        form = page.locator("section:has(h3:has-text('Register')) form")
        form.locator("[name=name]").fill("Training System")
        form.locator("[name=id]").fill("training-system")
        form.locator("[name=type]").select_option("annual")
        form.locator("button").click()
        page.wait_for_selector("text=License history")
        check("License Valid Until" in page.content(), "register an application with a license from the panel")
        page.get_by_role("button", name="Suspend").click()
        page.wait_for_selector("text=License Suspended")
        check(True, "suspend from the panel")
        page.goto(BASE + "/#/reports")
        for label, ext in [("CSV", "csv"), ("Excel", "xlsx"), ("PDF", "pdf")]:
            with page.expect_download() as d:
                page.get_by_role("button", name=label, exact=True).click()
            path = d.value.path()
            check(os.path.getsize(path) > 100 and d.value.suggested_filename.endswith(ext), f"{label} export downloads")
        page.set_viewport_size({"width": 375, "height": 800})
        page.goto(BASE + "/#/dashboard")
        page.wait_for_selector("text=Total Companies")
        check(page.evaluate("document.documentElement.scrollWidth <= 376"), "dashboard fits a phone screen")
        check(not errors, f"no page errors {errors}")

        page.goto(BASE + "/blank")
        page.set_content("<header style='display:flex;justify-content:space-between;height:56px;align-items:center'><b>Task Planner</b><button>Logout</button></header>")
        page.evaluate("""() => new Promise(ok => { const s = document.createElement('script'); s.src = '/sdk/clms-sdk.js'; s.dataset.app = 'qms-galaxy'; s.onload = ok; document.head.appendChild(s) })""")
        page.wait_for_selector("clms-badge", state="attached")
        check(True, "one-line integration shows the badge using only the Application ID")

        # enforcement: only after an application is moved to live
        page.goto(BASE + "/blank")
        cfg = page.evaluate("fetch('/__test/config').then(r => r.json())")
        def status_after(stage):
            page.evaluate("s => fetch('/__test/admin', {method:'POST', body: JSON.stringify({action:'updateApplication', data:{id:'qms-galaxy', migrationStage:s, expiryPolicy:'full_lock'}})})", stage)
            page.evaluate("fetch('/__test/admin', {method:'POST', body: JSON.stringify({action:'licenseAction', data:{applicationId:'qms-galaxy', op:'suspend'}})})")
            page.goto(BASE + "/blank")
            page.set_content("<header><b>App</b></header><main><input></main>")
            page.add_script_tag(url=BASE + "/sdk/clms-sdk.js")
            page.evaluate("c => CLMS.init({ apiBase: '/api', applicationId: 'qms-galaxy', ...c }).ready", cfg)
            return page.locator("#clms-lock").count()
        check(status_after("parallel") == 0, "full lock is NOT applied during parallel validation")
        check(status_after("live") == 1, "full lock is applied once the app is live")
        check(page.locator("#clms-lock svg").count() == 1 and page.locator("#clms-lock [data-clms-powered]").count() == 1, "lock screen has the lock icon and branding")

        # branding on a connected app's login window and sidebar
        def branded(html):
            page.goto(BASE + "/blank")
            page.set_content(html)
            page.add_script_tag(url=BASE + "/sdk/clms-sdk.js")
            page.evaluate("c => CLMS.init({ apiBase: '/api', applicationId: 'kpi-portal', ...c }).ready", other)
            page.wait_for_timeout(200)
        page.goto(BASE + "/blank")
        other = dict(cfg, **page.evaluate("fetch('/__test/admin', {method:'POST', body: JSON.stringify({action:'rotateKey', data:{applicationId:'kpi-portal', kind:'public'}})}).then(r => r.json()).then(r => ({publicKey: r.result.value}))"))
        branded("<form><input type=email><input type=password><button>Sign in</button></form>")
        check(page.locator("form > [data-clms-powered]").count() == 1, "branding appears in a login window")
        check(page.locator("form > [data-clms-powered] a[href='https://www.qmsgalaxy.com/'][target=_blank]").count() == 1, "branding links to the website")
        page.evaluate("document.body.innerHTML = \"<aside style='width:200px;height:100vh'>Menu</aside><main>x</main>\"")
        page.wait_for_timeout(200)
        check(page.locator("aside > [data-clms-powered]").count() == 1, "branding follows the app to its sidebar")
        branded("<form><input type=password><input type=password></form><aside style='width:200px;height:80px'>note</aside>")
        check(page.locator("[data-clms-powered]").count() == 0, "no branding on change-password forms or small info boxes")
        browser.close()
finally:
    server.kill()
    subprocess.run(["node", "build.js"], check=True)
print(f"\n{len(failures)} failure(s)")
sys.exit(1 if failures else 0)
