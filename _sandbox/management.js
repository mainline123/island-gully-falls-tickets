const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto");
const QR = require("qrcode");
const date = () => new Date().toISOString();
function ensure(b, msg = "Invalid input") {
  if (!b) throw Object.assign(Error(msg), { client: true });
}
const day = (s) =>
  new Date(Date.parse(s) - 5 * 3600000).toISOString().slice(0, 10);
async function firebase(email, password, role) {
  const { apiKey, uid } = JSON.parse(
    fs.readFileSync(
      path.join(require("os").homedir(), ".igf-test", role + ".json"),
    ),
  );
  const r = await fetch(
    "https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" +
      apiKey,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
      signal: AbortSignal.timeout(10000),
    },
  );
  return r.ok && (await r.json()).localId === uid;
}
function setup(db, verify = firebase) {
  db.exec(`
CREATE TABLE IF NOT EXISTS brands(operator TEXT PRIMARY KEY REFERENCES operators(id), name TEXT, logo TEXT);
CREATE TABLE IF NOT EXISTS reversals(booking TEXT PRIMARY KEY REFERENCES bookings(id), happened TEXT);
CREATE TABLE IF NOT EXISTS attendance(code TEXT PRIMARY KEY REFERENCES tickets(code), scanned TEXT);
CREATE TABLE IF NOT EXISTS policies(month TEXT PRIMARY KEY, config TEXT);
CREATE TABLE IF NOT EXISTS payouts(operator TEXT REFERENCES operators(id),month TEXT,amount INTEGER, recorded TEXT, note TEXT, UNIQUE(operator,month,note));
`);
  const all = (q, ...args) => db.prepare(q).all(...args),
    run = (q, ...args) => db.prepare(q).run(...args),
    one = (q, ...args) => db.prepare(q).get(...args);
  const sessions = new Map(),
    attempts = [];
  const brand = (id) =>
    one("SELECT name,logo FROM brands WHERE operator=?", id);
  function report(month) {
    ensure(/^20\d\d-(0[1-9]|1[012])$/.test(month));
    const bookings = all(
      `SELECT b.reference,b.created,b.resolved,b.visit,b.guest,b.email,b.phone,b.consent,b.consentedAt,b.adult,b.child,b.cents,b.operator,b.status,r.happened AS reversed FROM bookings b LEFT JOIN reversals r ON b.id=r.booking ORDER BY b.rowid DESC`,
    );
    const tickets = all(
      `SELECT b.reference,t.kind,t.status,a.scanned FROM tickets t JOIN bookings b ON t.booking=b.id LEFT JOIN attendance a ON a.code=t.code ORDER BY t.rowid DESC`,
    );
    const policy = JSON.parse(
      one("SELECT config FROM policies WHERE month=?", month)?.config || "null",
    );
    const payments = all(
      "SELECT * FROM payouts WHERE month=? ORDER BY recorded DESC",
      month,
    );
    const operators = all(
      "SELECT id,active,name,logo FROM operators LEFT JOIN brands ON operator=id ORDER BY id",
    );
    const sales = all(
      "SELECT t.* FROM test_attribution t JOIN bookings b ON t.booking=b.id WHERE b.status='test-approved' AND strftime('%Y-%m',b.resolved,'-5 hours')=? ORDER BY b.resolved,b.rowid",
      month,
    );
    for (const op of operators) {
      let quantity = 0,
        cents = 0,
        earned = 0,
        rate = 0;
      for (const sale of sales.filter((s) => s.operator === op.id)) {
        quantity += sale.quantity;
        cents += sale.cents;
        if (policy) {
          rate = policy.tiers
            .filter((t) => quantity >= t.count && cents >= t.sales)
            .at(-1).rate;
          earned = policy.retro
            ? Math.round((cents * rate) / 100)
            : earned + Math.round((sale.cents * rate) / 100);
        }
      }
      const paid = payments
        .filter((x) => x.operator === op.id)
        .reduce((n, x) => n + x.amount, 0);
      Object.assign(op, {
        quantity,
        cents,
        rate,
        earned,
        paid,
        balance: earned - paid,
      });
    }
    return {
      bookings,
      tickets,
      policy,
      payments,
      operators,
      today: day(date()),
    };
  }
  async function handle(route, x, req, res) {
    const now = Date.now();
    for (const [key, until] of sessions)
      if (until.expires <= now) sessions.delete(key);
    const key = req.headers.authorization?.split("Bearer ")[1];
    if (route === "/staff/login") {
      while (attempts.length && attempts[0] < now - 60000) attempts.shift();
      ensure(attempts.length < 8, "Wait one minute before signing in again.");
      attempts.push(now);
      const role = x.role === "gate" ? "gate" : "admin";
      ensure(
        typeof x.email === "string" &&
          typeof x.password === "string" &&
          (await verify(x.email, x.password, role)),
        "Sign-in denied.",
      );
      const session = crypto.randomBytes(32).toString("hex");
      sessions.set(session, { role, expires: now + 30 * 60 * 1000 });
      return { session };
    }
    if (!sessions.has(key)) {
      res.statusCode = 401;
      return { error: "Sign in again." };
    }
    if (route === "/staff/logout") {
      sessions.delete(key);
      return {};
    }
    if (sessions.get(key).role === "gate" && route !== "/staff/ticket") {
      res.statusCode = 403;
      return { error: "Gate access only." };
    }
    if (route === "/staff/report") return report(x.month);
    if (route === "/staff/operator") {
      ensure(
        typeof x.id === "string" &&
          /^[a-z0-9_-]{1,40}$/.test(x.id) &&
          typeof x.name === "string" &&
          x.name.trim() &&
          x.name.length <= 90 &&
          typeof x.active === "boolean",
        "Check the operator ID and name.",
      );
      ensure(
        typeof x.logo === "string" &&
          (!x.logo ||
            (/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+=*$/.test(
              x.logo,
            ) &&
              x.logo.length < 160000)),
        "Choose a smaller image.",
      );
      if (x.create)
        ensure(
          !one("SELECT id FROM operators WHERE id=?", x.id),
          "ID already exists.",
        );
      run(
        "INSERT INTO operators VALUES(?,?) ON CONFLICT(id) DO UPDATE SET active=excluded.active",
        x.id,
        +x.active,
      );
      run(
        "INSERT OR REPLACE INTO brands VALUES(?,?,?)",
        x.id,
        x.name.trim(),
        x.logo,
      );
      return {};
    }
    if (route === "/staff/policy") {
      const a = x.tiers;
      ensure(
        Array.isArray(a) &&
          a.length === 3 &&
          typeof x.retro === "boolean" &&
          a.every(
            (t, i) =>
              [t.rate, t.sales, t.count].every(
                (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e9,
              ) &&
              t.rate <= 100 &&
              (!i
                ? t.sales === 0 && t.count === 0
                : t.rate >= a[i - 1].rate &&
                  t.sales >= a[i - 1].sales &&
                  t.count >= a[i - 1].count &&
                  (t.sales > a[i - 1].sales || t.count > a[i - 1].count)),
          ),
        "Use increasing thresholds and whole percentages from 0 to 100.",
      );
      ensure(
        !report(x.month).payments.length,
        "Rules are locked after a payout.",
      );
      run(
        "INSERT OR REPLACE INTO policies VALUES(?,?)",
        x.month,
        JSON.stringify({ tiers: a, retro: x.retro }),
      );
      return {};
    }
    if (route === "/staff/pay") {
      const op = report(x.month).operators.find((o) => o.id === x.id);
      ensure(
        op &&
          Number.isSafeInteger(x.amount) &&
          x.amount > 0 &&
          x.amount <= op.balance &&
          typeof x.note === "string" &&
          x.note.trim() &&
          x.note.length <= 90,
        "Check the balance and payout reference.",
      );
      ensure(
        run(
          "INSERT OR IGNORE INTO payouts VALUES(?,?,?,?,?)",
          x.id,
          x.month,
          x.amount,
          date(),
          x.note.trim(),
        ).changes,
        "Already recorded.",
      );
      return {};
    }
    if (route === "/staff/reverse") {
      ensure(["refunded", "cancelled"].includes(x.status));
      const b = one(
        "SELECT id FROM bookings WHERE reference=? AND status='test-approved'",
        x.reference,
      );
      ensure(b, "Only approved bookings can be reversed.");
      db.exec("BEGIN IMMEDIATE");
      try {
        run("UPDATE bookings SET status=? WHERE id=?", x.status, b.id);
        run("UPDATE tickets SET status=? WHERE booking=?", x.status, b.id);
        run("INSERT INTO reversals VALUES(?,?)", b.id, date());
        db.exec("COMMIT");
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
      return {};
    }
    if (route === "/staff/ticket") {
      ensure(
        typeof x.code === "string" && /^IGF-TEST:[\w-]{32}$/.test(x.code),
        "Unknown test QR.",
      );
      const t = one(
        "SELECT t.status,t.kind,b.visit,b.reference,b.status AS booking FROM tickets t JOIN bookings b ON b.id=t.booking WHERE code=?",
        x.code,
      );
      ensure(t, "Unknown test QR.");
      if (x.redeem) {
        ensure(
          t.booking === "test-approved" && t.status === "TEST ONLY",
          "Already redeemed or void.",
        );
        ensure(t.visit === day(date()), "Visit date is not today in Jamaica.");
        db.exec("BEGIN IMMEDIATE");
        try {
          ensure(
            run(
              "UPDATE tickets SET status='redeemed' WHERE code=? AND status='TEST ONLY'",
              x.code,
            ).changes,
            "Already redeemed.",
          );
          run("INSERT INTO attendance VALUES(?,?)", x.code, date());
          db.exec("COMMIT");
          t.status = "redeemed";
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      }
      return {
        ...t,
        eligible:
          t.status === "TEST ONLY" &&
          t.booking === "test-approved" &&
          t.visit === day(date()),
      };
    }
    if (route === "/staff/qr") {
      ensure(one("SELECT id FROM operators WHERE id=? AND active=1", x.id));
      return {
        qr: await QR.toDataURL("http://" + req.headers.host + "/?ref=" + x.id),
      };
    }
    ensure(false);
  }
  return { handle, brand };
}
module.exports = setup;
