import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Sparkles, Play, ImagePlus } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateTimeIndo, formatPoin, readFileAsDataURL } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { StudentPicker, type StudentOption } from "@/components/kawal/StudentPicker";
import { PoinMeter } from "@/components/kawal/PoinMeter";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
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

export function RemisiPage() {
  const qc = useQueryClient();
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [masterId, setMasterId] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());

  const query = useQuery({
    queryKey: ["remisi"],
    queryFn: () => apiFetch<{ masters: any[]; transactions: any[] }>("/api/remisi"),
  });

  const applyMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/remisi/apply", {
        method: "POST",
        body: JSON.stringify({
          siswaId: student?.id,
          masterRemisiId: masterId,
          buktiBase64: photos,
          idempotencyKey: idemKey,
        }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setStudent(null);
      setMasterId("");
      setPhotos([]);
      setIdemKey(crypto.randomUUID());
      setConfirmOpen(false);
      qc.invalidateQueries({ queryKey: ["remisi"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const autoMut = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/remisi/run-auto", { method: "POST" }),
    onSuccess: (res) => {
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ["remisi"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const conditionalMasters = (query.data?.masters || []).filter(
    (m) => m.isActive && m.jenis === "KONDISIONAL" && !m.isPrestasi
  );
  const selectedMaster = conditionalMasters.find((m) => m.id === masterId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Remisi Poin Siswa"
        description="Pengurangan poin pelanggaran melalui remisi kondisional maupun remisi otomatis 30 hari bersih."
        actions={
          <Button variant="outline" size="sm" onClick={() => autoMut.mutate()} disabled={autoMut.isPending}>
            <Play className="h-4 w-4" />
            <span>{autoMut.isPending ? "Memindai..." : "Jalankan Remisi Otomatis"}</span>
          </Button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle>Berikan Remisi Kondisional</CardTitle>
            <CardDescription>Pilih siswa yang memiliki poin lebih dari 0 dan aturan remisi aktif</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <StudentPicker
              selectedIds={student ? [student.id] : []}
              onSelect={(arr) => setStudent(arr[0] || null)}
            />

            {student && (
              <div className="rounded-md border border-border p-3 space-y-2">
                <div className="text-sm font-medium">{student.nama} ({student.kelasNama})</div>
                <PoinMeter poin={student.netPoin} compact />
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="master-remisi">Jenis Remisi</Label>
              <NativeSelect id="master-remisi" value={masterId} onChange={(e) => setMasterId(e.target.value)}>
                <option value="">Pilih aturan remisi...</option>
                {conditionalMasters.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.nama} ({m.tipePengurangan === "POIN_TETAP" ? `-${m.poinPengurangan} Poin` : `-${m.persentasePengurangan}%`})
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="remisi-bukti">Bukti Kegiatan (Opsional)</Label>
              <label
                htmlFor="remisi-bukti"
                className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:bg-accent"
              >
                <ImagePlus className="h-4 w-4" />
                <span>{photos.length > 0 ? `${photos.length} foto terpilih` : "Unggah foto bukti remisi"}</span>
                <input
                  id="remisi-bukti"
                  type="file"
                  accept="image/*"
                  multiple
                  className="sr-only"
                  onChange={async (e) => {
                    const files = e.target.files;
                    if (!files) return;
                    const arr: string[] = [];
                    for (const f of Array.from(files).slice(0, 3)) arr.push(await readFileAsDataURL(f));
                    setPhotos(arr);
                  }}
                />
              </label>
            </div>

            <Button
              className="w-full h-11"
              disabled={!student || !masterId || student.netPoin <= 0 || applyMut.isPending}
              onClick={() => setConfirmOpen(true)}
            >
              <Sparkles className="h-4 w-4" />
              <span>Terapkan Remisi</span>
            </Button>
          </CardContent>
        </Card>

        <Card className="lg:col-span-7 min-w-0">
          <CardHeader>
            <CardTitle>Riwayat Transaksi Remisi</CardTitle>
            <CardDescription>Daftar pengurangan poin otomatis maupun kondisional</CardDescription>
          </CardHeader>
          <CardContent className="min-w-0">
            {query.isLoading ? (
              <LoadingRows count={5} />
            ) : query.error ? (
              <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />
            ) : (query.data?.transactions || []).length === 0 ? (
              <EmptyState title="Belum ada transaksi remisi" />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Siswa</TableHead>
                    <TableHead>Aturan</TableHead>
                    <TableHead>Pengurang</TableHead>
                    <TableHead className="text-right">Poin</TableHead>
                    <TableHead>Tanggal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(query.data?.transactions || []).map((t) => (
                    <TableRow key={t.id}>
                      <TableCell>
                        <div className="font-medium text-sm">{t.siswaNama}</div>
                        <div className="text-xs text-muted-foreground">{t.kelasNama}</div>
                      </TableCell>
                      <TableCell>
                        <div className="text-sm">{t.masterNama}</div>
                        <Badge variant="outline" className="text-[10px] mt-0.5">{t.jenis}</Badge>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">{t.approverNama}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-[var(--hadir)]">
                        -{formatPoin(t.poinDikurangi)}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {formatDateTimeIndo(t.tanggal)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Konfirmasi Pemberian Remisi</AlertDialogTitle>
            <AlertDialogDescription>
              Berikan remisi <strong>{selectedMaster?.nama}</strong> kepada <strong>{student?.nama}</strong>? Poin siswa akan dikurangi sesuai aturan dan tercatat permanen.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => applyMut.mutate()}>Ya, Terapkan Remisi</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
