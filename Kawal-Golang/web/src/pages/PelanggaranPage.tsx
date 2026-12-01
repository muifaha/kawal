import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, ImagePlus, Send, X } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { cn, formatPoin, readFileAsDataURL, TIER_META } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner } from "@/components/kawal/StateViews";
import { StudentPicker, type StudentOption } from "@/components/kawal/StudentPicker";
import { PoinMeter } from "@/components/kawal/PoinMeter";
import { TierBadge } from "@/components/kawal/StatusBadge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";

export function PelanggaranPage() {
  const qc = useQueryClient();
  const [selectedStudents, setSelectedStudents] = useState<StudentOption[]>([]);
  const [selectedTier, setSelectedTier] = useState<string>("ALL");
  const [selectedKategoriId, setSelectedKategoriId] = useState<string>("");
  const [selectedDetailId, setSelectedDetailId] = useState<string>("");
  const [searchItem, setSearchItem] = useState("");
  const [notes, setNotes] = useState("");
  const [photos, setPhotos] = useState<string[]>([]);
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());

  const optQuery = useQuery({
    queryKey: ["violation-options"],
    queryFn: () => apiFetch<{ tiers: any[]; categories: any[]; details: any[] }>("/api/pelanggaran/options"),
  });

  const submitMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/pelanggaran", {
        method: "POST",
        body: JSON.stringify({
          studentIds: selectedStudents.map((s) => s.id),
          detailPelanggaranId: selectedDetailId,
          notes,
          buktiBase64: photos,
          idempotencyKey: idemKey,
        }),
      }),
    onSuccess: (res) => {
      toast.success(res.message || "Laporan pelanggaran berhasil dikirim.");
      setSelectedStudents([]);
      setSelectedDetailId("");
      setNotes("");
      setPhotos([]);
      setIdemKey(crypto.randomUUID());
      qc.invalidateQueries({ queryKey: ["violations"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err: any) => toast.error(err.message || "Gagal mengirim laporan."),
  });

  const details = optQuery.data?.details || [];
  const categories = optQuery.data?.categories || [];

  // Filter details by tier and search
  const tierFiltered = useMemo(() => {
    return details.filter((d) => {
      if (selectedTier !== "ALL" && d.tingkat !== selectedTier) return false;
      if (searchItem.trim() && !d.nama.toLowerCase().includes(searchItem.toLowerCase()) && !d.kategoriNama.toLowerCase().includes(searchItem.toLowerCase())) {
        return false;
      }
      return true;
    });
  }, [details, selectedTier, searchItem]);

  // Available categories within selected tier
  const availableCategories = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const d of tierFiltered) {
      counts[d.kategoriId] = (counts[d.kategoriId] || 0) + 1;
    }
    return categories
      .filter((c) => counts[c.id] > 0)
      .map((c) => ({ ...c, count: counts[c.id] }));
  }, [categories, tierFiltered]);

  const activeCategoryId = useMemo(() => {
    if (selectedKategoriId && availableCategories.some((c) => c.id === selectedKategoriId)) {
      return selectedKategoriId;
    }
    return availableCategories[0]?.id || "";
  }, [selectedKategoriId, availableCategories]);

  // Group items by point value within active category
  const groupedByPoint = useMemo(() => {
    const items = tierFiltered.filter((d) => !activeCategoryId || d.kategoriId === activeCategoryId);
    const groups: Record<number, any[]> = {};
    for (const it of items) {
      groups[it.poin] = groups[it.poin] || [];
      groups[it.poin].push(it);
    }
    return Object.entries(groups)
      .map(([pt, arr]) => ({ poin: Number(pt), items: arr }))
      .sort((a, b) => a.poin - b.poin);
  }, [tierFiltered, activeCategoryId]);

  const selectedDetail = details.find((d) => d.id === selectedDetailId);

  const handlePhotoUpload = async (files: FileList | null) => {
    if (!files) return;
    const loaded: string[] = [];
    for (const f of Array.from(files).slice(0, 4 - photos.length)) {
      const url = await readFileAsDataURL(f);
      loaded.push(url);
    }
    setPhotos((prev) => [...prev, ...loaded]);
  };

  if (optQuery.isLoading) return <LoadingRows count={6} />;
  if (optQuery.error) return <ErrorBanner message={(optQuery.error as Error).message} onRetry={() => optQuery.refetch()} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Lapor Pelanggaran Siswa"
        description="Pilih siswa, lalu pilih pelanggaran secara bertahap berdasarkan tingkatan, kategori, dan bobot poin."
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Step 1: Student Picker */}
        <div className="lg:col-span-5 order-1 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>1. Pilih Siswa</CardTitle>
              <CardDescription>Bisa memilih lebih dari satu siswa untuk pelanggaran bersama</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <StudentPicker
                multiple
                selectedIds={selectedStudents.map((s) => s.id)}
                onSelect={setSelectedStudents}
              />

              {selectedStudents.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border">
                  <div className="text-xs font-medium text-muted-foreground">
                    Siswa terpilih ({selectedStudents.length}):
                  </div>
                  <div className="space-y-2">
                    {selectedStudents.map((st) => {
                      const nextPoin = st.netPoin + (selectedDetail?.poin || 0);
                      return (
                        <div key={st.id} className="rounded-md border border-border p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-sm">
                            <span className="font-medium truncate">
                              {st.nama} <span className="text-xs text-muted-foreground">({st.kelasNama})</span>
                            </span>
                            <button
                              type="button"
                              aria-label={`Hapus ${st.nama}`}
                              onClick={() => setSelectedStudents((prev) => prev.filter((x) => x.id !== st.id))}
                              className="text-muted-foreground hover:text-foreground"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          </div>
                          <PoinMeter poin={nextPoin} compact />
                          {selectedDetail && (
                            <div className="text-xs text-muted-foreground tabular-nums">
                              Simulasi poin: {formatPoin(st.netPoin)} + {formatPoin(selectedDetail.poin)} ={" "}
                              <strong className="text-foreground">{formatPoin(nextPoin)} Poin</strong>
                              {st.netPoin < 25 && nextPoin >= 25 && " (Melewati ambang 25)"}
                              {st.netPoin < 50 && nextPoin >= 50 && " (Melewati ambang 50)"}
                              {st.netPoin < 75 && nextPoin >= 75 && " (Melewati ambang 75)"}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Step 4: Notes & Submit (below Step 2/3 on mobile, left col on desktop) */}
        <div className="lg:col-span-5 lg:col-start-1 order-3 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>4. Catatan & Bukti Foto</CardTitle>
              <CardDescription>Lampirkan kronologi singkat atau foto bukti jika ada</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="violation-notes">Catatan Tambahan (Opsional)</Label>
                <Textarea
                  id="violation-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Contoh: Tidak memakai dasi saat apel pagi di lapangan..."
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="violation-photos">Bukti Foto (Maks. 4)</Label>
                <div className="flex flex-wrap gap-2">
                  {photos.map((p, idx) => (
                    <div key={idx} className="relative h-16 w-16 rounded-md border border-border overflow-hidden">
                      <img src={p} alt={`Bukti ${idx + 1}`} className="h-full w-full object-cover" />
                      <button
                        type="button"
                        aria-label={`Hapus foto ${idx + 1}`}
                        onClick={() => setPhotos((prev) => prev.filter((_, i) => i !== idx))}
                        className="absolute right-0.5 top-0.5 rounded bg-background/80 p-0.5"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  {photos.length < 4 && (
                    <label
                      htmlFor="violation-photos"
                      className="flex h-16 w-16 cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-border text-muted-foreground hover:bg-accent"
                    >
                      <ImagePlus className="h-4 w-4" />
                      <span className="text-[10px] mt-1">Tambah</span>
                      <input
                        id="violation-photos"
                        type="file"
                        accept="image/*"
                        multiple
                        className="sr-only"
                        onChange={(e) => handlePhotoUpload(e.target.files)}
                      />
                    </label>
                  )}
                </div>
              </div>

              {selectedDetail && (
                <Alert>
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="text-xs space-y-1">
                      <div className="font-semibold">{selectedDetail.nama}</div>
                      <div>
                        Kategori: {selectedDetail.kategoriNama} • Bobot: <strong>+{formatPoin(selectedDetail.poin)} Poin</strong>
                      </div>
                    </div>
                  </div>
                </Alert>
              )}

              <Button
                className="w-full h-11"
                disabled={selectedStudents.length === 0 || !selectedDetailId || submitMutation.isPending}
                onClick={() => submitMutation.mutate()}
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{submitMutation.isPending ? "Mengirim Laporan..." : "Kirim Laporan Pelanggaran"}</span>
              </Button>
            </CardContent>
          </Card>
        </div>

        {/* Right Column: Step 2 & 3 Tiered Violation Selector */}
        <div className="lg:col-span-7 lg:col-start-6 lg:row-start-1 lg:row-span-2 order-2 space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>2. Pilih Tingkatan Pelanggaran</CardTitle>
              <CardDescription>Filter bertahap berdasarkan berat ringannya pelanggaran</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTier("ALL");
                    setSelectedDetailId("");
                  }}
                  className={cn(
                    "rounded-md border p-3 text-left transition-colors",
                    selectedTier === "ALL" ? "border-primary bg-accent" : "border-border hover:bg-accent/50"
                  )}
                >
                  <div className="text-sm font-semibold">Semua Tingkatan</div>
                  <div className="text-xs text-muted-foreground">Tampilkan seluruh item aktif ({details.length})</div>
                </button>
                {Object.entries(TIER_META).map(([kode, meta]) => {
                  const count = details.filter((d) => d.tingkat === kode).length;
                  const active = selectedTier === kode;
                  return (
                    <button
                      key={kode}
                      type="button"
                      onClick={() => {
                        setSelectedTier(kode);
                        setSelectedDetailId("");
                      }}
                      className={cn(
                        "rounded-md border p-3 text-left transition-colors",
                        active ? "border-primary bg-accent" : "border-border hover:bg-accent/50"
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold">{meta.label}</span>
                        <Badge variant="outline" className={cn("text-[11px] tabular-nums whitespace-nowrap shrink-0", meta.badgeClass)}>
                          {meta.range}
                        </Badge>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">{meta.desc} ({count} item)</div>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-border space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold">3. Pilih Kategori & Daftar Poin Pelanggaran</h3>
                  <Input
                    value={searchItem}
                    onChange={(e) => setSearchItem(e.target.value)}
                    placeholder="Cari nama pelanggaran..."
                    className="sm:w-64"
                    aria-label="Cari item pelanggaran"
                  />
                </div>

                {/* Category Chips */}
                <div className="flex flex-wrap gap-1.5">
                  {availableCategories.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedKategoriId(c.id)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors",
                        activeCategoryId === c.id
                          ? "bg-primary text-primary-foreground border-primary"
                          : "bg-background border-border text-muted-foreground hover:bg-accent hover:text-foreground"
                      )}
                    >
                      <span>{c.nama}</span>
                      <span className="opacity-75 tabular-nums">({c.count})</span>
                    </button>
                  ))}
                </div>

                {/* Stepped Point Sub-Tiers */}
                <div className="space-y-4 max-h-[540px] overflow-y-auto pr-1">
                  {groupedByPoint.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                      Tidak ada item pelanggaran pada kombinasi tingkatan dan kategori ini.
                    </div>
                  ) : (
                    groupedByPoint.map((grp) => (
                      <div key={grp.poin} className="space-y-1.5">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                            Bobot +{formatPoin(grp.poin)} Poin
                          </span>
                        </div>
                        <div className="rounded-md border border-border divide-y divide-border bg-background">
                          {grp.items.map((it) => {
                            const selected = selectedDetailId === it.id;
                            return (
                              <button
                                key={it.id}
                                type="button"
                                onClick={() => setSelectedDetailId(it.id)}
                                className={cn(
                                  "w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left text-sm transition-colors hover:bg-accent",
                                  selected && "bg-accent"
                                )}
                              >
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <div className="mt-0.5 shrink-0">
                                    {selected ? (
                                      <CheckCircle2 className="h-4 w-4 text-primary" />
                                    ) : (
                                      <div className="h-4 w-4 rounded-full border border-input" />
                                    )}
                                  </div>
                                  <span className={cn("leading-snug", selected && "font-medium")}>{it.nama}</span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <TierBadge tingkat={it.tingkat} />
                                  <Badge variant="secondary" className="tabular-nums">
                                    +{formatPoin(it.poin)}
                                  </Badge>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
