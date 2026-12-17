import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { apiRequest, type FellowshipCenterDto } from "@/lib/api";
import { useCrudList } from "@/hooks/useCrudList";
import { usePagination } from "@/hooks/usePagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { TablePagination } from "@/components/TablePagination";
import { Plus, Pencil, Trash2 } from "lucide-react";

interface FellowshipCentersSectionProps {
  canWrite: boolean;
}

const emptyForm = { centerName: "", leaderName: "House Host", location: "", area: "", contactPhone: "", description: "" };

export function FellowshipCentersSection({ canWrite }: FellowshipCentersSectionProps) {
  const { items, loading, refresh } = useCrudList<FellowshipCenterDto>("/api/FellowshipCenter");
  const { pageItems, page, pageSize, totalPages, changePage, changePageSize } = usePagination(items);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FellowshipCenterDto | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<FellowshipCenterDto | null>(null);

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setOpen(true);
  }

  function openEdit(center: FellowshipCenterDto) {
    setEditing(center);
    setForm({
      centerName: center.centerName,
      leaderName: center.leaderName,
      location: center.location,
      area: center.area ?? "",
      contactPhone: center.contactPhone ?? "",
      description: center.description ?? "",
    });
    setOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);

    const result = editing
      ? await apiRequest("PUT", `/api/FellowshipCenter/${editing.id}`, { id: editing.id, ...form })
      : await apiRequest("POST", "/api/FellowshipCenter", form);

    setSaving(false);

    if (result.ok) {
      toast.success(editing ? "Fellowship center updated." : "Fellowship center created.");
      setOpen(false);
      refresh();
    } else {
      toast.error(result.body?.message ?? "Failed to save fellowship center.");
    }
  }

  async function setArchived(center: FellowshipCenterDto, isArchived: boolean) {
    const result = await apiRequest("PUT", `/api/Fellowship/centers/${center.id}/archived`, { isArchived });
    if (result.ok) {
      toast.success(result.body?.message ?? "Centre saved.");
      refresh();
    } else {
      toast.error(result.body?.message ?? "The centre could not be saved.");
    }
  }

  async function handleDelete(center: FellowshipCenterDto) {
    const result = await apiRequest("DELETE", `/api/FellowshipCenter/${center.id}`);
    if (result.ok) {
      toast.success("Fellowship center deleted.");
      refresh();
    } else {
      toast.error(result.body?.message ?? "Failed to delete fellowship center.");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold">Fellowship centres</h2>
          <p className="text-sm text-muted-foreground">House Fellowship locations. Officers are linked on the Centre assignments page.</p>
        </div>
        {canWrite && (
          <Button onClick={openCreate} size="sm">
            <Plus className="h-4 w-4" /> New Center
          </Button>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Centre</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>Host</TableHead>
                <TableHead>Officer</TableHead>
                {canWrite && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 && (
                <TableRow>
                  <TableCell colSpan={canWrite ? 5 : 4} className="text-center text-muted-foreground py-8">
                    No fellowship centers yet.
                  </TableCell>
                </TableRow>
              )}
              {pageItems.map((center) => (
                <TableRow key={center.id} className={center.isArchived ? "text-muted-foreground" : undefined}>
                  <TableCell>
                    <p className="font-medium">{center.centerName}</p>
                    {center.isArchived && <Badge variant="outline">Switched off</Badge>}
                  </TableCell>
                  <TableCell>
                    <p>{center.location}</p>
                    {center.area && <p className="text-xs text-muted-foreground">{center.area}</p>}
                  </TableCell>
                  <TableCell>
                    <p>{center.leaderName}</p>
                    {center.contactPhone && <p className="text-xs text-muted-foreground">{center.contactPhone}</p>}
                  </TableCell>
                  <TableCell>{center.officerName ?? <span className="text-muted-foreground">Not assigned</span>}</TableCell>
                  {canWrite && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="sm" onClick={() => void setArchived(center, !center.isArchived)}>
                          {center.isArchived ? "Switch on" : "Switch off"}
                        </Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => openEdit(center)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon-sm" onClick={() => setDeleteTarget(center)}>
                          <Trash2 className="h-3.5 w-3.5 text-destructive" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <TablePagination
            total={items.length}
            page={page}
            pageSize={pageSize}
            totalPages={totalPages}
            onPageChange={changePage}
            onPageSizeChange={changePageSize}
          />
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit fellowship centre" : "New fellowship centre"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="centerName">Centre name</Label>
              <Input
                id="centerName"
                required
                value={form.centerName}
                onChange={(e) => setForm({ ...form, centerName: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="leaderName">House host</Label>
              <Input
                id="leaderName"
                required
                value={form.leaderName}
                onChange={(e) => setForm({ ...form, leaderName: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="location">Address</Label>
              <Input
                id="location"
                required
                value={form.location}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="area">Area of the city</Label>
                <Input id="area" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} placeholder="e.g. Chalmers (Elmwood)" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contactPhone">Host contact</Label>
                <Input id="contactPhone" type="tel" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} placeholder="204 000 0000" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="description">Notes</Label>
              <Input id="description" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Meeting time, online link…" />
            </div>

            <DialogFooter>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : editing ? "Save changes" : "Create centre"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        title="Delete fellowship center?"
        description={
          deleteTarget
            ? `This deletes "${deleteTarget.centerName}". A centre with attendance records can't be deleted; switch it off instead to keep its history.`
            : ""
        }
        confirmLabel="Delete"
        onConfirm={() => {
          if (deleteTarget) handleDelete(deleteTarget);
          setDeleteTarget(null);
        }}
      />
    </div>
  );
}
