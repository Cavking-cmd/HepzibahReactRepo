import { useEffect, useState } from "react";
import type { FellowshipAttendanceDto } from "@/lib/api";
import { formatDayWithWeekday, type DateRange } from "@/lib/fellowship";
import { useServerPage } from "@/hooks/useServerPage";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePagination } from "@/components/TablePagination";

interface CentreHistoryDialogProps {
  centre: { id: string; name: string; officerName: string | null } | null;
  period: DateRange;
  periodLabel: string;
  onClose: () => void;
}

/** Attendance history of one centre, newest first, for the chosen period or all time. */
export function CentreHistoryDialog({ centre, period, periodLabel, onClose }: CentreHistoryDialogProps) {
  const [scope, setScope] = useState<"period" | "all">("period");
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  useEffect(() => {
    setScope("period");
    setPageNumber(1);
  }, [centre?.id]);

  const history = useServerPage<FellowshipAttendanceDto>(centre ? "/api/Fellowship/attendance" : null, {
    centerId: centre?.id,
    from: scope === "period" ? period.from : null,
    to: scope === "period" ? period.to : null,
    sortBy: "date",
    sortDir: "desc",
    pageNumber,
    pageSize,
  });

  return (
    <Dialog open={!!centre} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{centre?.name}</DialogTitle>
          <DialogDescription>
            Attendance history · Officer: {centre?.officerName ?? "not assigned"}
          </DialogDescription>
        </DialogHeader>

        <div className="inline-flex w-fit rounded-lg border p-0.5 text-sm" role="group" aria-label="History range">
          {(["period", "all"] as const).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setScope(value);
                setPageNumber(1);
              }}
              aria-pressed={scope === value}
              className={`rounded-md px-3 py-1 ${scope === value ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {value === "period" ? periodLabel : "All time"}
            </button>
          ))}
        </div>

        {history.error ? (
          <p className="text-sm text-destructive">{history.error}</p>
        ) : !history.page ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <div className="max-h-[60vh] overflow-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Men</TableHead>
                  <TableHead className="text-right">Women</TableHead>
                  <TableHead className="text-right">Children</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">New converts</TableHead>
                  <TableHead>Recorded by</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className={history.loading ? "opacity-60" : undefined}>
                {history.page.data.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={8} className="py-8 text-center text-muted-foreground">
                      No attendance recorded {scope === "period" ? "in this period" : "yet"}.
                    </TableCell>
                  </TableRow>
                )}
                {history.page.data.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">{formatDayWithWeekday(r.date)}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.men}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.women}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.children}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{r.total}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.newConverts}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">{r.recordedByName ?? "—"}</TableCell>
                    <TableCell>
                      {r.isLocked ? (
                        <Badge variant="outline">Locked</Badge>
                      ) : r.isApproved ? (
                        <Badge>Approved</Badge>
                      ) : (
                        <Badge variant="secondary">Pending</Badge>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <TablePagination
              total={history.page.totalCount}
              page={history.page.pageNumber}
              pageSize={pageSize}
              totalPages={history.page.totalPages}
              onPageChange={setPageNumber}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPageNumber(1);
              }}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
