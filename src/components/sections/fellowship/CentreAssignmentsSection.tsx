import { useEffect, useMemo, useState } from "react";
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
import { Link2, Loader2, Search, UserRound } from "lucide-react";

type StatusFilter = "all" | "assigned" | "unassigned" | "archived";

function StatusBadge({ status }: { status: CenterAssignmentDto["status"] }) {
  if (status === "Assigned")
    return <Badge className="bg-emerald-600/15 text-emerald-700 dark:text-emerald-300">Assigned</Badge>;
  if (status === "Unassigned")
    return <Badge className="bg-amber-500/15 text-amber-700 dark:text-amber-300">Unassigned</Badge>;
  return <Badge variant="outline">Switched off</Badge>;
}

function SummaryChip({ label, value, tone }: { label: string; value: number; tone?: "warn" }) {
  return (
    <div className={`rounded-lg border px-3 py-2 ${tone === "warn" && value > 0 ? "border-amber-500/40 bg-amber-500/5" : ""}`}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
    </div>
  );
}

/**
 * Fellowship Admin page for linking Fellowship Officers to centres. One officer per centre and one
 * centre per officer: the backend (and a unique database index) enforces it; the officer list only
 * offers people who are free.
 */
export function CentreAssignmentsSection() {
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [sortBy, setSortBy] = useState("status");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [changed, setChanged] = useState<Record<string, CenterAssignmentDto>>({});

  const [target, setTarget] = useState<CenterAssignmentDto | null>(null);
  const [officers, setOfficers] = useState<OfficerOptionDto[] | null>(null);
  const [officersError, setOfficersError] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ type: "unassign" | "archive"; center: CenterAssignmentDto } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim());
      setPageNumber(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const list = useServerPage<CenterAssignmentDto>(
    "/api/Fellowship/assignments",
    { search, status, sortBy, sortDir: "asc", pageNumber, pageSize },
    (data) => {
      const d = data as AssignmentPageDto | null;
      return { page: d?.page ?? null, extra: d?.summary ?? null };
    },
  );
  const summary = list.extra as AssignmentSummaryDto | null;

  // Rows changed in this session show their new state at once; the list then reloads quietly.
  useEffect(() => setChanged({}), [list.page]);
  const rows = useMemo(() => (list.page?.data ?? []).map((row) => changed[row.centerId] ?? row), [list.page, changed]);

  async function openManage(center: CenterAssignmentDto) {
    setTarget(center);
    setChosen("");
    setOfficers(null);
    setOfficersError(null);
    const result = await apiRequest<OfficerOptionDto[]>("GET", "/api/Fellowship/officers/eligible");
    if (result.ok && result.body?.data) {
      setOfficers(result.body.data.filter((o) => o.userId !== center.officerUserId));
    } else {
      setOfficersError(result.body?.message ?? "The officers could not be loaded.");
    }
  }

  function applyChange(dto: CenterAssignmentDto | null | undefined) {
    if (dto) setChanged((prev) => ({ ...prev, [dto.centerId]: dto }));
    void list.refresh();
  }

  async function assign() {
    if (!target || !chosen) return;
    setBusy(true);
    const result = await apiRequest<CenterAssignmentDto>("PUT", `/api/Fellowship/centers/${target.centerId}/officer`, {
      officerUserId: chosen,
    });
    setBusy(false);
    if (result.ok) {
      toast.success(result.body?.message ?? "Officer linked.");
      setTarget(null);
      applyChange(result.body?.data);
    } else {
      toast.error(result.body?.message ?? "The officer could not be linked.");
    }
  }

  async function unassign(center: CenterAssignmentDto) {
    setBusy(true);
    const result = await apiRequest<CenterAssignmentDto>("DELETE", `/api/Fellowship/centers/${center.centerId}/officer`);
    setBusy(false);
    if (result.ok) {
      toast.success(result.body?.message ?? "Officer removed.");
      setTarget(null);
      applyChange(result.body?.data);
    } else {
      toast.error(result.body?.message ?? "The officer could not be removed.");
    }
  }

  async function setArchived(center: CenterAssignmentDto, isArchived: boolean) {
    setBusy(true);
    const result = await apiRequest<CenterAssignmentDto>("PUT", `/api/Fellowship/centers/${center.centerId}/archived`, { isArchived });
    setBusy(false);
    if (result.ok) {
      toast.success(result.body?.message ?? "Centre saved.");
      setTarget(null);
      applyChange(result.body?.data);
    } else {
      toast.error(result.body?.message ?? "The centre could not be saved.");
    }
  }

  const isReassign = !!target?.officerUserId;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Centre assignments</h2>
        <p className="text-sm text-muted-foreground">
          Link each House Fellowship centre to the one officer who records its weekly attendance.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {summary ? (
          <>
            <SummaryChip label="Active centres" value={summary.totalCenters} />
            <SummaryChip label="Assigned" value={summary.assigned} />
            <SummaryChip label="Unassigned" value={summary.unassigned} tone="warn" />
            <SummaryChip label="Officers without a centre" value={summary.officersWithoutCenter} />
          </>
        ) : (
          Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-16" />)
        )}
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Search centre, address, area or officer"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            aria-label="Search centres"
          />
        </div>
        <select
          className={`${selectClass} sm:w-44`}
          value={status}
          aria-label="Filter by status"
          onChange={(e) => {
            setStatus(e.target.value as StatusFilter);
            setPageNumber(1);
          }}
        >
          <option value="all">All centres</option>
          <option value="unassigned">Unassigned</option>
          <option value="assigned">Assigned</option>
          <option value="archived">Switched off</option>
        </select>
        <select
          className={`${selectClass} sm:w-44`}
          value={sortBy}
          aria-label="Sort by"
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="status">Sort: unassigned first</option>
          <option value="name">Sort: centre name</option>
          <option value="location">Sort: address</option>
          <option value="area">Sort: area</option>
          <option value="officer">Sort: officer</option>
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
                  <TableHead>Assigned officer</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last submission</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={list.loading ? "opacity-60 transition-opacity" : undefined}>
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                      {search || status !== "all" ? "No centres match these filters." : "No fellowship centres yet."}
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((row) => (
                  <TableRow key={row.centerId} className={row.status === "Unassigned" ? "bg-amber-500/[0.04]" : undefined}>
                    <TableCell>
                      <p className="font-medium">{row.location}</p>
                      <p className="text-xs text-muted-foreground">
                        {[row.area, row.contactPhone].filter(Boolean).join(" · ") || "—"}
                      </p>
                    </TableCell>
                    <TableCell>{row.centerName}</TableCell>
                    <TableCell>
                      {row.officerName ? (
                        <div>
                          <p className="flex items-center gap-1.5">
                            <UserRound className="h-3.5 w-3.5 text-muted-foreground" />
                            {row.officerName}
                          </p>
                          {row.officerAssignedDate && (
                            <p className="text-xs text-muted-foreground">since {formatDay(row.officerAssignedDate)}</p>
                          )}
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Not assigned</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={row.status} />
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-muted-foreground">
                      {row.lastSubmissionDate ? formatDay(row.lastSubmissionDate) : "Never"}
                    </TableCell>
                    <TableCell className="text-right">
                      {row.status === "Archived" ? (
                        <Button size="sm" variant="outline" disabled={busy} onClick={() => void setArchived(row, false)}>
                          Switch on
                        </Button>
                      ) : row.status === "Unassigned" ? (
                        <Button size="sm" onClick={() => void openManage(row)}>
                          <Link2 className="h-3.5 w-3.5" /> Link officer
                        </Button>
                      ) : (
                        <Button size="sm" variant="outline" onClick={() => void openManage(row)}>
                          Manage
                        </Button>
                      )}
                    </TableCell>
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

      <Dialog open={!!target} onOpenChange={(open) => !open && !busy && setTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{isReassign ? "Manage centre officer" : "Link an officer"}</DialogTitle>
            <DialogDescription>
              {target?.centerName}
              {target && target.location !== target.centerName ? ` · ${target.location}` : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {isReassign && (
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                <p className="text-xs text-muted-foreground">Current officer</p>
                <p className="font-medium">{target?.officerName}</p>
                {target?.officerEmail && <p className="text-xs text-muted-foreground">{target.officerEmail}</p>}
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="officer-select">{isReassign ? "Change to" : "Fellowship officer"}</Label>
              {officersError ? (
                <p className="text-sm text-destructive">{officersError}</p>
              ) : officers === null ? (
                <div className="flex h-9 items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" /> Loading officers…
                </div>
              ) : officers.length === 0 ? (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  Every Fellowship Officer already has a centre. Give someone the Fellowship Officer role in Users &amp; Roles,
                  or remove an officer from another centre first.
                </p>
              ) : (
                <select
                  id="officer-select"
                  className={selectClass}
                  value={chosen}
                  onChange={(e) => setChosen(e.target.value)}
                >
                  <option value="">Choose an officer…</option>
                  {officers.map((o) => (
                    <option key={o.userId} value={o.userId}>
                      {o.name}
                      {o.name !== o.email ? ` (${o.email})` : ""}
                    </option>
                  ))}
                </select>
              )}
              <p className="text-xs text-muted-foreground">
                Only officers without a centre are listed. An officer looks after one centre only.
              </p>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-between">
            {isReassign && target ? (
              <div className="flex gap-2">
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => setConfirm({ type: "unassign", center: target })}
                >
                  Remove officer
                </Button>
              </div>
            ) : target ? (
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm({ type: "archive", center: target })}>
                Switch off centre
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setTarget(null)}>
                Cancel
              </Button>
              <Button disabled={busy || !chosen} onClick={() => void assign()}>
                {busy ? "Saving…" : isReassign ? "Change officer" : "Link officer"}
              </Button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={!!confirm}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={confirm?.type === "archive" ? `Switch off ${confirm.center.centerName}?` : `Remove the officer from ${confirm?.center.centerName}?`}
        description={
          confirm?.type === "archive"
            ? "The centre keeps all its attendance history in the reports, but it won't be offered for assignment or expected to submit. You can switch it back on at any time."
            : `${confirm?.center.officerName ?? "The officer"} will no longer be able to record attendance for this centre. Past records are kept.`
        }
        confirmLabel={confirm?.type === "archive" ? "Switch off" : "Remove officer"}
        onConfirm={() => {
          const action = confirm;
          setConfirm(null);
          if (!action) return;
          if (action.type === "archive") void setArchived(action.center, true);
          else void unassign(action.center);
        }}
      />
    </div>
  );
}
