import type { InventoryCategoryDto, InventoryItemDto } from "@/lib/api";

/** Units by condition: [Good, Needs Repair, Replace]. */
export type ConditionCounts = [number, number, number];

export interface InventoryTotals {
  /** Inventory records (rows). */
  records: number;
  /** Sum of quantities: "how many chairs do we have". */
  units: number;
  /** Sum of quantity × value per unit. */
  value: number;
  byCondition: ConditionCounts;
}

/** Records with the same name inside a sub-category, e.g. all the "Television" records. */
export interface NameGroup extends InventoryTotals {
  name: string;
  items: InventoryItemDto[];
}

export interface SubCategoryGroup extends InventoryTotals {
  /** Sub-category id, or null for the "not sorted yet" buckets. */
  id: string | null;
  name: string;
  /** Short code used in asset tags, e.g. CHR. */
  code: string | null;
  isActive: boolean;
  /** Every record, A–Z by name, then location, then tag. */
  items: InventoryItemDto[];
  /** The same records grouped by name, A–Z, each with its own count. */
  names: NameGroup[];
}

export interface CategoryGroup extends InventoryTotals {
  /** Category id, or null for items not sorted yet. */
  id: string | null;
  name: string;
  /** Short code used in asset tags, e.g. FUR. */
  code: string | null;
  isActive: boolean;
  subs: SubCategoryGroup[];
}

export const UNSORTED_ID = null;
export const UNSORTED_LABEL = "Not sorted yet";

function emptyTotals(): InventoryTotals {
  return { records: 0, units: 0, value: 0, byCondition: [0, 0, 0] };
}

function add(totals: InventoryTotals, item: InventoryItemDto) {
  const qty = Number.isFinite(item.quantity) ? Math.max(0, item.quantity) : 0;
  totals.records += 1;
  totals.units += qty;
  totals.value += qty * (Number.isFinite(item.value) ? item.value : 0);
  const index = item.condition === 1 ? 1 : item.condition === 2 ? 2 : 0;
  totals.byCondition[index] += qty;
}

function merge(into: InventoryTotals, from: InventoryTotals) {
  into.records += from.records;
  into.units += from.units;
  into.value += from.value;
  into.byCondition = [
    into.byCondition[0] + from.byCondition[0],
    into.byCondition[1] + from.byCondition[1],
    into.byCondition[2] + from.byCondition[2],
  ];
}

export function totalsOf(items: InventoryItemDto[]): InventoryTotals {
  const totals = emptyTotals();
  items.forEach((item) => add(totals, item));
  totals.value = Math.round(totals.value * 100) / 100;
  return totals;
}

const compareText = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true });
const byName = (a: { name: string }, b: { name: string }) => compareText(a.name, b.name);

/** A–Z by name, then by location, then by asset tag. */
export function sortItems(list: InventoryItemDto[]): InventoryItemDto[] {
  return [...list].sort(
    (a, b) =>
      compareText(a.itemName.trim(), b.itemName.trim()) ||
      compareText(a.location ?? "", b.location ?? "") ||
      compareText(a.assetTag ?? "", b.assetTag ?? ""),
  );
}

/** Groups records that share a name (ignoring case and extra spaces), each with its own totals. */
export function groupByName(items: InventoryItemDto[]): NameGroup[] {
  const groups = new Map<string, InventoryItemDto[]>();
  for (const item of sortItems(items)) {
    const key = item.itemName.trim().replace(/\s+/g, " ").toLowerCase();
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  return [...groups.values()].map((list) => ({ name: list[0].itemName.trim(), items: list, ...totalsOf(list) }));
}

function subGroup(id: string | null, name: string, code: string | null, isActive: boolean, list: InventoryItemDto[]): SubCategoryGroup {
  return { id, name, code, isActive, items: sortItems(list), names: groupByName(list), ...totalsOf(list) };
}

/**
 * Groups inventory into category → sub-category with totals at every level, in the
 * order set on the categories. Empty sub-categories and categories are left out.
 * Items without a sub-category (older items not filed yet) go into a final
 * "Not sorted yet" group, split by the category text they were typed with.
 */
export function groupInventory(items: InventoryItemDto[], categories: InventoryCategoryDto[]): CategoryGroup[] {
  const subIndex = new Set<string>();
  categories.forEach((c) => c.subCategories.forEach((s) => subIndex.add(s.id)));

  const bySub = new Map<string, InventoryItemDto[]>();
  const unsorted = new Map<string, InventoryItemDto[]>();

  for (const item of items) {
    if (item.subCategoryId && subIndex.has(item.subCategoryId)) {
      const list = bySub.get(item.subCategoryId) ?? [];
      list.push(item);
      bySub.set(item.subCategoryId, list);
    } else {
      const key = item.category?.trim() || "No category";
      const list = unsorted.get(key) ?? [];
      list.push(item);
      unsorted.set(key, list);
    }
  }

  const groups: CategoryGroup[] = [];
  const orderedCategories = [...categories].sort((a, b) => a.sortOrder - b.sortOrder || byName(a, b));

  for (const category of orderedCategories) {
    const group: CategoryGroup = { id: category.id, name: category.name, code: category.code ?? null, isActive: category.isActive, subs: [], ...emptyTotals() };
    const orderedSubs = [...category.subCategories].sort((a, b) => a.sortOrder - b.sortOrder || byName(a, b));
    for (const sub of orderedSubs) {
      const list = bySub.get(sub.id);
      if (!list || list.length === 0) continue;
      const one = subGroup(sub.id, sub.name, sub.code ?? null, sub.isActive, list);
      group.subs.push(one);
      merge(group, one);
    }
    if (group.subs.length > 0) {
      group.value = Math.round(group.value * 100) / 100;
      groups.push(group);
    }
  }

  if (unsorted.size > 0) {
    const group: CategoryGroup = { id: UNSORTED_ID, name: UNSORTED_LABEL, code: null, isActive: true, subs: [], ...emptyTotals() };
    [...unsorted.entries()]
      .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
      .forEach(([name, list]) => {
        const one = subGroup(null, name, null, true, list);
        group.subs.push(one);
        merge(group, one);
      });
    group.value = Math.round(group.value * 100) / 100;
    groups.push(group);
  }

  return groups;
}

/** Case-insensitive search across the fields people look things up by. */
export function matchesSearch(item: InventoryItemDto, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [item.assetTag, item.itemName, item.description, item.serialNumber, item.location, item.custodian, item.category, item.subCategory]
    .some((field) => (field ?? "").toLowerCase().includes(q));
}
