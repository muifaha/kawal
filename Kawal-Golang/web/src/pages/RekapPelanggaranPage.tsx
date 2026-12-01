import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation, useSearchParams } from "react-router-dom";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { Download, Printer, Eye, EyeOff, Trash2, User } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatDateTimeIndo, formatPoin, TIER_META } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { TierBadge, ViolationStatusBadge } from "@/components/kawal/StatusBadge";
import { PoinMeter } from "@/components/kawal/PoinMeter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";

const MONTH_NAMES = [
  "Januari", "Februari", "Maret", "April", "Mei", "Juni",
  "Juli", "Agustus", "September", "Oktober", "November", "Desember",
];

const STATUS_CELL_CLASS: Record<string, string> = {
  H: "text-emerald-600 dark:text-emerald-400 font-bold",
  S: "text-amber-600 dark:text-amber-400 font-bold bg-amber-500/10",
  I: "text-sky-600 dark:text-sky-400 font-bold bg-sky-500/10",
  A: "text-rose-600 dark:text-rose-400 font-bold bg-rose-500/15",
  D: "text-purple-600 dark:text-purple-400 font-bold bg-purple-500/10",
};

function calcAttendanceRate(s: number, i: number, a: number, denominator: number): number {
  const absenceWeight = a * 1.0 + i * 0.7 + s * 0.5;
  return Math.max(0, Math.min(100, Math.round((1 - absenceWeight / Math.max(1, denominator)) * 100)));
}

function ratePillClass(rate: number): string {
  if (rate < 90) return "border-[var(--alfa)]/40 text-[var(--alfa)]";
  if (rate < 95) return "border-[var(--sakit)]/40 text-[var(--sakit)]";
  return "border-border text-foreground";
}

function MatrixLegend({ title, note }: { title: string; note: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
      <div className="flex items-center gap-4 flex-wrap">
        <span className="font-semibold text-foreground">{title}</span>
        <span className="font-semibold text-emerald-600 dark:text-emerald-400">H: Hadir</span>
        <span className="font-semibold text-amber-600 dark:text-amber-400">S: Sakit</span>
        <span className="font-semibold text-sky-600 dark:text-sky-400">I: Izin</span>
        <span className="font-semibold text-rose-600 dark:text-rose-400">A: Alpha</span>
        <span className="font-semibold text-purple-600 dark:text-purple-400">D: Dispensasi</span>
      </div>
      <div className="text-[11px] italic">{note}</div>
    </div>
  );
}

