import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Trophy, Plus, Trash2, ImagePlus } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatDateIndo, formatPoin, readFileAsDataURL, todayWibStr } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { StudentPicker, type StudentOption } from "@/components/kawal/StudentPicker";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const TINGKAT_POIN: Record<string, number> = {
  KECAMATAN: 5,
  KOTA: 10,
  PROVINSI: 15,
  NASIONAL: 20,
  INTERNASIONAL: 20,
};

export function PrestasiPage() {
  const { user } = useApp();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [students, setStudents] = useState<StudentOption[]>([]);
  const [jenis, setJenis] = useState<"INDIVIDU" | "TIM">("INDIVIDU");
  const [namaTim, setNamaTim] = useState("");
  const [namaPrestasi, setNamaPrestasi] = useState("");
  const [waktu, setWaktu] = useState(todayWibStr());
  const [penyelenggara, setPenyelenggara] = useState("");
  const [kategori, setKategori] = useState<"BERJENJANG" | "TIDAK_BERJENJANG">("BERJENJANG");
  const [tingkat, setTingkat] = useState("KOTA");
  const [catatan, setCatatan] = useState("");
  const [piagam, setPiagam] = useState("");
  const [kegiatan, setKegiatan] = useState("");

  const query = useQuery({
    queryKey: ["prestasi"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/prestasi"),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/prestasi", {
        method: "POST",
        body: JSON.stringify({
          studentIds: students.map((s) => s.id),
          jenisKepesertaan: jenis,
          namaTim,
          namaPrestasi,
          waktuPelaksanaan: waktu,
          penyelenggara,
          kategori,
          tingkat,
          catatan,
          fotoPiagamBase64: piagam,
          fotoKegiatanBase64: kegiatan,
        }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpen(false);
      setStudents([]);
      setNamaPrestasi("");
      setPenyelenggara("");
      setNamaTim("");
      setCatatan("");
      setPiagam("");
      setKegiatan("");
      qc.invalidateQueries({ queryKey: ["prestasi"] });
      qc.invalidateQueries({ queryKey: ["remisi"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/prestasi/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Data prestasi dihapus.");
      qc.invalidateQueries({ queryKey: ["prestasi"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const list = query.data?.data || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Prestasi Siswa"
        description="Catat prestasi individu maupun tim beserta piagam untuk pemberian remisi poin otomatis (maksimal 1x per Tahun Ajaran)."
        actions={
          user?.role !== "WALAS" && (
            <Button size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              <span>Tambah Prestasi</span>
            </Button>
          )
        }
      />

      {query.isLoading ? (
        <LoadingRows count={5} />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title="Belum ada data prestasi siswa" />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {list.map((p) => (
            <Card key={p.id}>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline">{p.tingkat}</Badge>
                      <Badge variant="secondary">{p.jenisKepesertaan}</Badge>
                      {p.poinRemisi > 0 && (
                        <Badge variant="outline" className="text-[var(--hadir)] tabular-nums">
                          Remisi -{formatPoin(p.poinRemisi)} Poin
                        </Badge>
                      )}
                    </div>
                    <h3 className="text-base font-semibold">{p.namaPrestasi}</h3>
                    <p className="text-xs text-muted-foreground">
                      {p.penyelenggara} • {formatDateIndo(p.waktuPelaksanaan)}
                    </p>
                  </div>
                  {(user?.role === "WAKA" || p.pelapor?.id === user?.id) && (
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => deleteMut.mutate(p.id)}
                      aria-label={`Hapus prestasi ${p.namaPrestasi}`}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  )}
                </div>

                <div className="text-xs space-y-1">
                  {p.namaTim && <div><strong>Tim:</strong> {p.namaTim}</div>}
                  <div>
                    <strong>Siswa:</strong>{" "}
                    {(p.anggota || []).map((a: any) => `${a.nama} (${a.kelasNama})`).join(", ")}
                  </div>
                </div>

                {(p.fotoPiagam || p.fotoKegiatan) && (
                  <div className="flex gap-2 pt-1">
                    {p.fotoPiagam && (
                      <a href={p.fotoPiagam} target="_blank" rel="noreferrer" className="text-xs underline underline-offset-4">
                        Lihat Piagam
                      </a>
                    )}
                    {p.fotoKegiatan && (
                      <a href={p.fotoKegiatan} target="_blank" rel="noreferrer" className="text-xs underline underline-offset-4">
                        Lihat Foto Kegiatan
                      </a>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="h-4 w-4" />
              <span>Input Prestasi Siswa</span>
            </DialogTitle>
            <DialogDescription>
              Estimasi remisi otomatis untuk tingkat {tingkat}: <strong>-{TINGKAT_POIN[tingkat] || 10} poin</strong>.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="p-jenis">Kepesertaan</Label>
                <NativeSelect id="p-jenis" value={jenis} onChange={(e) => setJenis(e.target.value as any)}>
                  <option value="INDIVIDU">Individu</option>
                  <option value="TIM">Tim / Kelompok</option>
                </NativeSelect>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-tingkat">Tingkat Kejuaraan</Label>
                <NativeSelect id="p-tingkat" value={tingkat} onChange={(e) => setTingkat(e.target.value)}>
                  <option value="KECAMATAN">Kecamatan / Sekolah (-5 Poin)</option>
                  <option value="KOTA">Kota / Kabupaten (-10 Poin)</option>
                  <option value="PROVINSI">Provinsi (-15 Poin)</option>
                  <option value="NASIONAL">Nasional (-20 Poin)</option>
                  <option value="INTERNASIONAL">Internasional (-20 Poin)</option>
                </NativeSelect>
              </div>
            </div>

            {jenis === "TIM" && (
              <div className="space-y-1.5">
                <Label htmlFor="p-tim">Nama Tim / Kontingen</Label>
                <Input id="p-tim" value={namaTim} onChange={(e) => setNamaTim(e.target.value)} placeholder="Contoh: Tim Basket Putra SMAN 6" />
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Pilih Siswa {jenis === "TIM" ? "(Minimal 2 Anggota)" : ""}</Label>
              <StudentPicker multiple selectedIds={students.map((s) => s.id)} onSelect={setStudents} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="p-nama">Nama Prestasi / Juara</Label>
                <Input id="p-nama" value={namaPrestasi} onChange={(e) => setNamaPrestasi(e.target.value)} placeholder="Juara 1 OSN Informatika" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-peny">Penyelenggara</Label>
                <Input id="p-peny" value={penyelenggara} onChange={(e) => setPenyelenggara(e.target.value)} placeholder="Kemendikbudristek" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-waktu">Tanggal Pelaksanaan</Label>
                <Input id="p-waktu" type="date" value={waktu} onChange={(e) => setWaktu(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-kat">Kategori</Label>
                <NativeSelect id="p-kat" value={kategori} onChange={(e) => setKategori(e.target.value as any)}>
                  <option value="BERJENJANG">Berjenjang</option>
                  <option value="TIDAK_BERJENJANG">Tidak Berjenjang</option>
                </NativeSelect>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:bg-accent">
                <ImagePlus className="h-4 w-4" />
                <span>{piagam ? "Piagam siap diunggah" : "Foto Piagam"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setPiagam(await readFileAsDataURL(f));
                  }}
                />
              </label>
              <label className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:bg-accent">
                <ImagePlus className="h-4 w-4" />
                <span>{kegiatan ? "Foto kegiatan siap" : "Foto Kegiatan"}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setKegiatan(await readFileAsDataURL(f));
                  }}
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="p-cat">Catatan (Opsional)</Label>
              <Textarea id="p-cat" value={catatan} onChange={(e) => setCatatan(e.target.value)} />
            </div>

            <Button className="w-full h-10" onClick={() => createMut.mutate()} disabled={createMut.isPending}>
              {createMut.isPending ? "Menyimpan..." : "Simpan Prestasi"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
