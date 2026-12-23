const test = require("node:test"),
  assert = require("node:assert/strict"),
  sandbox = require("./server");
const { chromium } = require("playwright-core"),
  jsqr = require("jsqr"),
  { PNG } = require("pngjs");
test("Local mobile checkout and database invariants", async (t) => {
  const { server, db } = sandbox(":memory:");
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 375, height: 812 } });
  p.setDefaultTimeout(5000);
  p.on("pageerror", console.error);
  await p.goto(url + "/?ref=operator01");
  await p.waitForSelector("#demoCheckout:enabled");
  await p.goto(url);
  await p.waitForSelector("#demoCheckout:enabled");
  assert.match(await p.innerText("#ref"), /operator01/);
  assert.equal(await p.isChecked("#consent"), false);
  await p.fill("#name", "Sample Guest");
  await p.fill("#email", "guest@example.invalid");
  await p.fill("#date", "2099-11-12");
  await p.click('[aria-label="Add child"]');
  await p.click("#demoCheckout");
  await p.click("text=Simulate decline");
  await p.waitForSelector("text=Test payment declined");
  const rows = (table) => db.prepare("SELECT * FROM " + table).all();
  assert.equal(rows("tickets").length + rows("test_attribution").length, 0);
  assert.equal(rows("bookings")[0].consentedAt, null);
  await p.click("text=Try again");
  await p.check("#consent");
  await p.click("#demoCheckout");
  await p.waitForSelector("#result >> text=Admission only");
  await p.click("text=Simulate approval");
  await p.waitForSelector("figure img");
  assert.match(await p.innerText("#result"), /Transportation is not included/);
  const b = rows("bookings")[1];
  assert.ok(b.consentedAt);
  assert.equal(b.cents, 4000);
  assert.equal(b.operator, "operator01");
  assert.equal(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  await p.reload();
  await p.waitForSelector("figure img");
  assert.match(await p.innerText("#result"), /Transportation is not included/);
  const images = await p
    .locator("figure img")
    .evaluateAll((els) => els.map((e) => e.src));
  const codes = images.map((src) => {
    const png = PNG.sync.read(Buffer.from(src.split(",")[1], "base64"));
    return jsqr(new Uint8ClampedArray(png.data), png.width, png.height).data;
  });
  assert.equal(new Set(codes).size, 2);
  assert.deepEqual(
    codes,
    rows("tickets").map((t) => t.code),
  );
  const post = async (route, body) =>
    fetch(url + "/" + route, {
      method: "POST",
      headers: { Origin: url, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  const repeats = await Promise.all(
    ["approve", "approve", "decline"].map((decision) =>
      post("simulate", { id: b.id, decision }).then((r) => r.json()),
    ),
  );
  assert.ok(
    repeats.every(
      (x) => x.status === "test-approved" && x.tickets[0].code === codes[0],
    ),
  );
  assert.equal(rows("tickets").length, 2);
  assert.equal(rows("test_attribution").length, 1);
  const order = {
    guest: "Guest",
    email: "guest@example.invalid",
    phone: "",
    visit: b.visit,
    adult: 1,
    child: 0,
    operator: null,
    consent: false,
  };
  for (const extra of [
    { operator: "unknown" },
    { adult: -1 },
    { adult: 0 },
    { cents: 1 },
    { visit: "2099-02-30" },
  ])
    assert.equal((await post("review", { ...order, ...extra })).status, 400);
  const direct = await (await post("review", order)).json();
  assert.equal(
    (await post("simulate", { id: direct.id, decision: "approve" })).status,
    200,
  );
  assert.equal(rows("test_attribution").length, 1);
  db.exec("UPDATE operators SET active=0 WHERE id='operator01'");
  assert.equal(
    (await post("review", { ...order, operator: b.operator })).status,
    400,
  );
  assert.equal((await fetch(url + "/server.js")).status, 400);
});
