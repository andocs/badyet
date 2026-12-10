const PATHS = {
  pay: "M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z",
  back: "M9 8 5 12l4 4M5 12h9a5 5 0 0 1 5 5",
  card: "M3 6h18v12H3zM3 10h18",
  office: "M4 8h16v11H4zM9 8V5h6v3",
  target: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  ok: "M4 12.5l5 5L20 6.5",
  part: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 4v16",
  later: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2",
  no: "M6 6l12 12M18 6L6 18",
  edit: "M4 20h4L19 9l-4-4L4 16v4z",
  slip: "M6 3h9l4 4v14H6zM9 11h7M9 15h7",
  up: "M12 19V5M6 11l6-6 6 6",
  down: "M12 5v14M6 13l6 6 6-6",
} as const;

export type ReminderIconName = keyof typeof PATHS;

export function ReminderIcon({ name }: { name: ReminderIconName }) {
  return (
    <svg className="v-i" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
