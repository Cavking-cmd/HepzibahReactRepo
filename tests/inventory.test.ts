import assert from "node:assert/strict";
import test from "node:test";

import { groupByName, groupInventory, matchesSearch, sortItems, totalsOf, UNSORTED_LABEL } from "../src/lib/inventory-groups.ts";

const item = (over: Record<string, unknown>) =>
  ({
    id: Math.random().toString(36).slice(2),
    itemName: "Item",
    description: "",
    serialNumber: null,
    category: "Furniture",
    categoryId: "c1",
    subCategoryId: "s-chairs",
    subCategory: "Chairs",
    quantity: 1,
    location: "Hall",
    condition: 0,
    purchaseDate: "2025-01-01",
    value: 10,
    custodian: "Admin",
    lastVerifiedDate: null,
    ...over,
  }) as never;

const categories = [
  {
    id: "c2",
    name: "Computer Equipment",
    description: null,
    isActive: true,
    sortOrder: 1,
    subCategories: [{ id: "s-keyboards", categoryId: "c2", name: "Keyboards", description: null, isActive: true, sortOrder: 0, itemCount: 0 }],
  },
  {
    id: "c1",
    name: "Furniture",
    description: null,
    isActive: true,
    sortOrder: 0,
    subCategories: [
      { id: "s-tables", categoryId: "c1", name: "Tables", description: null, isActive: true, sortOrder: 1, itemCount: 0 },
      { id: "s-chairs", categoryId: "c1", name: "Chairs", description: null, isActive: true, sortOrder: 0, itemCount: 0 },
    ],
  },
] as never;

test("adds up units, value and condition per sub-category and category", () => {
  const groups = groupInventory(
    [
      item({ itemName: "Chairs", quantity: 412, value: 25 }),
      item({ itemName: "Kid Chairs", quantity: 36, value: 15, condition: 1 }),
      item({ itemName: "Long Tables", subCategoryId: "s-tables", quantity: 20, value: 80, condition: 2 }),
      item({ itemName: "ACER KEYBOARD", subCategoryId: "s-keyboards", category: "Computer Equipment", quantity: 1, value: 30 }),
      item({ itemName: "Keyboard", subCategoryId: "s-keyboards", category: "Computer Equipment", quantity: 2, value: 20 }),
    ],
    categories,
  );

  assert.deepEqual(groups.map((g) => g.name), ["Furniture", "Computer Equipment"]);
  const furniture = groups[0];
  assert.deepEqual(furniture.subs.map((s) => s.name), ["Chairs", "Tables"]);
  assert.equal(furniture.subs[0].units, 448);
  assert.equal(furniture.subs[0].records, 2);
  assert.equal(furniture.subs[0].value, 412 * 25 + 36 * 15);
  assert.deepEqual(furniture.subs[0].byCondition, [412, 36, 0]);
  assert.equal(furniture.units, 468);
  assert.deepEqual(furniture.byCondition, [412, 36, 20]);
  assert.equal(groups[1].subs[0].units, 3);
});

test("puts unfiled items in a final 'not sorted' group by their old category text", () => {
  const groups = groupInventory(
    [item({ subCategoryId: null, category: "Audio Equipment", itemName: "Speaker" }), item({})],
    categories,
  );
  assert.equal(groups.at(-1)?.name, UNSORTED_LABEL);
  assert.equal(groups.at(-1)?.subs[0].name, "Audio Equipment");
});

test("leaves out empty sub-categories and categories", () => {
  const groups = groupInventory([item({})], categories);
  assert.deepEqual(groups.map((g) => g.name), ["Furniture"]);
  assert.deepEqual(groups[0].subs.map((s) => s.name), ["Chairs"]);
});

test("totals treat value as per unit", () => {
  assert.equal(totalsOf([item({ quantity: 3, value: 9.99 })]).value, 29.97);
});

test("search matches name, serial, location and sub-category", () => {
  const chair = item({ itemName: "Chairs", serialNumber: "AB-1", location: "Main hall" });
  assert.equal(matchesSearch(chair, "chairs"), true);
  assert.equal(matchesSearch(chair, "ab-1"), true);
  assert.equal(matchesSearch(chair, "main"), true);
  assert.equal(matchesSearch(chair, "piano"), false);
});

test("groups same-name records inside a sub-category with their own count, A-Z", () => {
  const groups = groupByName([
    item({ itemName: "Television", quantity: 1, location: "Library", assetTag: "HPZ-VID-TV-002" }),
    item({ itemName: "Projector", quantity: 2 }),
    item({ itemName: "television ", quantity: 1, location: "Altar", assetTag: "HPZ-VID-TV-001" }),
    item({ itemName: "Television", quantity: 3, location: "Altar", assetTag: "HPZ-VID-TV-003" }),
  ]);
  assert.deepEqual(groups.map((g) => [g.name, g.units, g.records]), [
    ["Projector", 2, 1],
    ["television", 5, 3],
  ]);
  // Within a name: by location, then by tag.
  assert.deepEqual(groups[1].items.map((i: { assetTag: string }) => i.assetTag), ["HPZ-VID-TV-001", "HPZ-VID-TV-003", "HPZ-VID-TV-002"]);
});

test("sub-category groups carry their code and name groups", () => {
  const cats = [
    {
      id: "c1", name: "Furniture", code: "FUR", description: null, isActive: true, sortOrder: 0,
      subCategories: [{ id: "s-chairs", categoryId: "c1", name: "Chairs", code: "CHR", description: null, isActive: true, sortOrder: 0, itemCount: 0 }],
    },
  ] as never;
  const [furniture] = groupInventory([item({ itemName: "Folding Chair" }), item({ itemName: "Auditorium Chair" })], cats);
  assert.equal(furniture.code, "FUR");
  assert.equal(furniture.subs[0].code, "CHR");
  assert.deepEqual(furniture.subs[0].names.map((n) => n.name), ["Auditorium Chair", "Folding Chair"]);
});

test("search finds an item by its asset tag", () => {
  assert.equal(matchesSearch(item({ assetTag: "HPZ-FUR-CHR-007" }), "chr-007"), true);
  assert.equal(sortItems([item({ itemName: "b" }), item({ itemName: "A" })])[0].itemName, "A");
});
