import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { formatDateIndo } from "@/lib/utils";
import { LoadingRows, ErrorBanner } from "@/components/kawal/StateViews";
import { Button } from "@/components/ui/button";

export function JurnalCetakPage() {
  const [sp] = useSearchParams();
  const guruId = sp.get("guruId") || "";
  const tanggal = sp.get("tanggal") || "";
  const jurnalId = sp.get("jurnalId") || "";
  const tipe = sp.get("tipe") || "";
  const token = sp.get("token") || "";

  const query = useQuery({
    queryKey: ["jurnal-cetak", guruId, tanggal, jurnalId, tipe, token],
    queryFn: () => {
      const p = new URLSearchParams({ guruId, tanggal });
      if (jurnalId) p.set("jurnalId", jurnalId);
      if (tipe) p.set("tipe", tipe);
      if (token) p.set("token", token);
      return apiFetch<any>(`/api/jurnal/cetak-data?${p.toString()}`);
    },
  });

  if (query.isLoading) return <div className="p-8"><LoadingRows count={6} /></div>;
  if (query.error) return <div className="p-8"><ErrorBanner message={(query.error as Error).message} /></div>;

  const { guru, settings, journals } = query.data || {};

  return (
    <div className="min-h-screen bg-white text-black p-6 sm:p-10 max-w-4xl mx-auto space-y-6">
      <div className="no-print flex justify-end">
        <Button onClick={() => window.print()}>
          <Printer className="h-4 w-4" />
          <span>Cetak / Simpan PDF</span>
        </Button>
      </div>

      {settings?.school_header && (
        <img src={settings.school_header} alt="Kop Surat" className="w-full max-h-28 object-contain" />
      )}

      <div className="text-center space-y-1">
        <h1 className="text-lg font-bold uppercase underline">Bukti Dukung Jurnal Kegiatan Mengajar</h1>
        <p className="text-sm">{formatDateIndo(tanggal)}</p>
      </div>

      <div className="grid grid-cols-2 gap-2 text-sm border border-neutral-300 p-3 rounded">
        <div><strong>Nama Guru:</strong> {guru?.nama}</div>
        <div><strong>NIP:</strong> {guru?.nip || "-"}</div>
      </div>

      <div className="space-y-4">
        {(journals || []).map((j: any, i: number) => (
          <div key={j.id} className="border border-neutral-300 rounded p-4 space-y-2 text-sm">
            <div className="flex justify-between font-semibold">
              <span>{i + 1}. {j.kelasNama} - {j.mapelNama}</span>
              <span>Jam ke {j.jamMulai} s/d {j.jamSelesai}</span>
            </div>
            <div><strong>Topik:</strong> {j.namaJurnal}</div>
            <div><strong>Kegiatan:</strong> {j.kegiatan}</div>
            {j.rencanaAksi && <div><strong>Rencana Aksi:</strong> {j.rencanaAksi}</div>}
            {(j.ketidakhadiran || []).length > 0 && (
              <div>
                <strong>Ketidakhadiran:</strong>{" "}
                {j.ketidakhadiran.map((a: any) => `${a.nama} (${a.status})`).join(", ")}
              </div>
            )}
            {j.foto && (
              <div className="pt-2">
                <img src={j.foto} alt={j.fotoKeterangan || "Dokumentasi"} className="max-h-56 object-contain border border-neutral-200" />
                {j.fotoKeterangan && <div className="text-xs text-neutral-600 mt-1">{j.fotoKeterangan}</div>}
              </div>
            )}
          </div>
        ))}
      </div>

      <div className="flex justify-end pt-6 text-sm">
        <div className="text-center">
          <div>{settings?.school_city || "Tangerang"}, {formatDateIndo(tanggal)}</div>
          <div>Guru Mata Pelajaran</div>
          {guru?.ttd ? (
            <img src={guru.ttd} alt="TTD Guru" className="h-16 mx-auto my-2 object-contain" />
          ) : (
            <div className="h-16" />
          )}
          <div className="font-semibold underline">{guru?.nama}</div>
          <div className="text-xs">NIP. {guru?.nip || "-"}</div>
        </div>
      </div>
    </div>
  );
}
