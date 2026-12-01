import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatPoin(val: number | undefined | null): string {
  if (val === undefined || val === null || Number.isNaN(val)) return "0";
  const r = Math.round(val * 100) / 100;
  return Number.isInteger(r) ? String(r) : r.toFixed(2);
}

export function formatDateIndo(dateInput: string | Date | undefined | null): string {
  if (!dateInput) return "-";
  const d = typeof dateInput === "string"
    ? new Date(dateInput.length === 10 ? `${dateInput}T12:00:00+07:00` : dateInput)
    : dateInput;
  if (Number.isNaN(d.getTime())) return String(dateInput);
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(d);
}

export function formatDateTimeIndo(dateInput: string | Date | undefined | null): string {
  if (!dateInput) return "-";
  const d = typeof dateInput === "string" ? new Date(dateInput) : dateInput;
  if (Number.isNaN(d.getTime())) return String(dateInput);
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Jakarta",
  }).format(d);
}

export function todayWibStr(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export function readFileAsDataURL(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Gagal membaca file"));
    reader.readAsDataURL(file);
  });
}

export const TIER_META: Record<
  string,
  { label: string; shortLabel: string; range: string; desc: string; badgeClass: string }
> = {
  RINGAN: {
    label: "Tingkat I - Ringan",
    shortLabel: "Tingkat I",
    range: "1 - 10 Poin",
    desc: "Teguran lisan & pembinaan langsung Guru/Walas",
    badgeClass: "bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30",
  },
  SEDANG: {
    label: "Tingkat II - Sedang",
    shortLabel: "Tingkat II",
    range: "11 - 25 Poin",
    desc: "Peringatan tertulis, pembinaan Walas & BK (Ambang Panggilan I)",
    badgeClass: "bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30",
  },
  BERAT: {
    label: "Tingkat III - Berat",
    shortLabel: "Tingkat III",
    range: "26 - 74 Poin",
    desc: "Panggilan Orang Tua II & Surat Perjanjian Bermaterai",
    badgeClass: "bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-500/30",
  },
  SANGAT_BERAT: {
    label: "Tingkat IV - Sangat Berat",
    shortLabel: "Tingkat IV",
    range: "75 - 100 Poin",
    desc: "Panggilan Orang Tua III / Konferensi Kasus Kepala Sekolah",
    badgeClass: "bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/30",
  },
};
