import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { CheckCheck, Save, Calendar, AlertTriangle } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { todayWibStr, formatDateIndo } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { AttendanceToggle } from "@/components/kawal/AttendanceToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export function AbsensiPage() {
  const { user, selectedTaId } = useApp();
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();

  const [kelasId, setKelasId] = useState(searchParams.get("kelasId") || "");
  const [tanggal, setTanggal] = useState(searchParams.get("tanggal") || todayWibStr());
  const [statuses, setStatuses] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [alfaWarnOpen, setAlfaWarnOpen] = useState(false);

  const classesQuery = useQuery({
    queryKey: ["classes", selectedTaId, user?.role],
    queryFn: () =>
      apiFetch<{ data: Array<{ id: string; nama: string }> }>(
        `/api/kelas?tahunAjaranId=${encodeURIComponent(selectedTaId)}${user?.role === "SEKRETARIS" || user?.role === "BK" ? "&scope=own" : ""}`
      ),
  });

  const classes = classesQuery.data?.data || [];

  useEffect(() => {
    if (!kelasId && classes.length > 0) {
      setKelasId(classes[0].id);
    }
  }, [classes, kelasId]);

  const attQuery = useQuery({
    queryKey: ["absensi", kelasId, tanggal],
    enabled: Boolean(kelasId || user?.role === "SEKRETARIS"),
    queryFn: () => apiFetch<any>(`/api/absensi?kelasId=${encodeURIComponent(kelasId)}&tanggal=${encodeURIComponent(tanggal)}`),
  });

  useEffect(() => {
    if (attQuery.data?.students) {
      const init: Record<string, string> = {};
      for (const st of attQuery.data.students) {
        init[st.studentId] = st.status || "H";
      }
      setStatuses(init);
      setDirty(false);
    }
  }, [attQuery.data]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const items = (attQuery.data?.students || []).map((st: any) => ({
        studentId: st.studentId,
        status: statuses[st.studentId] || "H",
      }));
      return apiFetch<{ message: string }>("/api/absensi", {
        method: "POST",
        body: JSON.stringify({ classId: attQuery.data?.kelasId || kelasId, tanggal, items }),
      });
    },
    onSuccess: (res) => {
      toast.success(res.message || "Absensi berhasil disimpan.");
      setDirty(false);
      qc.invalidateQueries({ queryKey: ["absensi", kelasId, tanggal] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err: any) => toast.error(err.message || "Gagal menyimpan absensi."),
  });

  const students = attQuery.data?.students || [];
  const counts = students.reduce(
    (acc: any, st: any) => {
      const s = statuses[st.studentId] || "H";
      acc[s] = (acc[s] || 0) + 1;
      return acc;
    },
    { H: 0, S: 0, I: 0, A: 0, D: 0 }
  );

  const handleSaveClick = () => {
    if (students.length > 0 && counts.A / students.length > 0.3) {
      setAlfaWarnOpen(true);
      return;
    }
    saveMutation.mutate();
  };

  const setAllHadir = () => {
    const next: Record<string, string> = {};
    for (const st of students) next[st.studentId] = "H";
    setStatuses(next);
    setDirty(true);
  };

  const isLocked = Boolean(attQuery.data?.isLockedForSekretaris);

  return (
    <div className="space-y-4 pb-24">
      <PageHeader
        title="Absensi Harian"
        description={attQuery.data?.kelasNama ? `Kelas ${attQuery.data.kelasNama} - ${formatDateIndo(tanggal)}` : "Catat kehadiran harian kelas"}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {user?.role !== "SEKRETARIS" && (
              <div className="w-40">
                <NativeSelect aria-label="Pilih kelas" value={kelasId} onChange={(e) => setKelasId(e.target.value)}>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nama}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}
            <div className="flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input
                type="date"
                aria-label="Tanggal absensi"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className="w-40"
              />
            </div>
          </div>
        }
      />

      {attQuery.data?.unfilledPrevDate && (
        <Alert variant="warning" className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Absensi hari sebelumnya ({formatDateIndo(attQuery.data.unfilledPrevDate)}) belum diisi.
            </span>
          </div>
          {user?.role !== "SEKRETARIS" && (
            <Button size="sm" variant="outline" onClick={() => setTanggal(attQuery.data.unfilledPrevDate)}>
              Isi Sekarang
            </Button>
          )}
        </Alert>
      )}

      {attQuery.data?.isHoliday && (
        <Alert variant="warning">
          Tanggal ini adalah hari libur: <strong>{attQuery.data.holidayName}</strong>.
        </Alert>
      )}

      {isLocked && (
        <Alert variant="destructive">
          Sekretaris Kelas hanya dapat mencatat atau mengubah absensi untuk hari ini ({todayWibStr()}).
        </Alert>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
        <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
          <Badge variant={attQuery.data?.isRecorded ? "default" : "outline"}>
            {attQuery.data?.isRecorded ? "Mode Edit (Sudah Tercatat)" : "Belum Disimpan"}
          </Badge>
          {dirty && <Badge variant="secondary">Ada perubahan belum disimpan</Badge>}
          <span className="text-muted-foreground">
            H:{counts.H} • S:{counts.S} • I:{counts.I} • A:{counts.A} • D:{counts.D}
          </span>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={setAllHadir} disabled={isLocked || students.length === 0}>
          <CheckCheck className="h-4 w-4" aria-hidden="true" />
          <span>Semua Hadir</span>
        </Button>
      </div>

      {attQuery.isLoading ? (
        <LoadingRows count={8} />
      ) : attQuery.error ? (
        <ErrorBanner message={(attQuery.error as Error).message} onRetry={() => attQuery.refetch()} />
      ) : students.length === 0 ? (
        <EmptyState title="Tidak ada siswa aktif di kelas ini" />
      ) : (
        <div className="rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">No</TableHead>
                <TableHead className="w-32">NIS</TableHead>
                <TableHead>Nama Lengkap</TableHead>
                <TableHead className="text-right">Aksi Absensi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {students.map((st: any, idx: number) => (
                <TableRow key={st.studentId}>
                  <TableCell className="tabular-nums text-xs text-muted-foreground">{idx + 1}</TableCell>
                  <TableCell className="tabular-nums text-xs">{st.nis}</TableCell>
                  <TableCell className="font-medium text-sm">{st.nama}</TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex justify-end">
                      <AttendanceToggle
                        studentName={st.nama}
                        value={statuses[st.studentId] || "H"}
                        disabled={isLocked}
                        onChange={(val) => {
                          setStatuses((prev) => ({ ...prev, [st.studentId]: val }));
                          setDirty(true);
                        }}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Sticky Action Bar */}
      {students.length > 0 && !isLocked && (
        <div className="sticky bottom-14 md:bottom-4 z-20 flex items-center justify-between gap-3 rounded-lg border border-border bg-background/95 p-3">
          <div className="text-xs sm:text-sm tabular-nums">
            <span className="font-semibold">Hadir {counts.H}</span>
            <span className="text-muted-foreground"> / Tidak hadir {students.length - counts.H}</span>
          </div>
          <Button size="lg" onClick={handleSaveClick} disabled={saveMutation.isPending}>
            <Save className="h-4 w-4" aria-hidden="true" />
            <span>{saveMutation.isPending ? "Menyimpan..." : "Simpan Absensi"}</span>
          </Button>
        </div>
      )}

      <AlertDialog open={alfaWarnOpen} onOpenChange={setAlfaWarnOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konfirmasi Jumlah Alfa Tinggi</AlertDialogTitle>
            <AlertDialogDescription>
              Lebih dari 30% siswa ({counts.A} dari {students.length} siswa) ditandai Alfa. Pastikan status ini benar sebelum mengirim notifikasi ke Wali Kelas dan Grup WA.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Periksa Kembali</AlertDialogCancel>
            <AlertDialogAction onClick={() => saveMutation.mutate()}>Ya, Tetap Simpan</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
