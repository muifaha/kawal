import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { Download, Printer } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatPoin } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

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
  if (rate < 80) return "text-rose-700 dark:text-rose-400 border-rose-500/30 bg-rose-500/10";
  if (rate < 90) return "text-amber-700 dark:text-amber-400 border-amber-500/30 bg-amber-500/10";
  return "text-emerald-700 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/10";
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

export function RekapAbsensiPage() {
  const { user, selectedTaId, settings } = useApp();
  const now = new Date();
  const [kelasId, setKelasId] = useState("");
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [semester, setSemester] = useState(1);
  const [tab, setTab] = useState("bulanan");

  const classesQuery = useQuery({
    queryKey: ["classes", selectedTaId, user?.role],
    queryFn: () =>
      apiFetch<{ data: Array<{ id: string; nama: string }> }>(
        `/api/kelas?tahunAjaranId=${encodeURIComponent(selectedTaId)}${user?.role === "SEKRETARIS" || user?.role === "BK" || user?.role === "WALAS" ? "&scope=own" : ""}`
      ),
  });
  const classes = classesQuery.data?.data || [];

  useEffect(() => {
    if (!kelasId && classes.length > 0) setKelasId(classes[0].id);
  }, [classes, kelasId]);

  const monthlyQuery = useQuery({
    queryKey: ["rekap-bulanan", kelasId, month, year],
    enabled: Boolean(kelasId && tab === "bulanan"),
    queryFn: () => apiFetch<{ data: any }>(`/api/absensi/rekap-bulanan?kelasId=${encodeURIComponent(kelasId)}&month=${month}&year=${year}`),
  });

  const semQuery = useQuery({
    queryKey: ["rekap-semester", kelasId, semester, year],
    enabled: Boolean(kelasId && tab === "semester"),
    queryFn: () => apiFetch<{ data: any }>(`/api/absensi/rekap-semester?kelasId=${encodeURIComponent(kelasId)}&semester=${semester}&year=${year}`),
  });

  const exportExcel = () => {
    const d = monthlyQuery.data?.data;
    if (!d?.students) return;
    const rows = d.students.map((st: any, idx: number) => {
      const r: Record<string, any> = { No: idx + 1, NIS: st.nis, Nama: st.nama };
      for (let day = 1; day <= d.daysInMonth; day++) {
        r[String(day)] = d.matrix?.[st.id]?.[day] || "";
      }
      r["Poin Pelanggaran"] = st.netPoin;
      return r;
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Rekap Absensi");
    XLSX.writeFile(wb, `Rekap_Absensi_${d.className}_${MONTH_NAMES[month - 1]}_${year}.xlsx`);
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Rekapitulasi Absensi"
        description="Matriks kehadiran siswa bulanan dan semesteran"
        actions={
          <div className="no-print flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={exportExcel} disabled={tab !== "bulanan"}>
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

      <div className="no-print flex flex-wrap items-center gap-2">
        {user?.role !== "SEKRETARIS" && (
          <div className="w-40">
            <NativeSelect aria-label="Filter kelas" value={kelasId} onChange={(e) => setKelasId(e.target.value)}>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.nama}</option>
              ))}
            </NativeSelect>
          </div>
        )}
        {tab === "bulanan" ? (
          <div className="w-36">
            <NativeSelect aria-label="Pilih bulan" value={String(month)} onChange={(e) => setMonth(Number(e.target.value))}>
              {MONTH_NAMES.map((m, idx) => (
                <option key={m} value={idx + 1}>{m}</option>
              ))}
            </NativeSelect>
          </div>
        ) : (
          <div className="w-44">
            <NativeSelect aria-label="Pilih semester" value={String(semester)} onChange={(e) => setSemester(Number(e.target.value))}>
              <option value="1">Semester Ganjil</option>
              <option value="2">Semester Genap</option>
              <option value="0">1 Tahun Penuh</option>
            </NativeSelect>
          </div>
        )}
        <div className="w-28">
          <NativeSelect aria-label="Pilih tahun" value={String(year)} onChange={(e) => setYear(Number(e.target.value))}>
            {[2025, 2026, 2027].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </NativeSelect>
        </div>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="no-print">
          <TabsTrigger value="bulanan">Matriks Bulanan</TabsTrigger>
          <TabsTrigger value="semester">Rekap Semester</TabsTrigger>
        </TabsList>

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
              const showPoin = user?.role !== "SEKRETARIS" && user?.role !== "WALAS";
              const days = Array.from({ length: mData.daysInMonth || 0 }, (_, idx) => idx + 1);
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
                          {showPoin && (
                            <TableHead className="w-12 min-w-[3rem] px-1 text-center font-bold border-l border-border text-amber-600 dark:text-amber-300">Poin</TableHead>
                          )}
                          <TableHead className="min-w-[6rem] px-4 text-center font-bold border-l border-border text-emerald-600 dark:text-emerald-400">Kehadiran</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody className="text-xs">
                        {mData.students.map((st: any, i: number) => {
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
                                {st.nama}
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
                              {showPoin && (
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
                        {sData.students.map((st: any, idx: number) => {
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
                                {st.nama}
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
                    title="Keterangan Status Matriks Semester:"
                    note="* Rincian absensi disajikan per bulan beserta % tingkat kehadiran."
                  />
                </>
              );
            })()
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
