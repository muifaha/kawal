import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Lock, Plus } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatDateTimeIndo } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { StudentPicker, type StudentOption } from "@/components/kawal/StudentPicker";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function BimbinganPage() {
  const { user } = useApp();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [bidang, setBidang] = useState("PRIBADI");
  const [masalah, setMasalah] = useState("");
  const [solusi, setSolusi] = useState("");
  const [rahasia, setRahasia] = useState("");

  const query = useQuery({
    queryKey: ["bimbingan"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/bimbingan"),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/bimbingan", {
        method: "POST",
        body: JSON.stringify({
          siswaId: student?.id,
          bidang,
          masalah,
          solusi,
          catatanRahasia: rahasia,
        }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpen(false);
      setStudent(null);
      setMasalah("");
      setSolusi("");
      setRahasia("");
      qc.invalidateQueries({ queryKey: ["bimbingan"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const canSeeSecret = user?.role === "BK" || user?.role === "WAKA";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Bimbingan Konseling"
        description="Catatan sesi konseling siswa. Catatan rahasia hanya dikirim ke akun BK dan WAKA."
        actions={
          user?.role === "BK" && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Catat Konseling</span>
            </Button>
          )
        }
      />

      {query.isLoading ? (
        <LoadingRows count={5} />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : (query.data?.data || []).length === 0 ? (
        <EmptyState title="Belum ada catatan bimbingan konseling" />
      ) : (
        <div className="space-y-3">
          {(query.data?.data || []).map((b) => (
            <Card key={b.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{b.siswaNama}</span>
                    <Badge variant="outline">{b.kelasNama}</Badge>
                    <Badge variant="secondary">{b.bidang}</Badge>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    Konselor: {b.pembimbingNama} • {formatDateTimeIndo(b.tanggal)}
                  </span>
                </div>
                <div className="text-sm"><strong>Masalah:</strong> {b.masalah}</div>
                <div className="text-sm text-muted-foreground"><strong>Solusi:</strong> {b.solusi}</div>
                {b.hasSecret && (
                  <div className="rounded-md border border-border bg-muted/40 p-2.5 text-xs flex items-start gap-2">
                    <Lock className="h-3.5 w-3.5 mt-0.5 shrink-0 text-muted-foreground" />
                    {canSeeSecret && b.catatanRahasia ? (
                      <div><strong>Catatan Rahasia:</strong> {b.catatanRahasia}</div>
                    ) : (
                      <span className="text-muted-foreground">Catatan rahasia konselor terkunci (hanya dapat diakses oleh Guru BK / WAKA).</span>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Bimbingan Konseling</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <StudentPicker selectedIds={student ? [student.id] : []} onSelect={(a) => setStudent(a[0] || null)} />
            <div className="space-y-1.5">
              <Label htmlFor="bk-bidang">Bidang Layanan</Label>
              <NativeSelect id="bk-bidang" value={bidang} onChange={(e) => setBidang(e.target.value)}>
                <option value="PRIBADI">Pribadi</option>
                <option value="SOSIAL">Sosial</option>
                <option value="BELAJAR">Belajar</option>
                <option value="KARIR">Karir</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bk-masalah">Deskripsi Masalah</Label>
              <Textarea id="bk-masalah" value={masalah} onChange={(e) => setMasalah(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bk-solusi">Solusi / Tindak Lanjut</Label>
              <Textarea id="bk-solusi" value={solusi} onChange={(e) => setSolusi(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="bk-rahasia">Catatan Rahasia (Hanya BK & WAKA)</Label>
              <Textarea id="bk-rahasia" value={rahasia} onChange={(e) => setRahasia(e.target.value)} placeholder="Opsional - disembunyikan dari Walas/Guru" />
            </div>
            <Button className="w-full" onClick={() => createMut.mutate()} disabled={!student || !masalah.trim() || !solusi.trim() || createMut.isPending}>
              {createMut.isPending ? "Menyimpan..." : "Simpan Catatan BK"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function RujukanPage() {
  const { user } = useApp();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [kategori, setKategori] = useState("PERILAKU");
  const [deskripsi, setDeskripsi] = useState("");
  const [processTarget, setProcessTarget] = useState<any | null>(null);
  const [status, setStatus] = useState("DIPROSES");
  const [tindakLanjut, setTindakLanjut] = useState("");

  const query = useQuery({
    queryKey: ["rujukan"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/rujukan"),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/rujukan", {
        method: "POST",
        body: JSON.stringify({ siswaId: student?.id, kategori, deskripsi }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpen(false);
      setStudent(null);
      setDeskripsi("");
      qc.invalidateQueries({ queryKey: ["rujukan"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>(`/api/rujukan/${processTarget.id}/status`, {
        method: "PUT",
        body: JSON.stringify({ status, tindakLanjut }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setProcessTarget(null);
      setTindakLanjut("");
      qc.invalidateQueries({ queryKey: ["rujukan"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const isBKorWaka = user?.role === "BK" || user?.role === "WAKA";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Rujukan Bimbingan Konseling"
        description="Kirim observasi siswa dari Wali Kelas atau Guru ke BK dan pantau tindak lanjutnya."
        actions={
          <Button size="sm" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            <span>Buat Rujukan</span>
          </Button>
        }
      />

      {query.isLoading ? (
        <LoadingRows count={4} />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : (query.data?.data || []).length === 0 ? (
        <EmptyState title="Belum ada rujukan siswa" />
      ) : (
        <div className="space-y-3">
          {(query.data?.data || []).map((rj) => (
            <Card key={rj.id}>
              <CardContent className="p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm">{rj.siswaNama}</span>
                    <Badge variant="outline">{rj.kelasNama}</Badge>
                    <Badge variant="secondary">{rj.kategori}</Badge>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={rj.status === "SELESAI" ? "default" : "outline"}>{rj.status}</Badge>
                    {isBKorWaka && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setProcessTarget(rj);
                          setStatus(rj.status);
                          setTindakLanjut(rj.tindakLanjut || "");
                        }}
                      >
                        Proses
                      </Button>
                    )}
                  </div>
                </div>
                <div className="text-sm">{rj.deskripsi}</div>
                {rj.tindakLanjut && (
                  <div className="text-xs text-muted-foreground rounded bg-muted/50 p-2">
                    <strong>Tindak Lanjut BK:</strong> {rj.tindakLanjut}
                  </div>
                )}
                <div className="text-xs text-muted-foreground">
                  Pengirim: {rj.pembuatNama} ({rj.pembuatRole}) • {formatDateTimeIndo(rj.tanggal)}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Buat Rujukan Siswa ke BK</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <StudentPicker selectedIds={student ? [student.id] : []} onSelect={(a) => setStudent(a[0] || null)} />
            <div className="space-y-1.5">
              <Label htmlFor="rj-kat">Kategori Observasi</Label>
              <NativeSelect id="rj-kat" value={kategori} onChange={(e) => setKategori(e.target.value)}>
                <option value="PERILAKU">Perilaku</option>
                <option value="AKADEMIS">Akademis</option>
                <option value="EMOSIONAL">Emosional</option>
                <option value="SOSIAL">Sosial</option>
                <option value="LAINNYA">Lainnya</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rj-desk">Deskripsi Masalah / Observasi Awal</Label>
              <Textarea id="rj-desk" value={deskripsi} onChange={(e) => setDeskripsi(e.target.value)} />
            </div>
            <Button className="w-full" onClick={() => createMut.mutate()} disabled={!student || !deskripsi.trim() || createMut.isPending}>
              {createMut.isPending ? "Mengirim..." : "Kirim Rujukan"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(processTarget)} onOpenChange={(o) => !o && setProcessTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Tindak Lanjut Rujukan</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rj-st">Status Penanganan</Label>
              <NativeSelect id="rj-st" value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="PENDING">PENDING</option>
                <option value="DIPROSES">DIPROSES</option>
                <option value="SELESAI">SELESAI</option>
              </NativeSelect>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="rj-tl">Catatan Tindak Lanjut BK</Label>
              <Textarea id="rj-tl" value={tindakLanjut} onChange={(e) => setTindakLanjut(e.target.value)} />
            </div>
            <Button className="w-full" onClick={() => updateMut.mutate()} disabled={updateMut.isPending}>
              Simpan Perubahan
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
