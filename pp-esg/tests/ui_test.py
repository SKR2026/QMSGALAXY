"""Browser walk-through against tests/preview-server.js (start it first)."""
import sys, pathlib
from playwright.sync_api import sync_playwright

BASE, PW = "http://127.0.0.1:5055/pp-esg/", "local-preview-only"
shots = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "/tmp/esg-shots"); shots.mkdir(parents=True, exist_ok=True)
errors = []

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome")
    page = b.new_page(viewport={"width": 1366, "height": 900})
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())

    def login(email, password):
        page.goto(BASE); page.evaluate("sessionStorage.clear()"); page.goto(BASE + "#/dashboard"); page.reload()
        page.fill("[name=email]", email); page.fill("[name=password]", password); page.click("text=Sign in")
        page.wait_for_selector("aside")

    def go(key):
        page.goto(f"{BASE}#/{key}"); page.wait_for_selector("#view > div > *")

    def toast(text):
        page.wait_for_selector(f".toast:has-text('{text}')", timeout=15000)

    login("admin@preview.test", PW)
    go("settings")
    page.fill("#demo [name=password]", "Demo-only-9482"); page.click("text=Generate demo data"); toast("Demo data created")
    page.wait_for_selector("#dataset"); page.select_option("#dataset", "1")
    go("dashboard"); page.wait_for_selector("text=Plant ranking"); page.screenshot(path=shots / "dashboard.png", full_page=True)
    for key in ["final", "all", "kpis", "users", "plants", "assign", "bulk", "reports", "audit", "settings"]:
        go(key)
    go("kpis"); page.click("text=Add KPI"); page.wait_for_selector("#drawer form"); page.click("[data-close]")
    go("assign"); page.click("#new"); page.select_option("#drawer [name=plantId]", index=1)
    assert page.locator("#drawer [name=kpiIds]").count() > 0; page.click("[data-close]")
    go("reports")
    for fmt in ["PDF", "Excel"]:
        with page.expect_download() as d: page.click(f"text=Download {fmt}")
        d.value.save_as(shots / d.value.suggested_filename)

    # Maker enters and submits; Checker approves; Super Admin gives final approval.
    login("maker-pun@demo.example.com", "Demo-only-9482")
    go("entry"); page.locator("[data-open]").first.click(); page.wait_for_selector("#entry")
    title = page.inner_text("#drawer h2 >> nth=0")
    if page.locator("#entry [name=value]").count():
        el = page.locator("#entry [name=value]")
        el.select_option("Yes") if el.evaluate("e => e.tagName") == "SELECT" else el.fill("12")
    for f in page.locator("#entry input[name^=in_]").all(): f.fill("10")
    page.screenshot(path=shots / "entry.png")
    page.click("text=Submit to Checker"); toast("Submitted to Checker")
    login("checker-pun@demo.example.com", "Demo-only-9482")
    go("checking"); page.locator("tr", has_text=title.split(" — ")[0]).locator("[data-open]").first.click()
    page.click("#drawer >> text=Return for correction"); toast("Remarks is required")
    page.click("#drawer [data-do=approve]"); toast("Approved.")
    login("admin@preview.test", PW)
    go("dashboard"); page.select_option("#dataset", "1")
    go("final"); page.locator("tr", has_text=title.split(" — ")[0]).locator("[data-open]").first.click()
    page.click("#drawer [data-do=approve]"); toast("Approved.")

    login("mgmt@demo.example.com", "Demo-only-9482")
    nav = page.locator("aside a").all_inner_texts()
    assert nav == ["Dashboard", "All Submissions", "Reports"], nav
    page.set_viewport_size({"width": 390, "height": 844}); go("dashboard"); page.wait_for_selector("text=Plant ranking")
    overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
    assert overflow <= 1, f"mobile horizontal overflow {overflow}px"
    page.wait_for_timeout(600); page.screenshot(path=shots / "mobile.png")
    b.close()

assert not errors, errors
print("UI walk-through passed")
