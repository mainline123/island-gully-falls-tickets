const test = require("node:test"),
  assert = require("node:assert/strict"),
  sandbox = require("./server"),
  { chromium } = require("playwright-core");
test("Staff roles, gate scanner, financial reports", async (t) => {
  const real = process.env.IGF_TEST_AUTH === "firebase";
  const { server, db } = sandbox(
    ":memory:",
    real
      ? undefined
      : async (e, p, r) => e === r + "@example.invalid" && p === "test",
  );
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const url = "http://127.0.0.1:" + server.address().port;
  const today = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10),
    month = today.slice(0, 7);
  async function post(route, args = {}, session = "") {
    const res = await fetch(url + "/" + route, {
      method: "POST",
      headers: {
        Origin: url,
        "Content-Type": "application/json",
        Authorization: "Bearer " + session,
      },
      body: JSON.stringify(args),
    });
    return { status: res.status, ...(await res.json()) };
  }
  assert.equal((await post("staff/report", { month })).status, 401);
  const order = await post("review", {
    guest: "Example",
    email: "example@example.invalid",
    phone: "",
    visit: today,
    adult: 2,
    child: 1,
    consent: true,
    operator: "operator01",
  });
  const b = await post("simulate", { id: order.id, decision: "approve" });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 375, height: 812 } });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on("pageerror", (e) => errors.push(e.message));
  async function login(role) {
    await p.goto(url + "/" + role);
    let email = role + "@example.invalid",
      password = "test";
    if (real) {
      const c = JSON.parse(
        require("fs").readFileSync(
          require("path").join(
            require("os").homedir(),
            ".igf-test",
            role + ".json",
          ),
        ),
      );
      email = c.email;
      password = require("child_process")
        .execFileSync(
          "powershell.exe",
          [
            "-NoProfile",
            "-Command",
            '[Net.NetworkCredential]::new("",(ConvertTo-SecureString ([Console]::ReadLine()))).Password',
          ],
          { input: c.sealed + "\n", encoding: "utf8" },
        )
        .trim();
    }
    await p.fill("#email", email);
    await p.fill("#password", password);
    const res = p.waitForResponse((r) => r.url().endsWith("/staff/login"));
    await p.click('button:text("Sign in")');
    const result = await (await res).json();
    assert.ok(result.session, result.error);
    return result.session;
  }
  const gate = await login("gate");
  assert.equal((await post("staff/report", { month }, gate)).status, 403);
  await p.setInputFiles("input[type=file]", {
    name: "qr.png",
    mimeType: "image/png",
    buffer: Buffer.from(b.tickets[0].qr.split(",")[1], "base64"),
  });
  await p.click("text=Redeem test ticket");
  await p.waitForSelector("text=Test entry recorded");
  assert.equal(
    (
      await post(
        "staff/ticket",
        { code: b.tickets[0].code, redeem: true },
        gate,
      )
    ).status,
    400,
  );
  await p.evaluate(async (src) => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const c = document.createElement("canvas");
    c.width = c.height = 500;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, 500, 500);
    ctx.drawImage(img, 80, 80);
    navigator.mediaDevices.getUserMedia = async () => {
      const stream = c.captureStream(10);
      setTimeout(() => ctx.drawImage(img, 80, 80), 150);
      return stream;
    };
  }, b.tickets[1].qr);
  await p.click("text=Start camera");
  await p.waitForSelector("text=Valid for test today");
  await p.click("text=Clear / Stop");
  const admin = await login("admin");
  await p.waitForSelector("text=Recent approved bookings");
  for (const label of [
    "Bookings",
    "Operators",
    "Commissions",
    "Attendance",
    "Entrance",
  ]) {
    await p.getByRole("button", { name: label, exact: true }).click();
    await p.waitForSelector('nav button.on:text("' + label + '")');
  }
  const api = (route, values = {}) =>
    post("staff/" + route, { month, ...values }, admin);
  const report = async () => (await api("report")).operators[0];
  assert.equal((await report()).earned, 0);
  await api("policy", {
    tiers: [
      { count: 0, sales: 0, rate: 10 },
      { count: 3, sales: 6500, rate: 20 },
      { count: 5, sales: 9000, rate: 30 },
    ],
    retro: true,
  });
  assert.equal((await report()).earned, 1300);
  await api("pay", { id: "operator01", amount: 1300, note: "test-1" });
  assert.equal((await report()).balance, 0);
  await api("reverse", { reference: b.reference, status: "refunded" });
  assert.equal((await report()).balance, -1300);
  assert.equal(
    (
      await post(
        "staff/ticket",
        { code: b.tickets[1].code, redeem: true },
        gate,
      )
    ).status,
    400,
  );
  assert.equal(
    (await api("report")).tickets.filter((t) => t.scanned).length,
    1,
  );
  assert.equal((await post("resume", { id: b.id })).tickets[0].qr, null);
  assert.deepEqual(errors, []);
  await api("logout");
  assert.equal((await api("report")).status, 401);
});
