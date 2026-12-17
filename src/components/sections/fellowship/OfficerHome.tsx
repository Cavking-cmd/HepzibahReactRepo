import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { apiRequest, type FellowshipAttendanceDto, type OfficerHomeDto } from "@/lib/api";
import { checkFigures, formatDay, formatDayWithWeekday, isoDate } from "@/lib/fellowship";
import { useServerPage } from "@/hooks/useServerPage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePagination } from "@/components/TablePagination";
import { AttendanceFields, EMPTY_FIGURES, type AttendanceFormValues } from "./AttendanceFields";
import { CalendarDays, CheckCircle2, Home, Loader2, Lock, MapPin, Pencil } from "lucide-react";

type FormErrors = Partial<Record<keyof AttendanceFormValues, string>>;

function validate(values: AttendanceFormValues, maxDate: string): FormErrors {
  const errors: FormErrors = checkFigures(values);
  if (!values.date) errors.date = "Choose the date of the meeting.";
  else if (values.date > maxDate) errors.date = "The meeting date can't be in the future.";
  return errors;
}

function payload(values: AttendanceFormValues) {
  return {
    date: values.date,
    men: Number(values.men),
    women: Number(values.women),
    children: Number(values.children),
    newConverts: Number(values.newConverts),
  };
}

function statusBadge(record: FellowshipAttendanceDto) {
  if (record.isLocked)
    return (
      <Badge variant="outline">
        <Lock className="h-3 w-3" /> Locked
      </Badge>
    );
  return record.isApproved ? <Badge>Approved</Badge> : <Badge variant="secondary">Awaiting review</Badge>;
}

/**
 * The Fellowship Officer's page: their centre (from their sign-in), this week's attendance form
 * and their past submissions. Nothing about other centres is shown or requested.
 */
