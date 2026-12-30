import type { ShoppingLine, ShoppingList } from './types';
import { nanoid } from './id';

const key = (n: string) => n.replace(/[‎‏‪-‮⁦-⁩]/g, '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Add scanned/spoken items to a list: existing items stay, a checked match is unchecked,
 *  and exact duplicates (from the list or within the new items) are dropped.
 *  The weekly list shows newest first, so the batch is stored reversed: it reads top to bottom as written. */
export function mergeItems(list: ShoppingList, items: { name: string; qty: number }[]): { list: ShoppingList; added: number } {
  let added = 0;
  const lines = list.lines.map((l) => ({ ...l }));
  const batch: ShoppingLine[] = [];
  for (const it of items) {
    const same = (l: ShoppingLine) => key(l.name) === key(it.name);
    if (batch.some(same)) continue;
    const at = lines.findIndex(same);
    if (at !== -1) {
      if (lines[at].checked) { batch.push({ ...lines.splice(at, 1)[0], checked: false }); added++; }
      continue;
    }
    batch.push({ id: nanoid(8), name: it.name.trim(), qty: it.qty, checked: false, oneOff: true });
    added++;
  }
  const now = Date.now();
  lines.push(...batch.reverse().map((l, i) => ({ ...l, order: now + i })));
  const seen = new Set<string>();
  return { list: { ...list, lines: lines.filter((l) => { const k = key(l.name); if (seen.has(k)) return false; seen.add(k); return true; }) }, added };
}
