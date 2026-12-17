import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { figuresTotal, type AttendanceFigures } from "@/lib/fellowship";

export interface AttendanceFormValues extends AttendanceFigures {
  date: string;
}

export const EMPTY_FIGURES: AttendanceFigures = { men: "", women: "", children: "", newConverts: "" };

const FIELDS: { key: keyof AttendanceFigures; label: string; hint?: string }[] = [
  { key: "men", label: "Men" },
  { key: "women", label: "Women" },
  { key: "children", label: "Children" },
  { key: "newConverts", label: "New converts", hint: "Counted among the people above" },
];

interface AttendanceFieldsProps {
  values: AttendanceFormValues;
  onChange: (values: AttendanceFormValues) => void;
  errors: Partial<Record<keyof AttendanceFormValues, string>>;
  /** Latest date that can be picked (YYYY-MM-DD), usually today. */
  maxDate: string;
  idPrefix: string;
  disabled?: boolean;
}

/** Date + men / women / children / new converts, with whole-number checks and a live total. */
export function AttendanceFields({ values, onChange, errors, maxDate, idPrefix, disabled }: AttendanceFieldsProps) {
  const total = figuresTotal(values);

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor={`${idPrefix}-date`}>Meeting date</Label>
        <Input
          id={`${idPrefix}-date`}
          type="date"
          required
          max={maxDate}
          value={values.date}
          disabled={disabled}
          aria-invalid={!!errors.date}
          onChange={(e) => onChange({ ...values, date: e.target.value })}
          className="sm:max-w-56"
        />
        {errors.date && <p className="text-xs text-destructive">{errors.date}</p>}
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {FIELDS.map((field) => (
          <div key={field.key} className="space-y-1.5">
            <Label htmlFor={`${idPrefix}-${field.key}`}>{field.label}</Label>
            <Input
              id={`${idPrefix}-${field.key}`}
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              placeholder="0"
              value={values[field.key]}
              disabled={disabled}
              aria-invalid={!!errors[field.key]}
              onChange={(e) => onChange({ ...values, [field.key]: e.target.value })}
              className="text-lg tabular-nums"
            />
            {errors[field.key] ? (
              <p className="text-xs text-destructive">{errors[field.key]}</p>
            ) : (
              field.hint && <p className="text-[11px] leading-tight text-muted-foreground">{field.hint}</p>
            )}
          </div>
        ))}
      </div>

      <div className="flex items-baseline justify-between rounded-lg bg-muted/50 px-3 py-2 text-sm">
        <span className="text-muted-foreground">Total attendance (men + women + children)</span>
        <span className="text-xl font-semibold tabular-nums">{total.toLocaleString("en-CA")}</span>
      </div>
    </div>
  );
}
