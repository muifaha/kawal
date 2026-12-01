import { useState } from "react";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { readFileAsDataURL } from "@/lib/utils";
import { ErrorBanner, LoadingRows, PageHeader } from "@/components/kawal/StateViews";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export function PengaturanPage() {
  const { section = "hari-libur" } = useParams<{ section?: string }>();
  const { selectedTaId } = useApp();
  const qc = useQueryClient();
  const [liburForm, setLiburForm] = useState({ tanggal: "", keterangan: "", jenjang: "ALL" });
  const [settingsForm, setSettingsForm] = useState<Record<string, string> | null>(null);

  const query = useQuery({
    queryKey: ["master-overview", selectedTaId],
    queryFn: async () => {
      const res = await apiFetch<any>(`/api/master/overview?tahunAjaranId=${encodeURIComponent(selectedTaId)}`);
      if (!settingsForm && res.settings) setSettingsForm(res.settings);
      return res;
    },
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["master-overview"] });

  const saveSettingsMut = useMutation({
    mutationFn: (payload: Record<string, string>) =>
      apiFetch("/api/master/settings", { method: "PUT", body: JSON.stringify(payload) }),
    onSuccess: () => {
      toast.success("Pengaturan instansi berhasil disimpan.");
      refresh();
    },
    onError: (e: any) => toast.error(e.message),
  });

  if (query.isLoading) return <LoadingRows count={4} />;
  if (query.error) return <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />;

  const d = query.data || {};
  const activeSettings = settingsForm || d.settings || {};

  if (section === "instansi") {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Pengaturan Instansi"
          description="Kelola identitas sekolah, kepala sekolah dan waka, ambang poin, aturan libur mingguan, logo, dan kop surat."
        />
        <Card>
          <CardHeader><CardTitle>Identitas Sekolah, Ambang Poin & Akses</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                ["school_name", "Nama Sekolah"],
                ["school_city", "Kota"],
                ["school_address", "Alamat Sekolah"],
                ["waka_name", "Nama Waka Kesiswaan"],
                ["waka_nip", "NIP Waka Kesiswaan"],
                ["kepsek_name", "Nama Kepala Sekolah"],
                ["kepsek_nip", "NIP Kepala Sekolah"],
                ["threshold_1", "Ambang Poin 1"],
                ["threshold_2", "Ambang Poin 2"],
                ["threshold_3", "Ambang Poin 3"],
                ["print_paper_size", "Ukuran Kertas Cetak (A4/F4)"],
              ].map(([key, label]) => (
                <div key={key} className="space-y-1">
                  <Label htmlFor={`set-${key}`}>{label}</Label>
                  <Input
                    id={`set-${key}`}
                    value={activeSettings[key] || ""}
                    onChange={(e) => setSettingsForm({ ...activeSettings, [key]: e.target.value })}
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-border">
              <div className="flex items-center justify-between rounded-md border border-border p-3">
                <span className="text-sm">Libur Hari Sabtu</span>
                <Switch
                  checked={activeSettings.libur_sabtu === "true"}
                  onCheckedChange={(v) => setSettingsForm({ ...activeSettings, libur_sabtu: String(v) })}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border border-border p-3">
                <span className="text-sm">Libur Hari Minggu</span>
                <Switch
                  checked={activeSettings.libur_minggu !== "false"}
                  onCheckedChange={(v) => setSettingsForm({ ...activeSettings, libur_minggu: String(v) })}
                />
              </div>
              <div className="flex items-center justify-between rounded-md border border-border p-3">
                <span className="text-sm">Batasi Login Sekretaris (2 Perangkat)</span>
                <Switch
                  checked={activeSettings.limit_sekretaris_login !== "false"}
                  onCheckedChange={(v) => setSettingsForm({ ...activeSettings, limit_sekretaris_login: String(v) })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              {[["school_logo", "Logo Sekolah"], ["school_header", "Kop Surat Cetak"]].map(([key, lbl]) => (
                <div key={key} className="space-y-1.5">
                  <Label>{lbl}</Label>
                  {activeSettings[key] && <img src={activeSettings[key]} alt={lbl} className="h-16 object-contain border border-border rounded p-1" />}
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      if (f) setSettingsForm({ ...activeSettings, [key]: await readFileAsDataURL(f) });
                    }}
                    className="text-xs"
                  />
                </div>
              ))}
            </div>

            <Button onClick={() => saveSettingsMut.mutate(activeSettings)} disabled={saveSettingsMut.isPending}>
              <Save className="h-4 w-4" />
              <span>Simpan Pengaturan</span>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Hari Libur Sekolah"
        description="Kelola daftar tanggal libur nasional dan libur khusus per jenjang kelas."
      />
      <Card>
        <CardHeader><CardTitle>Tambah & Daftar Hari Libur</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Input type="date" value={liburForm.tanggal} onChange={(e) => setLiburForm((p) => ({ ...p, tanggal: e.target.value }))} />
            <Input value={liburForm.keterangan} onChange={(e) => setLiburForm((p) => ({ ...p, keterangan: e.target.value }))} placeholder="Keterangan libur" />
            <div className="flex gap-1">
              <NativeSelect value={liburForm.jenjang} onChange={(e) => setLiburForm((p) => ({ ...p, jenjang: e.target.value }))} aria-label="Jenjang hari libur">
                <option value="ALL">Semua</option>
                <option value="X">Kelas X</option>
                <option value="XI">Kelas XI</option>
                <option value="XII">Kelas XII</option>
              </NativeSelect>
              <Button
                size="sm"
                onClick={async () => {
                  await apiFetch("/api/master/libur", { method: "POST", body: JSON.stringify(liburForm) });
                  toast.success("Hari libur ditambahkan.");
                  setLiburForm({ tanggal: "", keterangan: "", jenjang: "ALL" });
                  refresh();
                }}
              >
                Simpan
              </Button>
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Keterangan</TableHead>
                  <TableHead>Jenjang</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(d.holidays || []).map((hl: any) => (
                  <TableRow key={hl.id}>
                    <TableCell className="font-medium tabular-nums">{hl.tanggal}</TableCell>
                    <TableCell>{hl.keterangan}</TableCell>
                    <TableCell><Badge variant="outline">{hl.jenjang}</Badge></TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Hapus hari libur ${hl.keterangan}`}
                        onClick={async () => {
                          await apiFetch(`/api/master/libur/${hl.id}`, { method: "DELETE" });
                          refresh();
                        }}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
