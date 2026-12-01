import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function AdministrasiPage() {
  const { selectedTaId } = useApp();
  const [kelasId, setKelasId] = useState("");
  const [mapelId, setMapelId] = useState("");
  const [semester, setSemester] = useState("GANJIL");

  const ctxQuery = useQuery({
    queryKey: ["penilaian-context"],
    queryFn: () => apiFetch<{ classes: any[]; mapels: any[] }>("/api/penilaian/context"),
  });

  useEffect(() => {
    if (!kelasId && ctxQuery.data?.classes?.length) setKelasId(ctxQuery.data.classes[0].id);
    if (!mapelId && ctxQuery.data?.mapels?.length) setMapelId(ctxQuery.data.mapels[0].id);
  }, [ctxQuery.data, kelasId, mapelId]);

  const adminQuery = useQuery({
    queryKey: ["administrasi", kelasId, mapelId, semester, selectedTaId],
    enabled: Boolean(kelasId && mapelId),
    queryFn: () =>
      apiFetch<{ data: any }>(
        `/api/administrasi?kelasId=${encodeURIComponent(kelasId)}&mapelId=${encodeURIComponent(mapelId)}&semester=${semester}&tahunAjaranId=${encodeURIComponent(selectedTaId)}`
      ),
  });

  const d = adminQuery.data?.data;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Cetak Administrasi Guru"
        description="Bundel lengkap Agenda Jurnal, Matriks Kehadiran Pertemuan, Daftar Nilai Formatif/Sumatif, dan Rekap Rapor Kurikulum Merdeka."
        actions={
          <Button size="sm" onClick={() => window.print()} disabled={!d}>
            <Printer className="h-4 w-4" />
            <span>Cetak Bundel A4</span>
          </Button>
        }
      />

      <div className="no-print flex flex-wrap gap-2">
        <NativeSelect className="w-44" value={kelasId} onChange={(e) => setKelasId(e.target.value)} aria-label="Pilih kelas">
          {(ctxQuery.data?.classes || []).map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}
        </NativeSelect>
        <NativeSelect className="w-56" value={mapelId} onChange={(e) => setMapelId(e.target.value)} aria-label="Pilih mapel">
          {(ctxQuery.data?.mapels || []).map((m) => <option key={m.id} value={m.id}>{m.nama}</option>)}
        </NativeSelect>
        <NativeSelect className="w-36" value={semester} onChange={(e) => setSemester(e.target.value)} aria-label="Pilih semester">
          <option value="GANJIL">Semester Ganjil</option>
          <option value="GENAP">Semester Genap</option>
        </NativeSelect>
      </div>

      {adminQuery.isLoading ? (
        <LoadingRows count={6} />
      ) : adminQuery.error ? (
        <ErrorBanner message={(adminQuery.error as Error).message} onRetry={() => adminQuery.refetch()} />
      ) : !d ? (
        <EmptyState title="Pilih kelas dan mata pelajaran" />
      ) : (
        <div className="space-y-6">
          {d.schoolSettings?.school_header && (
            <div className="hidden print:block">
              <img src={d.schoolSettings.school_header} alt="Kop Surat" className="w-full max-h-28 object-contain" />
            </div>
          )}

          <div className="rounded-lg border border-border bg-card p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div><span className="text-muted-foreground">Kelas:</span> <strong>{d.kelas.nama}</strong></div>
            <div><span className="text-muted-foreground">Mapel:</span> <strong>{d.mapel.nama}</strong></div>
            <div><span className="text-muted-foreground">Guru:</span> <strong>{d.guru.nama}</strong></div>
            <div><span className="text-muted-foreground">TA / Semester:</span> <strong>{d.tahunAjaran.nama} ({d.tahunAjaran.semester})</strong></div>
          </div>

          <Tabs defaultValue="rapor">
            <TabsList className="no-print">
              <TabsTrigger value="rapor">Rekap Nilai Rapor</TabsTrigger>
              <TabsTrigger value="kehadiran">Matriks Kehadiran ({(d.journals || []).length} Pertemuan)</TabsTrigger>
              <TabsTrigger value="agenda">Agenda Jurnal ({(d.journals || []).length})</TabsTrigger>
            </TabsList>

            <TabsContent value="rapor">
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10">No</TableHead>
                      <TableHead>NIS</TableHead>
                      <TableHead>Nama Siswa</TableHead>
                      <TableHead className="text-right">NA Formatif</TableHead>
                      <TableHead className="text-right">NA Sumatif</TableHead>
                      <TableHead className="text-right">Nilai Akhir</TableHead>
                      <TableHead>Deskripsi Capaian</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(d.reportSummary || []).map((r: any, idx: number) => (
                      <TableRow key={r.siswaId}>
                        <TableCell className="text-xs text-muted-foreground tabular-nums">{idx + 1}</TableCell>
                        <TableCell className="text-xs tabular-nums">{r.nis}</TableCell>
                        <TableCell className="font-medium text-sm">{r.nama}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs">{r.naFormatif ?? "-"}</TableCell>
                        <TableCell className="text-right tabular-nums text-xs">{r.naSumatif ?? "-"}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{r.finalGrade ?? "-"}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{r.description}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="kehadiran">
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>No</TableHead>
                      <TableHead>Nama Siswa</TableHead>
                      {(d.journals || []).map((j: any, idx: number) => (
                        <TableHead key={j.id} className="text-center text-xs tabular-nums">P{idx + 1}</TableHead>
                      ))}
                      <TableHead className="text-right">H/S/I/A</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(d.attendanceMatrix || []).map((row: any, idx: number) => (
                      <TableRow key={row.siswaId}>
                        <TableCell className="text-xs tabular-nums">{idx + 1}</TableCell>
                        <TableCell className="text-sm font-medium">{row.nama}</TableCell>
                        {(d.journals || []).map((j: any) => (
                          <TableCell key={j.id} className="text-center text-xs tabular-nums">{row.records?.[j.id] || "H"}</TableCell>
                        ))}
                        <TableCell className="text-right text-xs tabular-nums">{row.countH}/{row.countS}/{row.countI}/{row.countA}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>

            <TabsContent value="agenda">
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>No</TableHead>
                      <TableHead>Tanggal</TableHead>
                      <TableHead>Jam</TableHead>
                      <TableHead>Materi / Topik</TableHead>
                      <TableHead>Kegiatan</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(d.journals || []).map((j: any, idx: number) => (
                      <TableRow key={j.id}>
                        <TableCell className="text-xs tabular-nums">{idx + 1}</TableCell>
                        <TableCell className="text-xs tabular-nums whitespace-nowrap">{j.tanggal}</TableCell>
                        <TableCell className="text-xs tabular-nums">{j.jamMulai}-{j.jamSelesai}</TableCell>
                        <TableCell className="font-medium text-sm">{j.namaJurnal}</TableCell>
                        <TableCell className="text-xs text-muted-foreground">{j.kegiatan}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </TabsContent>
          </Tabs>
        </div>
      )}
    </div>
  );
}
