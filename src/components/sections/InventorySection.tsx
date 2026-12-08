import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { apiList, apiRequest, ITEM_CONDITION_NAMES, type InventoryCategoryDto, type InventoryItemDto } from "@/lib/api";
import { groupInventory, matchesSearch, totalsOf, UNSORTED_LABEL, type CategoryGroup, type SubCategoryGroup } from "@/lib/inventory-groups";
import { useCrudList } from "@/hooks/useCrudList";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ChevronDown, ChevronRight, FileDown, FolderTree, Merge, Pencil, Plus, PlusSquare, Search, Trash2 } from "lucide-react";
import { downloadTablePdf } from "@/lib/pdf";
import { SubCategorySelect, selectClass } from "@/components/sections/inventory/SubCategorySelect";
import { CategoryManagerDialog } from "@/components/sections/inventory/CategoryManagerDialog";

interface InventorySectionProps {
  canWrite: boolean;
}

const emptyForm = {
  itemName: "",
  description: "",
  serialNumber: "",
  subCategoryId: "",
  quantity: "1",
  location: "",
  condition: "0",
  purchaseDate: "",
  value: "0",
  custodian: "",
  lastVerifiedDate: "",
};

const conditionVariant = (c: number): "default" | "secondary" | "destructive" => {
  if (c === 0) return "default";
  if (c === 1) return "secondary";
  return "destructive";
};

const money = (amount: number) => amount.toLocaleString(undefined, { style: "currency", currency: "CAD" });
const count = (n: number) => n.toLocaleString();

/** "Good 412 · Needs repair 36 · Replace 0", leaving out zeros. */
function ConditionChips({ byCondition }: { byCondition: [number, number, number] }) {
  const parts = ITEM_CONDITION_NAMES.map((name, i) => ({ name, n: byCondition[i], i })).filter((p) => p.n > 0);
  if (parts.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {parts.map((p) => (
        <Badge key={p.name} variant={conditionVariant(p.i)} className="font-normal">
          {p.name} {count(p.n)}
        </Badge>
      ))}
    </div>
  );
}

const subKey = (category: CategoryGroup, sub: SubCategoryGroup) => `${category.id ?? "unsorted"}:${sub.id ?? sub.name}`;