export function OfficerHome() {
  const today = isoDate(new Date());
  const [home, setHome] = useState<OfficerHomeDto | null>(null);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [form, setForm] = useState<AttendanceFormValues>({ ...EMPTY_FIGURES, date: today });
  const [errors, setErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [editing, setEditing] = useState<FellowshipAttendanceDto | null>(null);
  const [editForm, setEditForm] = useState<AttendanceFormValues>({ ...EMPTY_FIGURES, date: today });
  const [editErrors, setEditErrors] = useState<FormErrors>({});
  const [editSaving, setEditSaving] = useState(false);

  const loadHome = useCallback(async () => {
    const result = await apiRequest<OfficerHomeDto>("GET", "/api/Fellowship/me");
    if (result.ok && result.body?.data) {
      setHome(result.body.data);
      setHomeError(null);
    } else {
      setHomeError(
        result.httpStatus === 401 || result.httpStatus === 403
          ? "Your account doesn't have the Fellowship Officer role yet. If it was just given to you, sign out and sign back in."
          : result.body?.message ?? "Your centre could not be loaded. Check your connection and try again.",
      );
    }
  }, []);

  useEffect(() => {
    void loadHome();
  }, [loadHome]);

  const hasCentre = !!home?.center;
  const history = useServerPage<FellowshipAttendanceDto>(hasCentre ? "/api/Fellowship/me/attendance" : null, {
    pageNumber,
    pageSize,
  });

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const found = validate(form, today);
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setSaving(true);
    const result = await apiRequest<FellowshipAttendanceDto>("POST", "/api/Fellowship/me/attendance", payload(form));
    setSaving(false);
    if (result.ok) {
      toast.success(result.body?.message ?? "Attendance submitted. Thank you!");
      setForm({ ...EMPTY_FIGURES, date: today });
      setErrors({});
      setPageNumber(1);
      void loadHome();
      void history.refresh();
    } else {
      toast.error(result.body?.message ?? "The attendance could not be saved.");
    }
  }

  function openEdit(record: FellowshipAttendanceDto) {
    setEditing(record);
    setEditErrors({});
    setEditForm({
      date: record.date.slice(0, 10),
      men: String(record.men),
      women: String(record.women),
      children: String(record.children),
      newConverts: String(record.newConverts),
    });
  }

  async function handleEdit(e: FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const found = validate(editForm, today);
    setEditErrors(found);
    if (Object.keys(found).length > 0) return;

    setEditSaving(true);
    const result = await apiRequest("PUT", `/api/Fellowship/me/attendance/${editing.id}`, payload(editForm));
    setEditSaving(false);
    if (result.ok) {
      toast.success(
        editing.isApproved ? "Attendance updated. It will be reviewed again." : result.body?.message ?? "Attendance updated.",
      );
      setEditing(null);
      void loadHome();
      void history.refresh();
    } else {
      toast.error(result.body?.message ?? "The changes could not be saved.");
    }
  }

  if (homeError) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardHeader>
          <CardTitle>We couldn't open your centre</CardTitle>
          <CardDescription>{homeError}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="outline" onClick={() => void loadHome()}>
            Try again
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (!home) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const center = home.center;
  const firstName = home.officerName.split(/[\s@]/)[0] || home.officerName;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="space-y-1">
        <p className="text-sm text-muted-foreground">{formatDayWithWeekday(home.today)}</p>
        <h2 className="text-2xl font-semibold tracking-tight">Welcome, {firstName}</h2>
      </div>

      {!center ? (
        <Card>
          <CardHeader>
            <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-muted">
              <Home className="h-5 w-5 text-muted-foreground" />
            </div>
            <CardTitle>You're not linked to a centre yet</CardTitle>
            <CardDescription>
              The Fellowship Admin links each officer to one House Fellowship centre. Once you're linked, your centre and
              the weekly attendance form will appear here.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <>
          <Card className="overflow-hidden">
            <div className="flex flex-col gap-4 bg-primary/5 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Your fellowship centre</p>
                <p className="text-xl font-semibold">{center.centerName}</p>
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <MapPin className="h-3.5 w-3.5" />
                  {center.location}
                  {center.area ? ` · ${center.area}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2 rounded-lg border bg-background px-3 py-2 text-sm">
                <CalendarDays className="h-4 w-4 text-muted-foreground" />
                <span>
                  This week: <span className="font-medium">{formatDay(home.weekStart)}</span> –{" "}
                  <span className="font-medium">{formatDay(home.weekEnd)}</span>
                </span>
              </div>
            </div>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Record this week's attendance</CardTitle>
              <CardDescription>
                Enter the numbers from your fellowship meeting. Use 0 where nobody came in a group.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {home.thisWeek && (
                <div className="flex flex-col gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                  <p className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    <span>
                      Submitted for {formatDayWithWeekday(home.thisWeek.date)}: <strong>{home.thisWeek.total}</strong> people
                      {home.thisWeek.newConverts > 0 ? `, ${home.thisWeek.newConverts} new convert${home.thisWeek.newConverts === 1 ? "" : "s"}` : ""}.
                    </span>
                  </p>
                  {!home.thisWeek.isLocked && (
                    <Button size="sm" variant="outline" onClick={() => openEdit(home.thisWeek!)}>
                      <Pencil className="h-3.5 w-3.5" /> Correct it
                    </Button>
                  )}
                </div>
              )}

              <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                <span className="text-muted-foreground">Fellowship centre: </span>
                <span className="font-medium">{center.centerName}</span>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                <AttendanceFields
                  idPrefix="officer"
                  values={form}
                  onChange={(next) => {
                    setForm(next);
                    if (Object.keys(errors).length) setErrors(validate(next, today));
                  }}
                  errors={errors}
                  maxDate={today}
                  disabled={saving}
                />
                <Button type="submit" size="lg" className="w-full sm:w-auto" disabled={saving}>
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {saving ? "Submitting…" : "Submit attendance"}
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Your submissions</CardTitle>
              <CardDescription>
                {home.totalSubmissions === 0
                  ? "Nothing submitted yet."
                  : `${home.totalSubmissions} meeting${home.totalSubmissions === 1 ? "" : "s"} recorded for ${center.centerName}.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              {history.error ? (
                <p className="px-4 pb-6 text-sm text-destructive">{history.error}</p>
              ) : !history.page && history.loading ? (
                <div className="px-4 pb-6">
                  <Skeleton className="h-32 w-full" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Date</TableHead>
                        <TableHead className="text-right">Men</TableHead>
                        <TableHead className="text-right">Women</TableHead>
                        <TableHead className="text-right">Children</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                        <TableHead className="text-right">New converts</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="w-12" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {history.page?.data.length === 0 && (
                        <TableRow>
                          <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                            Your submissions will be listed here.
                          </TableCell>
                        </TableRow>
                      )}
                      {history.page?.data.map((record) => (
                        <TableRow key={record.id} className={history.loading ? "opacity-60" : undefined}>
                          <TableCell className="whitespace-nowrap">{formatDayWithWeekday(record.date)}</TableCell>
                          <TableCell className="text-right tabular-nums">{record.men}</TableCell>
                          <TableCell className="text-right tabular-nums">{record.women}</TableCell>
                          <TableCell className="text-right tabular-nums">{record.children}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{record.total}</TableCell>
                          <TableCell className="text-right tabular-nums">{record.newConverts}</TableCell>
                          <TableCell>{statusBadge(record)}</TableCell>
                          <TableCell className="text-right">
                            {!record.isLocked && (
                              <Button variant="ghost" size="icon-sm" onClick={() => openEdit(record)} aria-label={`Edit ${formatDay(record.date)}`}>
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  {history.page && (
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
                  )}
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={!!editing} onOpenChange={(open) => !open && !editSaving && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Correct attendance</DialogTitle>
            <DialogDescription>
              {center?.centerName}
              {editing?.isApproved ? " · This record was approved; after a change it will be reviewed again." : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleEdit} className="space-y-4" noValidate>
            <AttendanceFields
              idPrefix="edit"
              values={editForm}
              onChange={(next) => {
                setEditForm(next);
                if (Object.keys(editErrors).length) setEditErrors(validate(next, today));
              }}
              errors={editErrors}
              maxDate={today}
              disabled={editSaving}
            />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)} disabled={editSaving}>
                Cancel
              </Button>
              <Button type="submit" disabled={editSaving}>
                {editSaving ? "Saving…" : "Save changes"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

