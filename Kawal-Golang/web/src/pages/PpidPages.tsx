import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { FileText, Sun, Moon, Search, Trash2 } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatDateTimeIndo, readFileAsDataURL } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alert } from "@/components/ui/alert";

export function PpidPublicPage() {
  const { settings, theme, toggleTheme } = useApp();
  const [regResult, setRegResult] = useState("");
  const [cekNo, setCekNo] = useState("");
  const [cekData, setCekData] = useState<any | null>(null);

  const [permForm, setPermForm] = useState({
    namaLengkap: "", nik: "", kategoriPemohon: "PERORANGAN", alamat: "", nomorHp: "", email: "",
    fileIdentitas: "", rincianInformasi: "", tujuanPenggunaan: "", caraMemperoleh: "SOFTCOPY", caraPengiriman: "EMAIL",
  });

  const [kebForm, setKebForm] = useState({
    nomorPermohonan: "", namaLengkap: "", nomorHp: "", email: "",
    alasanKeberatan: [] as string[], penjelasanKeberatan: "", fileBuktiAwal: "",
  });

  const submitPerm = useMutation({
    mutationFn: () => apiFetch<{ nomorRegistrasi: string; message: string }>("/api/ppid/permohonan", { method: "POST", body: JSON.stringify(permForm) }),
    onSuccess: (res) => {
      toast.success(res.message);
      setRegResult(res.nomorRegistrasi);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const submitKeb = useMutation({
    mutationFn: () => apiFetch<{ nomorRegistrasi: string; message: string }>("/api/ppid/keberatan", { method: "POST", body: JSON.stringify(kebForm) }),
    onSuccess: (res) => {
      toast.success(res.message);
      setRegResult(res.nomorRegistrasi);
    },
    onError: (e: any) => toast.error(e.message),
  });

  const cekMut = useMutation({
    mutationFn: () => apiFetch<any>(`/api/ppid/check?nomorRegistrasi=${encodeURIComponent(cekNo)}`),
    onSuccess: (res) => setCekData(res),
    onError: (e: any) => {
      setCekData(null);
      toast.error(e.message);
    },
  });

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="h-14 border-b border-border px-4 sm:px-8 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5" />
          <span className="font-semibold text-sm">{settings.schoolName || "SMAN 6 Tangerang"} - Layanan PPID</span>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon" onClick={toggleTheme} className="h-8 w-8" aria-label="Ganti tema">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </Button>
          <Button variant="outline" size="sm" asChild><Link to="/login">Login Staf</Link></Button>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto p-4 sm:p-6 space-y-6">
        {regResult && (
          <Alert>
            Pengajuan Anda berhasil direkam dengan Nomor Registrasi: <strong className="tabular-nums">{regResult}</strong>. Simpan nomor ini untuk memantau status.
          </Alert>
        )}

        <Tabs defaultValue="permohonan">
          <TabsList>
            <TabsTrigger value="permohonan">Permohonan Informasi</TabsTrigger>
            <TabsTrigger value="keberatan">Pengajuan Keberatan</TabsTrigger>
            <TabsTrigger value="cek">Cek Status Layanan</TabsTrigger>
          </TabsList>

          <TabsContent value="permohonan">
            <Card>
              <CardHeader>
                <CardTitle>Formulir Permohonan Informasi Publik</CardTitle>
                <CardDescription>Layanan Pejabat Pengelola Informasi dan Dokumentasi</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Input placeholder="Nama Lengkap" value={permForm.namaLengkap} onChange={(e) => setPermForm({ ...permForm, namaLengkap: e.target.value })} />
                  <Input placeholder="NIK (16 digit)" value={permForm.nik} onChange={(e) => setPermForm({ ...permForm, nik: e.target.value })} />
                  <NativeSelect value={permForm.kategoriPemohon} onChange={(e) => setPermForm({ ...permForm, kategoriPemohon: e.target.value })}>
                    <option value="PERORANGAN">Perorangan</option>
                    <option value="KELOMPOK">Kelompok / Organisasi</option>
                    <option value="PESERTA_DIDIK">Peserta Didik</option>
                  </NativeSelect>
                  <Input placeholder="Nomor HP / WA" value={permForm.nomorHp} onChange={(e) => setPermForm({ ...permForm, nomorHp: e.target.value })} />
                  <Input placeholder="Email" type="email" value={permForm.email} onChange={(e) => setPermForm({ ...permForm, email: e.target.value })} />
                  <Input placeholder="Alamat Lengkap" value={permForm.alamat} onChange={(e) => setPermForm({ ...permForm, alamat: e.target.value })} />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="ppid-identitas">Unggah Identitas (KTP / Kartu Pelajar / SIM)</Label>
                  <input
                    id="ppid-identitas"
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setPermForm({ ...permForm, fileIdentitas: await readFileAsDataURL(f) });
                    }}
                    className="text-xs"
                  />
                </div>
                <Textarea placeholder="Rincian Informasi yang Dibutuhkan" value={permForm.rincianInformasi} onChange={(e) => setPermForm({ ...permForm, rincianInformasi: e.target.value })} />
                <Textarea placeholder="Tujuan Penggunaan Informasi" value={permForm.tujuanPenggunaan} onChange={(e) => setPermForm({ ...permForm, tujuanPenggunaan: e.target.value })} />
                <div className="grid grid-cols-2 gap-3">
                  <NativeSelect value={permForm.caraMemperoleh} onChange={(e) => setPermForm({ ...permForm, caraMemperoleh: e.target.value })}>
                    <option value="SOFTCOPY">Salinan Elektronik (Softcopy)</option>
                    <option value="HARDCOPY">Salinan Cetak (Hardcopy)</option>
                    <option value="MELIHAT_MEMBACA">Melihat / Membaca</option>
                  </NativeSelect>
                  <NativeSelect value={permForm.caraPengiriman} onChange={(e) => setPermForm({ ...permForm, caraPengiriman: e.target.value })}>
                    <option value="EMAIL">Email</option>
                    <option value="WHATSAPP">WhatsApp</option>
                    <option value="DIAMBIL_LANGSUNG">Diambil Langsung</option>
                  </NativeSelect>
                </div>
                <Button className="w-full h-11" onClick={() => submitPerm.mutate()} disabled={submitPerm.isPending}>
                  {submitPerm.isPending ? "Mengirim..." : "Kirim Permohonan Informasi"}
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="keberatan">
            <Card>
              <CardHeader><CardTitle>Formulir Pengajuan Keberatan</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                <Input placeholder="Nomor Registrasi Permohonan Sebelumnya" value={kebForm.nomorPermohonan} onChange={(e) => setKebForm({ ...kebForm, nomorPermohonan: e.target.value })} />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <Input placeholder="Nama Lengkap" value={kebForm.namaLengkap} onChange={(e) => setKebForm({ ...kebForm, namaLengkap: e.target.value })} />
                  <Input placeholder="Nomor HP" value={kebForm.nomorHp} onChange={(e) => setKebForm({ ...kebForm, nomorHp: e.target.value })} />
                  <Input placeholder="Email" value={kebForm.email} onChange={(e) => setKebForm({ ...kebForm, email: e.target.value })} />
                </div>
                <div className="space-y-1 text-xs">
                  <Label>Alasan Keberatan</Label>
                  {["Permohonan Informasi Ditolak", "Informasi Berkala Tidak Disediakan", "Permintaan Tidak Ditanggapi", "Biaya Tidak Wajar"].map((al) => (
                    <label key={al} className="flex items-center gap-2 py-1">
                      <input
                        type="checkbox"
                        checked={kebForm.alasanKeberatan.includes(al)}
                        onChange={(e) => {
                          setKebForm((p) => ({
                            ...p,
                            alasanKeberatan: e.target.checked ? [...p.alasanKeberatan, al] : p.alasanKeberatan.filter((x) => x !== al),
                          }));
                        }}
                      />
                      <span>{al}</span>
                    </label>
                  ))}
                </div>
                <Textarea placeholder="Penjelasan Rinci Alasan Keberatan" value={kebForm.penjelasanKeberatan} onChange={(e) => setKebForm({ ...kebForm, penjelasanKeberatan: e.target.value })} />
                <Button className="w-full h-11" onClick={() => submitKeb.mutate()} disabled={submitKeb.isPending}>
                  Kirim Pengajuan Keberatan
                </Button>
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="cek">
            <Card>
              <CardHeader><CardTitle>Lacak Status Permohonan / Keberatan</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="flex gap-2">
                  <Input value={cekNo} onChange={(e) => setCekNo(e.target.value)} placeholder="Contoh: PPID-6TNG/2026/0001" />
                  <Button onClick={() => cekMut.mutate()} disabled={!cekNo.trim()}>
                    <Search className="h-4 w-4" />
                    <span>Cek</span>
                  </Button>
                </div>
                {cekData && (
                  <div className="rounded-md border border-border p-4 space-y-1.5 text-sm">
                    <div className="flex items-center justify-between">
                      <strong>{cekData.nomorRegistrasi}</strong>
                      <Badge>{cekData.status}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">{cekData.tipe} • Pemohon: {cekData.namaLengkap}</div>
                    {cekData.tanggapan && <div className="pt-2 text-sm"><strong>Tanggapan Petugas:</strong> {cekData.tanggapan}</div>}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
}

export function RekapPpidPage() {
  const { user } = useApp();
  const qc = useQueryClient();
  const [selected, setSelected] = useState<{ item: any; type: "permohonan" | "keberatan" } | null>(null);
  const [status, setStatus] = useState("DIPROSES");
  const [tanggapan, setTanggapan] = useState("");

  const query = useQuery({
    queryKey: ["ppid-admin"],
    queryFn: () => apiFetch<{ permohonanList: any[]; keberatanList: any[] }>("/api/ppid/admin"),
  });

  const updateMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/ppid/admin/${selected?.type}/${selected?.item.id}`, {
        method: "PUT",
        body: JSON.stringify({ status, tanggapan }),
      }),
    onSuccess: () => {
      toast.success("Status PPID diperbarui.");
      setSelected(null);
      qc.invalidateQueries({ queryKey: ["ppid-admin"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const delMut = useMutation({
    mutationFn: ({ id, type }: { id: string; type: "permohonan" | "keberatan" }) =>
      apiFetch(`/api/ppid/admin/${type}/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Data PPID dihapus.");
      qc.invalidateQueries({ queryKey: ["ppid-admin"] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  if (query.isLoading) return <LoadingRows count={5} />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />;

  return (
    <div className="space-y-4">
      <PageHeader title="Layanan PPID (Admin)" description="Proses permohonan informasi dan keberatan publik." />

      <Tabs defaultValue="permohonan">
        <TabsList>
          <TabsTrigger value="permohonan">Permohonan ({(query.data?.permohonanList || []).length})</TabsTrigger>
          <TabsTrigger value="keberatan">Keberatan ({(query.data?.keberatanList || []).length})</TabsTrigger>
        </TabsList>

        <TabsContent value="permohonan">
          {(query.data?.permohonanList || []).length === 0 ? (
            <EmptyState title="Belum ada permohonan informasi" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No. Registrasi</TableHead>
                    <TableHead>Pemohon</TableHead>
                    <TableHead>Rincian Informasi</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(query.data?.permohonanList || []).map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="text-xs font-semibold tabular-nums">{p.nomorRegistrasi}</TableCell>
                      <TableCell className="text-xs">
                        <div className="font-medium text-sm">{p.namaLengkap}</div>
                        <div className="text-muted-foreground tabular-nums">NIK {p.nikMasked} • {p.kategoriPemohon}</div>
                      </TableCell>
                      <TableCell className="text-xs max-w-xs">{p.rincianInformasi}</TableCell>
                      <TableCell><Badge variant="outline">{p.status}</Badge></TableCell>
                      <TableCell className="text-right space-x-1">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelected({ item: p, type: "permohonan" });
                            setStatus(p.status);
                            setTanggapan(p.tanggapan || "");
                          }}
                        >
                          Detail
                        </Button>
                        {user?.role === "WAKA" && (
                          <Button size="icon" variant="ghost" onClick={() => delMut.mutate({ id: p.id, type: "permohonan" })}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        <TabsContent value="keberatan">
          {(query.data?.keberatanList || []).length === 0 ? (
            <EmptyState title="Belum ada pengajuan keberatan" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>No. Registrasi</TableHead>
                    <TableHead>Pemohon</TableHead>
                    <TableHead>Alasan</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(query.data?.keberatanList || []).map((k) => (
                    <TableRow key={k.id}>
                      <TableCell className="text-xs font-semibold tabular-nums">{k.nomorRegistrasi}</TableCell>
                      <TableCell className="text-sm">{k.namaLengkap}</TableCell>
                      <TableCell className="text-xs">{(k.alasanKeberatan || []).join(", ")}</TableCell>
                      <TableCell><Badge variant="outline">{k.status}</Badge></TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setSelected({ item: k, type: "keberatan" });
                            setStatus(k.status);
                            setTanggapan(k.tanggapan || "");
                          }}
                        >
                          Detail
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <Dialog open={Boolean(selected)} onOpenChange={(o) => !o && setSelected(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{selected?.item.nomorRegistrasi}</DialogTitle></DialogHeader>
          {selected && (
            <div className="space-y-3 text-sm">
              <div><strong>Pemohon:</strong> {selected.item.namaLengkap} ({selected.item.nomorHp} / {selected.item.email})</div>
              {selected.item.nik && <div><strong>NIK:</strong> {selected.item.nik}</div>}
              {selected.item.fileIdentitas && (
                <a href={selected.item.fileIdentitas} target="_blank" rel="noreferrer" className="text-xs underline">Lihat Dokumen Identitas</a>
              )}
              <div className="text-xs text-muted-foreground">Dikirim: {formatDateTimeIndo(selected.item.createdAt)}</div>
              <NativeSelect value={status} onChange={(e) => setStatus(e.target.value)}>
                {["PENDING", "DIPROSES", "DISETUJUI", "DITOLAK", "SELESAI"].map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </NativeSelect>
              <Textarea value={tanggapan} onChange={(e) => setTanggapan(e.target.value)} placeholder="Tanggapan resmi PPID..." />
              <Button className="w-full" onClick={() => updateMut.mutate()} disabled={updateMut.isPending}>Simpan Status</Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
