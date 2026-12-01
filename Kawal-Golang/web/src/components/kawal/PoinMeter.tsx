import { cn, formatPoin } from "@/lib/utils";

interface PoinMeterProps {
  poin: number;
  t1?: number;
  t2?: number;
  t3?: number;
  compact?: boolean;
}

export function PoinMeter({ poin, t1 = 25, t2 = 50, t3 = 75, compact = false }: PoinMeterProps) {
  const maxScale = Math.max(100, t3 + 25);
  const pct = Math.min(100, Math.max(0, (poin / maxScale) * 100));

  let level = "Aman";
  let barCls = "bg-[var(--hadir)]";
  let textCls = "text-[var(--hadir)]";
  if (poin >= t3) {
    level = "Kritis";
    barCls = "bg-[var(--alfa)]";
    textCls = "text-[var(--alfa)]";
  } else if (poin >= t2) {
    level = "Peringatan";
    barCls = "bg-orange-500";
    textCls = "text-orange-600 dark:text-orange-400";
  } else if (poin >= t1) {
    level = "Waspada";
    barCls = "bg-[var(--sakit)]";
    textCls = "text-[var(--sakit)]";
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className={cn("font-semibold tabular-nums", textCls)}>
          {formatPoin(poin)} Poin ({level})
        </span>
        {!compact && (
          <span className="text-muted-foreground tabular-nums">
            Ambang: {t1} / {t2} / {t3}
          </span>
        )}
      </div>
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full transition-all duration-200", barCls)} style={{ width: `${pct}%` }} />
        <div className="absolute top-0 bottom-0 w-px bg-foreground/30" style={{ left: `${(t1 / maxScale) * 100}%` }} title={`Ambang ${t1}`} />
        <div className="absolute top-0 bottom-0 w-px bg-foreground/30" style={{ left: `${(t2 / maxScale) * 100}%` }} title={`Ambang ${t2}`} />
        <div className="absolute top-0 bottom-0 w-px bg-foreground/30" style={{ left: `${(t3 / maxScale) * 100}%` }} title={`Ambang ${t3}`} />
      </div>
    </div>
  );
}
