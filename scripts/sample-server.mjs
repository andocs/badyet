/*
 * A stand-in for Supabase holding MADE-UP data, so the web app can be run and screenshotted without touching a real account.
 * Used by scripts/ui-inventory.mjs. Reads work like PostgREST for the filters the app uses; writes are accepted and ignored.
 */
import http from "node:http";

export const SAMPLE_EMAIL = "sample@example.com";
export const USER = { id: "00000000-0000-4000-8000-0000000000aa", aud: "authenticated", role: "authenticated", email: SAMPLE_EMAIL, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };

const id = (n) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const day = (back, hour = 12) => {
  const d = new Date(Date.now() - back * 86_400_000);
  d.setUTCHours(hour - 8, 0, 0, 0);
  return d.toISOString();
};
const ymd = (back) => day(back).slice(0, 10);
/** How long every read waits, so the capture can photograph loading states. */
export const sample = { delayMs: 0 };

const monthStart = (offset) => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1)).toISOString().slice(0, 10);
};

function fixtures() {
  const accounts = [
    ["Pocket", "ewallet", "#2F5BD7"], ["Sprout", "ewallet", "#087A5A"], ["Tide", "ewallet", "#0F7A95"], ["Payroll", "debit", "#B03030"],
    ["Nest", "savings", "#065F46"], ["Night card", "credit", "#334155"],
  ].map(([name, kind, color], i) => ({
    id: id(i + 1), name, kind, color, institution: null, last4: kind === "ewallet" ? null : "1111", receive_qr_path: null, sort: i, archived_at: null, created_at: day(400),
    credit_limit: kind === "credit" ? 5_000_000 : null, statement_day: kind === "credit" ? 20 : null, due_day: kind === "credit" ? 10 : null,
    warn_pct: kind === "credit" ? 80 : null, spend_target: kind === "credit" ? 6_000_000 : null, spend_target_since: null, remind_due: true, warn_on: true,
  }));
  const [pocket, sprout, tide, payroll, nest, card] = accounts.map((a) => a.id);
  const balance_anchors = [[pocket, 4_900_000], [sprout, 2_700_000], [tide, 150_000], [payroll, 4_200_000], [nest, 9_640_000], [card, -300_000]]
    .map(([account_id, amount], i) => ({ id: id(100 + i), account_id, as_of: day(200), amount, source: "wizard" }));

  const category_groups = [["Essentials", false], ["Wants", false], ["Savings", true], ["Transfers", false]]
    .map(([name, feeds_savings], i) => ({ id: id(200 + i), name, feeds_savings, sort: i, color: null }));
  const cat = (n, group, name, color) => ({ id: id(300 + n), group_id: category_groups[group].id, name, color, sort: n, archived_at: null });
  const categories = [
    cat(0, 0, "Groceries", "#12987A"), cat(1, 0, "Transport", "#4A7FE8"), cat(2, 0, "Rent", "#9A6BE0"), cat(3, 1, "Wants", "#C08A12"), cat(4, 1, "Food delivery", "#D4568F"),
    cat(5, 1, "Misc", "#64748B"), cat(6, 2, "Emergency Fund", "#12987A"), cat(7, 0, "Loans", "#0F7A95"), cat(8, 3, "Lending", null), cat(9, 3, "Transfer", null),
  ];
  const C = Object.fromEntries(categories.map((c) => [c.name, c.id]));

  const line = (n, category, name, amount, over = {}) => ({
    id: id(400 + n), category_id: C[category], name, rule: "fixed", amount, amount_second: null, pct_bp: null, cutoff: "both", account_id: null, starts_on: null, ends_on: null,
    is_draft: false, sort: n, source: "manual", counts_to_daily: false, kind: "normal", reimburse_amount: null, reimburse_cutoff: null, reimburse_day: null, plan_id: null, ...over,
  });
  const budget_lines_v2 = [
    line(0, "Groceries", "Groceries", 600_000, { counts_to_daily: true }), line(1, "Transport", "Transport", 250_000, { counts_to_daily: true }),
    line(2, "Rent", "Rent", 800_000, { account_id: payroll }), line(3, "Emergency Fund", "Emergency", 300_000, { account_id: nest }),
    line(4, "Wants", "Wants", null, { rule: "rest" }),
  ];

  const transactions = [];
  let n = 0;
  const tx = (account_id, back, amount, merchant, category, over = {}) => {
    transactions.push({
      id: id(1000 + n), account_id, occurred_at: day(back, 9 + (n % 10)), amount, merchant, kind: amount < 0 ? "expense" : "income", status: "confirmed",
      category_id: category ? C[category] : null, budget_line_id: null, transfer_peer_id: null, note: null, source: "manual", dedupe_hash: null,
      other_owner: null, from_kind: null, from_ref: null, from_name: null, refund_of: null, confirmed_at: day(back), pair_skip: false, ...over,
    });
    n += 1;
    return transactions[transactions.length - 1];
  };
  const shops = [["Food app", "Food delivery", 65_000], ["Supermarket", "Groceries", 140_000], ["Coffee shop", "Wants", 14_500], ["Bus card", "Transport", 20_000], ["Hardware shop", "Misc", 90_000]];
  for (let back = 0; back < 170; back += 2) {
    const [merchant, category, amount] = shops[back % shops.length];
    tx([pocket, sprout, card, card][back % 4], back, -(amount + (back % 7) * 1_000), merchant, category);
  }
  for (const back of [33, 24, 3]) {
    const out = tx(payroll, back, -150_000, null, "Transfer", { kind: "transfer" });
    const into = tx(card, back, 150_000, null, "Transfer", { kind: "transfer", transfer_peer_id: out.id });
    out.transfer_peer_id = into.id;
  }
  tx(sprout, 0, -14_500, "Coffee shop", null, { status: "pending", source: "notification", confirmed_at: null });
  const lent = tx(pocket, 6, -100_000, "Ana", "Lending", { kind: "transfer" });

  return {
    accounts, balance_anchors, category_groups, categories, budget_lines_v2, transactions,
    user_settings: [{ user_id: USER.id, first_payday_day: 10, second_payday_day: 25, office_days: [1, 2], rto_amount: 30_000, gmail_alert_check: true, pay_account_id: payroll, now_categories: null }],
    salary_events: [{ id: id(500), effective_month: monthStart(-12), kind: "start", pct_bp: null, new_base: 6_000_000, allowance_id: null, one_off_amount: null, one_off_taxable: false, status: "confirmed", title: "Analyst", grade: null, note: null }],
    pay_settings: [{ sss_override: null, philhealth_override: null, pagibig_override: null, tax_override_first: null, tax_override_second: null, other_deduction: 0, savings_plan_bp: 600, savings_plan_amount: null, savings_plan_fund_id: id(802) }],
    plan_assumptions: [],
    funds: [["Emergency", "cap", 30_000_000, "#12987A"], ["Travel", "cap", 8_000_000, "#4A7FE8"], ["Payroll plan", "cap", null, "#9A6BE0"]]
      .map(([name, rule, target, color], i) => ({ id: id(800 + i), name, color, priority: i + 1, rule, target, tranches: null, max_per_month: null, fixed_amount: null, reset_month: null, linked_account_id: i === 0 ? nest : null, share_bp: null, start_balance: i === 0 ? null : 1_500_000, archived_at: null })),
    allowances: [{ id: id(850), payslip_cutoff: "second", name: "Internet", amount: 150_000, frequency: "monthly", pay_month: null, taxable: false, starts_on: monthStart(-10), ends_on: null }],
    bonus_rules: [{ id: id(860), payslip_cutoff: "first", recurrence: "yearly", kind: "thirteenth", name: "13th month", pay_month: 12, once_on: null, formula: "base_multiple", base_multiple_bp: 10_000, eligible_amount: null, component_num: null, fixed_amount: null, de_minimis: 0, archived_at: null }],
    installment_plans: [
      ["Phone", "card", 3_000_000, 12, -6, card], ["Laptop", "card", 1_100_000, 10, -4, card], ["Car", "loan", 11_400_000, 24, -8, payroll],
    ].map(([name, kind, price, term_count, start, account_id], i) => ({ id: id(600 + i), name, kind, price, down_payment: 0, term_count, rate_bp: kind === "loan" ? 600 : 0, first_due_on: monthStart(start), cutoff: i === 1 ? "second" : "first", account_id, created_at: day(200) })),
    loans: [
      { id: id(700), borrower: "Ana", amount: 100_000, lent_on: ymd(6), due_on: ymd(-6), from_kind: "none", from_ref: null, from_name: null, account_id: pocket, txn_id: lent.id, txn_added: false, note: null },
      { id: id(701), borrower: "Ben", amount: 45_000, lent_on: ymd(12), due_on: ymd(1), from_kind: "none", from_ref: null, from_name: null, account_id: sprout, txn_id: null, txn_added: false, note: null },
    ],
    loan_events: [],
  };
}

