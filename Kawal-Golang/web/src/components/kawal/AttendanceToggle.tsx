import { cn } from "@/lib/utils";

const OPTIONS = [
  { code: "H", label: "Hadir", activeCls: "bg-[var(--hadir)] text-white border-[var(--hadir)]" },
  { code: "S", label: "Sakit", activeCls: "bg-[var(--sakit)] text-white border-[var(--sakit)]" },
  { code: "I", label: "Izin", activeCls: "bg-[var(--izin)] text-white border-[var(--izin)]" },
  { code: "A", label: "Alfa", activeCls: "bg-[var(--alfa)] text-white border-[var(--alfa)]" },
  { code: "D", label: "Dispensasi", activeCls: "bg-[var(--dispensasi)] text-white border-[var(--dispensasi)]" },
];

interface AttendanceToggleProps {
  value: string;
  onChange: (status: string) => void;
  disabled?: boolean;
  studentName: string;
}

export function AttendanceToggle({ value, onChange, disabled, studentName }: AttendanceToggleProps) {
  return (
    <div className="inline-flex items-center gap-1" role="radiogroup" aria-label={`Status kehadiran ${studentName}`}>
      {OPTIONS.map((opt) => {
        const selected = value === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${opt.label} untuk ${studentName}`}
            disabled={disabled}
            onClick={() => onChange(opt.code)}
            className={cn(
              "h-11 min-w-[42px] sm:h-9 sm:min-w-[36px] rounded-md border text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? opt.activeCls
                : "border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
            )}
          >
            {opt.code}
          </button>
        );
      })}
    </div>
  );
}
