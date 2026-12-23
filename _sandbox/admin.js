const $ = (id) => document.getElementById(id),
  gate = location.pathname === "/gate",
  view = $("view");
const money = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
const local = (d) =>
  new Date(new Date(d).getTime() - 18000000).toISOString().slice(0, 10);
let session = "",
  data,
  tab = gate ? "Entrance" : "Overview",
  stream,
  timer,
  expiry;
const month = () => $("month").value;
$("month").value = local(Date.now()).slice(0, 7);
$("title").textContent = gate ? "Entrance scanner" : "Operations";
$("welcome").textContent = gate
  ? "Entrance staff sign-in"
  : "Administrator sign-in";
$("controls").hidden = gate;
function el(parent, tag, text = "", cls = "") {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  parent.append(e);
  return e;
}
function button(p, label, fn, cls = "") {
  const b = el(p, "button", label, cls);
  b.type = "button";
  b.onclick = async () => {
    b.disabled = true;
    try {
      await fn();
    } catch (e) {
      error(e);
    } finally {
      b.disabled = false;
    }
  };
  return b;
}
function error(e) {
  $("message").textContent = e.message;
}
function stop() {
  clearTimeout(timer);
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
}
function clear() {
  stop();
  clearTimeout(expiry);
  session = "";
  data = null;
  view.replaceChildren();
  $("workspace").hidden = $("logout").hidden = true;
  $("signin").hidden = false;
}
async function api(route, args = {}) {
  $("message").textContent = "";
  const r = await fetch("/staff/" + route, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + session,
    },
    body: JSON.stringify({ month: month(), ...args }),
  });
  if (r.status === 401) clear();
  const x = await r.json();
  if (!r.ok) throw Error(x.error || "Request failed");
  return x;
}
$("login").onsubmit = async (e) => {
  e.preventDefault();
  try {
    const r = await api("login", {
      email: $("email").value,
      password: $("password").value,
      role: gate ? "gate" : "admin",
    });
    session = r.session;
    expiry = setTimeout(clear, 1800000);
    $("signin").hidden = true;
    $("workspace").hidden = $("logout").hidden = false;
    await refresh();
  } catch (e) {
    error(e);
  } finally {
    $("password").value = "";
  }
};
$("logout").onclick = async () => {
  try {
    await api("logout");
  } finally {
    clear();
  }
};
window.addEventListener("pagehide", clear);
const tabs = [
  "Overview",
  "Bookings",
  "Operators",
  "Commissions",
  "Attendance",
  "Entrance",
];
async function refresh() {
  if (!gate) data = await api("report");
  if (!session) return;
  render();
}
$("refresh").onclick = $("month").onchange = () => refresh().catch(error);
function render() {
  stop();
  view.replaceChildren();
  $("tabs").replaceChildren();
  $("message").textContent = "";
  if (!gate)
    for (const name of tabs)
      button(
        $("tabs"),
        name,
        () => {
          tab = name;
          return refresh();
        },
        name === tab ? "on" : "",
      );
  if (tab === "Entrance") return scanner();
  const sales = data.bookings.filter((b) => b.status === "test-approved");
  const monthly = sales.filter((b) => local(b.resolved).startsWith(month()));
  const sum = (rows, f) => rows.reduce((n, b) => n + f(b), 0);
  const revenue = (rows) => money(sum(rows, (b) => b.cents));
  if (tab === "Overview") {
    const banner = el(view, "section", "", "banner");
    el(banner, "h1", "Island Gully Falls");
    el(
      banner,
      "p",
      "Admission sales · " + month() + " · Net of refunds and cancellations",
    );
    const metrics = el(view, "div", "", "metrics");
    const monday = new Date(data.today);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    for (const [label, val] of [
      ["Today", revenue(sales.filter((b) => local(b.resolved) === data.today))],
      [
        "Since Monday",
        revenue(
          sales.filter(
            (b) => local(b.resolved) >= monday.toISOString().slice(0, 10),
          ),
        ),
      ],
      ["Selected month", revenue(monthly)],
      ["Tickets sold", sum(monthly, (b) => b.adult + b.child)],
      [
        "Scanned this month",
        data.tickets.filter(
          (t) => t.scanned && local(t.scanned).startsWith(month()),
        ).length,
      ],
    ]) {
      el(el(metrics, "article", label), "strong", val);
    }
    const p = panel("Monthly operator performance");
    el(
      p,
      "p",
      data.policy
        ? "Earnings are simulated. No transfers are made."
        : "No commission rules saved for this month. Earnings are unassigned.",
      "muted",
    );
    performanceTable(p, false);
    const q = panel("Recent approved bookings · " + month());
    table(
      q,
      ["Visit", "Booking", "Guest", "Admissions", "Sales"],
      monthly
        .slice(0, 8)
        .map((b) => [
          b.visit,
          b.reference,
          b.guest,
          b.adult + b.child,
          money(b.cents),
        ]),
    );
  }
  if (tab === "Bookings") {
    const p = panel("Bookings · all dates");
    const bar = el(p, "div", "", "row");
    const filter = el(bar, "input");
    filter.placeholder = "Search guest, date, status or ID";
    const list = el(p, "div");
    const rows = () =>
      data.bookings.filter((b) =>
        Object.values(b)
          .join(" ")
          .toLowerCase()
          .includes(filter.value.toLowerCase()),
      );
    button(bar, "Booking CSV", () => csv("bookings", rows()));
    button(
      bar,
      "Customer CSV",
      () => csv("customers", customers(false)),
      "alt",
    );
    button(
      bar,
      "Marketing CSV",
      () => csv("consented", customers(true)),
      "alt",
    );
    function customers(consentOnly) {
      const latest = new Map();
      for (const b of data.bookings
        .filter((b) => b.resolved && b.status !== "test-declined")
        .sort((a, b) => b.resolved.localeCompare(a.resolved))) {
        const key = b.email.trim().toLowerCase();
        if (!latest.has(key)) latest.set(key, b);
      }
      return [...latest.values()]
        .filter(
          (b) =>
            !consentOnly ||
            (b.consent && b.consentedAt && b.status === "test-approved"),
        )
        .map(({ guest, email, phone, consentedAt }) => ({
          guest,
          email,
          phone,
          consentedAt,
        }));
    }
    function draw() {
      list.replaceChildren();
      table(
        list,
        [
          "Reference",
          "Guest",
          "Visit",
          "Adult / child",
          "Value",
          "Operator",
          "Status",
          "Contact",
          "Consent UTC",
          "Actions",
        ],
        rows().map((b) => [
          b.reference,
          b.guest,
          b.visit,
          b.adult + " / " + b.child,
          money(b.cents),
          b.operator || "Direct",
          b.status,
          b.email + " " + b.phone,
          b.consentedAt || "—",
          (cell) => {
            if (b.status === "test-approved")
              for (const status of ["refunded", "cancelled"])
                button(
                  cell,
                  status === "refunded" ? "Refund" : "Cancel",
                  async () => {
                    if (
                      confirm(
                        "Mark " +
                          b.reference +
                          " " +
                          status +
                          " and void all tickets?",
                      )
                    ) {
                      await api("reverse", { reference: b.reference, status });
                      await refresh();
                    }
                  },
                  "alt",
                );
          },
        ]),
      );
    }
    filter.oninput = draw;
    draw();
    el(
      p,
      "small",
      "Search filters the booking export. Customer lists use the latest settled booking per email. Marketing requires consent on an approved booking.",
    );
  }
  if (tab === "Operators") operators();
  if (tab === "Commissions") commission();
  if (tab === "Attendance") {
    const p = panel("Ticket history · all dates");
    button(p, "Ticket CSV", () => csv("tickets", data.tickets));
    table(
      p,
      ["Reference", "Admission", "Status", "Scanned UTC"],
      data.tickets.map((t) => [
        t.reference,
        t.kind,
        t.status === "TEST ONLY" ? "Unused · test" : t.status,
        t.scanned || "—",
      ]),
    );
  }
}
function panel(title) {
  const p = el(view, "section");
  el(p, "h2", title);
  return p;
}
function table(p, headers, rows) {
  if (!rows.length) return el(p, "p", "No records yet.", "muted");
  const t = el(p, "table"),
    h = el(t, "tr");
  for (const label of headers) el(h, "th", label);
  for (const row of rows) {
    const tr = el(t, "tr");
    for (const v of row) {
      const td = el(tr, "td");
      if (typeof v === "function") v(td);
      else td.textContent = v ?? "—";
    }
  }
}
function csv(name, rows) {
  if (!rows.length) throw Error("No matching records to export.");
  const keys = Object.keys(rows[0]);
  const quote = (x) => {
    let s = String(x ?? "");
    if (/^\s*[=+@-]|^[\t\r\n]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  const str = [keys, ...rows.map((r) => keys.map((k) => r[k]))]
    .map((row) => row.map(quote).join(","))
    .join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([str], { type: "text/csv;charset=utf-8" }),
  );
  a.download = "IGF-test-" + name + ".csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function field(p, label, value, type = "text") {
  const i = el(el(p, "label", label), "input");
  i.type = type;
  if (type === "checkbox") i.checked = value;
  else if (type !== "file") i.value = value;
  return i;
}
function operators() {
  const p = panel("Tour operators");
  el(
    p,
    "p",
    "These referral links and QR codes work only on the sandbox computer.",
    "muted",
  );
  const form = el(p, "div");
  function edit(op = {}) {
    form.replaceChildren();
    const row = el(form, "div", "", "row");
    const id = field(row, "Referral ID", op.id || ""),
      name = field(row, "Business name", op.name || op.id || ""),
      enabled = field(row, "Active", op.active ?? true, "checkbox");
    id.disabled = !!op.id;
    const logo = field(row, "Logo · PNG, JPG or WebP", "", "file");
    logo.accept = "image/png,image/jpeg,image/webp";
    const remove = field(row, "Remove logo", false, "checkbox");
    button(form, op.id ? "Save operator" : "Add operator", async () => {
      let img = remove.checked ? "" : op.logo || "";
      if (logo.files[0]) {
        const bitmap = await createImageBitmap(logo.files[0]),
          c = document.createElement("canvas"),
          k = Math.min(1, 360 / bitmap.width, 180 / bitmap.height);
        c.width = bitmap.width * k;
        c.height = bitmap.height * k;
        c.getContext("2d").drawImage(bitmap, 0, 0, c.width, c.height);
        img = c.toDataURL("image/webp", 0.85);
        bitmap.close();
      }
      await api("operator", {
        id: id.value.trim().toLowerCase(),
        create: !op.id,
        name: name.value,
        active: enabled.checked,
        logo: img,
      });
      await refresh();
    });
    if (op.id) button(form, "New operator", () => edit(), "alt");
  }
  edit();
  table(
    p,
    ["Partner", "Referral ID", "Status", "Tools"],
    data.operators.map((o) => [
      (c) => {
        if (o.logo) el(c, "img").src = o.logo;
        el(c, "div", o.name || o.id);
      },
      o.id,
      o.active ? "Active" : "Inactive",
      (c) => {
        button(c, "Edit", () => {
          edit(o);
          form.scrollIntoView();
        });
        if (o.active) {
          const link = location.origin + "/?ref=" + o.id;
          button(
            c,
            "Copy link",
            async () => {
              await navigator.clipboard.writeText(link);
              $("message").textContent = "Referral link copied.";
            },
            "alt",
          );
          button(
            c,
            "QR",
            async () => {
              const a = document.createElement("a");
              a.href = (await api("qr", { id: o.id })).qr;
              a.download = o.id + "-local.png";
              a.click();
            },
            "alt",
          );
          const a = el(c, "a", "View");
          a.href = link;
          a.target = "_blank";
          a.rel = "noopener";
        }
      },
    ]),
  );
}
function performanceTable(p, pay) {
  table(
    p,
    ["Partner", "Tickets", "Sales", "Tier", "Earned", "Paid", "Balance", ""],
    data.operators.map((o) => [
      o.name || o.id,
      o.quantity,
      money(o.cents),
      data.policy && o.quantity ? o.rate + "%" : "—",
      data.policy ? money(o.earned) : "—",
      money(o.paid),
      money(o.balance),
      (c) => {
        if (pay && o.balance > 0)
          button(c, "Record payout", async () => {
            const amount = Math.round(
              Number(prompt("Test payout USD", String(o.balance / 100))) * 100,
            );
            if (!amount) return;
            const note = prompt("Unique test payout reference");
            if (!note) return;
            await api("pay", { id: o.id, amount, note });
            await refresh();
          });
      },
    ]),
  );
}
function commission() {
  const p = panel("Commission rules · " + month());
  el(
    p,
    "p",
    "Both thresholds must be met. A zero disables that condition. The qualifying sale earns the new rate. Rules lock after the first test payout.",
    "muted",
  );
  const fields = (
    data.policy?.tiers ||
    [10, 20, 30].map((rate, i) => ({
      rate,
      count: i ? "" : 0,
      sales: i ? "" : 0,
    }))
  ).map((t, i) => {
    const row = el(p, "div", "", "row");
    el(row, "strong", "Tier " + (i + 1));
    const a = field(row, "Percent", t.rate, "number"),
      b = field(row, "Minimum tickets", t.count, "number"),
      c = field(
        row,
        "Minimum USD",
        t.sales === "" ? "" : t.sales / 100,
        "number",
      );
    if (!i) b.disabled = c.disabled = true;
    return () => ({
      rate: a.valueAsNumber,
      count: b.valueAsNumber,
      sales: Math.round(c.valueAsNumber * 100),
    });
  });
  const retro = field(
    p,
    "Apply final rate to all qualifying sales this month",
    !!data.policy?.retro,
    "checkbox",
  );
  button(p, "Save rules", async () => {
    await api("policy", {
      tiers: fields.map((f) => f()),
      retro: retro.checked,
    });
    await refresh();
  }).disabled = !!data.payments.length;
  const q = panel("Simulated earnings · " + month());
  button(
    q,
    "Statement CSV",
    () =>
      csv(
        "statement-" + month(),
        data.operators.map(({ logo, ...o }) => ({ month: month(), ...o })),
      ),
    "alt",
  );
  performanceTable(q, true);
  const r = panel("Test payout history");
  table(
    r,
    ["Operator", "USD", "Recorded UTC", "Reference"],
    data.payments.map((x) => [x.operator, money(x.amount), x.recorded, x.note]),
  );
}
function scanner() {
  const p = panel("Check a test ticket");
  el(
    p,
    "p",
    "Use a camera or select a QR image. Confirm each test entry separately. No real admission.",
    "muted",
  );
  const v = el(p, "video");
  v.playsInline = true;
  v.muted = true;
  v.hidden = true;
  const box = el(p, "div");
  box.id = "scanResult";
  box.setAttribute("role", "status");
  const canvas = document.createElement("canvas"),
    ctx = canvas.getContext("2d", { willReadFrequently: true });
  let generation = 0;
  function reset() {
    stop();
    v.hidden = true;
    box.replaceChildren();
    box.className = "";
    generation++;
  }
  async function inspect(code, redeem = false) {
    reset();
    const id = generation;
    try {
      const t = await api("ticket", { code, redeem });
      if (id !== generation) return;
      box.className = t.eligible || redeem ? "" : "bad";
      el(
        box,
        "strong",
        redeem
          ? "Test entry recorded"
          : t.eligible
            ? "Valid for test today"
            : t.status === "TEST ONLY"
              ? "Wrong visit date"
              : "Cannot admit · " + t.status,
      );
      el(box, "p", t.kind + " · " + t.visit + " · " + t.reference);
      if (t.eligible)
        button(box, "Redeem test ticket", () => inspect(code, true));
    } catch (e) {
      box.className = "bad";
      box.textContent = e.message;
    }
  }
  function read(img, w, h) {
    if (!w || !h) return;
    const k = Math.min(1, 1100 / Math.max(w, h));
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return jsQR(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height,
    )?.data;
  }
  const bar = el(p, "div", "", "row");
  button(bar, "Start camera", async () => {
    reset();
    const id = generation;
    if (!navigator.mediaDevices)
      throw Error(
        "Camera requires HTTPS or localhost. Select a QR image instead.",
      );
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    if (id !== generation || !p.isConnected) {
      s.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = s;
    v.srcObject = s;
    v.hidden = false;
    await v.play();
    function scan() {
      if (!stream || id !== generation) return;
      const code = read(v, v.videoWidth, v.videoHeight);
      if (code) inspect(code);
      else timer = setTimeout(scan, 180);
    }
    scan();
  });
  button(bar, "Clear / Stop", reset, "alt");
  const file = field(p, "Scan QR image", "", "file");
  file.accept = "image/*";
  file.onchange = async () => {
    reset();
    if (!file.files[0]) return;
    try {
      const img = await createImageBitmap(file.files[0]);
      const code = read(img, img.width, img.height);
      img.close();
      if (!code) throw Error("No QR found. Try a clearer image.");
      await inspect(code);
    } catch (e) {
      error(e);
    } finally {
      file.value = "";
    }
  };
  const code = field(p, "Or paste test ticket code", "");
  button(p, "Check code", () => inspect(code.value.trim()), "alt");
}
