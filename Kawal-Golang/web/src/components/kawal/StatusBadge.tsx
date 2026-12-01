import { CheckCircle2, Thermometer, FileText, XCircle, BadgeCheck, Clock, Check, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn, TIER_META } from "@/lib/utils";

export function AttendanceBadge({ status }: { status: string }) {
  const map: Record<string, { label: string; icon: any; cls: string }> = {
    H: {
      label: "Hadir",
      icon: CheckCircle2,
      cls: "border-[var(--hadir)]/30 bg-[var(--hadir-bg)] text-[var(--hadir)]",
    },
    S: {
      label: "Sakit",
      icon: Thermometer,
      cls: "border-[var(--sakit)]/30 bg-[var(--sakit-bg)] text-[var(--sakit)]",
    },
    I: {
      label: "Izin",
      icon: FileText,
      cls: "border-[var(--izin)]/30 bg-[var(--izin-bg)] text-[var(--izin)]",
    },
    A: {
      label: "Alfa",
      icon: XCircle,
      cls: "border-[var(--alfa)]/30 bg-[var(--alfa-bg)] text-[var(--alfa)]",
    },
    D: {
      label: "Dispensasi",
      icon: BadgeCheck,
      cls: "border-[var(--dispensasi)]/30 bg-[var(--dispensasi-bg)] text-[var(--dispensasi)]",
    },
  };
  const cfg = map[status] || { label: status || "-", icon: Clock, cls: "border-border text-muted-foreground" };
  const Icon = cfg.icon;
  return (
    <Badge variant="outline" className={cn("font-medium", cfg.cls)}>
      <Icon className="h-3 w-3" aria-hidden="true" />
      <span>{cfg.label}</span>
    </Badge>
  );
}

export function ViolationStatusBadge({ status }: { status: string }) {
  if (status === "APPROVED") {
    return (
      <Badge variant="outline" className="border-[var(--hadir)]/30 bg-[var(--hadir-bg)] text-[var(--hadir)]">
        <Check className="h-3 w-3" aria-hidden="true" />
        <span>Disetujui</span>
      </Badge>
    );
  }
  if (status === "REJECTED") {
    return (
      <Badge variant="outline" className="border-[var(--alfa)]/30 bg-[var(--alfa-bg)] text-[var(--alfa)]">
        <X className="h-3 w-3" aria-hidden="true" />
        <span>Ditolak</span>
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-[var(--sakit)]/30 bg-[var(--sakit-bg)] text-[var(--sakit)]">
      <Clock className="h-3 w-3" aria-hidden="true" />
      <span>Pending</span>
    </Badge>
  );
}

export function TierBadge({ tingkat }: { tingkat: string }) {
  const meta = TIER_META[tingkat] || TIER_META.RINGAN;
  return (
    <Badge variant="outline" className={cn("font-medium", meta.badgeClass)}>
      {meta.shortLabel}
    </Badge>
  );
}
