import { useState } from "react";
import { toast } from "sonner";
import { apiRequest, type InventoryCategoryDto, type InventorySubCategoryDto } from "@/lib/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Check, Pencil, Plus, X } from "lucide-react";
import { selectClass } from "./SubCategorySelect";

interface CategoryManagerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Full tree including inactive entries. */
  categories: InventoryCategoryDto[];
  onChanged: () => void;
}

type Editing =
  | { kind: "category"; id: string; name: string; code: string }
  | { kind: "sub"; id: string; name: string; code: string; categoryId: string }
  | null;

/**
 * Add, rename, move and switch off categories and sub-categories. Nothing is deleted:
 * switching one off hides it from the pickers but keeps the items already filed there.
 */
export function CategoryManagerDialog({ open, onOpenChange, categories, onChanged }: CategoryManagerDialogProps) {
  const [newCategory, setNewCategory] = useState("");
  const [newSub, setNewSub] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState(false);

  async function send(method: "POST" | "PUT", path: string, body: unknown, success: string) {
    setBusy(true);
    const result = await apiRequest(method, path, body);
    setBusy(false);
    if (!result.ok) {
      toast.error(result.body?.message ?? "That change could not be saved.");
      return false;
    }
    toast.success(result.body?.message ?? success);
    onChanged();
    return true;
  }

  async function addCategory() {
    const name = newCategory.trim();
    if (!name) return;
    const ok = await send("POST", "/api/InventoryCategories", { name, isActive: true, sortOrder: categories.length }, "Category added.");
    if (ok) setNewCategory("");
  }

  async function addSub(category: InventoryCategoryDto) {
    const name = (newSub[category.id] ?? "").trim();
    if (!name) return;
    const ok = await send(
      "POST",
      "/api/InventoryCategories/subcategories",
      { categoryId: category.id, name, isActive: true, sortOrder: category.subCategories.length },
      "Sub-category added.",
    );
    if (ok) setNewSub((prev) => ({ ...prev, [category.id]: "" }));
  }

  function saveCategory(category: InventoryCategoryDto, patch: Partial<InventoryCategoryDto>) {
    const next = { ...category, ...patch };
    return send(
      "PUT",
      `/api/InventoryCategories/${category.id}`,
      { name: next.name, code: next.code, description: next.description, isActive: next.isActive, sortOrder: next.sortOrder },
      "Category saved.",
    );
  }

  function saveSub(sub: InventorySubCategoryDto, patch: Partial<InventorySubCategoryDto>) {
    const next = { ...sub, ...patch };
    return send(
      "PUT",
      `/api/InventoryCategories/subcategories/${sub.id}`,
      {
        categoryId: next.categoryId,
        name: next.name,
        // A sub-category moved to another category gets a code that is free there.
        code: next.categoryId === sub.categoryId ? next.code : patch.code ?? null,
        description: next.description,
        isActive: next.isActive,
        sortOrder: next.sortOrder,
      },
      "Sub-category saved.",
    );
  }

  async function finishEdit() {
    if (!editing) return;
    const name = editing.name.trim();
    if (!name) return;
    if (editing.kind === "category") {
      const category = categories.find((c) => c.id === editing.id);
      if (category && (await saveCategory(category, { name, code: editing.code.trim().toUpperCase() || category.code }))) setEditing(null);
    } else {
      const sub = categories.flatMap((c) => c.subCategories).find((s) => s.id === editing.id);
      if (!sub) return;
      const code = editing.code.trim().toUpperCase();
      const patch: Partial<InventorySubCategoryDto> = { name, categoryId: editing.categoryId };
      if (code && code !== sub.code) patch.code = code;
      if (await saveSub(sub, patch)) setEditing(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Inventory categories</DialogTitle>
          <DialogDescription>
            Group like items together, e.g. Furniture → Chairs. Each has a short code that builds the asset tags
            (Furniture FUR + Chairs CHR → HPZ-FUR-CHR-001); new ones get a code automatically and you can change it with
            the pencil. Switching one off hides it from the pickers; items already filed there stay where they are.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          {categories.map((category) => (
            <div key={category.id} className={`rounded-lg border p-3 ${category.isActive ? "" : "opacity-60"}`}>
              <div className="flex flex-wrap items-center gap-2">
                {editing?.kind === "category" && editing.id === category.id ? (
                  <>
                    <Input
                      autoFocus
                      className="h-8 max-w-xs"
                      value={editing.name}
                      onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                      onKeyDown={(e) => e.key === "Enter" && void finishEdit()}
                    />
                    <Input
                      className="h-8 w-20 font-mono uppercase"
                      aria-label="Tag code"
                      title="Short code used in asset tags (2-5 letters or numbers)"
                      maxLength={5}
                      value={editing.code}
                      onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })}
                      onKeyDown={(e) => e.key === "Enter" && void finishEdit()}
                    />
                    <Button size="icon-sm" variant="ghost" onClick={() => void finishEdit()} disabled={busy} aria-label="Save name">
                      <Check className="h-4 w-4" />
                    </Button>
                    <Button size="icon-sm" variant="ghost" onClick={() => setEditing(null)} aria-label="Cancel">
                      <X className="h-4 w-4" />
                    </Button>
                  </>
                ) : (
                  <>
                    <p className="font-semibold">{category.name}</p>
                    {category.code && <span className="font-mono text-xs text-muted-foreground">{category.code}</span>}
                    {!category.isActive && <Badge variant="outline">Off</Badge>}
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      onClick={() => setEditing({ kind: "category", id: category.id, name: category.name, code: category.code ?? "" })}
                      aria-label={`Rename ${category.name}`}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                  </>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  className="ml-auto"
                  disabled={busy}
                  onClick={() => void saveCategory(category, { isActive: !category.isActive })}
                >
                  {category.isActive ? "Switch off" : "Switch on"}
                </Button>
              </div>

              <ul className="mt-2 space-y-1">
                {category.subCategories.map((sub) => (
                  <li key={sub.id} className={`flex flex-wrap items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted/50 ${sub.isActive ? "" : "opacity-60"}`}>
                    {editing?.kind === "sub" && editing.id === sub.id ? (
                      <>
                        <Input
                          autoFocus
                          className="h-8 max-w-[14rem]"
                          value={editing.name}
                          onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                          onKeyDown={(e) => e.key === "Enter" && void finishEdit()}
                        />
                        <Input
                          className="h-8 w-20 font-mono uppercase"
                          aria-label="Tag code"
                          title="Short code used in asset tags (2-5 letters or numbers)"
                          maxLength={5}
                          value={editing.code}
                          onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })}
                          onKeyDown={(e) => e.key === "Enter" && void finishEdit()}
                        />
                        <select
                          aria-label="Category"
                          className={`${selectClass} h-8 max-w-[12rem]`}
                          value={editing.categoryId}
                          onChange={(e) => setEditing({ ...editing, categoryId: e.target.value })}
                        >
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                        <Button size="icon-sm" variant="ghost" onClick={() => void finishEdit()} disabled={busy} aria-label="Save">
                          <Check className="h-4 w-4" />
                        </Button>
                        <Button size="icon-sm" variant="ghost" onClick={() => setEditing(null)} aria-label="Cancel">
                          <X className="h-4 w-4" />
                        </Button>
                      </>
                    ) : (
                      <>
                        <span>{sub.name}</span>
                        {sub.code && <span className="font-mono text-xs text-muted-foreground">{sub.code}</span>}
                        <span className="text-xs text-muted-foreground">
                          {sub.itemCount} record{sub.itemCount === 1 ? "" : "s"}
                        </span>
                        {!sub.isActive && <Badge variant="outline">Off</Badge>}
                        <Button
                          size="icon-sm"
                          variant="ghost"
                          onClick={() => setEditing({ kind: "sub", id: sub.id, name: sub.name, code: sub.code ?? "", categoryId: sub.categoryId })}
                          aria-label={`Rename ${sub.name}`}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                      </>
                    )}
                    <Button size="sm" variant="ghost" className="ml-auto h-7" disabled={busy} onClick={() => void saveSub(sub, { isActive: !sub.isActive })}>
                      {sub.isActive ? "Switch off" : "Switch on"}
                    </Button>
                  </li>
                ))}
              </ul>

              <div className="mt-2 flex gap-2">
                <Input
                  className="h-8"
                  placeholder={`New sub-category in ${category.name}, e.g. Folding Chairs`}
                  value={newSub[category.id] ?? ""}
                  onChange={(e) => setNewSub((prev) => ({ ...prev, [category.id]: e.target.value }))}
                  onKeyDown={(e) => e.key === "Enter" && void addSub(category)}
                />
                <Button size="sm" variant="outline" onClick={() => void addSub(category)} disabled={busy || !(newSub[category.id] ?? "").trim()}>
                  <Plus className="h-4 w-4" /> Add
                </Button>
              </div>
            </div>
          ))}
        </div>

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:items-center">
          <div className="flex w-full gap-2">
            <Input
              placeholder="New category, e.g. Children's Ministry"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && void addCategory()}
            />
            <Button onClick={() => void addCategory()} disabled={busy || !newCategory.trim()}>
              <Plus className="h-4 w-4" /> Add Category
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
