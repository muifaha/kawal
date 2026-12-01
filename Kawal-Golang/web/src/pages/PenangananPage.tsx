import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Printer, CheckCircle2, FileUp } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatDateTimeIndo, formatPoin, readFileAsDataURL } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { StudentPicker, type StudentOption } from "@/components/kawal/StudentPicker";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export function PenangananPage() {
  const { user, settings } = useApp();
  const qc = useQueryClient();

  const [openAdd, setOpenAdd] = useState(false);
  const [student, setStudent] = useState<StudentOption | null>(null);
  const [kasus, setKasus] = useState("");
  const [solusi, setSolusi] = useState("");
  const [bukti, setBukti] = useState<string[]>([]);
  const [targetSummons, setTargetSummons] = useState<any | null>(null);
  const [printItem, setPrintItem] = useState<any | null>(null);

  const pemQuery = useQuery({
    queryKey: ["pemanggilan"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/pemanggilan"),
  });

  const penQuery = useQuery({
    queryKey: ["penanganan"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/penanganan"),
  });

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/penanganan", {
        method: "POST",
        body: JSON.stringify({
          siswaId: targetSummons ? targetSummons.siswaId : student?.id,
          kasus,
          solusi,
          buktiBase64: bukti,
          summonsId: targetSummons?.id,
          thresholdPoints: targetSummons?.thresholdPoints,
        }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpenAdd(false);
      setTargetSummons(null);
      setStudent(null);
      setKasus("");
      setSolusi("");
      setBukti([]);
      qc.invalidateQueries({ queryKey: ["penanganan"] });
      qc.invalidateQueries({ queryKey: ["pemanggilan"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const resolveMut = useMutation({
    mutationFn: ({ id, suratBase64 }: { id: string; suratBase64: string }) =>
      apiFetch<{ message: string }>(`/api/pemanggilan/${id}/resolve`, {
        method: "POST",
        body: JSON.stringify({ suratBase64 }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ["pemanggilan"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const canEdit = user?.role === "BK" || user?.role === "WAKA";

  return (
    <div className="space-y-4">
      <PageHeader
        title="Pemanggilan & Penanganan Siswa"
        description="Kelola pemanggilan orang tua akibat ambang poin (25/50/75) dan catat tindak lanjut penanganan kasus."
        actions={
          canEdit && (
            <Button
              size="sm"
              onClick={() => {
                setTargetSummons(null);
                setOpenAdd(true);
              }}
            >
              <Plus className="h-4 w-4" />
              <span>Catat Penanganan</span>
            </Button>
          )
        }
      />

      <Tabs defaultValue="pemanggilan">
        <TabsList className="no-print">
          <TabsTrigger value="pemanggilan">Pemanggilan Orang Tua ({(pemQuery.data?.data || []).length})</TabsTrigger>
          <TabsTrigger value="penanganan">Log Penanganan Kasus ({(penQuery.data?.data || []).length})</TabsTrigger>
        </TabsList>

        <TabsContent value="pemanggilan">
          {pemQuery.isLoading ? (
            <LoadingRows count={4} />
          ) : pemQuery.error ? (
            <ErrorBanner message={(pemQuery.error as Error).message} onRetry={() => pemQuery.refetch()} />
          ) : (pemQuery.data?.data || []).length === 0 ? (
            <EmptyState title="Belum ada tiket pemanggilan siswa" />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(pemQuery.data?.data || []).map((pm) => (
                <Card key={pm.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <CardTitle>{pm.siswaNama}</CardTitle>
                        <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
                          NIS {pm.siswaNis} • {pm.kelasNama} • Poin saat ini: {formatPoin(pm.netPoin)}
                        </p>
                      </div>
                      <Badge variant={pm.status === "SELESAI" ? "default" : "outline"}>
                        {pm.status === "SELESAI" ? "Selesai" : `Ambang ${pm.thresholdPoints}`}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-xs">
                    <div className="text-muted-foreground">Dibuat: {formatDateTimeIndo(pm.createdAt)}</div>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="outline" onClick={() => setPrintItem(pm)}>
                        <Printer className="h-3.5 w-3.5" />
                        <span>Cetak Surat Panggilan</span>
                      </Button>
                      {pm.suratPerjanjian && (
                        <a href={pm.suratPerjanjian} target="_blank" rel="noreferrer" className="inline-flex items-center px-2.5 py-1.5 rounded-md border border-border hover:bg-accent">
                          Lihat Surat Perjanjian
                        </a>
                      )}
                      {canEdit && pm.status !== "SELESAI" && (
                        <>
                          <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent">
                            <FileUp className="h-3.5 w-3.5" />
                            <span>Unggah Perjanjian & Selesai</span>
                            <input
                              type="file"
                              accept="image/*,application/pdf"
                              className="sr-only"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                const dataUrl = await readFileAsDataURL(f);
                                resolveMut.mutate({ id: pm.id, suratBase64: dataUrl });
                              }}
                            />
                          </label>
                          <Button
                            size="sm"
                            onClick={() => {
                              setTargetSummons(pm);
                              setKasus(`Pemanggilan Ambang ${pm.thresholdPoints} Poin`);
                              setOpenAdd(true);
                            }}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>Tindak Lanjut</span>
                          </Button>
                        </>
                      )}
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="penanganan">
          {penQuery.isLoading ? (
            <LoadingRows count={4} />
          ) : penQuery.error ? (
            <ErrorBanner message={(penQuery.error as Error).message} onRetry={() => penQuery.refetch()} />
          ) : (penQuery.data?.data || []).length === 0 ? (
            <EmptyState title="Belum ada riwayat penanganan kasus" />
          ) : (
            <div className="space-y-3">
              {(penQuery.data?.data || []).map((ps) => (
                <Card key={ps.id}>
                  <CardContent className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-sm">
                        {ps.siswaNama} <span className="text-xs font-normal text-muted-foreground">({ps.kelasNama})</span>
                      </div>
                      <span className="text-xs text-muted-foreground">
                        Petugas: {ps.petugasNama} • {formatDateTimeIndo(ps.tanggal)}
                      </span>
                    </div>
                    <div className="text-sm"><strong>Kasus:</strong> {ps.kasus}</div>
                    <div className="text-sm text-muted-foreground"><strong>Solusi:</strong> {ps.solusi}</div>
                    {(ps.bukti || []).length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {ps.bukti.map((b: string, i: number) => (
                          <a key={i} href={b} target="_blank" rel="noreferrer" className="text-xs underline underline-offset-4">
                            Lampiran {i + 1}
                          </a>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Form Penanganan */}
      <Dialog open={openAdd} onOpenChange={setOpenAdd}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Penanganan Siswa</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {targetSummons ? (
              <div className="rounded-md border border-border p-3 text-sm">
                <strong>{targetSummons.siswaNama}</strong> ({targetSummons.kelasNama}) - Ambang {targetSummons.thresholdPoints} Poin
              </div>
            ) : (
              <StudentPicker selectedIds={student ? [student.id] : []} onSelect={(a) => setStudent(a[0] || null)} />
            )}
            <div className="space-y-1.5">
              <Label htmlFor="pen-kasus">Masalah / Kasus</Label>
              <Textarea id="pen-kasus" value={kasus} onChange={(e) => setKasus(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pen-solusi">Solusi & Tindak Lanjut</Label>
              <Textarea id="pen-solusi" value={solusi} onChange={(e) => setSolusi(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pen-bukti">Dokumen / Foto Surat Perjanjian</Label>
              <input
                id="pen-bukti"
                type="file"
                accept="image/*,application/pdf"
                multiple
                onChange={async (e) => {
                  const files = e.target.files;
                  if (!files) return;
                  const arr: string[] = [];
                  for (const f of Array.from(files).slice(0, 3)) arr.push(await readFileAsDataURL(f));
                  setBukti(arr);
                }}
                className="text-xs"
              />
            </div>
            <Button
              className="w-full"
              onClick={() => saveMut.mutate()}
              disabled={saveMut.isPending || (!targetSummons && !student) || !kasus.trim() || !solusi.trim()}
            >
              {saveMut.isPending ? "Menyimpan..." : "Simpan Penanganan"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Print Summons Letter Modal */}
      <Dialog open={Boolean(printItem)} onOpenChange={(o) => !o && setPrintItem(null)}>
        <DialogContent className="max-w-2xl">
          <DialogHeader className="no-print">
            <DialogTitle>Pratinjau Surat Pemanggilan Orang Tua</DialogTitle>
          </DialogHeader>
          {printItem && (
            <div className="print-container space-y-4 text-sm text-black bg-white p-6 rounded border">
              {settings.schoolHeader && (
                <img src={settings.schoolHeader} alt="Kop Surat" className="w-full max-h-28 object-contain" />
              )}
              <div className="text-center font-bold underline text-base">SURAT PEMANGGILAN ORANG TUA / WALI</div>
              <p>
                Dengan hormat, kami mengharapkan kehadiran Bapak/Ibu Orang Tua/Wali dari peserta didik:
              </p>
              <div className="pl-4 space-y-1">
                <div>Nama Siswa : <strong>{printItem.siswaNama}</strong></div>
                <div>NIS : {printItem.siswaNis}</div>
                <div>Kelas : {printItem.kelasNama}</div>
                <div>Akumulasi Poin : <strong>{formatPoin(printItem.netPoin)} Poin</strong> (Mencapai ambang {printItem.thresholdPoints} poin)</div>
              </div>
              <p>
                Untuk hadir ke Ruang Bimbingan Konseling {settings.schoolName || "SMAN 6 Tangerang"} guna pembinaan dan koordinasi tindak lanjut tata tertib siswa.
              </p>
              <div className="flex justify-end pt-6">
                <div className="text-center">
                  <div>{settings.schoolCity || "Tangerang"}, ....................</div>
                  <div className="mt-1">Guru BK / Waka Kesiswaan</div>
                  <div className="h-16" />
                  <div className="font-semibold underline">__________________________</div>
                </div>
              </div>
              <div className="no-print flex justify-end">
                <Button onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  <span>Cetak Surat</span>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
