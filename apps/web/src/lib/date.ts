/** 全站固定 Asia/Macau（UTC+8，無日光節約） */
const OFFSET_MS = 8 * 60 * 60 * 1000;

export interface DayCell {
  y: number;
  m: number;
  d: number;
  /** YYYY-MM-DD */
  key: string;
  inMonth: boolean;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** 把 UTC 瞬間位移成「澳門牆上時間」再讀 UTC 欄位 */
function shifted(value: string | Date): Date {
  const d = typeof value === 'string' ? new Date(value) : value;
  return new Date(d.getTime() + OFFSET_MS);
}

export function macauParts(value: string | Date): {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
} {
  const s = shifted(value);
  return {
    y: s.getUTCFullYear(),
    m: s.getUTCMonth() + 1,
    d: s.getUTCDate(),
    hh: s.getUTCHours(),
    mm: s.getUTCMinutes(),
  };
}

export function dateKey(value: string | Date): string {
  const p = macauParts(value);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}

export function keyOf(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`;
}

export function formatDate(value: string | Date): string {
  const p = macauParts(value);
  return `${p.y}/${pad(p.m)}/${pad(p.d)}`;
}

export function formatDateTime(value: string | Date): string {
  const p = macauParts(value);
  return `${p.y}/${pad(p.m)}/${pad(p.d)} ${pad(p.hh)}:${pad(p.mm)}`;
}

export function formatTime(value: string | Date): string {
  const p = macauParts(value);
  return `${pad(p.hh)}:${pad(p.mm)}`;
}

export function formatMonthTitle(y: number, m: number): string {
  return `${y} 年 ${m} 月`;
}

export function todayParts(): { y: number; m: number; d: number } {
  const p = macauParts(new Date());
  return { y: p.y, m: p.m, d: p.d };
}

export function todayKey(): string {
  const p = todayParts();
  return keyOf(p.y, p.m, p.d);
}

/** 週一為一週起點 */
function weekdayIndexMonFirst(d: Date): number {
  const wd = d.getUTCDay(); // 0=Sun
  return (wd + 6) % 7;
}

/** 月視圖 6×7 格（含前後月補格） */
export function monthGrid(year: number, month: number): DayCell[] {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const offset = weekdayIndexMonFirst(first);
  const start = new Date(first.getTime() - offset * 86_400_000);

  const cells: DayCell[] = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(start.getTime() + i * 86_400_000);
    const y = d.getUTCFullYear();
    const m = d.getUTCMonth() + 1;
    const day = d.getUTCDate();
    cells.push({ y, m, d: day, key: keyOf(y, m, day), inMonth: m === month && y === year });
  }
  return cells;
}

/** 以某日所在週（週一～週日）回傳 7 格 */
export function weekGrid(anchorKey: string): DayCell[] {
  const [y, m, d] = anchorKey.split('-').map((v) => Number.parseInt(v, 10)) as [number, number, number];
  const anchor = new Date(Date.UTC(y, m - 1, d));
  const offset = weekdayIndexMonFirst(anchor);
  const start = new Date(anchor.getTime() - offset * 86_400_000);

  const cells: DayCell[] = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(start.getTime() + i * 86_400_000);
    const cy = cur.getUTCFullYear();
    const cm = cur.getUTCMonth() + 1;
    const cd = cur.getUTCDate();
    cells.push({ y: cy, m: cm, d: cd, key: keyOf(cy, cm, cd), inMonth: true });
  }
  return cells;
}

export function addMonths(year: number, month: number, delta: number): { y: number; m: number } {
  const idx = (year * 12 + (month - 1)) + delta;
  return { y: Math.floor(idx / 12), m: (idx % 12) + 1 };
}

export function addDaysKey(key: string, delta: number): string {
  const [y, m, d] = key.split('-').map((v) => Number.parseInt(v, 10)) as [number, number, number];
  const dt = new Date(Date.UTC(y, m - 1, d) + delta * 86_400_000);
  return keyOf(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

/** 澳門當日 00:00 的 UTC ISO */
export function dayStartIso(key: string): string {
  return new Date(`${key}T00:00:00+08:00`).toISOString();
}

/** 澳門當日 23:59:59.999 的 UTC ISO */
export function dayEndIso(key: string): string {
  return new Date(`${key}T23:59:59.999+08:00`).toISOString();
}

/** datetime-local 值（視為澳門時間）→ UTC ISO */
export function localInputToIso(value: string): string {
  return new Date(`${value}:00+08:00`).toISOString();
}

/** UTC ISO → datetime-local 值（澳門時間） */
export function isoToLocalInput(value: string): string {
  const p = macauParts(value);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(p.hh)}:${pad(p.mm)}`;
}

export function isOverdue(value: string): boolean {
  return new Date(value).getTime() < Date.now();
}

export function isSameKey(value: string, key: string): boolean {
  return dateKey(value) === key;
}

export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日'] as const;
