import "../v13.css";
import "../v13-kit.css";
import "../v13-cards.css";
import "../v13-loans.css";
import "../v13-history.css";
import "../v13-quickadd.css";
import "../v13-popups.css";
import "../v13-r85-now.css";
import "../v13-r85-inbox.css";
import "../v13-r85-pages.css";
import "../v13-r85-nav.css";
import "../v13-r85-accounts.css";
import "../v13-r86.css";
import { Suspense } from "react";
import { AutoRefresh } from "@/components/v13/auto-refresh";
import { NavProgress } from "@/components/v13/nav-progress";
import { V13Shell } from "@/components/v13/shell";
import { createClient } from "@/lib/supabase/server";

// The rehaul shell. The pages that have not been rebuilt yet still live in the (app) group with the old shell.
export default async function V13Layout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  let pending = 0;
  let accounts: { id: string; name: string }[] = [];
  let categories: { id: string; name: string }[] = [];
  if (supabase) {
    const [p, h, a, c] = await Promise.all([
      supabase.from("transactions").select("id", { count: "exact", head: true }).eq("status", "pending"),
      // Captures the phone is holding until an account is chosen wait in the Inbox too, so they count.
      supabase.from("held_captures").select("hash", { count: "exact", head: true }),
      supabase.from("accounts").select("id, name").is("archived_at", null).order("sort"),
      supabase.from("categories").select("id, name").is("archived_at", null).neq("name", "Transfer").neq("name", "Lending").order("sort"),
    ]);
    pending = (p.count ?? 0) + (h.error ? 0 : (h.count ?? 0));
    accounts = (a.data ?? []) as typeof accounts;
    categories = (c.data ?? []) as typeof categories;
  }
  return (
    <V13Shell pending={pending} accounts={accounts} categories={categories}>
      <Suspense fallback={null}><NavProgress /></Suspense>
      <AutoRefresh />
      {children}
    </V13Shell>
  );
}
