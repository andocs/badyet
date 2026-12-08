/* Working controls for the final mockups: card stack, type switch, stepper, bill splitter. Made-up data. */
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ACC = [["Pocket", "E-wallet", 2100, "#2F5BD7"], ["Sprout", "E-wallet", 1980, "#087A5A"], ["Tide", "E-wallet", 640, "#0F7A95"], ["Ember", "E-wallet", 3200, "#C2490A"], ["Plum", "E-wallet", 150, "#7A3FB8"], ["Payroll", "Debit", 18400, "#B03030"], ["Nest", "Savings", 40000, "#065F46"], ["Vault", "Savings", 96400, "#7F1D1D"], ["Night card", "Credit", 15450, "#334155"]];
const CATS = ["No category", "RTO", "Contributions", "Subscriptions", "Loans", "Wants", "Emergency Fund", "Wants Buffer"];
const peso = (n) => (n < 0 ? "−₱" : "₱") + Math.abs(n).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const replay = (el, cls) => { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); };
const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; };

/* ---- card stack ---- */
function cardStack(host, { selected = "Pocket", exclude = [], none, label, onPick } = {}) {
  const list = [...(none ? [[none, "", null, "#4A5568"]] : []), ...ACC.filter((a) => !exclude.includes(a[0]))];
  let on = Math.max(0, list.findIndex((a) => a[0] === selected)), fan = false;
  host.classList.add("cs-host");
  host.innerHTML = `${label ? `<div class="lab">${label}</div>` : ""}<div class="cs"></div><div class="cs-hint"></div>`;
  const box = $(".cs", host);
  list.forEach((a, i) => box.appendChild(el(`<button type="button" data-i="${i}" style="background:${a[3]}"><span><b>${a[0]}</b><small>${a[1]}</small></span><span>${a[2] === null ? "" : (a[1] === "Credit" ? "owes " : "") + peso(a[2])}</span></button>`)));
  const draw = () => {
    const order = fan ? list.map((_, i) => i) : [on, ...list.map((_, i) => i).filter((i) => i !== on)];
    order.forEach((i, pos) => {
      const b = box.querySelector(`[data-i="${i}"]`);
      b.style.zIndex = fan ? pos + 1 : list.length - pos;
      b.style.setProperty("--y", fan ? `${pos * 48}px` : `${Math.min(pos, 2) * 10}px`);
      b.style.setProperty("--s", fan ? "1" : String(1 - Math.min(pos, 2) * 0.035));
      b.setAttribute("aria-pressed", i === on);
      b.tabIndex = fan || pos === 0 ? 0 : -1;
    });
    box.classList.toggle("fan", fan);
    box.style.height = `${fan ? (list.length - 1) * 48 + 64 : 86}px`;
    $(".cs-hint", host).textContent = fan ? "Tap one to take it out" : "Tap to see all your accounts";
  };
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-i]");
    if (!b) return;
    if (fan) { on = +b.dataset.i; fan = false; onPick && onPick(list[on]); } else fan = true;
    draw();
  });
  draw();
}

/* ---- sliding switch ---- */
function slideSwitch(host, labels, on, onPick) {
  host.classList.add("slide");
  host.innerHTML = `<i></i>${labels.map((l, i) => `<button type="button" class="${i === on ? "on" : ""}">${l}</button>`).join("")}`;
  const ind = $("i", host), bs = $$("button", host);
  const place = () => { const b = $("button.on", host); if (!b.offsetWidth) return; ind.style.width = `${b.offsetWidth}px`; ind.style.transform = `translateX(${b.offsetLeft - 4}px)`; host.classList.add("ready"); };
  bs.forEach((b, i) => b.addEventListener("click", () => { bs.forEach((x) => x.classList.toggle("on", x === b)); place(); onPick && onPick(i); }));
  new ResizeObserver(place).observe(host);
}