export function RekapPelanggaranPage() {
  const { user, selectedTaId, settings } = useApp();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const qc = useQueryClient();

  const now = new Date();
  const initialTab =
    searchParams.get("tab") ||
    (location.pathname === "/rekap-absensi" ? "bulanan" : "rekap");

  const [tab, setTab] = useState(initialTab);
  const [search, setSearch] = useState("");
  const [kelasId, setKelasId] = useState("");
  const [rekapFilter, setRekapFilter] = useState<"melanggar" | "semua">("melanggar");
  const [tingkat, setTingkat] = useState("");
  const [status, setStatus] = useState("");
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [semester, setSemester] = useState(1);
  const [profileSiswaId, setProfileSiswaId] = useState(searchParams.get("siswaId") || "");

  const isOsis = user?.role === "OSIS";
  const isScopedOwn = ["SEKRETARIS", "BK", "WALAS"].includes(user?.role || "");
  const showPoinMatrix = user?.role !== "SEKRETARIS" && user?.role !== "WALAS";

  useEffect(() => {
    const sid = searchParams.get("siswaId");
    if (sid) setProfileSiswaId(sid);
    const t = searchParams.get("tab");
    if (t) setTab(t);
  }, [searchParams]);

  useEffect(() => {
    if (location.pathname === "/rekap-absensi" && !searchParams.get("tab") && !isOsis) {
      setTab("bulanan");
    }
  }, [location.pathname, searchParams, isOsis]);

  const classesQuery = useQuery({
    queryKey: ["classes", selectedTaId, user?.role, isScopedOwn],
    queryFn: () =>
      apiFetch<{ data: Array<{ id: string; nama: string }> }>(
        `/api/kelas?tahunAjaranId=${encodeURIComponent(selectedTaId)}${isScopedOwn ? "&scope=own" : ""}`
      ),
  });
  const classes = classesQuery.data?.data || [];
  const activeMatrixKelasId = kelasId || classes[0]?.id || "";

  const listQuery = useQuery({
    queryKey: ["violations", status, kelasId, tingkat, search],
    enabled: tab === "rekap" || tab === "riwayat",
    queryFn: () => {
      const p = new URLSearchParams();
      if (status) p.set("status", status);
      if (kelasId) p.set("kelasId", kelasId);
      if (tingkat) p.set("tingkat", tingkat);
      if (search) p.set("search", search);
      return apiFetch<{ data: any[]; summaries: any[] }>(`/api/pelanggaran?${p.toString()}`);
    },
  });

  const monthlyQuery = useQuery({
    queryKey: ["rekap-bulanan", activeMatrixKelasId, month, year],
    enabled: !isOsis && Boolean(activeMatrixKelasId && tab === "bulanan"),
    queryFn: () =>
      apiFetch<{ data: any }>(
        `/api/absensi/rekap-bulanan?kelasId=${encodeURIComponent(activeMatrixKelasId)}&month=${month}&year=${year}`
      ),
  });

  const semQuery = useQuery({
    queryKey: ["rekap-semester", activeMatrixKelasId, semester, year],
    enabled: !isOsis && Boolean(activeMatrixKelasId && tab === "semester"),
    queryFn: () =>
      apiFetch<{ data: any }>(
        `/api/absensi/rekap-semester?kelasId=${encodeURIComponent(activeMatrixKelasId)}&semester=${semester}&year=${year}`
      ),
  });

  const profileQuery = useQuery({
    queryKey: ["student-profile", profileSiswaId],
    enabled: Boolean(profileSiswaId),
    queryFn: () => apiFetch<{ data: any }>(`/api/pelanggaran/siswa/${encodeURIComponent(profileSiswaId)}`),
  });

  const censorMut = useMutation({
    mutationFn: ({ id, isCensored }: { id: string; isCensored: boolean }) =>
      apiFetch(`/api/pelanggaran/${id}/censor`, { method: "PATCH", body: JSON.stringify({ isCensored }) }),
    onSuccess: () => {
      toast.success("Status sensor diperbarui.");
      qc.invalidateQueries({ queryKey: ["violations"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/pelanggaran/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Laporan dihapus.");
      qc.invalidateQueries({ queryKey: ["violations"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const items = listQuery.data?.data || [];
  const allSummaries = listQuery.data?.summaries || [];
  const visibleSummaries =
    rekapFilter === "melanggar"
      ? allSummaries.filter((s) => s.countApproved > 0 || s.countPending > 0 || s.netPoin > 0)
      : allSummaries;

  const isBKorWaka = user?.role === "BK" || user?.role === "WAKA";

  const exportExcel = () => {
    let rows: Record<string, any>[] = [];
    let sheetName = "Rekap";
    let fileName = "Rekap_Kedisiplinan.xlsx";

    if (tab === "rekap") {
      rows = visibleSummaries.map((sm, i) => ({
        No: i + 1,
        NIS: sm.nis,
        Nama: sm.nama,
        Kelas: sm.kelasNama,
        Pelanggaran: sm.countApproved,
        Pending: sm.countPending,
        Poin: sm.netPoin,
        Kehadiran: `${sm.attendanceRate ?? 100}%`,
        Prestasi: sm.countPrestasi ?? 0,
      }));
      sheetName = "Rekap Siswa";
      fileName = "Rekap_Siswa_Kedisiplinan.xlsx";
    } else if (tab === "bulanan") {
      const d = monthlyQuery.data?.data;
      if (!d?.students) return;
      rows = d.students.map((st: any, idx: number) => {
        const r: Record<string, any> = { No: idx + 1, NIS: st.nis, Nama: st.nama };
        for (let day = 1; day <= d.daysInMonth; day++) {
          r[String(day)] = d.matrix?.[st.id]?.[day] || "";
        }
        r["Poin Pelanggaran"] = st.netPoin;
        return r;
      });
      sheetName = "Absensi Bulanan";
      fileName = `Rekap_Absensi_${d.className}_${MONTH_NAMES[month - 1]}_${year}.xlsx`;
    } else if (tab === "semester") {
      const sData = semQuery.data?.data;
      if (!sData?.students) return;
      rows = sData.students.map((st: any, idx: number) => {
        const row = sData.matrix?.[st.id] || {};
        const r: Record<string, any> = { No: idx + 1, NIS: st.nis, Nama: st.nama };
        let tH = 0, tS = 0, tI = 0, tA = 0, tD = 0;
        for (const m of sData.months) {
          const c = row[m.key] || { H: 0, S: 0, I: 0, A: 0, D: 0 };
          r[m.label] = `H:${c.H || 0} S:${c.S || 0} I:${c.I || 0} A:${c.A || 0}`;
          tH += c.H || 0;
          tS += c.S || 0;
          tI += c.I || 0;
          tA += c.A || 0;
          tD += c.D || 0;
        }
        r["H"] = tH;
        r["S"] = tS;
        r["I"] = tI;
        r["A"] = tA;
        r["D"] = tD;
        return r;
      });
      sheetName = "Absensi Semester";
      fileName = `Rekap_Semester_${sData.className}_${year}.xlsx`;
    } else {
      rows = items.map((it, i) => ({
        No: i + 1,
        Tanggal: formatDateTimeIndo(it.tanggal),
        NIS: it.siswaNis,
        Nama: it.siswaNama,
        Kelas: it.kelasNama,
        Tingkatan: TIER_META[it.tingkat]?.label || it.tingkat,
        Kategori: it.kategoriNama,
        Pelanggaran: it.detailNama,
        Poin: it.poin,
        Status: it.status,
        Pelapor: it.pelaporNama,
      }));
      sheetName = "Riwayat Pelanggaran";
      fileName = "Riwayat_Pelanggaran_Siswa.xlsx";
    }

    if (rows.length === 0) return;
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
    XLSX.writeFile(wb, fileName);
  };

  const exportDisabled =
    (tab === "rekap" && visibleSummaries.length === 0) ||
    (tab === "riwayat" && items.length === 0) ||
    (tab === "bulanan" && !(monthlyQuery.data?.data?.students || []).length) ||
    (tab === "semester" && !(semQuery.data?.data?.students || []).length);

  const searchLower = search.trim().toLowerCase();

  return (
    <div className="space-y-4">
      <PageHeader
        title="Rekap Kedisiplinan"
        description="Rekap poin pelanggaran, matriks kehadiran bulanan dan semesteran, serta riwayat laporan."
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={exportExcel} disabled={exportDisabled}>
              <Download className="h-4 w-4" />
              <span>Ekspor Excel</span>
            </Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}>
              <Printer className="h-4 w-4" />
              <span>Cetak</span>
            </Button>
          </div>
        }
      />

      {settings.schoolHeader && (
        <div className="hidden print:block mb-4">
          <img src={settings.schoolHeader} alt="Kop Surat Sekolah" className="w-full max-h-28 object-contain" />
        </div>
      )}

      {/* Contextual Filter Bar */}
      <div className="no-print flex flex-wrap items-center gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Cari nama siswa atau NIS..."
          aria-label="Cari siswa atau pelanggaran"
          className="w-full sm:w-64"
        />

        {(tab === "rekap" || tab === "riwayat") ? (
          <div className="w-40">
            <NativeSelect aria-label="Filter kelas" value={kelasId} onChange={(e) => setKelasId(e.target.value)}>
              {classes.length !== 1 && <option value="">Semua Kelas</option>}
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.nama}</option>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <div className="w-40">
            <NativeSelect
              aria-label="Filter kelas matriks"
              value={activeMatrixKelasId}
              onChange={(e) => setKelasId(e.target.value)}
            >
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.nama}</option>
              ))}
            </NativeSelect>
          </div>
        )}

        {tab === "rekap" && (
          <div className="w-52">
            <NativeSelect
              aria-label="Filter siswa rekap"
              value={rekapFilter}
              onChange={(e) => setRekapFilter(e.target.value as "melanggar" | "semua")}
            >
              <option value="melanggar">Hanya Siswa Melanggar</option>
              <option value="semua">Semua Siswa Aktif</option>
            </NativeSelect>
          </div>
        )}

        {tab === "bulanan" && (
          <>
            <div className="w-36">
              <NativeSelect aria-label="Pilih bulan" value={String(month)} onChange={(e) => setMonth(Number(e.target.value))}>
                {MONTH_NAMES.map((m, idx) => (
                  <option key={m} value={idx + 1}>{m}</option>
                ))}
              </NativeSelect>
            </div>
            <div className="w-28">
              <NativeSelect aria-label="Pilih tahun" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
                {[2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </NativeSelect>
            </div>
          </>
        )}

        {tab === "semester" && (
          <>
            <div className="w-44">
              <NativeSelect aria-label="Pilih semester" value={String(semester)} onChange={(e) => setSemester(Number(e.target.value))}>
                <option value="1">Semester Ganjil</option>
                <option value="2">Semester Genap</option>
                <option value="0">1 Tahun Penuh</option>
              </NativeSelect>
            </div>
            <div className="w-28">
              <NativeSelect aria-label="Pilih tahun semester" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
                {[2025, 2026, 2027].map((y) => (
                  <option key={y} value={y}>{y}</option>
                ))}
              </NativeSelect>
            </div>
          </>
        )}

        {tab === "riwayat" && (
          <>
            <div className="w-48">
              <NativeSelect aria-label="Filter tingkatan" value={tingkat} onChange={(e) => setTingkat(e.target.value)}>
                <option value="">Semua Tingkatan</option>
                <option value="RINGAN">Tingkat I - Ringan (1-10)</option>
                <option value="SEDANG">Tingkat II - Sedang (11-25)</option>
                <option value="BERAT">Tingkat III - Berat (26-74)</option>
                <option value="SANGAT_BERAT">Tingkat IV - Sangat Berat (75-100)</option>
              </NativeSelect>
            </div>
            <div className="w-40">
              <NativeSelect aria-label="Filter status" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="">Semua Status</option>
                <option value="APPROVED">Disetujui</option>
                <option value="PENDING">Pending</option>
                <option value="REJECTED">Ditolak</option>
              </NativeSelect>
            </div>
          </>
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="no-print">
          <TabsTrigger value="rekap">Rekap Siswa</TabsTrigger>
          {!isOsis && <TabsTrigger value="bulanan">Absensi Bulanan</TabsTrigger>}
          {!isOsis && <TabsTrigger value="semester">Absensi Semester</TabsTrigger>}
          <TabsTrigger value="riwayat">Riwayat Pelanggaran</TabsTrigger>
        </TabsList>

        {/* 1. Rekap Siswa */}
        <TabsContent value="rekap">
          {listQuery.isLoading ? (
            <LoadingRows count={6} />
          ) : listQuery.error ? (
            <ErrorBanner message={(listQuery.error as Error).message} onRetry={() => listQuery.refetch()} />
          ) : visibleSummaries.length === 0 ? (
            <EmptyState title="Belum ada data rekap siswa" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">No</TableHead>
                    <TableHead className="w-24">NIS</TableHead>
                    <TableHead className="min-w-[160px] max-w-[210px]">Nama</TableHead>
                    <TableHead className="w-20">Kelas</TableHead>
                    <TableHead className="text-center">Pelanggaran</TableHead>
                    <TableHead className="text-right">Poin</TableHead>
                    <TableHead className="text-right">Kehadiran</TableHead>
                    <TableHead className="text-center">Prestasi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleSummaries.map((sm, idx) => {
                    const rate = sm.attendanceRate ?? 100;
                    const prestasiCount = sm.countPrestasi ?? 0;
                    return (
                      <TableRow key={sm.siswaId}>
                        <TableCell className="tabular-nums text-xs text-muted-foreground">{idx + 1}</TableCell>
                        <TableCell className="tabular-nums text-xs">{sm.nis}</TableCell>
                        <TableCell className="max-w-[210px] whitespace-normal">
                          <button
                            type="button"
                            onClick={() => setProfileSiswaId(sm.siswaId)}
                            className="text-left hover:underline font-medium line-clamp-1"
                            title={sm.nama}
                          >
                            {sm.nama}
                          </button>
                        </TableCell>
                        <TableCell className="text-xs font-medium whitespace-nowrap">{sm.kelasNama}</TableCell>
                        <TableCell className="text-center whitespace-normal">
                          <div className="tabular-nums text-sm font-medium">{sm.countApproved} Kasus</div>
                          {sm.countPending > 0 && (
                            <div className="mt-1">
                              <Badge
                                variant="outline"
                                className="border-[var(--sakit)]/40 text-[var(--sakit)] font-semibold tabular-nums text-[11px]"
                              >
                                {sm.countPending} Pending
                              </Badge>
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge
                            variant="outline"
                            className={
                              sm.netPoin >= 50
                                ? "border-[var(--alfa)]/40 text-[var(--alfa)] font-semibold tabular-nums"
                                : sm.netPoin >= 20
                                ? "border-[var(--sakit)]/40 text-[var(--sakit)] font-semibold tabular-nums"
                                : "font-semibold tabular-nums"
                            }
                          >
                            {formatPoin(sm.netPoin)} Poin
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant="outline" className={`font-semibold tabular-nums ${ratePillClass(rate)}`}>
                            {rate}%
                          </Badge>
                        </TableCell>
                        <TableCell className="text-center whitespace-nowrap">
                          {prestasiCount > 0 ? (
                            <Badge
                              variant="outline"
                              className="border-[var(--hadir)]/40 text-[var(--hadir)] font-semibold tabular-nums"
                            >
                              {prestasiCount} Prestasi
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">-</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {/* 2. Matriks Bulanan */}
        {!isOsis && (
          <TabsContent value="bulanan" className="space-y-3">
            {monthlyQuery.isLoading ? (
              <LoadingRows count={6} />
            ) : monthlyQuery.error ? (
              <ErrorBanner message={(monthlyQuery.error as Error).message} onRetry={() => monthlyQuery.refetch()} />
            ) : !(monthlyQuery.data?.data?.students || []).length ? (
              <EmptyState title="Belum ada data siswa di kelas ini" />
            ) : (
              (() => {
                const mData = monthlyQuery.data!.data;
                const days = Array.from({ length: mData.daysInMonth || 0 }, (_, idx) => idx + 1);
                const mStudents = (mData.students || []).filter(
                  (st: any) => !searchLower || st.nama.toLowerCase().includes(searchLower) || st.nis.includes(searchLower)
                );
                return (
                  <>
                    <div className="rounded-lg border border-border bg-card overflow-hidden">
                      <Table className="border-collapse min-w-max w-full">
                        <TableHeader>
                          <TableRow className="text-[11px] uppercase tracking-wider">
                            <TableHead className="w-12 min-w-[3rem] px-3 text-center sticky left-0 z-20 bg-muted border-r border-border">
                              No
                            </TableHead>
                            <TableHead className="w-48 sm:w-56 min-w-[12rem] px-4 sticky left-12 z-20 bg-muted border-r border-border">
                              Siswa
                            </TableHead>
                            {days.map((day) => {
                              const holName = mData.holidays?.[day] || "";
                              const isHoliday = Boolean(holName);
                              return (
                                <TableHead
                                  key={day}
                                  title={isHoliday ? `Libur: ${holName}` : undefined}
                                  className={`w-9 min-w-[2.25rem] px-0 text-center text-[10px] font-bold tabular-nums border-r border-border/60 relative ${
                                    isHoliday ? "text-rose-600 dark:text-rose-400 bg-rose-500/10" : ""
                                  }`}
                                >
                                  {day}
                                  {isHoliday && (
                                    <span className="absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-rose-500 dark:bg-rose-400" />
                                  )}
                                </TableHead>
                              );
                            })}
                            <TableHead className="w-9 min-w-[2.25rem] px-0 text-center font-bold border-l border-border text-emerald-600 dark:text-emerald-400">H</TableHead>
                            <TableHead className="w-9 min-w-[2.25rem] px-0 text-center font-bold border-l border-border/60 text-amber-600 dark:text-amber-400">S</TableHead>
                            <TableHead className="w-9 min-w-[2.25rem] px-0 text-center font-bold border-l border-border/60 text-sky-600 dark:text-sky-400">I</TableHead>
                            <TableHead className="w-9 min-w-[2.25rem] px-0 text-center font-bold border-l border-border/60 text-rose-600 dark:text-rose-400">A</TableHead>
                            <TableHead className="w-9 min-w-[2.25rem] px-0 text-center font-bold border-l border-border/60 text-purple-600 dark:text-purple-400">D</TableHead>
                            {showPoinMatrix && (
                              <TableHead className="w-12 min-w-[3rem] px-1 text-center font-bold border-l border-border text-amber-600 dark:text-amber-300">Poin</TableHead>
                            )}
                            <TableHead className="min-w-[6rem] px-4 text-center font-bold border-l border-border text-emerald-600 dark:text-emerald-400">Kehadiran</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="text-xs">
                          {mStudents.map((st: any, i: number) => {
                            const row = mData.matrix?.[st.id] || {};
                            let tH = 0, tS = 0, tI = 0, tA = 0, tD = 0;
                            for (const day of days) {
                              const c = row[day];
                              if (c === "H") tH++;
                              else if (c === "S") tS++;
                              else if (c === "I") tI++;
                              else if (c === "A") tA++;
                              else if (c === "D") tD++;
                            }
                            const rate = calcAttendanceRate(tS, tI, tA, mData.daysInMonth || 1);
                            return (
                              <TableRow key={st.id}>
                                <TableCell className="w-12 min-w-[3rem] py-2.5 px-3 text-center sticky left-0 z-10 bg-card border-r border-border font-medium text-muted-foreground tabular-nums">
                                  {i + 1}
                                </TableCell>
                                <TableCell className="w-48 sm:w-56 max-w-[14rem] py-2.5 px-4 font-semibold text-foreground sticky left-12 z-10 bg-card border-r border-border truncate">
                                  <button type="button" onClick={() => setProfileSiswaId(st.id)} className="hover:underline text-left">
                                    {st.nama}
                                  </button>
                                </TableCell>
                                {days.map((day) => {
                                  const code = row[day] || "";
                                  const isHoliday = Boolean(mData.holidays?.[day]);
                                  return (
                                    <TableCell
                                      key={day}
                                      className={`w-9 min-w-[2.25rem] py-2.5 px-0 text-center font-mono text-[11px] tabular-nums border-r border-border/50 ${
                                        isHoliday ? "bg-rose-500/5" : ""
                                      } ${code ? STATUS_CELL_CLASS[code] || "text-muted-foreground" : "text-muted-foreground/50"}`}
                                    >
                                      {code || "-"}
                                    </TableCell>
                                  );
                                })}
                                <TableCell className="py-2.5 px-0 text-center font-bold tabular-nums border-l border-border text-emerald-600 dark:text-emerald-400">{tH}</TableCell>
                                <TableCell className="py-2.5 px-0 text-center font-bold tabular-nums border-l border-border/50 text-amber-600 dark:text-amber-400">{tS}</TableCell>
                                <TableCell className="py-2.5 px-0 text-center font-bold tabular-nums border-l border-border/50 text-sky-600 dark:text-sky-400">{tI}</TableCell>
                                <TableCell className="py-2.5 px-0 text-center font-bold tabular-nums border-l border-border/50 text-rose-600 dark:text-rose-400">{tA}</TableCell>
                                <TableCell className="py-2.5 px-0 text-center font-bold tabular-nums border-l border-border/50 text-purple-600 dark:text-purple-400">{tD}</TableCell>
                                {showPoinMatrix && (
                                  <TableCell className="py-2.5 px-1 text-center font-mono font-bold tabular-nums border-l border-border text-amber-600 dark:text-amber-300">
                                    {st.netPoin > 0 ? formatPoin(st.netPoin) : "-"}
                                  </TableCell>
                                )}
                                <TableCell className="py-2.5 px-2 text-center border-l border-border">
                                  <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] border tabular-nums ${ratePillClass(rate)}`}>
                                    {rate}%
                                  </span>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                    <MatrixLegend
                      title="Keterangan Status:"
                      note="* Hari Libur/Akhir Pekan ditandai dengan warna merah di nomor tanggal."
                    />
                  </>
                );
              })()
            )}
          </TabsContent>
        )}

        {/* 3. Matriks Semester */}
        {!isOsis && (
          <TabsContent value="semester" className="space-y-3">
            {semQuery.isLoading ? (
              <LoadingRows count={6} />
            ) : semQuery.error ? (
              <ErrorBanner message={(semQuery.error as Error).message} onRetry={() => semQuery.refetch()} />
            ) : !(semQuery.data?.data?.students || []).length ? (
              <EmptyState title="Belum ada data absensi semester" />
            ) : (
              (() => {
                const sData = semQuery.data!.data;
                const sStudents = (sData.students || []).filter(
                  (st: any) => !searchLower || st.nama.toLowerCase().includes(searchLower) || st.nis.includes(searchLower)
                );
                return (
                  <>
                    <div className="rounded-lg border border-border bg-card overflow-hidden">
                      <Table className="border-collapse min-w-max w-full">
                        <TableHeader>
                          <TableRow className="text-[11px] uppercase tracking-wider">
                            <TableHead className="w-12 min-w-[3rem] px-3 text-center sticky left-0 z-20 bg-muted border-r border-border">
                              No
                            </TableHead>
                            <TableHead className="w-48 sm:w-56 min-w-[12rem] px-4 sticky left-12 z-20 bg-muted border-r border-border">
                              Siswa
                            </TableHead>
                            {sData.months.map((m: any) => (
                              <TableHead key={m.key} className="py-3 px-4 text-center font-bold border-r border-border/60 min-w-[8.5rem]">
                                {m.label}
                              </TableHead>
                            ))}
                            <TableHead className="w-10 min-w-[2.5rem] px-0 text-center font-bold border-l border-border text-emerald-600 dark:text-emerald-400">H</TableHead>
                            <TableHead className="w-10 min-w-[2.5rem] px-0 text-center font-bold border-l border-border/60 text-amber-600 dark:text-amber-400">S</TableHead>
                            <TableHead className="w-10 min-w-[2.5rem] px-0 text-center font-bold border-l border-border/60 text-sky-600 dark:text-sky-400">I</TableHead>
                            <TableHead className="w-10 min-w-[2.5rem] px-0 text-center font-bold border-l border-border/60 text-rose-600 dark:text-rose-400">A</TableHead>
                            <TableHead className="w-10 min-w-[2.5rem] px-0 text-center font-bold border-l border-border/60 text-purple-600 dark:text-purple-400">D</TableHead>
                            <TableHead className="min-w-[6rem] px-4 text-center font-bold border-l border-border text-emerald-600 dark:text-emerald-400">Kehadiran</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody className="text-xs">
                          {sStudents.map((st: any, idx: number) => {
                            const row = sData.matrix?.[st.id] || {};
                            let tH = 0, tS = 0, tI = 0, tA = 0, tD = 0;
                            for (const m of sData.months) {
                              const c = row[m.key] || { H: 0, S: 0, I: 0, A: 0, D: 0 };
                              tH += c.H || 0;
                              tS += c.S || 0;
                              tI += c.I || 0;
                              tA += c.A || 0;
                              tD += c.D || 0;
                            }
                            const recorded = tH + tS + tI + tA + tD;
                            const rate = recorded > 0 ? calcAttendanceRate(tS, tI, tA, recorded) : 100;
                            return (
                              <TableRow key={st.id}>
                                <TableCell className="w-12 min-w-[3rem] py-3 px-3 text-center sticky left-0 z-10 bg-card border-r border-border font-medium text-muted-foreground tabular-nums">
                                  {idx + 1}
                                </TableCell>
                                <TableCell className="w-48 sm:w-56 max-w-[14rem] py-3 px-4 font-semibold text-foreground sticky left-12 z-10 bg-card border-r border-border truncate">
                                  <button type="button" onClick={() => setProfileSiswaId(st.id)} className="hover:underline text-left">
                                    {st.nama}
                                  </button>
                                </TableCell>
                                {sData.months.map((m: any) => {
                                  const c = row[m.key] || { H: 0, S: 0, I: 0, A: 0, D: 0 };
                                  const totalM = (c.H || 0) + (c.S || 0) + (c.I || 0) + (c.A || 0) + (c.D || 0);
                                  if (totalM === 0) {
                                    return (
                                      <TableCell key={m.key} className="py-3 px-2 text-center border-r border-border/50 text-muted-foreground/50 font-mono text-[11px]">
                                        -
                                      </TableCell>
                                    );
                                  }
                                  const mRate = calcAttendanceRate(c.S || 0, c.I || 0, c.A || 0, totalM);
                                  return (
                                    <TableCell key={m.key} className="py-2.5 px-2 text-center border-r border-border/50">
                                      <div className="flex flex-col items-center gap-1">
                                        <span className={`px-2 py-0.5 rounded-md font-bold font-mono text-[10px] border tabular-nums ${ratePillClass(mRate)}`}>
                                          {mRate}%
                                        </span>
                                        <div className="flex flex-wrap items-center justify-center gap-1 text-[9.5px] font-mono leading-tight">
                                          <span className="text-emerald-600 dark:text-emerald-400 font-bold" title="Hadir">{c.H || 0}H</span>
                                          {c.S > 0 && <span className="text-amber-600 dark:text-amber-400 font-bold" title="Sakit">{c.S}S</span>}
                                          {c.I > 0 && <span className="text-sky-600 dark:text-sky-400 font-bold" title="Izin">{c.I}I</span>}
                                          {c.D > 0 && <span className="text-purple-600 dark:text-purple-400 font-bold" title="Dispen">{c.D}D</span>}
                                          {c.A > 0 && (
                                            <span className="text-rose-600 dark:text-rose-400 font-extrabold bg-rose-500/15 px-1 rounded border border-rose-500/30" title="Alfa">
                                              {c.A}A
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    </TableCell>
                                  );
                                })}
                                <TableCell className="py-3 px-0 text-center font-bold tabular-nums border-l border-border text-emerald-600 dark:text-emerald-400">{tH}</TableCell>
                                <TableCell className="py-3 px-0 text-center font-bold tabular-nums border-l border-border/50 text-amber-600 dark:text-amber-400">{tS}</TableCell>
                                <TableCell className="py-3 px-0 text-center font-bold tabular-nums border-l border-border/50 text-sky-600 dark:text-sky-400">{tI}</TableCell>
                                <TableCell className="py-3 px-0 text-center font-bold tabular-nums border-l border-border/50 text-rose-600 dark:text-rose-400">{tA}</TableCell>
                                <TableCell className="py-3 px-0 text-center font-bold tabular-nums border-l border-border/50 text-purple-600 dark:text-purple-400">{tD}</TableCell>
                                <TableCell className="py-3 px-2 text-center border-l border-border">
                                  <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] border tabular-nums ${ratePillClass(rate)}`}>
                                    {rate}%
                                  </span>
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </div>
                    <MatrixLegend
                      title="Keterangan Status Absensi Semester:"
                      note="* Rincian absensi disajikan per bulan beserta % tingkat kehadiran."
                    />
                  </>
                );
              })()
            )}
          </TabsContent>
        )}

        {/* 4. Riwayat Pelanggaran */}
        <TabsContent value="riwayat">
          {listQuery.isLoading ? (
            <LoadingRows count={6} />
          ) : listQuery.error ? (
            <ErrorBanner message={(listQuery.error as Error).message} onRetry={() => listQuery.refetch()} />
          ) : items.length === 0 ? (
            <EmptyState title="Tidak ada data pelanggaran ditemukan" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">No</TableHead>
                    <TableHead className="w-28">NIS</TableHead>
                    <TableHead className="w-48">Nama</TableHead>
                    <TableHead className="min-w-[240px]">Pelanggaran & Tingkatan</TableHead>
                    <TableHead className="w-20 text-right">Poin</TableHead>
                    <TableHead className="w-28">Status</TableHead>
                    <TableHead className="w-36">Tanggal</TableHead>
                    <TableHead className="w-28 no-print text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((it, idx) => (
                    <TableRow key={it.id} className={it.isCensored ? "opacity-60" : undefined}>
                      <TableCell className="tabular-nums text-xs text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell className="tabular-nums text-xs">{it.siswaNis}</TableCell>
                      <TableCell className="w-48 max-w-[12rem] whitespace-normal">
                        <button
                          type="button"
                          onClick={() => setProfileSiswaId(it.siswaId)}
                          className="text-left hover:underline font-medium line-clamp-1"
                          title={it.siswaNama}
                        >
                          {it.siswaNama}
                        </button>
                        <div className="text-xs text-muted-foreground">{it.kelasNama}</div>
                      </TableCell>
                      <TableCell className="min-w-[240px] max-w-[360px] whitespace-normal">
                        <div className="text-sm font-medium leading-snug line-clamp-2 break-words" title={it.detailNama}>
                          {it.detailNama}
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          <TierBadge tingkat={it.tingkat} />
                          <span className="text-xs text-muted-foreground leading-tight">{it.kategoriNama}</span>
                        </div>
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">+{formatPoin(it.poin)}</TableCell>
                      <TableCell><ViolationStatusBadge status={it.status} /></TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">{formatDateTimeIndo(it.tanggal)}</TableCell>
                      <TableCell className="no-print text-right">
                        <div className="inline-flex items-center gap-1">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setProfileSiswaId(it.siswaId)}
                            aria-label={`Profil poin ${it.siswaNama}`}
                            title="Profil Poin Siswa"
                          >
                            <User className="h-4 w-4" />
                          </Button>
                          {isBKorWaka && (
                            <>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => censorMut.mutate({ id: it.id, isCensored: !it.isCensored })}
                                aria-label="Toggle sensor laporan"
                                title={it.isCensored ? "Buka Sensor" : "Sensor Laporan"}
                              >
                                {it.isCensored ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => deleteMut.mutate(it.id)}
                                aria-label="Hapus laporan"
                                title="Hapus"
                              >
                                <Trash2 className="h-4 w-4 text-destructive" />
                              </Button>
                            </>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Student Point Profile Dialog */}
      <Dialog
        open={Boolean(profileSiswaId)}
        onOpenChange={(open) => {
          if (!open) {
            setProfileSiswaId("");
            if (searchParams.has("siswaId")) {
              searchParams.delete("siswaId");
              setSearchParams(searchParams);
            }
          }
        }}
      >
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Profil Poin & Disiplin Siswa</DialogTitle>
          </DialogHeader>
          {profileQuery.isLoading ? (
            <LoadingRows count={4} />
          ) : profileQuery.data?.data ? (
            <div className="space-y-4">
              <div className="rounded-md border border-border p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-base font-semibold">{profileQuery.data.data.siswa.nama}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      NIS {profileQuery.data.data.siswa.nis} • {profileQuery.data.data.siswa.kelasNama}
                    </div>
                  </div>
                  <div className="text-xs text-right tabular-nums text-muted-foreground">
                    Poin netto = {formatPoin(profileQuery.data.data.points.totalViolations)} (pelanggaran) -{" "}
                    {formatPoin(profileQuery.data.data.points.totalRemissions)} (remisi)
                  </div>
                </div>
                <PoinMeter poin={profileQuery.data.data.points.netPoin} />
              </div>

              <Tabs defaultValue="pelanggaran">
                <TabsList>
                  <TabsTrigger value="pelanggaran">Pelanggaran ({(profileQuery.data.data.violations || []).length})</TabsTrigger>
                  <TabsTrigger value="remisi">Remisi ({(profileQuery.data.data.remissions || []).length})</TabsTrigger>
                  <TabsTrigger value="pemanggilan">Pemanggilan ({(profileQuery.data.data.summons || []).length})</TabsTrigger>
                  <TabsTrigger value="absensi">Absensi</TabsTrigger>
                </TabsList>

                <TabsContent value="pelanggaran">
                  <div className="max-h-72 overflow-y-auto divide-y divide-border rounded-md border border-border">
                    {(profileQuery.data.data.violations || []).length === 0 ? (
                      <div className="p-4 text-xs text-muted-foreground">Belum ada catatan pelanggaran.</div>
                    ) : (
                      profileQuery.data.data.violations.map((v: any) => (
                        <div key={v.id} className="p-3 flex items-center justify-between gap-2 text-sm">
                          <div>
                            <div className="font-medium">{v.nama}</div>
                            <div className="text-xs text-muted-foreground">
                              {v.kategori} • {formatDateTimeIndo(v.tanggal)} • Pelapor: {v.pelapor}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <TierBadge tingkat={v.tingkat} />
                            <Badge variant="secondary" className="tabular-nums">+{formatPoin(v.poin)}</Badge>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="remisi">
                  <div className="max-h-72 overflow-y-auto divide-y divide-border rounded-md border border-border">
                    {(profileQuery.data.data.remissions || []).length === 0 ? (
                      <div className="p-4 text-xs text-muted-foreground">Belum ada riwayat remisi.</div>
                    ) : (
                      profileQuery.data.data.remissions.map((rm: any) => (
                        <div key={rm.id} className="p-3 flex items-center justify-between gap-2 text-sm">
                          <div>
                            <div className="font-medium">{rm.nama}</div>
                            <div className="text-xs text-muted-foreground">
                              {rm.jenis} • {formatDateTimeIndo(rm.tanggal)} • {rm.approver}
                            </div>
                          </div>
                          <Badge variant="outline" className="tabular-nums text-[var(--hadir)]">-{formatPoin(rm.poinDikurangi)}</Badge>
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="pemanggilan">
                  <div className="max-h-72 overflow-y-auto divide-y divide-border rounded-md border border-border">
                    {(profileQuery.data.data.summons || []).length === 0 ? (
                      <div className="p-4 text-xs text-muted-foreground">Belum ada tiket pemanggilan.</div>
                    ) : (
                      profileQuery.data.data.summons.map((sm: any) => (
                        <div key={sm.id} className="p-3 flex items-center justify-between text-sm">
                          <div>
                            <div className="font-medium tabular-nums">Ambang {sm.thresholdPoints} Poin</div>
                            <div className="text-xs text-muted-foreground">{formatDateTimeIndo(sm.createdAt)}</div>
                          </div>
                          <Badge variant={sm.status === "SELESAI" ? "default" : "outline"}>{sm.status}</Badge>
                        </div>
                      ))
                    )}
                  </div>
                </TabsContent>

                <TabsContent value="absensi">
                  <div className="grid grid-cols-5 gap-2 text-center">
                    {Object.entries(profileQuery.data.data.attendance || {}).map(([k, v]) => (
                      <div key={k} className="rounded-md border border-border p-3">
                        <div className="text-xs text-muted-foreground">{k}</div>
                        <div className="text-lg font-semibold tabular-nums">{String(v)}</div>
                      </div>
                    ))}
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
