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

export interface SubCategoryGroup extends InventoryTotals {
  /** Sub-category id, or null for the "not sorted yet" buckets. */
  id: string | null;
  name: string;
  isActive: boolean;
  items: InventoryItemDto[];
}

export interface CategoryGroup extends InventoryTotals {
  /** Category id, or null for items not sorted yet. */
  id: string | null;
  name: string;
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

const byName = (a: { name: string }, b: { name: string }) =>
  a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true });

/**
 * Groups inventory into category → sub-category with totals at every level, in the
 * order set on the categories. Empty sub-categories and categories are left out.
 * Items without a sub-category (older items not filed yet) go into a final
 * "Not sorted yet" group, split by the category text they were typed with.
 */
export function groupInventory(items: InventoryItemDto[], categories: InventoryCategoryDto[]): CategoryGroup[] {
  const subIndex = new Map<string, { categoryId: string; name: string; isActive: boolean }>();
  categories.forEach((c) => c.subCategories.forEach((s) => subIndex.set(s.id, { categoryId: c.id, name: s.name, isActive: s.isActive })));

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

  const sortItems = (list: InventoryItemDto[]) =>
    [...list].sort((a, b) => a.itemName.localeCompare(b.itemName, undefined, { sensitivity: "base", numeric: true }));

  const groups: CategoryGroup[] = [];
  const orderedCategories = [...categories].sort((a, b) => a.sortOrder - b.sortOrder || byName(a, b));

  for (const category of orderedCategories) {
    const group: CategoryGroup = { id: category.id, name: category.name, isActive: category.isActive, subs: [], ...emptyTotals() };
    const orderedSubs = [...category.subCategories].sort((a, b) => a.sortOrder - b.sortOrder || byName(a, b));
    for (const sub of orderedSubs) {
      const list = bySub.get(sub.id);
      if (!list || list.length === 0) continue;
      const subGroup: SubCategoryGroup = { id: sub.id, name: sub.name, isActive: sub.isActive, items: sortItems(list), ...totalsOf(list) };
      group.subs.push(subGroup);
      merge(group, subGroup);
    }
    if (group.subs.length > 0) {
      group.value = Math.round(group.value * 100) / 100;
      groups.push(group);
    }
  }

  if (unsorted.size > 0) {
    const group: CategoryGroup = { id: UNSORTED_ID, name: UNSORTED_LABEL, isActive: true, subs: [], ...emptyTotals() };
    [...unsorted.entries()]
      .sort(([a], [b]) => a.localeCompare(b, undefined, { sensitivity: "base" }))
      .forEach(([name, list]) => {
        const subGroup: SubCategoryGroup = { id: null, name, isActive: true, items: sortItems(list), ...totalsOf(list) };
        group.subs.push(subGroup);
        merge(group, subGroup);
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
  return [item.itemName, item.description, item.serialNumber, item.location, item.custodian, item.category, item.subCategory]
    .some((field) => (field ?? "").toLowerCase().includes(q));
}
