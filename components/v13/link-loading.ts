"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * Where you are heading after clicking a link to another address in this app, until that page arrives (or after a safety
 * timeout). Null when nothing is loading.
 */
export function useLinkLoading(): URL | null {
  const search = useSearchParams().toString();
  const here = `${usePathname()}?${search}`;
  // The address you were on when you clicked. While it is still the current address, the next page has not arrived.
  const [go, setGo] = useState<{ from: string; to: URL } | null>(null);
  const loading = go !== null && go.from === here ? go.to : null;

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setGo({ from: `${window.location.pathname}?${window.location.search.replace(/^\?/, "")}`, to: url });
    };
    // Capture, so it is heard before the link component takes the click over.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Never leave an indicator up if the navigation was cancelled or failed.
  useEffect(() => {
    if (!loading) return;
    const t = window.setTimeout(() => setGo(null), 15_000);
    return () => window.clearTimeout(t);
  }, [loading]);

  return loading;
}