const uin = (label, value = "", money = false, attrs = "") => `<div class="u small${money ? " money" : ""}" style="flex:1;min-width:0"><input placeholder=" " value="${esc(value)}"${money ? ' inputmode="decimal"' : ""} aria-label="${label}" ${attrs}><label>${label}</label><i></i></div>`;
const chipsHtml = (list, on = 0) => `<div class="chips" data-one>${list.map((x, i) => `<button type="button" class="chip${i === on ? " on" : ""}">${x}</button>`).join("")}</div>`;
document.addEventListener("click", (e) => {
  const g = e.target.closest("[data-one]"), b = e.target.closest("button");
  if (g && b) $$("button", g).forEach((x) => x.classList.toggle("on", x === b));
  const s = e.target.closest(".sw[data-free]");
  if (s) s.classList.toggle("on");
});

/* ---- the splitter, living inside a sheet ---- */
const COL = ["#087A5A", "#2F5BD7", "#7A3FB8", "#B83A86", "#C2490A", "#0F7A95", "#8A6100", "#B03030"];
function splitter(host, { total, onChange } = {}) {
  let nextId = 4, step = 0, view = "item", focus = 1;
  const open = { 1: true };
  const P = (id, name) => ({ id, name, senior: false, shares: 1, percent: "", amount: "", paid: "" });
  const S = {
    mode: "equal", subtotal: "", receipt: "", round: true, service: 10, serviceType: "pct", serviceAmount: "", serviceOn: "after", delivery: "", deliveryHow: "equal", tip: "", tipHow: "proportional",
    people: [P(1, "You"), P(2, "Ana"), P(3, "Ben")], discounts: [],
    items: [{ name: "Pizza", price: "650", qty: 1, who: { 1: 1, 2: 1, 3: 1 } }, { name: "Sisig", price: "420", qty: 1, who: { 1: 1, 3: 1 } }, { name: "Drinks", price: "110", qty: 3, who: { 2: 1, 3: 2 } }],
  };
  const billTotal = () => (typeof total === "function" ? total() : total) || 0;
  /* In a quick split the amount typed above is the whole bill: no service is added on top of it. */
  const state = () => (S.mode === "items" ? S : { ...S, subtotal: String(billTotal()), service: 0, serviceType: "pct", delivery: "", tip: "" });
  const calc = () => BillEngine.compute(state());
  const p$ = (c) => peso(c / 100);
  const av = (p) => `<span class="av" style="background:${COL[(p.id - 1) % COL.length]}">${esc((p.name || "?")[0].toUpperCase())}</span>`;
  const stp = (v, act, unit = "") => `<div class="step"><button type="button" data-act="${act}" data-by="-1">−</button><b>${v}${unit}</b><button type="button" data-act="${act}" data-by="1">+</button></div>`;
  const pick = (key, opts) => `<div class="chips">${opts.map(([v, l]) => `<button type="button" class="chip${String(S[key]) === String(v) ? " on" : ""}" data-set="${key}" data-val="${v}">${l}</button>`).join("")}</div>`;
  const STEPS = () => (S.mode === "items" ? ["People", "Items", "Charges", "Summary"] : ["People", "Summary"]);

  const people = () => `${pick("mode", [["equal", "Split equally"], ["items", "By item"], ["shares", "By shares"], ["percent", "By %"], ["amount", "By amount"]])}
    ${S.people.map((p, i) => `<div class="row2 enter">${av(p)}${uin(i ? "Name" : "This is you", p.name, false, `data-path="people.${i}.name"`)}
      ${S.mode === "shares" ? stp(p.shares, `shares:${i}`) : ""}${S.mode === "percent" ? `<div style="width:90px">${uin("%", p.percent, false, `data-path="people.${i}.percent"`)}</div>` : ""}${S.mode === "amount" ? `<div style="width:120px">${uin("Owes", p.amount, true, `data-path="people.${i}.amount"`)}</div>` : ""}
      ${i ? `<button type="button" class="xb" data-act="removePerson" data-i="${i}" aria-label="Remove">✕</button>` : ""}</div>`).join("")}
    <div class="chips"><button type="button" class="chip" data-act="addPerson">+ Add person</button><button type="button" class="chip" data-act="recent">+ Cy (split with before)</button></div>
    <div class="sec"><div class="lab">Senior or PWD discount for</div><div class="faces">${S.people.map((p, i) => `<button type="button" class="face${p.senior ? " on" : ""}" data-act="senior" data-i="${i}">${av(p)}${esc(p.name)}</button>`).join("")}</div></div>`;

  const itemCard = (it, n, r) => {
    const takers = S.people.filter((p) => it.who[p.id]);
    const portions = takers.reduce((a, p) => a + it.who[p.id], 0);
    const line = BillEngine.cents(it.price) * it.qty;
    return `<div class="itm enter"><div class="row2">${uin("Item", it.name, false, `data-path="items.${n}.name"`)}<div style="width:92px">${uin("Each", it.price, true, `data-path="items.${n}.price"`)}</div><button type="button" class="xb" data-act="removeItem" data-i="${n}" aria-label="Remove item">✕</button></div>
      <div class="row2"><span class="lab">Quantity</span>${stp(it.qty, `qty:${n}`)}</div>
      <div class="faces">${S.people.map((p) => `<button type="button" class="face${it.who[p.id] ? " on" : ""}" data-act="who" data-i="${n}" data-p="${p.id}">${av(p)}${esc(p.name)}${it.who[p.id] > 1 ? `<span class="badge2">${it.who[p.id]}×</span>` : ""}</button>`).join("")}</div>
      <div class="each"><span>${!takers.length ? "Nobody yet: tap who had it" : takers.length === 1 ? `All ${esc(takers[0].name)}: ${p$(line)}` : `${takers.length} people · about ${p$(Math.round(line / portions))} a portion`}</span>
      <span><button type="button" class="mini" data-act="everyone" data-i="${n}">Everyone</button> ${takers.length ? `<button type="button" class="mini" data-act="more" data-i="${n}">+ portion</button>` : ""}</span></div></div>`;
  };

  const items = () => {
    const r = calc();
    const top = `<div class="chips"><button type="button" class="chip${view === "item" ? " on" : ""}" data-act="view" data-val="item">Item by item</button><button type="button" class="chip${view === "person" ? " on" : ""}" data-act="view" data-val="person">Person by person</button></div>`;
    if (view === "person") {
      const who = S.people.find((p) => p.id === focus) || S.people[0];
      return `${top}<div class="peeps">${S.people.map((p, i) => `<button type="button" class="peep${p.id === who.id ? " on" : ""}" data-act="focus" data-p="${p.id}">${av(p)}${esc(p.name)}<small>${p$(r.base[i])}</small></button>`).join("")}</div>
        <div class="lab">Tap what ${who.id === 1 ? "you" : esc(who.name)} had</div>${S.items.map((it, n) => `<button type="button" class="itm reset ${it.who[who.id] ? "mine" : "notmine"}" data-act="who" data-i="${n}" data-p="${who.id}"><span class="row2"><b>${esc(it.name || "Item")}${it.qty > 1 ? ` ×${it.qty}` : ""}</b><b class="num">${p$(BillEngine.cents(it.price) * it.qty)}</b></span><span class="each">${it.who[who.id] ? "✓ Included" : "Not included"} · ${S.people.filter((p) => it.who[p.id]).length} sharing</span></button>`).join("")}`;
    }
    return `${top}${S.items.map((it, n) => itemCard(it, n, r)).join("")}<div class="chips"><button type="button" class="chip" data-act="addItem">+ Add item</button></div>`;
  };

  const charges = () => `<div class="row2"><b>Service charge</b>${pick("serviceType", [["pct", "Percent"], ["amt", "Flat amount"]])}</div>
    ${S.serviceType === "pct" ? `<div class="row2"><span class="lab">Percent of the food</span>${stp(S.service, "service", "%")}</div><div class="row2"><span class="lab">Worked on the price</span>${pick("serviceOn", [["after", "After discounts"], ["before", "Before"]])}</div>` : `${uin("Service charge as printed", S.serviceAmount, true, 'data-path="serviceAmount"')}<div class="lab">Shared by what each person ordered.</div>`}
    <div class="sec">${uin("Delivery or other fee", S.delivery, true, 'data-path="delivery"')}${pick("deliveryHow", [["equal", "Fee split equally"], ["proportional", "By what each ordered"]])}${uin("Tip", S.tip, true, 'data-path="tip"')}${pick("tipHow", [["equal", "Tip split equally"], ["proportional", "By what each ordered"]])}</div>
    <div class="sec"><h3>Discounts and vouchers</h3>${S.discounts.map((d, i) => `<div class="itm enter"><div class="row2">${uin("Name", d.label, false, `data-path="discounts.${i}.label"`)}<div style="width:92px">${uin(d.type === "pct" ? "Percent" : "Amount", d.value, d.type !== "pct", `data-path="discounts.${i}.value"`)}</div><button type="button" class="xb" data-act="removeDiscount" data-i="${i}" aria-label="Remove discount">✕</button></div>
      <div class="chips"><button type="button" class="mini" data-act="dtype" data-i="${i}">${d.type === "pct" ? "% off ⇄" : "₱ off ⇄"}</button><button type="button" class="chip${d.scope === "all" ? " on" : ""}" data-act="scope" data-i="${i}" data-val="all">Whole bill</button>${S.people.map((p) => `<button type="button" class="chip${d.scope === p.id ? " on" : ""}" data-act="scope" data-i="${i}" data-val="${p.id}">${esc(p.name)}</button>`).join("")}</div></div>`).join("")}
    <div class="chips"><button type="button" class="chip" data-act="addDiscount">+ Discount or voucher</button></div></div>
    <div class="sec"><div class="row2"><span><b>Round others to whole pesos</b><br><span class="lab">You take the odd centavos</span></span><button type="button" class="sw${S.round ? " on" : ""}" data-act="round" aria-label="Round others"></button></div></div>`;

  const summary = () => {
    const r = calc(), name = (id) => esc(S.people.find((p) => p.id === id).name);
    const kv = (a, v) => (v ? `<div class="kv"><span>${a}</span><b class="num">${p$(v)}</b></div>` : "");
    const diff = S.mode === "items" && billTotal() ? Math.round(billTotal() * 100) - r.grand : 0;
    return `${r.unassigned ? `<div class="warn">${p$(Math.abs(r.unassigned))} ${r.unassigned > 0 ? "is not assigned to anyone" : "too much is assigned"}.</div>` : ""}
      ${S.mode === "items" ? (diff === 0 ? `<div class="okb">✓ The items and charges match the amount above.</div>` : `<div class="warn">Items and charges come to ${p$(r.grand)}; the amount above is ${peso(billTotal())}. <button type="button" class="mini" data-act="use">Use ${p$(r.grand)}</button></div>`) : ""}
      ${S.people.map((p, i) => `<div class="res"><button type="button" data-act="open" data-p="${p.id}">${av(p)}${esc(p.name)}<b class="num">${p$(r.owes[i])}</b><span class="chev" style="transform:rotate(${open[p.id] ? 180 : 0}deg)">▾</span></button>${open[p.id] ? `<div class="enter" style="padding-bottom:8px">${r.lines[i].map(([n, v]) => kv(esc(n), v)).join("") || kv("Share of the bill", r.base[i])}${kv("VAT exemption", -r.vatExempt[i])}${kv("Senior or PWD 20%", -r.senior[i])}${kv("Discounts", -r.discount[i])}${kv("Service charge", r.service[i])}${kv("Delivery or fee", r.delivery[i])}${kv("Tip", r.tip[i])}</div>` : ""}</div>`).join("")}
      <div class="sec"><h3>Who paid</h3><div class="lab">You paid what is left. Add what others put in.</div><div class="row2"><b>You</b><b class="num">${p$(r.paid[0])}</b></div>${S.people.slice(1).map((p, i) => `<div class="row2"><span style="flex:1">${esc(p.name)}</span><div style="width:130px">${uin("Paid", p.paid, true, `data-path="people.${i + 1}.paid"`)}</div></div>`).join("")}</div>
      <div class="sec"><h3>Settle up</h3>${r.settle.map((t) => (t.to === 1 ? `<div class="okb">${name(t.from)} owes you ${p$(t.amount)} · goes to Lending</div>` : `<div class="note2">${t.from === 1 ? "You owe" : `${name(t.from)} owes`} ${name(t.to)} ${p$(t.amount)} · shown only, not tracked</div>`)).join("") || `<div class="lab">Everyone is square.</div>`}
      <div class="lab">Expect it back by</div>${chipsHtml(["In 1 week", "Payday", "Pick a day"])}<div class="chips"><button type="button" class="chip">Copy summary to send</button><button type="button" class="chip">Show my receive QR</button></div></div>`;
  };

  const bodies = { People: people, Items: items, Charges: charges, Summary: summary };
  const report = () => { const r = calc(); onChange && onChange({ mine: r.owes[0], owed: r.settle.filter((t) => t.to === 1).reduce((a, t) => a + t.amount, 0), grand: r.grand }); };
  function render() {
    const names = STEPS();
    step = Math.min(step, names.length - 1);
    host.innerHTML = `<div class="prog">${names.map((s, i) => `<button type="button" class="${i <= step ? "done" : ""} ${i === step ? "on" : ""}" data-act="step" data-i="${i}"><i></i>${s}</button>`).join("")}</div>
      <div class="enter" style="display:flex;flex-direction:column;gap:12px">${bodies[names[step]]()}</div>
      <div class="row2">${step ? `<button type="button" class="btnx ghost" data-act="step" data-i="${step - 1}">Back</button>` : "<span></span>"}${step < names.length - 1 ? `<button type="button" class="btnx ghost" data-act="step" data-i="${step + 1}">Next: ${names[step + 1]}</button>` : ""}</div>`;
    report();
  }
  host.addEventListener("input", (e) => {
    const path = e.target.dataset.path;
    if (!path) return;
    const keys = path.split("."), last = keys.pop();
    keys.reduce((o, k) => o[k], S)[last] = e.target.value;
    report();
  });
  host.addEventListener("click", (e) => {
    const t = e.target.closest("[data-act],[data-set]");
    if (!t || !host.contains(t)) return;
    e.stopPropagation();
    if (t.dataset.set) { S[t.dataset.set] = t.dataset.val; return render(); }
    const a = t.dataset.act, i = +t.dataset.i, by = +t.dataset.by, pid = +t.dataset.p;
    if (a === "step") step = i;
    else if (a === "view") view = t.dataset.val;
    else if (a === "focus") focus = pid;
    else if (a === "addPerson") S.people.push(P(nextId++, `Guest ${S.people.length}`));
    else if (a === "recent") { if (!S.people.some((p) => p.name === "Cy")) S.people.push(P(nextId++, "Cy")); }
    else if (a === "removePerson") { const gone = S.people.splice(i, 1)[0].id; S.items.forEach((it) => delete it.who[gone]); S.discounts.forEach((d) => { if (d.scope === gone) d.scope = "all"; }); }
    else if (a === "senior") S.people[i].senior = !S.people[i].senior;
    else if (a === "addItem") S.items.push({ name: "", price: "", qty: 1, who: {} });
    else if (a === "removeItem") S.items.splice(i, 1);
    else if (a === "who") { const w = S.items[i].who; if (w[pid]) delete w[pid]; else w[pid] = 1; }
    else if (a === "everyone") S.people.forEach((p) => { S.items[i].who[p.id] = S.items[i].who[p.id] || 1; });
    else if (a === "more") { const w = S.items[i].who, last = Object.keys(w).sort((x, y) => w[x] - w[y])[0]; w[last] += 1; }
    else if (a.startsWith("qty:")) { const it = S.items[+a.slice(4)]; it.qty = Math.max(1, it.qty + by); }
    else if (a.startsWith("shares:")) { const p = S.people[+a.slice(7)]; p.shares = Math.max(0, p.shares + by); }
    else if (a === "service") S.service = Math.max(0, S.service + by);
    else if (a === "round") S.round = !S.round;
    else if (a === "addDiscount") S.discounts.push({ label: "Voucher", type: "amt", value: "100", scope: "all" });
    else if (a === "removeDiscount") S.discounts.splice(i, 1);
    else if (a === "dtype") S.discounts[i].type = S.discounts[i].type === "pct" ? "amt" : "pct";
    else if (a === "scope") S.discounts[i].scope = t.dataset.val === "all" ? "all" : +t.dataset.val;
    else if (a === "open") open[pid] = !open[pid];
    else if (a === "use") host.dispatchEvent(new CustomEvent("use-total", { detail: calc().grand / 100, bubbles: true }));
    render();
  });
  render();
  return { refresh: render };
}
