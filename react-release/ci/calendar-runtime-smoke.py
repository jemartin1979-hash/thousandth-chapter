from playwright.sync_api import sync_playwright
import shutil
chrome=shutil.which("google-chrome") or shutil.which("chromium")
assert chrome,"Installed Chrome unavailable"
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=chrome,headless=True,args=["--no-sandbox","--disable-dev-shm-usage"])
    try:
        for width,height in [(320,568),(390,844),(768,1024),(1280,720)]:
            ctx=browser.new_context(viewport={"width":width,"height":height})
            page=ctx.new_page()
            errors=[]
            page.on("pageerror",lambda error: errors.append(str(error)[:200]))
            page.goto("http://127.0.0.1:8374",wait_until="domcontentloaded")
            page.get_by_text("TTC calendar runtime fixture",exact=True).wait_for()
            def press(label):
                page.get_by_role("button",name=label,exact=True).click()
            def panel():
                box=page.get_by_test_id("popup-panel")
                box.wait_for(state="visible")
                b=box.bounding_box()
                assert b and b["x"]>=-1 and b["y"]>=-1 and b["x"]+b["width"]<=width+1 and b["y"]+b["height"]<=height+1,b
                assert b["width"]<=341,b
                return box
            press("Acquired Date");panel()
            press("Next month")
            page.get_by_test_id("acquired-day-2024-03-17").click()
            press("Cancel Acquired Date")
            page.get_by_test_id("popup-panel").wait_for(state="hidden")
            assert "2024-02-29" in page.get_by_test_id("acquired-field").inner_text()
            press("Acquired Date");panel()
            press("Next month")
            page.get_by_test_id("acquired-day-2024-03-17").click()
            press("Confirm Acquired Date")
            assert "2024-03-17" in page.get_by_test_id("acquired-field").inner_text()
            press("Edit Publication")
            assert page.get_by_text("Choose From Calendar",exact=True).count()==0
            assert page.locator("input[aria-label='Full Publication Date']").count()==0
            press("Full Publication Date");panel()
            page.get_by_test_id("publication-day-2024-02-28").click()
            press("Confirm Full Publication Date")
            press("Apply")
            assert page.get_by_test_id("publication-value").inner_text()=="2024-02-28"
            press("Open editing popup")
            page.get_by_text("Existing editing popup",exact=True).wait_for()
            press("Memory Date");panel()
            assert page.get_by_test_id("popup-panel").count()==1
            press("Cancel Memory Date")
            page.get_by_text("Existing editing popup",exact=True).wait_for()
            assert page.get_by_test_id("popup-panel").count()==1
            assert not errors,errors
            print(f"PASS {width}×{height}: centered responsive calendar, date field, cancel/confirm, publication, existing modal reuse")
            ctx.close()
    finally:
        browser.close()
