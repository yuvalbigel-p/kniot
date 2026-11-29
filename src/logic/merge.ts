import type { ShoppingList } from './types';
import { nanoid } from './id';

const key = (n: string) => n.replace(/[‎‏‪-‮⁦-⁩]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Add scanned/spoken items to a list: existing items stay, a checked match is unchecked,
 *  and exact duplicates (from the list or within the new items) are dropped. */
export function mergeItems(list: ShoppingList, items: { name: string; qty: number }[]): { list: ShoppingList; added: number } {
  let added = 0;
  const lines = list.lines.map((l) => ({ ...l }));
  for (const it of items) {
    const ex = lines.find((l) => key(l.name) === key(it.name));
    if (ex) { if (ex.checked) { ex.checked = false; added++; } continue; }
    lines.push({ id: nanoid(8), name: it.name.trim(), qty: it.qty, checked: false, oneOff: true });
    added++;
  }
  const seen = new Set<string>();
  return { list: { ...list, lines: lines.filter((l) => { const k = key(l.name); if (seen.has(k)) return false; seen.add(k); return true; }) }, added };
}
