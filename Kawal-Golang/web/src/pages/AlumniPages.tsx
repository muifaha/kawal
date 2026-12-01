import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { Download, CheckCircle2, Sun, Moon, GraduationCap } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function AlumniPublicPage() {
  const { settings, theme, toggleTheme } = useApp();
  const [identifier, setIdentifier] = useState("");
  const [tglLahir, setTglLahir] = useState("");
  const [siswa, setSiswa] = useState<any | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const [form, setForm] = useState<Record<string, any>>({
    statusUtama: "KULIAH",
    bersediaDihubungi: true,
    relevansiKurikulum: "RELEVAN",
    penilaianFasilitas: "BAIK",
    penilaianBKK: "BAIK",
  });
  const [ptSuggestions, setPtSuggestions] = useState<string[]>([]);
  const [prodiSuggestions, setProdiSuggestions] = useState<string[]>([]);

  const verifyMut = useMutation({
    mutationFn: () =>
      apiFetch<any>("/api/alumni/verify", {
        method: "POST",
        body: JSON.stringify({ identifier, tanggalLahir: tglLahir }),
      }),
    onSuccess: (res) => {
      setSiswa(res.siswa);
      if (res.existingTracer) setForm(res.existingTracer);
      toast.success("Data alumni terverifikasi.");
    },
    onError: (e: any) => toast.error(e.message),
  });

  const submitMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/alumni/submit", {
        method: "POST",
        body: JSON.stringify({ ...form, siswaId: siswa.id }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setSubmitted(true);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const searchPddikti = async (type: "pt" | "prodi", q: string) => {
    if (q.trim().length < 2) return;
    try {
      const res = await apiFetch<{ results: string[] }>(`/api/pddikti/search?type=${type}&q=${encodeURIComponent(q)}`);
      if (type === "pt") setPtSuggestions(res.results || []);
      else setProdiSuggestions(res.results || []);
    } catch {
      // ignore
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="h-14 border-b border-border px-4 sm:px-8 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <GraduationCap className="h-5 w-5" />
          <span className="font-semibold text-sm">{settings.schoolName || "SMAN 6 Tangerang"} - Tracer Study Alumni</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={toggleTheme} className="h-8 w-8" aria-label="Ganti tema">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button variant="outline" size="sm" asChild>
            <Link to="/login">Login Staf</Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 max-w-2xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {submitted ? (
          <Card>
            <CardContent className="p-8 text-center space-y-3">
              <CheckCircle2 className="h-10 w-10 mx-auto text-[var(--hadir)]" />
              <h2 className="text-lg font-semibold">Terima kasih, {siswa?.nama}!</h2>
              <p className="text-sm text-muted-foreground">Data Tracer Study Anda telah tersimpan ke sistem sekolah.</p>
              <Button variant="outline" onClick={() => setSubmitted(false)}>Perbarui Data</Button>
            </CardContent>
          </Card>
        ) : !siswa ? (
          <Card>
            <CardHeader>
              <CardTitle>Verifikasi Data Alumni</CardTitle>
              <CardDescription>Masukkan NISN atau NIS Anda untuk mengisi survei Tracer Study</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="al-id">NISN atau NIS</Label>
                <Input id="al-id" value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="Contoh: 0081234567" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="al-dob">Tanggal Lahir (Opsional jika belum terdata)</Label>
                <Input id="al-dob" type="date" value={tglLahir} onChange={(e) => setTglLahir(e.target.value)} />
              </div>
              <Button className="w-full" onClick={() => verifyMut.mutate()} disabled={!identifier.trim() || verifyMut.isPending}>
                {verifyMut.isPending ? "Memverifikasi..." : "Verifikasi Alumni"}
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle>{siswa.nama}</CardTitle>
              <CardDescription>NIS {siswa.nis} • Kelas Terakhir {siswa.kelasTerakhir}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="al-status">Status Aktivitas Saat Ini</Label>
                <NativeSelect id="al-status" value={form.statusUtama} onChange={(e) => setForm({ ...form, statusUtama: e.target.value })}>
                  <option value="KULIAH">Kuliah / Kedinasan</option>
                  <option value="BEKERJA">Bekerja</option>
                  <option value="WIRAUSAHA">Berwirausaha</option>
                  <option value="PELATIHAN">Pelatihan / Kursus / BLK</option>
                  <option value="MENCARI_KERJA">Sedang Mencari Kerja</option>
                  <option value="MENGURUS_KELUARGA">Mengurus Keluarga</option>
                  <option value="GAP_YEAR">Gap Year / Persiapan Seleksi</option>
                </NativeSelect>
              </div>

              {form.statusUtama === "KULIAH" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-border p-3">
                  <div className="space-y-1">
                    <Label>Perguruan Tinggi</Label>
                    <Input
                      list="pt-list"
                      value={form.namaPerguruanTinggi || ""}
                      onChange={(e) => {
                        setForm({ ...form, namaPerguruanTinggi: e.target.value });
                        searchPddikti("pt", e.target.value);
                      }}
                    />
                    <datalist id="pt-list">
                      {ptSuggestions.map((x) => <option key={x} value={x} />)}
                    </datalist>
                  </div>
                  <div className="space-y-1">
                    <Label>Program Studi</Label>
                    <Input
                      list="prodi-list"
                      value={form.fakultasProdi || ""}
                      onChange={(e) => {
                        setForm({ ...form, fakultasProdi: e.target.value });
                        searchPddikti("prodi", e.target.value);
                      }}
                    />
                    <datalist id="prodi-list">
                      {prodiSuggestions.map((x) => <option key={x} value={x} />)}
                    </datalist>
                  </div>
                  <Input placeholder="Jenjang (D3/D4/S1)" value={form.jenjangPendidikan || ""} onChange={(e) => setForm({ ...form, jenjangPendidikan: e.target.value })} />
                  <Input placeholder="Jalur Masuk (SNBP/SNBT/Mandiri)" value={form.jalurMasuk || ""} onChange={(e) => setForm({ ...form, jalurMasuk: e.target.value })} />
                </div>
              )}

              {form.statusUtama === "BEKERJA" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-border p-3">
                  <Input placeholder="Nama Perusahaan" value={form.namaPerusahaan || ""} onChange={(e) => setForm({ ...form, namaPerusahaan: e.target.value })} />
                  <Input placeholder="Posisi / Jabatan" value={form.posisiJabatan || ""} onChange={(e) => setForm({ ...form, posisiJabatan: e.target.value })} />
                  <Input placeholder="Bidang Pekerjaan" value={form.bidangPekerjaan || ""} onChange={(e) => setForm({ ...form, bidangPekerjaan: e.target.value })} />
                  <Input placeholder="Waktu Tunggu Kerja" value={form.waktuTungguKerja || ""} onChange={(e) => setForm({ ...form, waktuTungguKerja: e.target.value })} />
                </div>
              )}

              {form.statusUtama === "WIRAUSAHA" && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border border-border p-3">
                  <Input placeholder="Nama Usaha" value={form.namaUsaha || ""} onChange={(e) => setForm({ ...form, namaUsaha: e.target.value })} />
                  <Input placeholder="Bidang Usaha" value={form.bidangUsaha || ""} onChange={(e) => setForm({ ...form, bidangUsaha: e.target.value })} />
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Input placeholder="Nomor HP / WhatsApp" value={form.nomorHp || ""} onChange={(e) => setForm({ ...form, nomorHp: e.target.value })} />
                <Input placeholder="Email" type="email" value={form.email || ""} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>

              <div className="space-y-1.5">
                <Label>Saran untuk Sekolah</Label>
                <Textarea value={form.saranSekolah || ""} onChange={(e) => setForm({ ...form, saranSekolah: e.target.value })} />
              </div>

              <Button className="w-full h-11" onClick={() => submitMut.mutate()} disabled={submitMut.isPending}>
                {submitMut.isPending ? "Menyimpan..." : "Simpan Survei Tracer Study"}
              </Button>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}

export function RekapAlumniPage() {
  const query = useQuery({
    queryKey: ["alumni-admin"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/alumni/admin"),
  });

  const list = query.data?.data || [];

  const exportExcel = () => {
    const rows = list.map((a, i) => ({
      No: i + 1,
      NIS: a.nis,
      Nama: a.nama,
      KelasTerakhir: a.kelasTerakhir,
      TahunLulus: a.tahunLulus,
      StatusUtama: a.tracer?.statusUtama || "Belum Mengisi",
      PerguruanTinggi: a.tracer?.namaPerguruanTinggi || "",
      Prodi: a.tracer?.fakultasProdi || "",
      Perusahaan: a.tracer?.namaPerusahaan || "",
      Kontak: a.tracer?.nomorHp || "",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Tracer Alumni");
    XLSX.writeFile(wb, "Rekap_Tracer_Alumni.xlsx");
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Alumni & Tracer Study"
        description="Rekapitulasi data alumni dan hasil survei penelusuran lulusan."
        actions={
          <Button variant="outline" size="sm" onClick={exportExcel} disabled={list.length === 0}>
            <Download className="h-4 w-4" />
            <span>Ekspor Excel</span>
          </Button>
        }
      />

      {query.isLoading ? (
        <LoadingRows count={5} />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : list.length === 0 ? (
        <EmptyState title="Belum ada data alumni atau responden tracer study" />
      ) : (
        <div className="rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>NIS</TableHead>
                <TableHead>Nama Alumni</TableHead>
                <TableHead>Kelas / Tahun</TableHead>
                <TableHead>Status Tracer</TableHead>
                <TableHead>Detail Instansi / Usaha</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list.map((a) => (
                <TableRow key={a.siswaId}>
                  <TableCell className="tabular-nums text-xs">{a.nis}</TableCell>
                  <TableCell className="font-medium text-sm">{a.nama}</TableCell>
                  <TableCell className="text-xs">{a.kelasTerakhir} ({a.tahunLulus})</TableCell>
                  <TableCell>
                    {a.tracer ? <Badge>{a.tracer.statusUtama}</Badge> : <Badge variant="outline">Belum Mengisi</Badge>}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {a.tracer?.namaPerguruanTinggi ? `${a.tracer.namaPerguruanTinggi} (${a.tracer.fakultasProdi || "-"})` : a.tracer?.namaPerusahaan || a.tracer?.namaUsaha || "-"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
