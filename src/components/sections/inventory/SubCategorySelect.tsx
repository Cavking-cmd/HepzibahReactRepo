import { useState } from "react";
import type { InventoryCategoryDto } from "@/lib/api";

export const selectClass =
  "h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50";

interface SubCategorySelectProps {
  categories: InventoryCategoryDto[];
  /** Selected sub-category id ("" for none). */
  value: string;
  onChange: (subCategoryId: string) => void;
  /** Keep this (possibly deactivated) sub-category selectable, e.g. the item's current one. */
  keepId?: string | null;
  idPrefix?: string;
  invalid?: boolean;
}

/** Category then sub-category, as two dropdowns. Only active entries are offered for new choices. */
export function SubCategorySelect({ categories, value, onChange, keepId, idPrefix = "sc", invalid }: SubCategorySelectProps) {
  const usable = (active: boolean, id: string) => active || id === keepId;
  const visible = categories
    .map((c) => ({ ...c, subCategories: c.subCategories.filter((s) => usable(s.isActive && c.isActive, s.id)) }))
    .filter((c) => c.subCategories.length > 0);

  // The category follows the chosen sub-category; before one is chosen, remember the pick.
  const [pickedCategory, setPickedCategory] = useState("");
  const fromValue = visible.find((c) => c.subCategories.some((s) => s.id === value))?.id;
  const categoryId = fromValue ?? pickedCategory;
  const selectedCategory = visible.find((c) => c.id === categoryId);

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-category`} className="text-sm font-medium">
          Category *
        </label>
        <select
          id={`${idPrefix}-category`}
          className={`${selectClass} ${invalid && !categoryId ? "border-destructive" : ""}`}
          value={categoryId}
          onChange={(e) => {
            const next = visible.find((c) => c.id === e.target.value);
            setPickedCategory(e.target.value);
            // Pick the sub-category straight away when there is only one.
            onChange(next && next.subCategories.length === 1 ? next.subCategories[0].id : "");
          }}
        >
          <option value="">Choose a category</option>
          {visible.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-sub`} className="text-sm font-medium">
          Sub-category *
        </label>
        <select
          id={`${idPrefix}-sub`}
          className={`${selectClass} ${invalid && !value ? "border-destructive" : ""}`}
          value={fromValue ? value : ""}
          disabled={!selectedCategory}
          onChange={(e) => onChange(e.target.value)}
        >
          <option value="">{selectedCategory ? "Choose a sub-category" : "Choose a category first"}</option>
          {(selectedCategory?.subCategories ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
              {!s.isActive ? " (inactive)" : ""}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
