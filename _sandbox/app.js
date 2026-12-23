const counts = { adult: 1, child: 0 },
  prices = { adult: 25, child: 15 };
const fmt = (n) => "US$" + n.toFixed(2);
function update() {
  for (const k of Object.keys(counts)) {
    document.getElementById(k).textContent = counts[k];
    document.getElementById(k + "Total").textContent = fmt(
      counts[k] * prices[k],
    );
  }
  document.getElementById("total").textContent = fmt(
    counts.adult * 25 + counts.child * 15,
  );
}
document.querySelectorAll("[data-type]").forEach((b) =>
  b.addEventListener("click", () => {
    const k = b.dataset.type;
    counts[k] = Math.max(0, Math.min(30, counts[k] + Number(b.dataset.delta)));
    update();
  }),
);
const $ = (id) => document.getElementById(id),
  review = $("demoCheckout"),
  area = $("result");
const params = new URLSearchParams(location.search);
const op = params.has("ref")
  ? params.get("ref").trim().toLowerCase()
  : sessionStorage.getItem("operator");
if (op !== sessionStorage.getItem("operator"))
  sessionStorage.removeItem("order");
if (op !== null) sessionStorage.setItem("operator", op);
const fields = document.querySelectorAll(
  "section.panel input,button[data-type]",
);
function lock(value) {
  fields.forEach((e) => (e.disabled = value));
  review.hidden = value;
}
async function api(route, data) {
  const r = await fetch("/" + route, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await r.json();
  if (!r.ok) throw Error(result.error);
  return result;
}
function add(parent, tag, text, cls = "") {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = cls;
  parent.append(el);
  return el;
}
function action(parent, label, fn) {
  const btn = add(parent, "button", label, "secondary");
  btn.onclick = fn;
}
function edit() {
  sessionStorage.removeItem("order");
  area.replaceChildren();
  lock(false);
  $("error").textContent = "";
}
async function load(route, payload) {
  lock(true);
  $("error").textContent = "";
  area.querySelectorAll("button").forEach((b) => (b.disabled = true));
  try {
    const b = await api(route, payload);
    sessionStorage.setItem("order", b.id);
    counts.adult = b.adult;
    counts.child = b.child;
    update();
    for (const key of ["email", "phone", "date", "name"])
      $(key).value = b[{ date: "visit", name: "guest" }[key] || key];
    $("consent").checked = !!b.consent;
    area.replaceChildren();
    const box = add(area, "div", "", "emailPreview");
    const title = add(box, "div", "", "emailHead");
    const body = add(box, "div", "", "emailBody");
    const buttons = add(area, "div", "", "previewActions");
    const details = [
      document.getElementById("scope").textContent,
      b.reference,
      b.visit,
      b.adult + " adult · " + b.child + " child · " + fmt(b.cents / 100),
      b.brand?.name || b.operator || "Direct booking",
    ].join("\n");
    if (b.status === "pending") {
      title.textContent = "Review your test booking";
      add(
        body,
        "p",
        [b.guest, b.email, b.phone, details].filter(Boolean).join("\n"),
      );
      action(buttons, "Simulate approval", () =>
        load("simulate", { id: b.id, decision: "approve" }),
      );
      action(buttons, "Simulate decline", () =>
        load("simulate", { id: b.id, decision: "decline" }),
      );
      action(buttons, "Edit details", edit);
    } else if (["test-declined", "cancelled", "refunded"].includes(b.status)) {
      title.textContent =
        b.status === "test-declined"
          ? "Test payment declined"
          : "Booking · " + b.status;
      add(body, "p", "No active tickets or referral credit.");
      action(buttons, "Try again", edit);
    } else {
      function preview(staff) {
        title.textContent = staff
          ? "IGF notification preview"
          : "Guest email preview · Not sent";
        body.replaceChildren();
        add(body, "strong", "TEST ONLY · NO ADMISSION", "tag");
        add(
          body,
          "p",
          staff
            ? "Simulated sale · " + b.guest + "\n" + b.email
            : "To " +
                b.email +
                "\nSubject: Island Gully Falls · " +
                b.reference +
                "\n\nHello " +
                b.guest +
                ", your test booking is confirmed. No payment was taken.",
        );
        add(body, "p", details);
        if (!staff)
          b.tickets.forEach((t, i) => {
            const fig = add(body, "figure", "");
            if (!t.qr) {
              add(fig, "figcaption", t.kind + " · " + t.status);
              return;
            }
            const img = add(fig, "img", "");
            img.src = t.qr;
            img.alt = "Test QR " + (i + 1);
            add(
              fig,
              "figcaption",
              i +
                1 +
                " of " +
                b.tickets.length +
                " · " +
                t.kind +
                " · TEST ONLY",
            );
          });
      }
      preview(false);
      action(buttons, "Guest tickets", () => preview(false));
      action(buttons, "IGF preview", () => preview(true));
      action(buttons, "New booking", () => {
        edit();
        fields.forEach((f) => {
          if (f.tagName === "INPUT") {
            f.value = "";
            f.checked = false;
          }
        });
        counts.adult = 1;
        counts.child = 0;
        update();
        $("date").focus();
      });
    }
    box.scrollIntoView({ block: "start" });
  } catch (e) {
    $("error").textContent = e.message;
    if (route === "review") lock(false);
    else {
      area.replaceChildren();
      action(area, "Recover booking", () => load("resume", { id: payload.id }));
      action(area, "Edit details", edit);
    }
  }
}
review.onclick = () =>
  load("review", {
    operator: op,
    adult: counts.adult,
    child: counts.child,
    guest: $("name").value.trim(),
    email: $("email").value.trim(),
    phone: $("phone").value.trim(),
    visit: $("date").value,
    consent: $("consent").checked,
  });
async function start() {
  update();
  review.disabled = true;
  $("date").min = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Jamaica",
  }).format(new Date());
  const id = sessionStorage.getItem("order");
  if (op !== null) {
    $("ref").hidden = false;
    const { active, brand } = await api("referral", { operator: op });
    $("ref").textContent = active
      ? "Referred by " + (brand?.name || op)
      : "Unknown or inactive referral. Check your link.";
    if (active && brand?.logo) {
      const img = document.createElement("img");
      img.src = brand.logo;
      img.style =
        "display:block;max-width:165px;max-height:72px;margin-bottom:10px";
      $("ref").prepend(img);
    }
    if (!active && !id) return;
  }
  review.disabled = false;
  if (id) await load("resume", { id });
}
start().catch(() => {
  $("error").textContent = "Cannot reach the local sandbox. Reload to retry.";
});