/* ---------- the PostgREST subset ---------- */
const value = (raw) => (raw === "null" ? null : raw === "true" ? true : raw === "false" ? false : raw);
const comparable = (v) => (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v) ? Date.parse(v) : typeof v === "string" && /^-?\d+$/.test(v) ? Number(v) : v);
function matches(row, column, expression) {
  let negate = false;
  let expr = expression;
  if (expr.startsWith("not.")) { negate = true; expr = expr.slice(4); }
  const dot = expr.indexOf(".");
  const op = expr.slice(0, dot);
  const raw = expr.slice(dot + 1);
  const have = row[column] ?? null;
  const a = comparable(have);
  const b = comparable(value(raw));
  const list = () => raw.replace(/^\(|\)$/g, "").split(",").map((x) => x.replace(/^"|"$/g, ""));
  const result =
    op === "eq" ? String(have) === raw : op === "neq" ? String(have) !== raw : op === "is" ? have === value(raw) :
    op === "gt" ? have !== null && a > b : op === "gte" ? have !== null && a >= b : op === "lt" ? have !== null && a < b : op === "lte" ? have !== null && a <= b :
    op === "in" ? list().includes(String(have)) : op === "like" || op === "ilike" ? new RegExp(`^${raw.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/[*%]/g, ".*")}$`, op === "ilike" ? "i" : "").test(String(have)) : true;
  return negate ? !result : result;
}

