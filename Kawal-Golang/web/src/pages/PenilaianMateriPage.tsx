import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Save, Trash2 } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { todayWibStr } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function MateriPage() {
  const qc = useQueryClient();
  const [mapelId, setMapelId] = useState("");
  const [tingkat, setTingkat] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ id: "", mapelId: "", tingkatKelas: "X", semester: 1, materi: "", kodeTp: "", deskripsi: "" });

  const ctxQuery = useQuery({
    queryKey: ["penilaian-context"],
    queryFn: () => apiFetch<{ classes: any[]; mapels: any[] }>("/api/penilaian/context"),
  });

  const tpQuery = useQuery({
    queryKey: ["tp-list", mapelId, tingkat],
    queryFn: () => apiFetch<{ data: any[] }>(`/api/tp?mapelId=${encodeURIComponent(mapelId)}&tingkat=${encodeURIComponent(tingkat)}`),
  });

  const saveMut = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/tp", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpen(false);
      setForm({ id: "", mapelId: mapelId || "", tingkatKelas: "X", semester: 1, materi: "", kodeTp: "", deskripsi: "" });
      qc.invalidateQueries({ queryKey: ["tp-list"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/tp/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Tujuan Pembelajaran dihapus.");
      qc.invalidateQueries({ queryKey: ["tp-list"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Manajemen Materi & Tujuan Pembelajaran (TP)"
        description="Kelola lingkup materi dan kode TP per mata pelajaran, jenjang, dan semester."
        actions={
          <Button
            size="sm"
            onClick={() => {
              setForm({
                id: "",
                mapelId: ctxQuery.data?.mapels?.[0]?.id || "",
                tingkatKelas: "X",
                semester: 1,
                materi: "",
                kodeTp: "",
                deskripsi: "",
              });
              setOpen(true);
            }}
          >
            <Plus className="h-4 w-4" />
            <span>Tambah TP</span>
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2">
        <NativeSelect className="w-52" value={mapelId} onChange={(e) => setMapelId(e.target.value)} aria-label="Filter mata pelajaran">
          <option value="">Semua Mata Pelajaran</option>
          {(ctxQuery.data?.mapels || []).map((m) => (
            <option key={m.id} value={m.id}>{m.nama}</option>
          ))}
        </NativeSelect>
        <NativeSelect className="w-36" value={tingkat} onChange={(e) => setTingkat(e.target.value)} aria-label="Filter tingkat">
          <option value="">Semua Tingkat</option>
          <option value="X">Kelas X</option>
          <option value="XI">Kelas XI</option>
          <option value="XII">Kelas XII</option>
        </NativeSelect>
      </div>

      {tpQuery.isLoading ? (
        <LoadingRows count={5} />
      ) : tpQuery.error ? (
        <ErrorBanner message={(tpQuery.error as Error).message} onRetry={() => tpQuery.refetch()} />
      ) : (tpQuery.data?.data || []).length === 0 ? (
        <EmptyState title="Belum ada Tujuan Pembelajaran" />
      ) : (
        <div className="rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Kode TP</TableHead>
                <TableHead>Mapel & Tingkat</TableHead>
                <TableHead>Lingkup Materi</TableHead>
                <TableHead>Deskripsi</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(tpQuery.data?.data || []).map((tp) => (
                <TableRow key={tp.id}>
                  <TableCell className="font-semibold tabular-nums">{tp.kodeTp}</TableCell>
                  <TableCell>
                    <div className="text-sm">{tp.mapelNama}</div>
                    <Badge variant="outline" className="text-[10px]">
                      Kelas {tp.tingkatKelas} • Smt {tp.semester}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-medium text-sm">{tp.materi}</TableCell>
                  <TableCell className="text-xs text-muted-foreground max-w-md">{tp.deskripsi || "-"}</TableCell>
                  <TableCell className="text-right">
                    <Button size="icon" variant="ghost" onClick={() => delMut.mutate(tp.id)} aria-label={`Hapus ${tp.kodeTp}`}>
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Tujuan Pembelajaran</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Mata Pelajaran</Label>
              <NativeSelect value={form.mapelId} onChange={(e) => setForm((p) => ({ ...p, mapelId: e.target.value }))}>
                {(ctxQuery.data?.mapels || []).map((m) => <option key={m.id} value={m.id}>{m.nama}</option>)}
              </NativeSelect>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <NativeSelect value={form.tingkatKelas} onChange={(e) => setForm((p) => ({ ...p, tingkatKelas: e.target.value }))}>
                <option value="X">Kelas X</option>
                <option value="XI">Kelas XI</option>
                <option value="XII">Kelas XII</option>
              </NativeSelect>
              <NativeSelect value={String(form.semester)} onChange={(e) => setForm((p) => ({ ...p, semester: Number(e.target.value) }))}>
                <option value="1">Semester 1 (Ganjil)</option>
                <option value="2">Semester 2 (Genap)</option>
              </NativeSelect>
            </div>
            <Input value={form.kodeTp} onChange={(e) => setForm((p) => ({ ...p, kodeTp: e.target.value }))} placeholder="Kode TP (cth: TP.10.1)" />
            <Input value={form.materi} onChange={(e) => setForm((p) => ({ ...p, materi: e.target.value }))} placeholder="Lingkup Materi" />
            <Textarea value={form.deskripsi} onChange={(e) => setForm((p) => ({ ...p, deskripsi: e.target.value }))} placeholder="Deskripsi capaian pembelajaran..." />
            <Button className="w-full" onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>Simpan TP</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function PenilaianPage() {
  const qc = useQueryClient();
  const [kelasId, setKelasId] = useState("");
  const [mapelId, setMapelId] = useState("");
  const [activeId, setActiveId] = useState("");
  const [scores, setScores] = useState<Record<string, string>>({});
  const [openAdd, setOpenAdd] = useState(false);
  const [form, setForm] = useState({ namaPenilaian: "", jenisPenilaian: "FORMATIF", tpCode: "", tanggal: todayWibStr(), deskripsi: "" });

  const ctxQuery = useQuery({
    queryKey: ["penilaian-context"],
    queryFn: () => apiFetch<{ classes: any[]; mapels: any[] }>("/api/penilaian/context"),
  });

  useEffect(() => {
    if (!kelasId && ctxQuery.data?.classes?.length) setKelasId(ctxQuery.data.classes[0].id);
    if (!mapelId && ctxQuery.data?.mapels?.length) setMapelId(ctxQuery.data.mapels[0].id);
  }, [ctxQuery.data, kelasId, mapelId]);

  const listQuery = useQuery({
    queryKey: ["penilaian-list", kelasId, mapelId],
    enabled: Boolean(kelasId && mapelId),
    queryFn: () => apiFetch<{ data: any[] }>(`/api/penilaian?kelasId=${encodeURIComponent(kelasId)}&mapelId=${encodeURIComponent(mapelId)}`),
  });

  const detailQuery = useQuery({
    queryKey: ["penilaian-scores", activeId],
    enabled: Boolean(activeId),
    queryFn: () => apiFetch<{ namaPenilaian: string; jenisPenilaian: string; students: any[] }>(`/api/penilaian/${activeId}/scores`),
  });

  useEffect(() => {
    if (detailQuery.data?.students) {
      const m: Record<string, string> = {};
      for (const st of detailQuery.data.students) {
        m[st.siswaId] = st.nilai !== null && st.nilai !== undefined ? String(st.nilai) : "";
      }
      setScores(m);
    }
  }, [detailQuery.data]);

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string; message: string }>("/api/penilaian", {
        method: "POST",
        body: JSON.stringify({ ...form, kelasId, mapelId }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpenAdd(false);
      setActiveId(res.id);
      qc.invalidateQueries({ queryKey: ["penilaian-list", kelasId, mapelId] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const saveScoresMut = useMutation({
    mutationFn: () => {
      const payload = (detailQuery.data?.students || []).map((st: any) => {
        const raw = scores[st.siswaId]?.trim();
        return { siswaId: st.siswaId, nilai: raw === "" || raw === undefined ? null : Number(raw), catatan: "" };
      });
      return apiFetch<{ message: string }>(`/api/penilaian/${activeId}/scores`, {
        method: "POST",
        body: JSON.stringify({ scores: payload }),
      });
    },
    onSuccess: (res) => {
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ["penilaian-list", kelasId, mapelId] });
      qc.invalidateQueries({ queryKey: ["penilaian-scores", activeId] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Penilaian Siswa (Formatif & Sumatif)"
        description="Buat daftar penilaian kelas dan input nilai siswa secara inline dengan cepat."
        actions={
          <Button size="sm" onClick={() => setOpenAdd(true)} disabled={!kelasId || !mapelId}>
            <Plus className="h-4 w-4" />
            <span>Buat Penilaian</span>
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2">
        <NativeSelect className="w-44" value={kelasId} onChange={(e) => { setKelasId(e.target.value); setActiveId(""); }} aria-label="Pilih kelas">
          {(ctxQuery.data?.classes || []).map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}
        </NativeSelect>
        <NativeSelect className="w-56" value={mapelId} onChange={(e) => { setMapelId(e.target.value); setActiveId(""); }} aria-label="Pilih mapel">
          {(ctxQuery.data?.mapels || []).map((m) => <option key={m.id} value={m.id}>{m.nama}</option>)}
        </NativeSelect>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Card className="lg:col-span-5">
          <CardHeader><CardTitle>Daftar Penilaian</CardTitle></CardHeader>
          <CardContent>
            {listQuery.isLoading ? (
              <LoadingRows count={4} />
            ) : (listQuery.data?.data || []).length === 0 ? (
              <EmptyState title="Belum ada penilaian untuk kelas & mapel ini" />
            ) : (
              <div className="divide-y divide-border">
                {(listQuery.data?.data || []).map((pk) => (
                  <button
                    key={pk.id}
                    type="button"
                    onClick={() => setActiveId(pk.id)}
                    className={`w-full text-left p-3 hover:bg-accent transition-colors rounded ${activeId === pk.id ? "bg-accent" : ""}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-sm">{pk.namaPenilaian}</span>
                      <Badge variant="outline">{pk.jenisPenilaian}</Badge>
                    </div>
                    <div className="text-xs text-muted-foreground mt-1 tabular-nums">
                      {pk.tanggal} • Terisi {pk.filledCount}/{pk.totalSiswa} siswa {pk.tpCode ? `• ${pk.tpCode}` : ""}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>{detailQuery.data?.namaPenilaian || "Editor Nilai Siswa"}</CardTitle>
            {activeId && (
              <Button size="sm" onClick={() => saveScoresMut.mutate()} disabled={saveScoresMut.isPending}>
                <Save className="h-4 w-4" />
                <span>{saveScoresMut.isPending ? "Menyimpan..." : "Simpan Nilai"}</span>
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {!activeId ? (
              <EmptyState title="Pilih salah satu penilaian di sebelah kiri untuk mengisi nilai" />
            ) : detailQuery.isLoading ? (
              <LoadingRows count={6} />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">No</TableHead>
                    <TableHead>Siswa</TableHead>
                    <TableHead className="w-32 text-right">Nilai (0-100)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(detailQuery.data?.students || []).map((st, idx) => (
                    <TableRow key={st.siswaId}>
                      <TableCell className="text-xs text-muted-foreground tabular-nums">{idx + 1}</TableCell>
                      <TableCell>
                        <div className="text-sm font-medium">{st.nama}</div>
                        <div className="text-xs text-muted-foreground tabular-nums">NIS {st.nis}</div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          min={0}
                          max={100}
                          step="0.1"
                          aria-label={`Nilai ${st.nama}`}
                          value={scores[st.siswaId] ?? ""}
                          onChange={(e) => setScores((p) => ({ ...p, [st.siswaId]: e.target.value }))}
                          className="w-24 ml-auto text-right tabular-nums"
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>

      <Dialog open={openAdd} onOpenChange={setOpenAdd}>
        <DialogContent>
          <DialogHeader><DialogTitle>Buat Penilaian Baru</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input value={form.namaPenilaian} onChange={(e) => setForm((p) => ({ ...p, namaPenilaian: e.target.value }))} placeholder="Nama Penilaian (cth: UH 1 Bab Aljabar)" />
            <div className="grid grid-cols-2 gap-2">
              <NativeSelect value={form.jenisPenilaian} onChange={(e) => setForm((p) => ({ ...p, jenisPenilaian: e.target.value }))}>
                <option value="FORMATIF">FORMATIF</option>
                <option value="SUMATIF">SUMATIF</option>
                <option value="PTS">PTS</option>
                <option value="PAS">PAS</option>
              </NativeSelect>
              <Input type="date" value={form.tanggal} onChange={(e) => setForm((p) => ({ ...p, tanggal: e.target.value }))} />
            </div>
            <Input value={form.tpCode} onChange={(e) => setForm((p) => ({ ...p, tpCode: e.target.value }))} placeholder="Kode TP (opsional)" />
            <Button className="w-full" onClick={() => createMut.mutate()} disabled={createMut.isPending}>Simpan Penilaian</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