export function InventorySection({ canWrite }: InventorySectionProps) {
  const { items, loading, refresh } = useCrudList<InventoryItemDto>("/api/InventoryItem");
  const [categories, setCategories] = useState<InventoryCategoryDto[]>([]);
  const [search, setSearch] = useState("");
  const [conditionFilter, setConditionFilter] = useState("all");
  const [openSubs, setOpenSubs] = useState<Set<string>>(new Set());
  const [collapsedCategories, setCollapsedCategories] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [moveTarget, setMoveTarget] = useState("");

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<InventoryItemDto | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [formTried, setFormTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<InventoryItemDto | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);

  // Add to / take off an existing record's count.
  const [adjustTarget, setAdjustTarget] = useState<InventoryItemDto | null>(null);
  const [adjustMode, setAdjustMode] = useState<"add" | "remove">("add");
  const [adjustAmount, setAdjustAmount] = useState("1");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjusting, setAdjusting] = useState(false);

  // Merge duplicate records into one.
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeKeep, setMergeKeep] = useState("");
  const [merging, setMerging] = useState(false);

  const loadCategories = useCallback(async () => {
    setCategories(await apiList<InventoryCategoryDto>("/api/InventoryCategories?includeInactive=true"));
  }, []);

  useEffect(() => {
    void loadCategories();
  }, [loadCategories]);

  const filtered = useMemo(
    () =>
      items.filter(
        (item) => matchesSearch(item, search) && (conditionFilter === "all" || String(item.condition) === conditionFilter),
      ),
    [items, search, conditionFilter],
  );
  const groups = useMemo(() => groupInventory(filtered, categories), [filtered, categories]);
  const overall = useMemo(() => totalsOf(items), [items]);
  const unsortedCount = useMemo(
    () => groups.find((g) => g.id === null)?.records ?? 0,
    [groups],
  );
  const searching = search.trim().length > 0 || conditionFilter !== "all";

  function toggle<T>(set: Set<T>, value: T, apply: (next: Set<T>) => void) {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    apply(next);
  }

  function openCreate(subCategoryId = "") {
    setEditing(null);
    setForm({ ...emptyForm, subCategoryId });
    setFormTried(false);
    setOpen(true);
  }

  function openEdit(item: InventoryItemDto) {
    setEditing(item);
    setForm({
      itemName: item.itemName,
      description: item.description,
      serialNumber: item.serialNumber ?? "",
      subCategoryId: item.subCategoryId ?? "",
      quantity: String(item.quantity),
      location: item.location,
      condition: String(item.condition),
      purchaseDate: item.purchaseDate.slice(0, 10),
      value: String(item.value),
      custodian: item.custodian,
      lastVerifiedDate: item.lastVerifiedDate ? item.lastVerifiedDate.slice(0, 10) : "",
    });
    setFormTried(false);
    setOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormTried(true);
    if (!form.subCategoryId) {
      toast.error("Choose a category and sub-category.");
      return;
    }
    setSaving(true);

    const payload = {
      itemName: form.itemName,
      description: form.description,
      serialNumber: form.serialNumber || null,
      subCategoryId: form.subCategoryId,
      quantity: Number(form.quantity) || 0,
      location: form.location,
      condition: Number(form.condition),
      purchaseDate: form.purchaseDate,
      value: Number(form.value) || 0,
      custodian: form.custodian,
      lastVerifiedDate: form.lastVerifiedDate || null,
    };

    const result = editing
      ? await apiRequest("PUT", `/api/InventoryItem/${editing.id}`, { id: editing.id, ...payload })
      : await apiRequest("POST", "/api/InventoryItem", payload);

    setSaving(false);

    if (result.ok) {
      toast.success(editing ? "Item updated." : "Item created.");
      setOpen(false);
      refresh();
      void loadCategories();
    } else {
      toast.error(result.body?.message ?? "Failed to save item.");
    }
  }

  async function handleDelete(item: InventoryItemDto) {
    const result = await apiRequest("DELETE", `/api/InventoryItem/${item.id}`);
    if (result.ok) {
      toast.success("Item deleted.");
      refresh();
      void loadCategories();
    } else {
      toast.error(result.body?.message ?? "Failed to delete item.");
    }
  }

  function openAdjust(item: InventoryItemDto, mode: "add" | "remove" = "add", amount = "1", reason = "") {
    setAdjustTarget(item);
    setAdjustMode(mode);
    setAdjustAmount(amount);
    setAdjustReason(reason);
  }

  const adjustBy = Math.max(0, Math.floor(Number(adjustAmount) || 0));
  const adjustAfter = adjustTarget ? adjustTarget.quantity + (adjustMode === "add" ? adjustBy : -adjustBy) : 0;

  async function submitAdjust() {
    if (!adjustTarget || adjustBy === 0) return;
    if (adjustAfter < 0) {
      toast.error(`Only ${adjustTarget.quantity} on record.`);
      return;
    }
    setAdjusting(true);
    const result = await apiRequest("POST", `/api/InventoryItem/${adjustTarget.id}/adjust`, {
      change: adjustMode === "add" ? adjustBy : -adjustBy,
      reason: adjustReason.trim() || null,
    });
    setAdjusting(false);
    if (!result.ok) {
      toast.error(result.body?.message ?? "The count could not be changed.");
      return;
    }
    toast.success(result.body?.message ?? "Count updated.");
    setAdjustTarget(null);
    refresh();
  }

  const selectedItems = items.filter((i) => selected.has(i.id));
  const mergeTotal = selectedItems.reduce((n, i) => n + i.quantity, 0);

  function openMerge() {
    // Default to keeping the record with the most units.
    const keep = [...selectedItems].sort((a, b) => b.quantity - a.quantity)[0];
    setMergeKeep(keep?.id ?? "");
    setMergeOpen(true);
  }

  async function submitMerge() {
    if (!mergeKeep || selectedItems.length < 2) return;
    setMerging(true);
    const result = await apiRequest("POST", "/api/InventoryItem/merge", {
      keepId: mergeKeep,
      mergeIds: selectedItems.map((i) => i.id).filter((id) => id !== mergeKeep),
    });
    setMerging(false);
    if (!result.ok) {
      toast.error(result.body?.message ?? "The records could not be merged.");
      return;
    }
    toast.success(result.body?.message ?? "Records merged.");
    setMergeOpen(false);
    setSelected(new Set());
    refresh();
    void loadCategories();
  }

  // When adding a new item, spot one with the same name already filed in that sub-category.
  const duplicateOfNew =
    !editing && form.subCategoryId && form.itemName.trim()
      ? items.find(
          (i) =>
            i.subCategoryId === form.subCategoryId &&
            i.itemName.trim().toLowerCase() === form.itemName.trim().toLowerCase(),
        )
      : undefined;

  async function moveSelected() {
    if (!moveTarget || selected.size === 0) return;
    const result = await apiRequest("POST", "/api/InventoryCategories/move-items", {
      itemIds: [...selected],
      subCategoryId: moveTarget,
    });
    if (!result.ok) {
      toast.error(result.body?.message ?? "The items could not be moved.");
      return;
    }
    toast.success(result.body?.message ?? "Items moved.");
    setSelected(new Set());
    setMoveTarget("");
    refresh();
    void loadCategories();
  }

  function handleExportPdf() {
    const generatedOn = new Date().toLocaleDateString("en-CA", { day: "numeric", month: "long", year: "numeric" });
    const rows: string[][] = [];
    for (const group of groups) {
      for (const sub of group.subs) {
        for (const item of sub.items) {
          rows.push([
            item.assetTag ?? "",
            item.itemName,
            item.serialNumber ?? "",
            group.id === null ? `${item.category} (not sorted)` : group.name,
            group.id === null ? "" : sub.name,
            String(item.quantity),
            item.location,
            ITEM_CONDITION_NAMES[item.condition] ?? String(item.condition),
            money(item.value),
            item.custodian,
          ]);
        }
        rows.push(["", "", "", "", `${sub.name} total`, count(sub.units), "", "", money(sub.value), ""]);
      }
    }
    const shown = totalsOf(filtered);
    if (rows.length > 0) {
      rows.push(["TOTAL", "", "", "", "", count(shown.units), "", "", money(shown.value), ""]);
    }

    downloadTablePdf(`inventory-list-${new Date().toISOString().slice(0, 10)}.pdf`, {
      title: "Inventory List",
      subtitle: `Generated ${generatedOn} - ${count(shown.units)} units in ${shown.records} record${
        shown.records === 1 ? "" : "s"
      } - Total value ${money(shown.value)}${searching ? " (filtered)" : ""}`,
      headers: ["Asset Tag", "Item", "Serial No.", "Category", "Sub-category", "Qty", "Location", "Condition", "Value/unit", "Custodian"],
      rows,
      widths: [80, 120, 70, 70, 75, 35, 70, 60, 55, 80],
      align: ["left", "left", "left", "left", "left", "right", "left", "left", "right", "left"],
    });
  }

  const activeTargets = categories
    .filter((c) => c.isActive)
    .map((c) => ({ ...c, subCategories: c.subCategories.filter((s) => s.isActive) }))
    .filter((c) => c.subCategories.length > 0);

  const tiles = [
    { label: "Total units", value: count(overall.units), hint: `${overall.records} record${overall.records === 1 ? "" : "s"}` },
    { label: "Total value", value: money(overall.value), hint: "quantity × value per unit" },
    {
      label: "Need attention",
      value: count(overall.byCondition[1] + overall.byCondition[2]),
      hint: `${count(overall.byCondition[1])} need repair · ${count(overall.byCondition[2])} to replace`,
    },
    {
      label: "Groups",
      value: String(categories.reduce((n, c) => n + c.subCategories.filter((s) => s.itemCount > 0).length, 0)),
      hint: `in ${categories.filter((c) => c.subCategories.some((s) => s.itemCount > 0)).length} categories`,
    },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold">Inventory</h2>
          <p className="text-sm text-muted-foreground">Grouped by category and sub-category, with a total count for each group.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={handleExportPdf}
            disabled={loading || filtered.length === 0}
            title={filtered.length === 0 ? "No inventory items to export." : "Download the list shown as PDF"}
          >
            <FileDown className="h-4 w-4" /> Download PDF
          </Button>
          {canWrite && (
            <Button variant="outline" size="sm" onClick={() => setManagerOpen(true)}>
              <FolderTree className="h-4 w-4" /> Categories
            </Button>
          )}
          {canWrite && (
            <Button onClick={() => openCreate()} size="sm">
              <Plus className="h-4 w-4" /> New Item
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <Card key={tile.label}>
            <CardContent className="py-4">
              <p className="text-xs text-muted-foreground">{tile.label}</p>
              <p className="text-2xl font-semibold tabular-nums">{loading ? "…" : tile.value}</p>
              <p className="text-xs text-muted-foreground">{tile.hint}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {unsortedCount > 0 && !searching && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
          {unsortedCount} item record{unsortedCount === 1 ? " isn't" : "s aren't"} filed under a sub-category yet. They're at the
          bottom under "{UNSORTED_LABEL}". {canWrite ? "Tick them and use Move to file them." : ""}
        </div>
      )}

      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search items, serial numbers, locations, custodians…"
          />
        </div>
        <select aria-label="Condition" className={`${selectClass} sm:w-48`} value={conditionFilter} onChange={(e) => setConditionFilter(e.target.value)}>
          <option value="all">Any condition</option>
          {ITEM_CONDITION_NAMES.map((name, i) => (
            <option key={name} value={String(i)}>
              {name}
            </option>
          ))}
        </select>
      </div>

      {canWrite && selected.size > 0 && (
        <div className="sticky top-2 z-10 flex flex-col gap-2 rounded-lg border border-primary/40 bg-background p-3 shadow-sm sm:flex-row sm:items-center">
          <p className="text-sm font-medium">
            {selected.size} selected
          </p>
          <select aria-label="Move to" className={`${selectClass} sm:max-w-xs`} value={moveTarget} onChange={(e) => setMoveTarget(e.target.value)}>
            <option value="">Move to…</option>
            {activeTargets.map((c) => (
              <optgroup key={c.id} label={c.name}>
                {c.subCategories.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void moveSelected()} disabled={!moveTarget}>
              Move
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={openMerge}
              disabled={selected.size < 2}
              title={selected.size < 2 ? "Select two or more records of the same thing to merge them." : undefined}
            >
              <Merge className="h-4 w-4" /> Merge into one
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      ) : groups.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {items.length === 0 ? "No inventory items yet." : "Nothing matches your search."}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {groups.map((group) => {
            const categoryKey = group.id ?? "unsorted";
            const collapsed = collapsedCategories.has(categoryKey) && !searching;
            return (
              <Card key={categoryKey} className={group.id === null ? "border-amber-500/40" : ""}>
                <CardContent className="space-y-2 py-3">
                  <button
                    type="button"
                    className="flex w-full items-center gap-2 text-left"
                    onClick={() => toggle(collapsedCategories, categoryKey, setCollapsedCategories)}
                    aria-expanded={!collapsed}
                  >
                    {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                    <span className="text-base font-semibold">{group.name}</span>
                    {group.code && <span className="font-mono text-xs text-muted-foreground">{group.code}</span>}
                    {!group.isActive && <Badge variant="outline">Off</Badge>}
                    <span className="ml-auto text-right text-sm">
                      <span className="font-semibold tabular-nums">{count(group.units)}</span>{" "}
                      <span className="text-muted-foreground">units · {money(group.value)}</span>
                    </span>
                  </button>

                  {!collapsed && (
                    <div className="divide-y rounded-md border">
                      {group.subs.map((sub) => {
                        const key = subKey(group, sub);
                        const expanded = openSubs.has(key) || (searching && sub.items.length > 0);
                        const allSelected = sub.items.every((i) => selected.has(i.id));
                        return (
                          <div key={key}>
                            <button
                              type="button"
                              className="flex w-full flex-col gap-1 px-3 py-2.5 text-left hover:bg-muted/40 sm:flex-row sm:items-center sm:gap-3"
                              onClick={() => toggle(openSubs, key, setOpenSubs)}
                              aria-expanded={expanded}
                            >
                              <span className="flex items-center gap-2">
                                {expanded ? <ChevronDown className="h-4 w-4 text-muted-foreground" /> : <ChevronRight className="h-4 w-4 text-muted-foreground" />}
                                <span className="font-medium">{sub.name}</span>
                                {group.code && sub.code && (
                                  <span className="font-mono text-xs text-muted-foreground">HPZ-{group.code}-{sub.code}</span>
                                )}
                                {!sub.isActive && <Badge variant="outline">Off</Badge>}
                              </span>
                              <span className="pl-6 sm:pl-0">
                                <ConditionChips byCondition={sub.byCondition} />
                              </span>
                              <span className="pl-6 text-sm sm:ml-auto sm:pl-0 sm:text-right">
                                <span className="text-lg font-semibold tabular-nums">{count(sub.units)}</span>{" "}
                                <span className="text-muted-foreground">
                                  in {sub.records} record{sub.records === 1 ? "" : "s"} · {money(sub.value)}
                                </span>
                              </span>
                            </button>

                            {expanded && (
                              <div className="overflow-x-auto border-t bg-muted/10">
                                <Table>
                                  <TableHeader>
                                    <TableRow>
                                      {canWrite && (
                                        <TableHead className="w-8">
                                          <input
                                            type="checkbox"
                                            aria-label={`Select all in ${sub.name}`}
                                            checked={allSelected}
                                            onChange={() => {
                                              const next = new Set(selected);
                                              sub.items.forEach((i) => (allSelected ? next.delete(i.id) : next.add(i.id)));
                                              setSelected(next);
                                            }}
                                          />
                                        </TableHead>
                                      )}
                                      <TableHead>Asset Tag</TableHead>
                                      <TableHead>Item</TableHead>
                                      <TableHead>Serial No.</TableHead>
                                      <TableHead className="text-right">Qty</TableHead>
                                      <TableHead>Location</TableHead>
                                      <TableHead>Condition</TableHead>
                                      <TableHead className="text-right">Value/unit</TableHead>
                                      <TableHead>Custodian</TableHead>
                                      {canWrite && <TableHead className="text-right">Actions</TableHead>}
                                    </TableRow>
                                  </TableHeader>
                                  <TableBody>
                                    {sub.names.map((nameGroup) => (
                                      <Fragment key={nameGroup.name}>
                                        {nameGroup.items.length > 1 && (
                                          <TableRow className="bg-muted/30 hover:bg-muted/30">
                                            <TableCell colSpan={(canWrite ? 10 : 8)} className="py-1.5 text-sm">
                                              <span className="font-semibold">{nameGroup.name}</span>{" "}
                                              <span className="text-muted-foreground">
                                                ×{count(nameGroup.units)} units in {nameGroup.records} records · {money(nameGroup.value)}
                                              </span>
                                            </TableCell>
                                          </TableRow>
                                        )}
                                        {nameGroup.items.map((item) => (
                                          <TableRow key={item.id}>
                                            {canWrite && (
                                              <TableCell>
                                                <input
                                                  type="checkbox"
                                                  aria-label={`Select ${item.itemName}`}
                                                  checked={selected.has(item.id)}
                                                  onChange={() => toggle(selected, item.id, setSelected)}
                                                />
                                              </TableCell>
                                            )}
                                            <TableCell className="whitespace-nowrap font-mono text-xs">{item.assetTag || "—"}</TableCell>
                                            <TableCell className={nameGroup.items.length > 1 ? "pl-6" : undefined}>
                                              <p className="font-medium">{item.itemName}</p>
                                              {item.description && <p className="text-xs text-muted-foreground">{item.description}</p>}
                                            </TableCell>
                                            <TableCell>{item.serialNumber || "—"}</TableCell>
                                            <TableCell className="text-right tabular-nums">{count(item.quantity)}</TableCell>
                                            <TableCell>{item.location}</TableCell>
                                            <TableCell>
                                              <Badge variant={conditionVariant(item.condition)}>
                                                {ITEM_CONDITION_NAMES[item.condition] ?? item.condition}
                                              </Badge>
                                            </TableCell>
                                            <TableCell className="text-right tabular-nums">{money(item.value)}</TableCell>
                                            <TableCell>{item.custodian}</TableCell>
                                            {canWrite && (
                                              <TableCell className="text-right">
                                                <div className="flex justify-end gap-1">
                                                  <Button
                                                    variant="ghost"
                                                    size="icon-sm"
                                                    onClick={() => openAdjust(item)}
                                                    title="Add to or take off the count"
                                                    aria-label={`Change count of ${item.itemName}`}
                                                  >
                                                    <PlusSquare className="h-3.5 w-3.5" />
                                                  </Button>
                                                  <Button variant="ghost" size="icon-sm" onClick={() => openEdit(item)} aria-label={`Edit ${item.itemName}`}>
                                                    <Pencil className="h-3.5 w-3.5" />
                                                  </Button>
                                                  <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(item)} aria-label={`Delete ${item.itemName}`}>
                                                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                                                  </Button>
                                                </div>
                                              </TableCell>
                                            )}
                                          </TableRow>
                                        ))}
                                      </Fragment>
                                    ))}
                                  </TableBody>
                                </Table>
                                {canWrite && sub.id && (
                                  <div className="px-3 py-2">
                                    <Button size="sm" variant="ghost" onClick={() => openCreate(sub.id ?? "")}>
                                      <Plus className="h-4 w-4" /> Add to {sub.name}
                                    </Button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Item" : "New Item"}</DialogTitle>
            <p className="text-sm text-muted-foreground">
              {editing?.assetTag ? (
                <>
                  Asset tag <span className="font-mono font-medium text-foreground">{editing.assetTag}</span>
                  {" "}- moving it to another sub-category gives it the next tag there.
                </>
              ) : (
                "An asset tag (e.g. HPZ-FUR-CHR-001) is given automatically when you save."
              )}
            </p>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="max-h-[75vh] space-y-3 overflow-y-auto pr-1">
            <SubCategorySelect
              key={`${editing?.id ?? "new"}-${open}`}
              categories={categories}
              value={form.subCategoryId}
              onChange={(subCategoryId) => setForm({ ...form, subCategoryId })}
              keepId={editing?.subCategoryId}
              idPrefix="item"
              invalid={formTried}
            />
            {editing && !editing.subCategoryId && (
              <p className="text-xs text-amber-700 dark:text-amber-300">
                This item was typed as "{editing.category}" before categories existed. Choose where to file it.
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="itemName">Item Name</Label>
              <Input id="itemName" required value={form.itemName} onChange={(e) => setForm({ ...form, itemName: e.target.value })} placeholder="e.g. Children's chair, Auditorium chair" />
            </div>
            {duplicateOfNew && (
              <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                <p>
                  "{duplicateOfNew.itemName}" is already in this sub-category with <strong>{count(duplicateOfNew.quantity)}</strong> on
                  record ({duplicateOfNew.location}). Add these to its count instead of creating a second record?
                </p>
                <Button
                  type="button"
                  size="sm"
                  className="mt-2"
                  onClick={() => {
                    setOpen(false);
                    openAdjust(duplicateOfNew, "add", form.quantity || "1", "New purchase");
                  }}
                >
                  <PlusSquare className="h-4 w-4" /> Add {form.quantity || 1} to existing count
                </Button>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="description">Description</Label>
              <Input id="description" required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="serialNumber">Manufacturer Serial No.</Label>
              <Input
                id="serialNumber"
                value={form.serialNumber}
                onChange={(e) => setForm({ ...form, serialNumber: e.target.value })}
                placeholder="Optional - only if the item already has one"
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="quantity">Quantity</Label>
                <Input id="quantity" type="number" min={0} required value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="condition">Condition</Label>
                <select id="condition" className={selectClass} value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })}>
                  {ITEM_CONDITION_NAMES.map((name, idx) => (
                    <option key={name} value={String(idx)}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="location">Location</Label>
              <Input id="location" required value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="purchaseDate">Purchase Date</Label>
                <Input id="purchaseDate" type="date" required value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="value">Value per unit (CAD)</Label>
                <Input id="value" type="number" min={0} step="0.01" required value={form.value} onChange={(e) => setForm({ ...form, value: e.target.value })} />
                {Number(form.quantity) > 1 && Number(form.value) > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {form.quantity} × {money(Number(form.value))} = {money(Number(form.quantity) * Number(form.value))}
                  </p>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="custodian">Custodian</Label>
                <Input id="custodian" required value={form.custodian} onChange={(e) => setForm({ ...form, custodian: e.target.value })} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="lastVerifiedDate">Last Verified</Label>
                <Input id="lastVerifiedDate" type="date" value={form.lastVerifiedDate} onChange={(e) => setForm({ ...form, lastVerifiedDate: e.target.value })} />
              </div>
            </div>

            <DialogFooter>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : editing ? "Save Changes" : "Create Item"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!adjustTarget} onOpenChange={(o) => !o && !adjusting && setAdjustTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Change count</DialogTitle>
          </DialogHeader>
          {adjustTarget && (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {adjustTarget.itemName} · {adjustTarget.subCategory ?? adjustTarget.category} · {adjustTarget.location}
              </p>
              <div className="flex gap-1 rounded-lg border p-1">
                <Button type="button" size="sm" className="flex-1" variant={adjustMode === "add" ? "default" : "ghost"} onClick={() => setAdjustMode("add")}>
                  Add units
                </Button>
                <Button type="button" size="sm" className="flex-1" variant={adjustMode === "remove" ? "default" : "ghost"} onClick={() => setAdjustMode("remove")}>
                  Take off units
                </Button>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adjust-amount">How many?</Label>
                <Input id="adjust-amount" type="number" min={1} value={adjustAmount} onChange={(e) => setAdjustAmount(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adjust-reason">Reason (optional)</Label>
                <Input
                  id="adjust-reason"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder={adjustMode === "add" ? "e.g. New purchase, donated" : "e.g. Broken and thrown away, moved to another branch"}
                />
              </div>
              <p className={`text-sm ${adjustAfter < 0 ? "text-destructive" : ""}`}>
                {count(adjustTarget.quantity)} → <strong>{count(Math.max(adjustAfter, 0))}</strong>
                {adjustAfter < 0 && ` (only ${count(adjustTarget.quantity)} on record)`}
              </p>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjustTarget(null)} disabled={adjusting}>
              Cancel
            </Button>
            <Button onClick={() => void submitAdjust()} disabled={adjusting || adjustBy === 0 || adjustAfter < 0}>
              {adjusting ? "Saving…" : "Save Count"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={mergeOpen} onOpenChange={(o) => !merging && setMergeOpen(o)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Merge {selectedItems.length} records into one</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Use this for duplicates of the same thing (e.g. "Speaker" and "Speakers"). Choose the record to keep; its name,
            location and details stay, and its count becomes <strong>{count(mergeTotal)}</strong>. The others are removed.
          </p>
          <div className="max-h-[50vh] space-y-2 overflow-y-auto">
            {selectedItems.map((item) => (
              <label key={item.id} className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm hover:bg-muted/40">
                <input type="radio" name="merge-keep" className="mt-1" checked={mergeKeep === item.id} onChange={() => setMergeKeep(item.id)} />
                <span>
                  <span className="font-medium">{item.itemName}</span> · {count(item.quantity)}
                  <span className="block text-xs text-muted-foreground">
                    {item.subCategory ? `${item.category} → ${item.subCategory}` : `${item.category} (not sorted)`} · {item.location} ·{" "}
                    {ITEM_CONDITION_NAMES[item.condition]}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Only merge records that are the same item. Keep separate records when they're in different places or conditions, e.g.
            "Auditorium chairs" and "Pastor's office chair": they still add up under Chairs.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMergeOpen(false)} disabled={merging}>
              Cancel
            </Button>
            <Button onClick={() => void submitMerge()} disabled={merging || !mergeKeep}>
              {merging ? "Merging…" : `Merge into one (${count(mergeTotal)})`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {canWrite && (
        <CategoryManagerDialog
          open={managerOpen}
          onOpenChange={setManagerOpen}
          categories={categories}
          onChanged={() => {
            void loadCategories();
            refresh();
          }}
        />
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete inventory item?"
        description={deleteTarget ? `This will permanently delete "${deleteTarget.itemName}".` : ""}
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleteTarget) handleDelete(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
