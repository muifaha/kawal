import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, X, CheckCheck, Image as ImageIcon } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateTimeIndo, formatPoin } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { TierBadge, ViolationStatusBadge } from "@/components/kawal/StatusBadge";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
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

export function ApprovalPage() {
  const qc = useQueryClient();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [rejectTarget, setRejectTarget] = useState<any | null>(null);
  const [rejectNotes, setRejectNotes] = useState("");
  const [galleryPhotos, setGalleryPhotos] = useState<string[]>([]);

  const query = useQuery({
    queryKey: ["violations", "PENDING"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/pelanggaran?status=PENDING"),
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["violations"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };

  const approveOne = useMutation({
    mutationFn: (id: string) => apiFetch<{ message: string }>(`/api/approval/${id}/approve`, { method: "POST" }),
    onSuccess: (res) => {
      toast.success(res.message);
      invalidateAll();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const bulkApprove = useMutation({
    mutationFn: (ids: string[]) =>
      apiFetch<{ message: string }>("/api/approval/bulk-approve", {
        method: "POST",
        body: JSON.stringify({ reportIds: ids }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setSelectedIds([]);
      invalidateAll();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const rejectOne = useMutation({
    mutationFn: ({ id, notes }: { id: string; notes: string }) =>
      apiFetch<{ message: string }>(`/api/approval/${id}/reject`, {
        method: "POST",
        body: JSON.stringify({ notes }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setRejectTarget(null);
      setRejectNotes("");
      invalidateAll();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const items = query.data?.data || [];

  const toggleAll = () => {
    if (selectedIds.length === items.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(items.map((it) => it.id));
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Antrean Persetujuan Pelanggaran"
        description="Validasi laporan pelanggaran dari Guru, Walas, Piket, dan OSIS sebelum poin masuk ke akumulasi siswa."
        actions={
          selectedIds.length > 0 && (
            <Button size="sm" onClick={() => bulkApprove.mutate(selectedIds)} disabled={bulkApprove.isPending}>
              <CheckCheck className="h-4 w-4" />
              <span>Setujui Terpilih ({selectedIds.length})</span>
            </Button>
          )
        }
      />

      {query.isLoading ? (
        <LoadingRows count={6} />
      ) : query.error ? (
        <ErrorBanner message={(query.error as Error).message} onRetry={() => query.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title="Tidak ada laporan menunggu persetujuan"
          description="Semua laporan pelanggaran siswa telah diverifikasi oleh Guru BK."
        />
      ) : (
        <div className="rounded-lg border border-border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <input
                    type="checkbox"
                    aria-label="Pilih semua laporan"
                    checked={selectedIds.length === items.length && items.length > 0}
                    onChange={toggleAll}
                  />
                </TableHead>
                <TableHead>Siswa</TableHead>
                <TableHead>Pelanggaran & Tingkatan</TableHead>
                <TableHead>Pelapor</TableHead>
                <TableHead>Waktu</TableHead>
                <TableHead>Bukti</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((it) => (
                <TableRow key={it.id}>
                  <TableCell>
                    <input
                      type="checkbox"
                      aria-label={`Pilih laporan ${it.siswaNama}`}
                      checked={selectedIds.includes(it.id)}
                      onChange={(e) => {
                        if (e.target.checked) setSelectedIds((p) => [...p, it.id]);
                        else setSelectedIds((p) => p.filter((x) => x !== it.id));
                      }}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="font-medium">{it.siswaNama}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      NIS {it.siswaNis} • {it.kelasNama}
                    </div>
                  </TableCell>
                  <TableCell className="max-w-xs">
                    <div className="font-medium text-sm">{it.detailNama}</div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                      <TierBadge tingkat={it.tingkat} />
                      <Badge variant="secondary" className="tabular-nums">+{formatPoin(it.poin)} Poin</Badge>
                      <ViolationStatusBadge status={it.status} />
                    </div>
                    {it.notes && <p className="text-xs text-muted-foreground mt-1">{it.notes}</p>}
                  </TableCell>
                  <TableCell className="text-xs">
                    <div className="font-medium">{it.pelaporNama}</div>
                    <div className="text-muted-foreground">{it.pelaporRole}</div>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                    {formatDateTimeIndo(it.tanggal)}
                  </TableCell>
                  <TableCell>
                    {(it.bukti || []).length > 0 ? (
                      <Button variant="outline" size="sm" onClick={() => setGalleryPhotos(it.bukti)}>
                        <ImageIcon className="h-3.5 w-3.5" />
                        <span>{it.bukti.length}</span>
                      </Button>
                    ) : (
                      <span className="text-xs text-muted-foreground">-</span>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        size="sm"
                        onClick={() => approveOne.mutate(it.id)}
                        disabled={approveOne.isPending}
                        aria-label={`Setujui laporan ${it.siswaNama}`}
                      >
                        <Check className="h-3.5 w-3.5" />
                        <span>Setujui</span>
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setRejectTarget(it)}
                        aria-label={`Tolak laporan ${it.siswaNama}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <AlertDialog open={Boolean(rejectTarget)} onOpenChange={(open) => !open && setRejectTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Tolak Laporan Pelanggaran?</AlertDialogTitle>
            <AlertDialogDescription>
              Laporan atas nama <strong>{rejectTarget?.siswaNama}</strong> ({rejectTarget?.detailNama}) tidak akan dihitung ke poin siswa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="reject-reason">Alasan Penolakan (Opsional)</Label>
            <Textarea
              id="reject-reason"
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
              placeholder="Contoh: Salah identifikasi siswa atau laporan ganda"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction onClick={() => rejectTarget && rejectOne.mutate({ id: rejectTarget.id, notes: rejectNotes })}>
              Tolak Laporan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Dialog open={galleryPhotos.length > 0} onOpenChange={(open) => !open && setGalleryPhotos([])}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Bukti Foto Pelanggaran</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {galleryPhotos.map((src, i) => (
              <a key={i} href={src} target="_blank" rel="noreferrer" className="block rounded-md border border-border overflow-hidden">
                <img src={src} alt={`Bukti ${i + 1}`} className="w-full h-56 object-contain bg-muted" />
              </a>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