export function startSampleServer(port) {
  const tables = fixtures();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://localhost");
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", ...headers });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    if (req.method === "OPTIONS") return send(204);
    if (url.pathname.startsWith("/auth/v1/")) return send(200, url.pathname.endsWith("/user") ? USER : {});
    if (!url.pathname.startsWith("/rest/v1/")) return send(404, { message: "not found" });
    const name = url.pathname.slice("/rest/v1/".length);
    const table = (tables[name] ??= []);
    const selected = () => {
      let out = [...table];
      for (const [key, expression] of url.searchParams) {
        if (["select", "order", "limit", "offset", "or", "on_conflict", "columns"].includes(key)) continue;
        out = out.filter((r) => matches(r, key, expression));
      }
      return out;
    };
    // Writes change the sample data in memory, so whole flows can be tried. Nothing is kept after the server stops.
    if (req.method !== "GET" && req.method !== "HEAD") {
      let text = "";
      req.on("data", (chunk) => (text += chunk));
      req.on("end", () => {
        const body = text ? JSON.parse(text) : {};
        let changed;
        if (req.method === "POST") {
          changed = (Array.isArray(body) ? body : [body]).map((row) => ({ id: row.id ?? crypto.randomUUID(), archived_at: null, created_at: new Date().toISOString(), transfer_peer_id: null, ...row }));
          table.push(...changed);
        } else {
          changed = selected();
          if (req.method === "DELETE") for (const row of changed) table.splice(table.indexOf(row), 1);
          else for (const row of changed) Object.assign(row, body);
        }
        if (!(req.headers.prefer ?? "").includes("return=representation")) return send(req.method === "POST" ? 201 : 204);
        const one = (req.headers.accept ?? "").includes("vnd.pgrst.object");
        return send(req.method === "POST" ? 201 : 200, one ? changed[0] : changed);
      });
      return;
    }

    const answer = () => {
    let rows = selected();
    const order = url.searchParams.get("order");
    if (order) {
      const keys = order.split(",").map((o) => o.split("."));
      rows.sort((x, y) => {
        for (const [column, direction] of keys) {
          const a = comparable(x[column] ?? ""), b = comparable(y[column] ?? "");
          if (a !== b) return (a > b ? 1 : -1) * (direction === "desc" ? -1 : 1);
        }
        return 0;
      });
    }
    const total = rows.length;
    const offset = Number(url.searchParams.get("offset") ?? 0);
    rows = rows.slice(offset, url.searchParams.has("limit") ? offset + Number(url.searchParams.get("limit")) : undefined);
    const range = { "content-range": `${rows.length ? offset : "*"}${rows.length ? `-${offset + rows.length - 1}` : ""}/${total}` };
    if ((req.headers.accept ?? "").includes("vnd.pgrst.object")) {
      return rows.length === 1 ? send(200, rows[0], range) : send(406, { code: "PGRST116", message: "no single row", details: `Results contain ${rows.length} rows` });
    }
    return send(200, req.method === "HEAD" ? undefined : rows, range);
    };
    if (sample.delayMs) setTimeout(answer, sample.delayMs);
    else answer();
  });
  return new Promise((resolve) => server.listen(port, () => resolve(server)));
}

/** The session cookie @supabase/ssr expects for a project at http://localhost. */
export function sessionCookie() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const expires_at = Math.floor(Date.now() / 1000) + 86_400;
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER.id, email: SAMPLE_EMAIL, role: "authenticated", aud: "authenticated", exp: expires_at })}.sample`;
  return { name: "sb-localhost-auth-token", value: `base64-${b64({ access_token, refresh_token: "sample", token_type: "bearer", expires_in: 86_400, expires_at, user: USER })}` };
}
