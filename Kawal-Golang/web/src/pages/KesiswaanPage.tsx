import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { Plus, Trash2, RefreshCw, Upload, GraduationCap } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatPoin, TIER_META } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner } from "@/components/kawal/StateViews";
import { TierBadge } from "@/components/kawal/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function KesiswaanPage() {
  const { section = "tahun-ajaran" } = useParams<{ section?: string }>();
  const { selectedTaId, tahunAjarans } = useApp();
  const qc = useQueryClient();
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState("ALL");
  const [taForm, setTaForm] = useState({ nama: "", semesterAktif: "GANJIL" });

  // Modals
  const [userModal, setUserModal] = useState<any | null>(null);
  const [kelasModal, setKelasModal] = useState<any | null>(null);
  const [siswaModal, setSiswaModal] = useState<any | null>(null);
  const [violModal, setViolModal] = useState<any | null>(null);
  const [remisiModal, setRemisiModal] = useState<any | null>(null);

  const query = useQuery({
    queryKey: ["master-overview", selectedTaId],
    queryFn: () => apiFetch<any>(`/api/master/overview?tahunAjaranId=${encodeURIComponent(selectedTaId)}`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["master-overview"] });
    qc.invalidateQueries({ queryKey: ["violation-options"] });
  };

  const handleImportExcel = async (type: "students" | "users", file?: File) => {
    if (!file) return;
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf);
    const sheet = wb.Sheets[wb.SheetNames[0]];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet);
    const rows = rawRows.map((r) => {
      const norm: Record<string, string> = {};
      for (const [k, v] of Object.entries(r)) {
        norm[k.toLowerCase().trim()] = String(v ?? "").trim();
      }
      return norm;
    });
    try {
      const res = await apiFetch<{ message: string }>("/api/master/import", {
        method: "POST",
        body: JSON.stringify({ type, rows }),
      });
      toast.success(res.message);
      refresh();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  if (query.isLoading) return <LoadingRows count={6} />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />;

  const d = query.data || {};
  const users: any[] = d.users || [];
  const classes: any[] = d.classes || [];
  const students: any[] = (d.students || []).filter((s: any) =>
    !search.trim() || s.nama.toLowerCase().includes(search.toLowerCase()) || s.nis.includes(search) || s.kelasNama.toLowerCase().includes(search.toLowerCase())
  );
  const violDetails: any[] = (d.violationDetails || []).filter((v: any) => {
    if (tierFilter !== "ALL" && v.tingkat !== tierFilter) return false;
    if (search.trim() && !v.nama.toLowerCase().includes(search.toLowerCase()) && !v.kategoriNama.toLowerCase().includes(search.toLowerCase())) return false;
    return true;
  });

  const walasUsers = users.filter((u) => u.role === "WALAS" || u.role === "GURU");
  const bkUsers = users.filter((u) => u.role === "BK");
  const sekUsers = users.filter((u) => u.role === "SEKRETARIS");

  const headerMeta: Record<string, { title: string; description: string }> = {
    "tahun-ajaran": {
      title: "Master Tahun Ajaran",
      description: "Kelola daftar tahun ajaran dan aktivasi semester berjalan.",
    },
    siswa: {
      title: "Master Data Siswa",
      description: `Kelola data induk siswa (${(d.students || []).length} terdaftar), NIS/NISN, tanggal lahir, kelas, dan impor Excel.`,
    },
    kelas: {
      title: "Master Data Kelas",
      description: `Kelola daftar kelas (${classes.length} kelas), wali kelas, guru BK, sekretaris, dan kelulusan kelas XII.`,
    },
    pengguna: {
      title: "Master Data Pengguna",
      description: `Kelola akun pengguna (${users.length} akun), role, nomor WhatsApp, impor Excel, dan reset sesi perangkat.`,
    },
    pelanggaran: {
      title: "Master Poin Pelanggaran",
      description: "Kelola tingkatan pelanggaran bertahap (Tingkat I sampai IV), kategori, dan bobot poin.",
    },
    remisi: {
      title: "Master Aturan Remisi",
      description: "Kelola aturan pengurangan poin pelanggaran bersyarat maupun otomatis.",
    },
  };
  const currentHeader = headerMeta[section] || headerMeta["tahun-ajaran"];

  return (
    <div className="space-y-4">
      <PageHeader title={currentHeader.title} description={currentHeader.description} />

      {section === "tahun-ajaran" && (
        <div className="space-y-4">
          <Card>
            <CardHeader><CardTitle>Tambah Tahun Ajaran</CardTitle></CardHeader>
            <CardContent>
              <div className="flex flex-wrap gap-2">
                <Input
                  value={taForm.nama}
                  onChange={(e) => setTaForm((p) => ({ ...p, nama: e.target.value }))}
                  placeholder="cth: 2027/2028"
                  className="w-56"
                />
                <NativeSelect
                  className="w-36"
                  value={taForm.semesterAktif}
                  onChange={(e) => setTaForm((p) => ({ ...p, semesterAktif: e.target.value }))}
                  aria-label="Semester aktif"
                >
                  <option value="GANJIL">GANJIL</option>
                  <option value="GENAP">GENAP</option>
                </NativeSelect>
                <Button
                  size="sm"
                  onClick={async () => {
                    await apiFetch("/api/master/tahun-ajaran", { method: "POST", body: JSON.stringify(taForm) });
                    toast.success("Tahun ajaran dibuat.");
                    setTaForm({ nama: "", semesterAktif: "GANJIL" });
                    window.location.reload();
                  }}
                >
                  <Plus className="h-4 w-4" />
                  <span>Tambah Tahun Ajaran</span>
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tahun Ajaran</TableHead>
                  <TableHead>Semester Aktif</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tahunAjarans.map((ta) => (
                  <TableRow key={ta.id}>
                    <TableCell className="font-semibold">{ta.nama}</TableCell>
                    <TableCell>{ta.semesterAktif}</TableCell>
                    <TableCell>{ta.isActive ? <Badge>Aktif</Badge> : <Badge variant="outline">Arsip</Badge>}</TableCell>
                    <TableCell className="text-right">
                      {!ta.isActive && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await apiFetch(`/api/master/tahun-ajaran/${ta.id}/activate`, { method: "POST" });
                            toast.success("Tahun ajaran diaktifkan.");
                            window.location.reload();
                          }}
                        >
                          Aktifkan
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* 1. Tiered Violations Master */}
      {section === "pelanggaran" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <NativeSelect className="w-52" value={tierFilter} onChange={(e) => setTierFilter(e.target.value)} aria-label="Filter tingkatan">
                <option value="ALL">Semua Tingkatan</option>
                {Object.entries(TIER_META).map(([k, m]) => (
                  <option key={k} value={k}>{m.label} ({m.range})</option>
                ))}
              </NativeSelect>
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari pelanggaran..." className="w-56" />
            </div>
            <Button
              size="sm"
              onClick={() =>
                setViolModal({ id: "", kategoriId: d.categories?.[0]?.id || "", kategoriNama: "", nama: "", poin: 5, tingkat: "RINGAN", isActive: true })
              }
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Item Pelanggaran</span>
            </Button>
          </div>

          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tingkatan</TableHead>
                  <TableHead>Kategori</TableHead>
                  <TableHead>Nama Pelanggaran</TableHead>
                  <TableHead className="text-right">Poin</TableHead>
                  <TableHead>Aktif</TableHead>
                  <TableHead className="text-right">Edit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {violDetails.map((v) => (
                  <TableRow key={v.id}>
                    <TableCell><TierBadge tingkat={v.tingkat} /></TableCell>
                    <TableCell className="text-xs font-medium whitespace-normal max-w-[200px]">{v.kategoriNama}</TableCell>
                    <TableCell className="text-sm whitespace-normal max-w-[380px] leading-snug">{v.nama}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatPoin(v.poin)}</TableCell>
                    <TableCell>
                      <Switch
                        checked={v.isActive}
                        aria-label={`Aktifkan ${v.nama}`}
                        onCheckedChange={async () => {
                          await apiFetch(`/api/master/pelanggaran/${v.id}/toggle`, { method: "PATCH" });
                          refresh();
                        }}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => setViolModal(v)}>Ubah</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* 2. Siswa */}
      {section === "siswa" && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama / NIS / kelas..." className="w-64" />
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent">
                <Upload className="h-3.5 w-3.5" />
                <span>Impor Excel Siswa</span>
                <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={(e) => handleImportExcel("students", e.target.files?.[0])} />
              </label>
              <Button size="sm" onClick={() => setSiswaModal({ id: "", nis: "", nisn: "", nama: "", tanggalLahir: "", status: "AKTIF", kelasId: classes[0]?.id || "" })}>
                <Plus className="h-4 w-4" />
                <span>Tambah Siswa</span>
              </Button>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>NIS</TableHead>
                  <TableHead>Nama Siswa</TableHead>
                  <TableHead>Kelas</TableHead>
                  <TableHead>NISN / Tgl Lahir</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {students.slice(0, 150).map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="tabular-nums text-xs">{s.nis}</TableCell>
                    <TableCell className="font-medium text-sm">{s.nama}</TableCell>
                    <TableCell className="text-xs">{s.kelasNama}</TableCell>
                    <TableCell className="text-xs tabular-nums">
                      {!s.nisn || !s.tanggalLahir ? (
                        <Badge variant="outline" className="text-[10px] border-amber-500/40 text-amber-700 dark:text-amber-300">
                          {s.nisn || "NISN kosong"} • {s.tanggalLahir || "Tgl lahir kosong"}
                        </Badge>
                      ) : (
                        `${s.nisn} • ${s.tanggalLahir}`
                      )}
                    </TableCell>
                    <TableCell><Badge variant="outline">{s.status}</Badge></TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button size="sm" variant="outline" onClick={() => setSiswaModal(s)}>Edit</Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          await apiFetch(`/api/master/siswa/${s.id}`, { method: "DELETE" });
                          toast.success("Siswa dihapus.");
                          refresh();
                        }}
                        aria-label={`Hapus ${s.nama}`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* 3. Kelas */}
      {section === "kelas" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setKelasModal({ id: "", nama: "", walasId: "", bkId: "", sekretarisId: "" })}>
              <Plus className="h-4 w-4" />
              <span>Tambah Kelas</span>
            </Button>
          </div>
          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Kelas</TableHead>
                  <TableHead>Siswa</TableHead>
                  <TableHead>Wali Kelas</TableHead>
                  <TableHead>Guru BK</TableHead>
                  <TableHead>Sekretaris</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {classes.map((k) => (
                  <TableRow key={k.id}>
                    <TableCell className="font-semibold">{k.nama}</TableCell>
                    <TableCell className="tabular-nums text-xs">{k.jumlahSiswa}</TableCell>
                    <TableCell className="text-xs">{k.walasNama || "-"}</TableCell>
                    <TableCell className="text-xs">{k.bkNama || "-"}</TableCell>
                    <TableCell className="text-xs">{k.sekretarisNama || "-"}</TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button size="sm" variant="outline" onClick={() => setKelasModal(k)}>Atur</Button>
                      {k.nama.startsWith("XII") && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            const res = await apiFetch<{ message: string }>(`/api/master/kelas/${k.id}/graduate`, { method: "POST" });
                            toast.success(res.message);
                            refresh();
                          }}
                        >
                          <GraduationCap className="h-3.5 w-3.5" /> Luluskan
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* 4. Users */}
      {section === "pengguna" && (
        <div className="space-y-3">
          <div className="flex flex-wrap justify-between gap-2">
            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent">
              <Upload className="h-3.5 w-3.5" />
              <span>Impor Excel User</span>
              <input type="file" accept=".xlsx,.xls" className="sr-only" onChange={(e) => handleImportExcel("users", e.target.files?.[0])} />
            </label>
            <Button size="sm" onClick={() => setUserModal({ id: "", nip: "", username: "", password: "", nama: "", role: "GURU", whatsappNumber: "" })}>
              <Plus className="h-4 w-4" />
              <span>Tambah Pengguna</span>
            </Button>
          </div>
          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama & Username</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>NIP / WhatsApp</TableHead>
                  <TableHead>Sesi Aktif</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((u) => (
                  <TableRow key={u.id}>
                    <TableCell>
                      <div className="font-medium text-sm">{u.nama}</div>
                      <div className="text-xs text-muted-foreground">@{u.username}</div>
                    </TableCell>
                    <TableCell><Badge variant="outline">{u.role}</Badge></TableCell>
                    <TableCell className="text-xs tabular-nums">
                      <div>{u.nip || "-"}</div>
                      <div className="text-muted-foreground">{u.whatsappNumber || "-"}</div>
                    </TableCell>
                    <TableCell className="text-xs tabular-nums">{u.activeSessionCount} perangkat</TableCell>
                    <TableCell className="text-right space-x-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Reset Sesi Perangkat"
                        aria-label={`Reset sesi ${u.nama}`}
                        onClick={async () => {
                          await apiFetch(`/api/master/users/${u.id}/reset-session`, { method: "POST" });
                          toast.success("Sesi direset.");
                          refresh();
                        }}
                      >
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => setUserModal({ ...u, password: "" })}>Edit</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* 5. Master Remisi */}
      {section === "remisi" && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setRemisiModal({ id: "", nama: "", jenis: "KONDISIONAL", tipePengurangan: "POIN_TETAP", persentasePengurangan: 0, poinPengurangan: 5, hariTanpaPelanggaran: 30, isActive: true })}>
              <Plus className="h-4 w-4" />
              <span>Tambah Aturan Remisi</span>
            </Button>
          </div>
          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama Aturan</TableHead>
                  <TableHead>Jenis</TableHead>
                  <TableHead>Pengurangan</TableHead>
                  <TableHead>Aktif</TableHead>
                  <TableHead className="text-right">Edit</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(d.remisiMasters || []).map((rm: any) => (
                  <TableRow key={rm.id}>
                    <TableCell className="font-medium">{rm.nama}</TableCell>
                    <TableCell><Badge variant="outline">{rm.jenis}</Badge></TableCell>
                    <TableCell className="text-sm tabular-nums">
                      {rm.tipePengurangan === "POIN_TETAP" ? `${rm.poinPengurangan} Poin` : `${rm.persentasePengurangan}%`}
                      {rm.jenis === "OTOMATIS" && ` (${rm.hariTanpaPelanggaran} hari)`}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={rm.isActive}
                        onCheckedChange={async () => {
                          await apiFetch(`/api/master/remisi/${rm.id}/toggle`, { method: "PATCH" });
                          refresh();
                        }}
                      />
                    </TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => setRemisiModal(rm)}>Ubah</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {/* Modals */}
      <Dialog open={Boolean(violModal)} onOpenChange={(o) => !o && setViolModal(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{violModal?.id ? "Ubah Pelanggaran" : "Tambah Item Pelanggaran"}</DialogTitle></DialogHeader>
          {violModal && (
            <div className="space-y-3">
              <NativeSelect value={violModal.kategoriId} onChange={(e) => setViolModal({ ...violModal, kategoriId: e.target.value })}>
                {(d.categories || []).filter((c: any) => c.nama !== "MIGRASI").map((c: any) => (
                  <option key={c.id} value={c.id}>{c.nama}</option>
                ))}
              </NativeSelect>
              <NativeSelect value={violModal.tingkat} onChange={(e) => setViolModal({ ...violModal, tingkat: e.target.value })}>
                <option value="RINGAN">Tingkat I - Ringan (1-10)</option>
                <option value="SEDANG">Tingkat II - Sedang (11-25)</option>
                <option value="BERAT">Tingkat III - Berat (26-74)</option>
                <option value="SANGAT_BERAT">Tingkat IV - Sangat Berat (75-100)</option>
              </NativeSelect>
              <Input value={violModal.nama} onChange={(e) => setViolModal({ ...violModal, nama: e.target.value })} placeholder="Deskripsi pelanggaran" />
              <Input type="number" step="0.5" value={violModal.poin} onChange={(e) => setViolModal({ ...violModal, poin: Number(e.target.value) })} placeholder="Poin" />
              <Button
                className="w-full"
                onClick={async () => {
                  const url = violModal.id ? `/api/master/pelanggaran/${violModal.id}` : "/api/master/pelanggaran";
                  await apiFetch(url, { method: violModal.id ? "PUT" : "POST", body: JSON.stringify(violModal) });
                  toast.success("Pelanggaran disimpan.");
                  setViolModal(null);
                  refresh();
                }}
              >
                Simpan
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(userModal)} onOpenChange={(o) => !o && setUserModal(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{userModal?.id ? "Edit Pengguna" : "Tambah Pengguna"}</DialogTitle></DialogHeader>
          {userModal && (
            <div className="space-y-3">
              <Input value={userModal.nama} onChange={(e) => setUserModal({ ...userModal, nama: e.target.value })} placeholder="Nama Lengkap" />
              <Input value={userModal.username} onChange={(e) => setUserModal({ ...userModal, username: e.target.value })} placeholder="Username" />
              <Input type="password" value={userModal.password} onChange={(e) => setUserModal({ ...userModal, password: e.target.value })} placeholder={userModal.id ? "Password baru (kosongkan jika tetap)" : "Password"} />
              <NativeSelect value={userModal.role} onChange={(e) => setUserModal({ ...userModal, role: e.target.value })}>
                {["WAKA", "BK", "WALAS", "GURU", "SEKRETARIS", "PIKET", "OSIS", "PEMBINA_OSIS"].map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </NativeSelect>
              <Input value={userModal.nip || ""} onChange={(e) => setUserModal({ ...userModal, nip: e.target.value })} placeholder="NIP (opsional)" />
              <Input value={userModal.whatsappNumber || ""} onChange={(e) => setUserModal({ ...userModal, whatsappNumber: e.target.value })} placeholder="No. WhatsApp (628...)" />
              <Button
                className="w-full"
                onClick={async () => {
                  const url = userModal.id ? `/api/master/users/${userModal.id}` : "/api/master/users";
                  await apiFetch(url, { method: userModal.id ? "PUT" : "POST", body: JSON.stringify(userModal) });
                  toast.success("Pengguna disimpan.");
                  setUserModal(null);
                  refresh();
                }}
              >
                Simpan
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(kelasModal)} onOpenChange={(o) => !o && setKelasModal(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{kelasModal?.id ? "Atur Penugasan Kelas" : "Tambah Kelas"}</DialogTitle></DialogHeader>
          {kelasModal && (
            <div className="space-y-3">
              <Input value={kelasModal.nama} onChange={(e) => setKelasModal({ ...kelasModal, nama: e.target.value })} placeholder="Nama Kelas (cth: X 1)" />
              <NativeSelect value={kelasModal.walasId || ""} onChange={(e) => setKelasModal({ ...kelasModal, walasId: e.target.value })}>
                <option value="">-- Pilih Wali Kelas --</option>
                {walasUsers.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
              </NativeSelect>
              <NativeSelect value={kelasModal.bkId || ""} onChange={(e) => setKelasModal({ ...kelasModal, bkId: e.target.value })}>
                <option value="">-- Pilih Guru BK --</option>
                {bkUsers.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
              </NativeSelect>
              <NativeSelect value={kelasModal.sekretarisId || ""} onChange={(e) => setKelasModal({ ...kelasModal, sekretarisId: e.target.value })}>
                <option value="">-- Pilih Sekretaris Kelas --</option>
                {sekUsers.map((u) => <option key={u.id} value={u.id}>{u.nama}</option>)}
              </NativeSelect>
              <Button
                className="w-full"
                onClick={async () => {
                  const url = kelasModal.id ? `/api/master/kelas/${kelasModal.id}` : "/api/master/kelas";
                  await apiFetch(url, { method: kelasModal.id ? "PUT" : "POST", body: JSON.stringify(kelasModal) });
                  toast.success("Kelas disimpan.");
                  setKelasModal(null);
                  refresh();
                }}
              >
                Simpan
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(siswaModal)} onOpenChange={(o) => !o && setSiswaModal(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{siswaModal?.id ? "Edit Siswa" : "Tambah Siswa"}</DialogTitle></DialogHeader>
          {siswaModal && (
            <div className="space-y-3">
              <Input value={siswaModal.nis} onChange={(e) => setSiswaModal({ ...siswaModal, nis: e.target.value })} placeholder="NIS" />
              <Input value={siswaModal.nisn || ""} onChange={(e) => setSiswaModal({ ...siswaModal, nisn: e.target.value })} placeholder="NISN" />
              <Input value={siswaModal.nama} onChange={(e) => setSiswaModal({ ...siswaModal, nama: e.target.value })} placeholder="Nama Lengkap" />
              <Input type="date" value={siswaModal.tanggalLahir || ""} onChange={(e) => setSiswaModal({ ...siswaModal, tanggalLahir: e.target.value })} />
              <NativeSelect value={siswaModal.kelasId || ""} onChange={(e) => setSiswaModal({ ...siswaModal, kelasId: e.target.value })}>
                <option value="">Pilih Kelas...</option>
                {classes.map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}
              </NativeSelect>
              <NativeSelect value={siswaModal.status} onChange={(e) => setSiswaModal({ ...siswaModal, status: e.target.value })}>
                <option value="AKTIF">AKTIF</option>
                <option value="LULUS">LULUS</option>
                <option value="PINDAH">PINDAH</option>
              </NativeSelect>
              <Button
                className="w-full"
                onClick={async () => {
                  const url = siswaModal.id ? `/api/master/siswa/${siswaModal.id}` : "/api/master/siswa";
                  await apiFetch(url, { method: siswaModal.id ? "PUT" : "POST", body: JSON.stringify(siswaModal) });
                  toast.success("Siswa disimpan.");
                  setSiswaModal(null);
                  refresh();
                }}
              >
                Simpan
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(remisiModal)} onOpenChange={(o) => !o && setRemisiModal(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>{remisiModal?.id ? "Ubah Master Remisi" : "Tambah Master Remisi"}</DialogTitle></DialogHeader>
          {remisiModal && (
            <div className="space-y-3">
              <Input value={remisiModal.nama} onChange={(e) => setRemisiModal({ ...remisiModal, nama: e.target.value })} placeholder="Nama Remisi" />
              <NativeSelect value={remisiModal.jenis} onChange={(e) => setRemisiModal({ ...remisiModal, jenis: e.target.value })}>
                <option value="KONDISIONAL">KONDISIONAL</option>
                <option value="OTOMATIS">OTOMATIS</option>
              </NativeSelect>
              <NativeSelect value={remisiModal.tipePengurangan} onChange={(e) => setRemisiModal({ ...remisiModal, tipePengurangan: e.target.value })}>
                <option value="POIN_TETAP">Poin Tetap</option>
                <option value="PERSENTASE">Persentase (%)</option>
              </NativeSelect>
              {remisiModal.tipePengurangan === "POIN_TETAP" ? (
                <Input type="number" value={remisiModal.poinPengurangan} onChange={(e) => setRemisiModal({ ...remisiModal, poinPengurangan: Number(e.target.value) })} placeholder="Jumlah Poin" />
              ) : (
                <Input type="number" value={remisiModal.persentasePengurangan} onChange={(e) => setRemisiModal({ ...remisiModal, persentasePengurangan: Number(e.target.value) })} placeholder="Persentase (1-100)" />
              )}
              {remisiModal.jenis === "OTOMATIS" && (
                <Input type="number" value={remisiModal.hariTanpaPelanggaran} onChange={(e) => setRemisiModal({ ...remisiModal, hariTanpaPelanggaran: Number(e.target.value) })} placeholder="Masa bersih (hari)" />
              )}
              <Button
                className="w-full"
                onClick={async () => {
                  const url = remisiModal.id ? `/api/master/remisi/${remisiModal.id}` : "/api/master/remisi";
                  await apiFetch(url, { method: remisiModal.id ? "PUT" : "POST", body: JSON.stringify(remisiModal) });
                  toast.success("Aturan remisi disimpan.");
                  setRemisiModal(null);
                  refresh();
                }}
              >
                Simpan
              </Button>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
