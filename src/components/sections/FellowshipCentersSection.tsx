import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  apiRequest,
  type AssignmentPageDto,
  type AssignmentSummaryDto,
  type CenterAssignmentDto,
  type OfficerOptionDto,
} from "@/lib/api";
import { formatDay } from "@/lib/fellowship";
import { useServerPage } from "@/hooks/useServerPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { TablePagination } from "@/components/TablePagination";
import { selectClass } from "@/components/sections/inventory/SubCategorySelect";
import { Archive, ArchiveRestore, Link2, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";

interface FellowshipCentersSectionProps {
  canWrite: boolean;
}

type StatusFilter = "all" | "assigned" | "unassigned" | "archived";

const emptyForm = { centerName: "", location: "", area: "", contactPhone: "" };

function StatusBadge({ status }: { status: CenterAssignmentDto["status"] }) {
  if (status === "Assigned") return <Badge className="bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">Linked</Badge>;
  if (status === "Unassigned") return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300">Not linked</Badge>;
  return <Badge variant="outline">Switched off</Badge>;
}

/**
 * House Fellowship locations. Each centre is linked to the one Fellowship Officer who records its
 * attendance; once linked, the officer is shown as the centre's leader. The server makes sure an
 * officer holds only one centre and a centre has only one officer.
 */
export function FellowshipCentersSection({ canWrite }: FellowshipCentersSectionProps) {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [changed, setChanged] = useState<Record<string, CenterAssignmentDto>>({});

  // Link officer
  const [linkTarget, setLinkTarget] = useState<CenterAssignmentDto | null>(null);
  const [officers, setOfficers] = useState<OfficerOptionDto[] | null>(null);
  const [officersError, setOfficersError] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);

  // Add / edit centre
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CenterAssignmentDto | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const [confirm, setConfirm] = useState<{ type: "unlink" | "archive" | "delete"; center: CenterAssignmentDto } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPageNumber(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useServerPage<CenterAssignmentDto>(
    "/api/Fellowship/assignments",
    { search, status, sortBy: "name", sortDir: "asc", pageNumber, pageSize },
    (data) => {
      const d = data as AssignmentPageDto | null;
      return { page: d?.page ?? null, extra: d?.summary ?? null };
    },
  );
  const summary = list.extra as AssignmentSummaryDto | null;

  // A row changed here shows its new state at once; the page then reloads quietly.
  useEffect(() => setChanged({}), [list.page]);
  const rows = useMemo(() => (list.page?.data ?? []).map((row) => changed[row.centerId] ?? row), [list.page, changed]);

  function updated(dto: CenterAssignmentDto | null | undefined) {
    if (dto) setChanged((prev) => ({ ...prev, [dto.centerId]: dto }));
    void list.refresh();
  }

  async function openLink(center: CenterAssignmentDto) {
    setLinkTarget(center);
    setChosen("");
    setOfficers(null);
    setOfficersError(null);
    const result = await apiRequest<OfficerOptionDto[]>("GET", "/api/Fellowship/officers/eligible");
    if (result.ok && result.body?.data) setOfficers(result.body.data);
    else setOfficersError(result.body?.message ?? "The officers could not be loaded.");
  }

  async function link() {
    if (!linkTarget || !chosen) return;
    setBusy(true);
    const result = await apiRequest<CenterAssignmentDto>("PUT", `/api/Fellowship/centers/${linkTarget.centerId}/officer`, {
      officerUserId: chosen,
    });
    setBusy(false);
    if (result.ok) {
      toast.success(result.body?.message ?? "Officer linked.");
      setLinkTarget(null);
      updated(result.body?.data);
    } else {
      toast.error(result.body?.message ?? "The officer could not be linked.");
    }
  }

  async function runConfirmed(action: { type: "unlink" | "archive" | "delete"; center: CenterAssignmentDto }) {
    const { type, center } = action;
    const result =
      type === "unlink"
        ? await apiRequest<CenterAssignmentDto>("DELETE", `/api/Fellowship/centers/${center.centerId}/officer`)
        : type === "archive"
          ? await apiRequest<CenterAssignmentDto>("PUT", `/api/Fellowship/centers/${center.centerId}/archived`, { isArchived: true })
          : await apiRequest("DELETE", `/api/FellowshipCenter/${center.centerId}`);
    if (result.ok) {
      toast.success(
        result.body?.message ?? (type === "delete" ? "Centre deleted." : type === "unlink" ? "Officer unlinked." : "Centre switched off."),
      );
      setLinkTarget(null);
      updated(type === "delete" ? null : (result.body?.data as CenterAssignmentDto | undefined));
    } else {
      toast.error(result.body?.message ?? "That change could not be saved.");
    }
  }

  async function switchOn(center: CenterAssignmentDto) {
    const result = await apiRequest<CenterAssignmentDto>("PUT", `/api/Fellowship/centers/${center.centerId}/archived`, { isArchived: false });
    if (result.ok) {
      toast.success(result.body?.message ?? "Centre switched on.");
      updated(result.body?.data);
    } else {
      toast.error(result.body?.message ?? "The centre could not be switched on.");
    }
  }

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setFormOpen(true);
  }

  function openEdit(center: CenterAssignmentDto) {
    setEditing(center);
    setForm({
      centerName: center.centerName,
      location: center.location,
      area: center.area ?? "",
      contactPhone: center.contactPhone ?? "",
    });
    setFormOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    const body = { ...form, leaderName: editing?.hostName ?? "" };
    const result = editing
      ? await apiRequest("PUT", `/api/FellowshipCenter/${editing.centerId}`, { id: editing.centerId, ...body })
      : await apiRequest("POST", "/api/FellowshipCenter", body);
    setSaving(false);
    if (result.ok) {
      toast.success(editing ? "Centre updated." : "Centre added.");
      setFormOpen(false);
      void list.refresh();
    } else {
      toast.error(result.body?.message ?? "The centre could not be saved.");
    }
  }

  const filtered = !!search || status !== "all";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Fellowship Centers</h2>
          <p className="text-sm text-muted-foreground">
            {summary
              ? `${summary.totalCenters} centres · ${summary.assigned} linked · ${summary.unassigned} waiting for an officer`
              : "House Fellowship locations and the officer who leads each one."}
          </p>
        </div>
        {canWrite && (
          <Button onClick={openCreate} size="sm">
            <Plus className="h-4 w-4" /> New Center
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search address, area, centre or officer"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Search centres"
          />
        </div>
        <select
          className={`${selectClass} sm:w-48`}
          value={status}
          aria-label="Show"
          onChange={(e) => {
            setStatus(e.target.value as StatusFilter);
            setPageNumber(1);
          }}
        >
          <option value="all">All centres</option>
          <option value="unassigned">Not linked</option>
          <option value="assigned">Linked</option>
          <option value="archived">Switched off</option>
        </select>
      </div>

      {list.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p className="text-destructive">{list.error}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void list.refresh()}>
            Try again
          </Button>
        </div>
      ) : !list.page ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <div className="rounded-lg border">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Location</TableHead>
                  <TableHead>Fellowship centre</TableHead>
                  <TableHead>Leader (officer)</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last attendance</TableHead>
                  {canWrite && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className={list.loading ? "opacity-60 transition-opacity" : undefined}>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={canWrite ? 6 : 5} className="py-10 text-center text-muted-foreground">
                      {filtered ? "No centres match." : "No fellowship centers yet."}
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((row) => (
                  <TableRow key={row.centerId} className={row.status === "Archived" ? "text-muted-foreground" : undefined}>
                    <TableCell>
                      <p className="font-medium">{row.location}</p>
                      <p className="text-xs text-muted-foreground">{[row.area, row.contactPhone].filter(Boolean).join(" · ") || "—"}</p>
                    </TableCell>
                    <TableCell>{row.centerName}</TableCell>
                    <TableCell>
                      {row.officerName ? (
                        <div>
                          <p className="font-medium">{row.officerName}</p>
                          {row.officerAssignedDate && (
                            <p className="text-xs text-muted-foreground">linked {formatDay(row.officerAssignedDate)}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.lastSubmissionDate ? formatDay(row.lastSubmissionDate) : "None yet"}
                    </TableCell>
                    {canWrite && (
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          {row.status === "Archived" ? (
                            <Button size="sm" variant="outline" onClick={() => void switchOn(row)}>
                              <ArchiveRestore className="h-3.5 w-3.5" /> Switch on
                            </Button>
                          ) : row.status === "Unassigned" ? (
                            <Button size="sm" onClick={() => void openLink(row)}>
                              <Link2 className="h-3.5 w-3.5" /> Link officer
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" onClick={() => void openLink(row)}>
                              Change
                            </Button>
                          )}
                          <Button variant="ghost" size="icon-sm" onClick={() => openEdit(row)} aria-label={`Edit ${row.centerName}`} title="Edit">
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          {row.status !== "Archived" ? (
                            <Button variant="ghost" size="icon-sm" onClick={() => setConfirm({ type: "archive", center: row })} aria-label={`Switch off ${row.centerName}`} title="Switch off">
                              <Archive className="h-3.5 w-3.5" />
                            </Button>
                          ) : (
                            <Button variant="ghost" size="icon-sm" onClick={() => setConfirm({ type: "delete", center: row })} aria-label={`Delete ${row.centerName}`} title="Delete">
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <TablePagination
            total={list.page.totalCount}
            page={list.page.pageNumber}
            pageSize={pageSize}
            totalPages={list.page.totalPages}
            onPageChange={setPageNumber}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPageNumber(1);
            }}
          />
        </div>
      )}

      {/* Link officer */}
      <Dialog open={!!linkTarget} onOpenChange={(open) => !open && !busy && setLinkTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{linkTarget?.officerUserId ? "Change officer" : "Link officer"}</DialogTitle>
            <DialogDescription>
              {linkTarget?.location}
              {linkTarget && linkTarget.centerName !== linkTarget.location ? ` · ${linkTarget.centerName}` : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            {linkTarget?.officerName && (
              <p className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                Currently led by <span className="font-medium">{linkTarget.officerName}</span>
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="officer-select">Fellowship officer</Label>
              {officersError ? (
                <p className="text-sm text-destructive">{officersError}</p>
              ) : officers === null ? (
                <div className="flex h-9 items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading officers…
                </div>
              ) : officers.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  Every Fellowship Officer is already linked to a centre. Give someone the Fellowship Officer role in Users &amp; Roles first.
                </p>
              ) : (
                <select id="officer-select" className={selectClass} value={chosen} onChange={(e) => setChosen(e.target.value)}>
                  <option value="">Choose an officer…</option>
                  {officers.map((o) => (
                    <option key={o.userId} value={o.userId}>
                      {o.name}
                      {o.name !== o.email ? ` (${o.email})` : ""}
                    </option>
                  ))}
                </select>
              )}
              <p className="text-xs text-muted-foreground">Only officers who aren't linked to a centre are listed. Their name becomes the centre's leader.</p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {linkTarget?.officerUserId ? (
              <Button variant="destructive" disabled={busy} onClick={() => setConfirm({ type: "unlink", center: linkTarget })}>
                Unlink officer
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setLinkTarget(null)}>
                Cancel
              </Button>
              <Button disabled={busy || !chosen} onClick={() => void link()}>
                {busy ? "Saving…" : "Link officer"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add / edit centre */}
      <Dialog open={formOpen} onOpenChange={(open) => !saving && setFormOpen(open)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Fellowship Center" : "New Fellowship Center"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="location">Address</Label>
              <Input id="location" required value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="e.g. 406 Munroe Avenue" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="centerName">Centre name</Label>
              <Input id="centerName" required value={form.centerName} onChange={(e) => setForm({ ...form, centerName: e.target.value })} placeholder="The address, or a name like House of Praise" />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="area">Area of the city</Label>
                <Input id="area" value={form.area} onChange={(e) => setForm({ ...form, area: e.target.value })} placeholder="e.g. Chalmers (Elmwood)" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contactPhone">Contact</Label>
                <Input id="contactPhone" type="tel" value={form.contactPhone} onChange={(e) => setForm({ ...form, contactPhone: e.target.value })} placeholder="204 000 0000" />
              </div>
            </div>
            <p className="text-xs text-muted-foreground">The leader is set by linking an officer to the centre.</p>
            <DialogFooter>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : editing ? "Save Changes" : "Create Center"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          confirm?.type === "unlink"
            ? `Unlink ${confirm.center.officerName ?? "the officer"}?`
            : confirm?.type === "archive"
              ? `Switch off ${confirm.center.centerName}?`
              : `Delete ${confirm?.center.centerName}?`
        }
        description={
          confirm?.type === "unlink"
            ? "They will no longer be able to record attendance for this centre. Past attendance is kept."
            : confirm?.type === "archive"
              ? "The centre stays in the reports with all its attendance, but it can't be linked to an officer and isn't expected to submit. You can switch it back on."
              : "A centre that has attendance records can't be deleted; keep it switched off instead."
        }
        confirmLabel={confirm?.type === "unlink" ? "Unlink" : confirm?.type === "archive" ? "Switch off" : "Delete"}
        onConfirm={() => {
          const action = confirm;
          setConfirm(null);
          if (action) void runConfirmed(action);
        }}
      />
    </div>
  );
}
