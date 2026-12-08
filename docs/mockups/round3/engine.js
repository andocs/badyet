/* Bill splitting maths for the mockup. Everything in centavos. The app's engine would be built from these rules. */
(function (root) {
  const cents = (v) => Math.round((parseFloat(String(v).replace(/,/g, "")) || 0) * 100);

  /** Split `total` in proportion to `weights`, losing no centavo. */
  function allocate(total, weights) {
    const sum = weights.reduce((a, b) => a + b, 0);
    if (sum <= 0) return weights.map(() => 0);
    const out = weights.map((w) => Math.floor((total * w) / sum));
    let left = total - out.reduce((a, b) => a + b, 0);
    for (let i = 0; left > 0; i = (i + 1) % out.length) if (weights[i] > 0) { out[i] += 1; left -= 1; }
    return out;
  }

  function compute(s) {
    const ids = s.people.map((p) => p.id);
    const base = s.people.map(() => 0);
    const lines = s.people.map(() => []);
    let unassigned = 0;
    const itemsTotal = s.items.reduce((a, it) => a + cents(it.price) * it.qty, 0);

    if (s.mode === "items") {
      s.items.forEach((it) => {
        const total = cents(it.price) * it.qty;
        const weights = ids.map((id) => it.who[id] || 0);
        if (!weights.some(Boolean)) { unassigned += total; return; }
        allocate(total, weights).forEach((v, i) => { base[i] += v; if (v) lines[i].push([it.name || "Item", v]); });
      });
    } else {
      const total = cents(s.subtotal) || itemsTotal;
      if (s.mode === "equal") allocate(total, ids.map(() => 1)).forEach((v, i) => { base[i] = v; });
      if (s.mode === "shares") allocate(total, s.people.map((p) => p.shares)).forEach((v, i) => { base[i] = v; });
      if (s.mode === "percent") s.people.forEach((p, i) => { base[i] = Math.round((total * (parseFloat(p.percent) || 0)) / 100); });
      if (s.mode === "amount") s.people.forEach((p, i) => { base[i] = cents(p.amount); });
      unassigned = total - base.reduce((a, b) => a + b, 0);
    }

    /* Senior or PWD: the person's own share is VAT exempt, then 20% off what is left. */
    const vatExempt = base.map((v, i) => (s.people[i].senior ? v - Math.round(v / 1.12) : 0));
    const senior = base.map((v, i) => (s.people[i].senior ? Math.round((v - vatExempt[i]) * 0.2) : 0));
    const net = base.map((v, i) => v - vatExempt[i] - senior[i]);

    const discount = ids.map(() => 0);
    s.discounts.forEach((d) => {
      const left = net.map((v, i) => v - discount[i]);
      const scope = d.scope === "all" ? left : left.map((v, i) => (ids[i] === d.scope ? v : 0));
      const pool = scope.reduce((a, b) => a + b, 0);
      const amount = Math.min(pool, d.type === "pct" ? Math.round((pool * (parseFloat(d.value) || 0)) / 100) : cents(d.value));
      allocate(amount, scope).forEach((v, i) => { discount[i] += v; });
    });
    const after = net.map((v, i) => v - discount[i]);

    const serviceBase = s.serviceOn === "before" ? base.map((v, i) => v - vatExempt[i]) : after;
    /* A percent, or the flat figure printed on the receipt when the percent does not match it. */
    const serviceTotal = s.serviceType === "amt" ? cents(s.serviceAmount) : Math.round((serviceBase.reduce((a, b) => a + b, 0) * s.service) / 100);
    const service = allocate(serviceTotal, serviceBase);
    const fee = (value, how) => allocate(cents(value), how === "equal" ? ids.map(() => 1) : after);
    const delivery = fee(s.delivery, s.deliveryHow);
    const tip = fee(s.tip, s.tipHow);

    const exact = after.map((v, i) => v + service[i] + delivery[i] + tip[i]);
    const grand = exact.reduce((a, b) => a + b, 0);
    /* Others pay whole pesos if asked; you (the first person) take the difference. */
    const owes = exact.map((v) => (s.round ? Math.round(v / 100) * 100 : v));
    owes[0] = grand - owes.slice(1).reduce((a, b) => a + b, 0);

    const paid = s.people.map((p) => cents(p.paid));
    const paidOthers = paid.slice(1).reduce((a, b) => a + b, 0);
    paid[0] = grand - paidOthers;
    const balance = paid.map((v, i) => v - owes[i]);
    const settle = [];
    const left = balance.slice();
    for (;;) {
      const from = left.indexOf(Math.min(...left));
      const to = left.indexOf(Math.max(...left));
      const amount = Math.min(-left[from], left[to]);
      if (!(amount > 0)) break;
      settle.push({ from: ids[from], to: ids[to], amount });
      left[from] += amount;
      left[to] -= amount;
    }
    const receipt = cents(s.receipt);
    return { itemsTotal, unassigned, base, lines, vatExempt, senior, discount, service, delivery, tip, owes, paid, settle, grand, difference: receipt ? receipt - grand : null };
  }

  root.BillEngine = { compute, allocate, cents };
})(typeof window === "undefined" ? globalThis : window);
