// Exercise native mouse, keyboard and touch input against a disposable store.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { spawn } = require("node:child_process");
const { chromium } = require(process.env.QA_PLAYWRIGHT || "playwright");
const { chooseAdminMenu } = require("./admin-menu.cjs");

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "farm-interactions-"));
const server = spawn("python3", ["-u", "server.py", "--port", "0", "--data", folder], {
  cwd: path.resolve(__dirname, ".."),
});
const output = process.env.QA_OUTPUT;
const state = control => control.evaluate(el => {
  const s = getComputedStyle(el), r = el.getBoundingClientRect();
  return { fill: s.backgroundColor, tint: s.backgroundImage, ring: s.outlineStyle + s.outlineWidth,
    color: s.color, line: s.textDecorationThickness, width: r.width, height: r.height };
});

async function capture(control, name) {
  if (output) {
    fs.mkdirSync(output, { recursive: true });
    await control.screenshot({ path: path.join(output, name + ".png") });
  }
}

async function mouseStates(page, control, name, area = control) {
  await control.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
  const normal = await state(control);
  await capture(area, name + "-default");
  await control.hover();
  const hover = await state(control);
  assert.notDeepEqual(hover, normal, name + " hover");
  await capture(area, name + "-hover");
  await page.mouse.down();
  const pressed = await state(control);
  assert.notDeepEqual(pressed, hover, name + " press");
  assert.deepEqual([pressed.width, pressed.height], [normal.width, normal.height]);
  await capture(area, name + "-pressed");
  await page.mouse.move(0, 0);
  await page.mouse.up();
}

async function run() {
  const base = await new Promise((resolve, reject) => {
    server.stdout.once("data", data => resolve(data.toString().split("\n")[0]));
    server.once("error", reject);
  });
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 960 } });
    page.setDefaultTimeout(6500);
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    for (const brand of ["gounbat", "onari", "hecale", "ersa"]) {
      const start = base + "/stores/" + brand + "/";
      await page.goto(start);
      const cart = page.locator(".popular-add").first();
      await mouseStates(page, cart, brand + "-cart", cart.locator(".."));
      assert.equal(await page.locator(".basket em").innerText(), "0");
      await cart.click();
      await page.waitForFunction(() => document.querySelector(".basket em")?.textContent === "1");
      await capture(page.locator(".basket"), brand + "-cart-result");
      await page.goto(start + "#shop");
      const chip = page.locator(".chips button").nth(1);
      await chip.click();
      await page.mouse.move(0, 0);
      assert.equal(await chip.getAttribute("aria-pressed"), "true");
      assert.equal(await page.locator('.chips [aria-pressed="true"]').count(), 1);
      const ink = await state(chip);
      assert.notEqual(ink.color, ink.fill);
      await page.goto(start + "item/rocket");
      const favorite = page.locator("[data-favorite]");
      await mouseStates(page, favorite, brand + "-favorite");
      await favorite.click();
      await page.mouse.move(0, 0);
      await capture(favorite, brand + "-favorite-selected");
      await page.reload();
      await favorite.waitFor();
      assert.equal(await favorite.getAttribute("aria-pressed"), "true");
      const thumb = page.locator(".gallerytabs button").nth(1);
      await thumb.focus();
      await page.keyboard.press("Space");
      assert.equal(await thumb.getAttribute("aria-pressed"), "true");
      assert(await thumb.evaluate(el => el.matches(":focus-visible")));
    }

    const auth = await page.request.post(base + "/api/auth", {
      data: { mode: "operator", password: fs.readFileSync(path.join(folder, "operator.key"), "utf8").trim() },
    });
    assert(auth.ok());
    await page.goto(base + "/admin");
    await chooseAdminMenu(page, "채널");
    const stepper = page.locator("number-stepper").first();
    const minus = stepper.locator('[data-step="-1"]');
    const plus = stepper.locator('[data-step="1"]');
    const input = stepper.locator("input");
    assert.equal(await minus.getAttribute("aria-disabled"), "true");
    const disabled = await state(minus);
    await minus.hover();
    await page.mouse.down();
    assert.deepEqual(await state(minus), disabled);
    await page.mouse.up();
    assert.equal(await input.inputValue(), "1");
    await mouseStates(page, plus, "admin-stepper", stepper);
    await plus.focus();
    await page.keyboard.press("Space");
    assert.equal(await input.inputValue(), "2");
    await page.locator("summary").filter({ hasText: "채널 상태 대조" }).click();
    const statuses = page.locator(".status-choices input");
    await statuses.first().focus();
    await page.keyboard.press("ArrowRight");
    assert(await statuses.nth(1).isChecked());
    assert(await statuses.nth(1).evaluate(el => el.matches(":focus-visible")));
    await page.emulateMedia({ forcedColors: "active" });
    assert((await state(statuses.nth(1).locator("+ span"))).ring.startsWith("solid"));

    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce",
    });
    await phone.goto(base + "/stores/onari/");
    const add = phone.locator(".popular-add").first();
    await add.scrollIntoViewIfNeeded();
    assert.equal(await phone.evaluate(() => matchMedia("(hover: hover)").matches), false);
    const initial = await state(add);
    const r = await add.boundingBox();
    const cdp = await phone.context().newCDPSession(phone);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: r.x+r.width/2, y: r.y+r.height/2 }] });
    await phone.waitForFunction(() => document.querySelector(".popular-add[data-touch-pressed]"));
    assert.notDeepEqual(await state(add), initial, "touch press");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await phone.waitForFunction(() => document.querySelector(".basket em").textContent === "1");
    // Chromium briefly retains native :active for its tap highlight after touchend.
    await phone.waitForFunction(() => !document.querySelector(".popular-add:is(:active, [data-touch-pressed])"), null, { timeout: 1000 });
    assert.deepEqual(await state(add), initial, "no lingering hover on touch");
    const point = { x: r.x + r.width/2, y: r.y + r.height/2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [point] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...point, y: point.y - 75 }] });
    await phone.waitForFunction(() => !document.querySelector("[data-touch-pressed]"));
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    assert.equal(await phone.locator(".basket em").innerText(), "1", "scroll must not add a second pack");
    assert(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

run().then(() => console.log("PASS four brands, pointer, keyboard, disabled stepper, forced colors and touch"))
  .catch(error => { console.error(error); process.exitCode = 1; })
  .finally(() => { server.kill(); fs.rmSync(folder, { recursive: true, force: true }); });
