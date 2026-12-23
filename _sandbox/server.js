const { DatabaseSync } = require("node:sqlite");
const { randomBytes } = require("node:crypto");
const { createServer } = require("node:http");
const fs = require("node:fs"),
  path = require("node:path"),
  QR = require("qrcode");
const token = () => randomBytes(24).toString("base64url");
function check(ok, message) {
  if (!ok) throw Object.assign(new Error(message), { client: true });
}
function today() {
  return new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Jamaica",
  }).format(new Date());
}
function sandbox(filename, verify) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS operators(id TEXT PRIMARY KEY,active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY, reference TEXT UNIQUE, created TEXT, guest TEXT,email TEXT,phone TEXT, consent INTEGER,consentedAt TEXT,visit TEXT, adult INTEGER, child INTEGER, cents INTEGER, operator TEXT REFERENCES operators(id), status TEXT DEFAULT 'pending', resolved TEXT);
CREATE TABLE IF NOT EXISTS tickets(code TEXT PRIMARY KEY,booking TEXT REFERENCES bookings(id),kind TEXT, status TEXT DEFAULT 'TEST ONLY');
CREATE TABLE IF NOT EXISTS test_attribution(booking TEXT PRIMARY KEY REFERENCES bookings(id), operator TEXT REFERENCES operators(id), quantity INTEGER,cents INTEGER);`);
  for (let i = 1; i <= 10; i++)
    db.prepare("INSERT OR IGNORE INTO operators(id) VALUES(?)").run(
      "operator" + String(i).padStart(2, "0"),
    );
  const staff = require("./management")(db, verify);
  const active = (id) =>
    db.prepare("SELECT id FROM operators WHERE active=1 AND id=?").get(id);
  const find = (id) => db.prepare("SELECT * FROM bookings WHERE id=?").get(id);
  function create(x) {
    check(
      Object.keys(x).every((k) =>
        [
          "guest",
          "email",
          "phone",
          "consent",
          "visit",
          "adult",
          "child",
          "operator",
        ].includes(k),
      ),
      "Unsupported field",
    );
    const { guest, email, phone, consent, visit, adult, child, operator } = x;
    check(
      [guest, email, phone, visit].every(
        (v) => typeof v === "string" && v.length <= 160,
      ) &&
        guest.trim() &&
        /^\S+@[^\s@]+\.[^\s@]+$/.test(email) &&
        phone.length <= 32 &&
        typeof consent === "boolean",
      "Check your name, email and optional phone.",
    );
    check(
      /^\d{4}-\d\d-\d\d$/.test(visit) &&
        Number.isFinite(Date.parse(visit)) &&
        new Date(visit).toISOString().startsWith(visit) &&
        visit >= today(),
      "Choose a valid visit date starting today in Jamaica.",
    );
    check(
      [adult, child].every((n) => Number.isInteger(n) && n >= 0 && n <= 30) &&
        adult + child > 0,
      "Choose 1 or more admissions, up to 30 per type.",
    );
    check(
      operator === null || (typeof operator === "string" && active(operator)),
      "Unknown or inactive referral. Check the link with your operator.",
    );
    const id = token(),
      now = new Date().toISOString();
    db.prepare(
      "INSERT INTO bookings(id,reference,created,guest,email,phone,consent,consentedAt,visit,adult,child,cents,operator) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    ).run(
      id,
      "TEST-" + randomBytes(8).toString("hex").toUpperCase(),
      now,
      guest.trim(),
      email,
      phone,
      +consent,
      consent ? now : null,
      visit,
      adult,
      child,
      2500 * adult + 1500 * child,
      operator,
    );
    return find(id);
  }
  // Only the local simulator can reach this settlement path. No real payment state exists.
  function simulate(id, decision) {
    check(["approve", "decline"].includes(decision), "Invalid test scenario");
    db.exec("BEGIN IMMEDIATE");
    try {
      const b = find(id);
      check(b, "Test booking unavailable");
      if (b.status === "pending") {
        const approved = decision === "approve";
        if (approved) {
          check(
            !b.operator || active(b.operator),
            "Referral is no longer active. Review a new booking.",
          );
          check(b.visit >= today(), "Please choose a new visit date.");
          for (const kind of ["adult", "child"])
            for (let n = 0; n < b[kind]; n++)
              db.prepare(
                "INSERT INTO tickets(code,booking,kind) VALUES(?,?,?)",
              ).run("IGF-TEST:" + token(), id, kind);
          if (b.operator)
            db.prepare("INSERT INTO test_attribution VALUES(?,?,?,?)").run(
              id,
              b.operator,
              b.adult + b.child,
              b.cents,
            );
        }
        db.prepare("UPDATE bookings SET status=?,resolved=? WHERE id=?").run(
          approved ? "test-approved" : "test-declined",
          new Date().toISOString(),
          id,
        );
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
    return find(id);
  }
  const files = {
    "/gate": ["admin.html", "text/html; charset=utf-8"],
    "/admin": ["admin.html", "text/html; charset=utf-8"],
    "/admin.js": ["admin.js", "text/javascript"],
    "/jsqr.js": ["node_modules/jsqr/dist/jsQR.js", "text/javascript"],
    "/": ["index.html", "text/html; charset=utf-8"],
    "/app.js": ["app.js", "text/javascript; charset=utf-8"],
    "/falls.webp": ["falls.webp", "image/webp"],
    "/logo.webp": ["logo.webp", "image/webp"],
  };
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("Content-Type", "application/json");
    try {
      const host = "127.0.0.1:" + server.address().port;
      check(req.headers.host === host, "Open the local sandbox URL");
      const route = req.url.split("?")[0];
      if (req.method === "GET" && Object.hasOwn(files, route)) {
        const [file, type] = files[route];
        res.setHeader("Content-Type", type);
        return res.end(fs.readFileSync(path.join(__dirname, file)));
      }
      check(
        req.method === "POST" &&
          req.headers.origin === "http://" + host &&
          req.headers["content-type"] === "application/json",
        "Invalid request",
      );
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        check(
          raw.length < (route === "/staff/operator" ? 165000 : 4096),
          "Request too large",
        );
      }
      let x;
      try {
        x = JSON.parse(raw);
      } catch {
        check(false, "Invalid JSON");
      }
      check(
        x && typeof x === "object" && !Array.isArray(x),
        "Expected an order",
      );
      if (route.startsWith("/staff/"))
        return res.end(JSON.stringify(await staff.handle(route, x, req, res)));
      if (route === "/referral")
        return res.end(
          JSON.stringify({
            brand:
              typeof x.operator === "string" && active(x.operator)
                ? staff.brand(x.operator)
                : null,
            active: typeof x.operator === "string" && !!active(x.operator),
          }),
        );
      let b;
      if (route === "/review") b = create(x);
      else {
        check(
          typeof x.id === "string" && /^[\w-]{32}$/.test(x.id),
          "Invalid test session",
        );
        if (route === "/simulate") b = simulate(x.id, x.decision);
        else if (route === "/resume") b = find(x.id);
      }
      check(b, "Test booking unavailable");
      b.brand = b.operator ? staff.brand(b.operator) : null;
      const rows = db
        .prepare(
          "SELECT code,kind,status FROM tickets WHERE booking=? ORDER BY rowid",
        )
        .all(b.id);
      b.tickets = await Promise.all(
        rows.map(async (t) => ({
          ...t,
          qr:
            b.status !== "test-approved" || t.status !== "TEST ONLY"
              ? null
              : await QR.toDataURL(t.code, { scale: 7, margin: 4 }),
        })),
      );
      res.end(JSON.stringify(b));
    } catch (e) {
      res.statusCode = e.client ? 400 : 500;
      res.end(
        JSON.stringify({
          error: e.client ? e.message : "Sandbox unavailable. Reload to retry.",
        }),
      );
    }
  });
  server.on("close", () => db.close());
  return { server, db };
}
module.exports = sandbox;
if (require.main === module) {
  const dir = path.join(require("node:os").homedir(), ".igf-test");
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  sandbox(path.join(dir, "sandbox.sqlite")).server.listen(
    4782,
    "127.0.0.1",
    () => console.log("Sandbox only http://127.0.0.1:4782/?ref=operator01"),
  );
}
