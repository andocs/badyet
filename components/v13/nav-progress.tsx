"use client";

import { useLinkLoading } from "./link-loading";

/** A thin bar across the top while a page or tab you picked is still loading, so a slow selection visibly responds at once. */
export function NavProgress() {
  return useLinkLoading() ? <div className="v-navbar" role="progressbar" aria-label="Loading" /> : null;
}
