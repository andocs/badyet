/** `ids` with `id` moved to position `to` (kept inside the list). The same array comes back when nothing moves. */
export function moveTo(ids: string[], id: string, to: number): string[] {
  const from = ids.indexOf(id);
  const at = Math.max(0, Math.min(ids.length - 1, to));
  if (from < 0 || from === at) return ids;
  const next = ids.filter((x) => x !== id);
  next.splice(at, 0, id);
  return next;
}
