import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { apiRequest, type FellowshipAttendanceDto, type FellowshipCenterDto } from "@/lib/api";
import { checkFigures, formatDayWithWeekday, isoDate } from "@/lib/fellowship";
import { useCrudList } from "@/hooks/useCrudList";
import { useServerPage } from "@/hooks/useServerPage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { TablePagination } from "@/components/TablePagination";
import { selectClass } from "@/components/sections/inventory/SubCategorySelect";
import { AttendanceFields, EMPTY_FIGURES, type AttendanceFormValues } from "@/components/sections/fellowship/AttendanceFields";
import { Plus, Pencil, Trash2, Check, Lock } from "lucide-react";

interface FellowshipAttendanceSectionProps {
  canWrite: boolean;
  canApprove: boolean;
}

type FormErrors = Partial<Record<keyof AttendanceFormValues | "centre", string>>;

/**
 * Every centre's attendance records for Fellowship Admins: filter, page through, approve, lock,
 * correct or delete. Officers use their own page instead.
 */
export function FellowshipAttendanceSection({ canWrite, canApprove }: FellowshipAttendanceSectionProps) {
  const today = isoDate(new Date());
  const { items: centers } = useCrudList<FellowshipCenterDto>("/api/FellowshipCenter");
  const [centerFilter, setCenterFilter] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sortBy, setSortBy] = useState("date");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const list = useServerPage<FellowshipAttendanceDto>("/api/Fellowship/attendance", {
    centerId: centerFilter || null,
    from: from || null,
    to: to || null,
    sortBy,
    sortDir: sortBy === "center" ? "asc" : "desc",
    pageNumber,
    pageSize,
  });

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<FellowshipAttendanceDto | null>(null);
  const [centreId, setCentreId] = useState("");
  const [form, setForm] = useState<AttendanceFormValues>({ ...EMPTY_FIGURES, date: today });
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  const [confirmAction, setConfirmAction] = useState<{ type: "delete" | "lock"; record: FellowshipAttendanceDto } | null>(null);

  const activeCentres = centers.filter((c) => !c.isArchived || c.id === centreId);
  const centreName = (id: string) => centers.find((c) => c.id === id)?.centerName ?? "Unknown centre";

  function validate(values: AttendanceFormValues, centre: string): FormErrors {
    const found: FormErrors = checkFigures(values);
    if (!centre) found.centre = "Choose the centre.";
    if (!values.date) found.date = "Choose the date of the meeting.";
    else if (values.date > today) found.date = "The meeting date can't be in the future.";
    return found;
  }

  function openCreate() {
    setEditing(null);
    setCentreId(centerFilter);
    setForm({ ...EMPTY_FIGURES, date: today });
    setErrors({});
    setOpen(true);
  }

  function openEdit(record: FellowshipAttendanceDto) {
    setEditing(record);
    setCentreId(record.fellowshipCenterId);
    setForm({
      date: record.date.slice(0, 10),
      men: String(record.men),
      women: String(record.women),
      children: String(record.children),
      newConverts: String(record.newConverts),
    });
    setErrors({});
    setOpen(true);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const found = validate(form, centreId);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    const payload = {
      fellowshipCenterId: centreId,
      date: form.date,
      men: Number(form.men),
      women: Number(form.women),
      children: Number(form.children),
      newConverts: Number(form.newConverts),
    };
    const result = editing
      ? await apiRequest("PUT", `/api/FellowshipAttendance/${editing.id}`, { id: editing.id, ...payload })
      : await apiRequest("POST", "/api/FellowshipAttendance", payload);
    setSaving(false);

    if (result.ok) {
      toast.success(editing ? "Fellowship attendance updated." : "Fellowship attendance recorded.");
      setOpen(false);
      void list.refresh();
    } else {
      toast.error(result.body?.message ?? "Failed to save fellowship attendance.");
    }
  }

  async function act(method: "POST" | "DELETE", path: string, success: string, failure: string) {
    const result = await apiRequest(method, path);
    if (result.ok) {
      toast.success(success);
      void list.refresh();
    } else {
      toast.error(result.body?.message ?? failure);
    }
  }

  const showActionsCol = canWrite || canApprove;
  const rows = list.page?.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold">Fellowship attendance</h2>
          <p className="text-sm text-muted-foreground">Every centre's weekly records. Officers submit their own from their page.</p>
        </div>
        {canWrite && (
          <Button onClick={openCreate} size="sm" disabled={centers.length === 0}>
            <Plus className="h-4 w-4" /> Record attendance
          </Button>
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <select
          className={`${selectClass} sm:w-64`}
          value={centerFilter}
          onChange={(e) => {
            setCenterFilter(e.target.value);
            setPageNumber(1);
          }}
          aria-label="Filter by centre"
        >
          <option value="">All centres</option>
          {centers.map((c) => (
            <option key={c.id} value={c.id}>
              {c.centerName}
              {c.isArchived ? " (switched off)" : ""}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-2 text-sm">
          <Input type="date" className="w-40" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPageNumber(1); }} aria-label="From date" />
          <span className="text-muted-foreground">to</span>
          <Input type="date" className="w-40" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPageNumber(1); }} aria-label="To date" />
        </div>
        <select className={`${selectClass} sm:w-44`} value={sortBy} onChange={(e) => setSortBy(e.target.value)} aria-label="Sort by">
          <option value="date">Newest first</option>
          <option value="center">Centre name</option>
          <option value="total">Highest attendance</option>
          <option value="converts">Most new converts</option>
        </select>
        {(centerFilter || from || to) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setCenterFilter("");
              setFrom("");
              setTo("");
              setPageNumber(1);
            }}
          >
            Clear filters
          </Button>
        )}
      </div>

      {list.error ? (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{list.error}</div>
      ) : !list.page ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <div className="rounded-lg border">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Centre</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Men</TableHead>
                  <TableHead className="text-right">Women</TableHead>
                  <TableHead className="text-right">Children</TableHead>
                  <TableHead className="text-right">New converts</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead>Recorded by</TableHead>
                  <TableHead>Status</TableHead>
                  {showActionsCol && <TableHead className="text-right">Actions</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody className={list.loading ? "opacity-60 transition-opacity" : undefined}>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={showActionsCol ? 10 : 9} className="py-8 text-center text-muted-foreground">
                      {centerFilter || from || to ? "No records match these filters." : "No fellowship attendance records yet."}
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((record) => (
                  <TableRow key={record.id}>
                    <TableCell className="font-medium">{record.centerName ?? centreName(record.fellowshipCenterId)}</TableCell>
                    <TableCell className="whitespace-nowrap">{formatDayWithWeekday(record.date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{record.men}</TableCell>
                    <TableCell className="text-right tabular-nums">{record.women}</TableCell>
                    <TableCell className="text-right tabular-nums">{record.children}</TableCell>
                    <TableCell className="text-right tabular-nums">{record.newConverts}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{record.total}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{record.recordedByName ?? "—"}</TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        <Badge variant={record.isApproved ? "default" : "secondary"}>{record.isApproved ? "Approved" : "Pending"}</Badge>
                        {record.isLocked && <Badge variant="outline">Locked</Badge>}
                      </div>
                    </TableCell>
                    {showActionsCol && (
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {canApprove && !record.isApproved && (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              title="Approve"
                              onClick={() => void act("POST", `/api/FellowshipAttendance/${record.id}/approve`, "Fellowship attendance approved.", "Failed to approve fellowship attendance.")}
                            >
                              <Check className="h-3.5 w-3.5 text-green-600" />
                            </Button>
                          )}
                          {canApprove && record.isApproved && !record.isLocked && (
                            <Button variant="ghost" size="icon-sm" onClick={() => setConfirmAction({ type: "lock", record })} title="Lock">
                              <Lock className="h-3.5 w-3.5 text-muted-foreground" />
                            </Button>
                          )}
                          {canWrite && !record.isLocked && (
                            <>
                              <Button variant="ghost" size="icon-sm" onClick={() => openEdit(record)} title="Edit">
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button variant="ghost" size="icon-sm" onClick={() => setConfirmAction({ type: "delete", record })} title="Delete">
                                <Trash2 className="h-3.5 w-3.5 text-destructive" />
                              </Button>
                            </>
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

      <Dialog open={open} onOpenChange={(next) => !saving && setOpen(next)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit fellowship attendance" : "Record fellowship attendance"}</DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="attendance-centre">Fellowship centre</Label>
              <select
                id="attendance-centre"
                className={`${selectClass} ${errors.centre ? "border-destructive" : ""}`}
                value={centreId}
                onChange={(e) => setCentreId(e.target.value)}
              >
                <option value="">Choose a centre…</option>
                {activeCentres.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.centerName}
                  </option>
                ))}
              </select>
              {errors.centre && <p className="text-xs text-destructive">{errors.centre}</p>}
            </div>
            <AttendanceFields
              idPrefix="admin"
              values={form}
              onChange={(next) => {
                setForm(next);
                if (Object.keys(errors).length) setErrors(validate(next, centreId));
              }}
              errors={errors}
              maxDate={today}
              disabled={saving}
            />
            <DialogFooter>
              <Button type="submit" disabled={saving}>
                {saving ? "Saving…" : editing ? "Save changes" : "Record attendance"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!confirmAction}
        onOpenChange={(next) => !next && setConfirmAction(null)}
        title={confirmAction?.type === "lock" ? "Lock fellowship attendance record?" : "Delete fellowship attendance record?"}
        description={
          confirmAction?.type === "lock"
            ? "Once locked, this record can no longer be edited or deleted, by you or by the centre's officer."
            : "This will delete this fellowship attendance record."
        }
        confirmLabel={confirmAction?.type === "lock" ? "Lock" : "Delete"}
        destructive={confirmAction?.type !== "lock"}
        onConfirm={() => {
          const action = confirmAction;
          setConfirmAction(null);
          if (!action) return;
          if (action.type === "lock")
            void act("POST", `/api/FellowshipAttendance/${action.record.id}/lock`, "Fellowship attendance record locked.", "Failed to lock the record.");
          else void act("DELETE", `/api/FellowshipAttendance/${action.record.id}`, "Fellowship attendance deleted.", "Failed to delete fellowship attendance.");
        }}
      />
    </div>
  );
}
