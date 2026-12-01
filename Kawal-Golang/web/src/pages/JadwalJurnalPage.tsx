import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { BookOpen, Plus, Save, Clock, CheckCircle2, Trash2, Upload, ImagePlus, CalendarDays, Calendar } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { readFileAsDataURL, todayWibStr } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { AttendanceToggle } from "@/components/kawal/AttendanceToggle";
import { AttendanceBadge } from "@/components/kawal/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Alert } from "@/components/ui/alert";

const HARI_LABEL: Record<number, string> = {
  1: "Senin",
  2: "Selasa",
  3: "Rabu",
  4: "Kamis",
  5: "Jumat",
  6: "Sabtu",
  7: "Minggu",
};

const RENCANA_AKSI_LIST = [
  "Melaksanakan pembelajaran/pembimbingan dalam mewujudkan pembelajaran yang bermutu",
  "Melaksanakan pembimbingan dan pelatihan dalam mewujudkan pembelajaran yang bermutu untuk semua",
  "Melaksanakan perencanaan pembelajaran/pembimbingan dalam mewujudkan pembelajaran yang bermutu untuk semua",
  "Melaksanakan pengembangan kompetensi yang meningkatkan pembelajaran yang bermutu untuk semua",
  "Melaksanakan praktik pembelajaran melalui observasi praktik kinerja yang disepakati bersama Kepala Sekolah yang berfokus pada Aktivitas Interaktif",
  "Melaksanakan tugas tambahan dalam mendukung pembelajaran yang bermutu untuk semua",
  "Melaksanakan penilaian pembelajaran atau evaluasi bimbingan dalam mewujudkan pembelajaran yang bermutu untuk semua",
];

function getDayNumFromDateStr(dateStr: string): number {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : todayWibStr();
  const d = new Date(`${safe}T12:00:00.000Z`);
  const day = d.getUTCDay();
  return day === 0 ? 7 : day;
}

function formatFullDateIndo(dateStr: string): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : todayWibStr();
  const d = new Date(`${safe}T12:00:00.000Z`);
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Jakarta",
  }).format(d);
}

function mostRecentDateForDay(hari: number, baseDateStr: string): string {
  const safe = /^\d{4}-\d{2}-\d{2}$/.test(baseDateStr) ? baseDateStr : todayWibStr();
  const d = new Date(`${safe}T12:00:00.000Z`);
  const currentDay = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
  let diff = currentDay - hari;
  if (diff < 0) diff += 7;
  d.setUTCDate(d.getUTCDate() - diff);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

function formatJamRange(hari: number, jamMulai: number, jamSelesai: number, jams: any[]): string {
  const dayUpper = (HARI_LABEL[hari] || "").toUpperCase();
  const hariTipeFallback = hari === 5 ? "JUMAT" : "SENIN-KAMIS";
  const findPeriod = (ke: number) =>
    jams.find((p) => (p.hariTipe || "").toUpperCase() === dayUpper && p.jamKe === ke && !p.isIstirahat) ||
    jams.find((p) => (p.hariTipe || "").toUpperCase() === hariTipeFallback && p.jamKe === ke && !p.isIstirahat);

  const startP = findPeriod(jamMulai);
  const endP = findPeriod(jamSelesai);
  const jamLabel = jamMulai === jamSelesai ? `Jam ke-${jamMulai}` : `Jam ke-${jamMulai}-${jamSelesai}`;
  if (startP && endP) {
    return `${jamLabel} (${startP.waktuMulai} - ${endP.waktuSelesai})`;
  }
  return jamLabel;
}

export function JadwalJurnalPage() {
  const { user, selectedTaId } = useApp();
  const [searchParams] = useSearchParams();
  const qc = useQueryClient();

  const isWaka = user?.role === "WAKA";
  const isPiket = user?.role === "PIKET";
  const isWakaOrPiket = isWaka || isPiket;

  const [tab, setTab] = useState(searchParams.get("jadwalId") ? "isi-jurnal" : "jadwal");
  const [filterKelasId, setFilterKelasId] = useState("");
  const [filterGuruId, setFilterGuruId] = useState("");

  // Journal Fill & Date State
  const [activeJadwal, setActiveJadwal] = useState<any | null>(null);
  const [isCustomJurnal, setIsCustomJurnal] = useState(false);
  const [customKelasId, setCustomKelasId] = useState("");
  const [customMapelId, setCustomMapelId] = useState("");
  const [jTanggal, setJTanggal] = useState(() => {
    const q = searchParams.get("tanggal");
    return q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : todayWibStr();
  });
  const [jNama, setJNama] = useState("");
  const [jKegiatan, setJKegiatan] = useState("");
  const [jRencana, setJRencana] = useState(RENCANA_AKSI_LIST[0]);
  const [jFoto, setJFoto] = useState("");
  const [jFotoKet, setJFotoKet] = useState("");
  const [jAtt, setJAtt] = useState<Record<string, string>>({});
  const [draftSavedAt, setDraftSavedAt] = useState("");

  // WAKA Schedule Dialog State
  const [openAddJadwal, setOpenAddJadwal] = useState(false);
  const [newJadwal, setNewJadwal] = useState({ kelasId: "", guruId: "", mapelId: "", hari: 1, jamMulai: 1, jamSelesai: 2 });
  const [openAddMapel, setOpenAddMapel] = useState(false);
  const [newMapel, setNewMapel] = useState({ kode: "", nama: "" });
  const [openAddJam, setOpenAddJam] = useState(false);
  const [newJam, setNewJam] = useState({ hariTipe: "SENIN-KAMIS", jamKe: 1, waktuMulai: "07:00", waktuSelesai: "07:45", isIstirahat: false, keterangan: "" });

  const classesQuery = useQuery({
    queryKey: ["classes", selectedTaId],
    queryFn: () => apiFetch<{ data: any[] }>(`/api/kelas?tahunAjaranId=${encodeURIComponent(selectedTaId)}`),
  });

  const bundleQuery = useQuery({
    queryKey: ["jadwal-bundle"],
    queryFn: () => apiFetch<{ jams: any[]; mapels: any[]; gurus: any[]; jadwals: any[] }>("/api/jadwal"),
  });

  const historyQuery = useQuery({
    queryKey: ["jurnal-history"],
    queryFn: () => apiFetch<{ data: any[] }>("/api/jurnal"),
  });

  const matrixQuery = useQuery({
    queryKey: ["jurnal-matrix", jTanggal],
    enabled: isWakaOrPiket && tab === "matriks",
    queryFn: () => apiFetch<{ data: any[] }>(`/api/jurnal/matriks-harian?tanggal=${encodeURIComponent(jTanggal)}`),
  });

  const sessionKelasId = isCustomJurnal ? customKelasId : "";
  const sessionQuery = useQuery({
    queryKey: ["jurnal-session", activeJadwal?.id || "", sessionKelasId, jTanggal],
    enabled:
      tab === "isi-jurnal" &&
      (Boolean(activeJadwal?.id) || (isCustomJurnal && Boolean(customKelasId))),
    queryFn: () => {
      const p = new URLSearchParams({ tanggal: jTanggal });
      if (activeJadwal?.id) p.set("jadwalId", activeJadwal.id);
      else if (sessionKelasId) p.set("kelasId", sessionKelasId);
      return apiFetch<any>(`/api/jurnal/session?${p.toString()}`);
    },
  });

  const jams = bundleQuery.data?.jams || [];
  const allBundleJadwals = bundleQuery.data?.jadwals || [];

  // Scope teacher schedules strictly to the logged-in user
  const myJadwals = useMemo(() => {
    if (!user?.id) return [];
    if (isWakaOrPiket) return allBundleJadwals;
    return allBundleJadwals.filter((j) => j.guruId === user.id);
  }, [allBundleJadwals, isWakaOrPiket, user?.id]);

  // Teacher's own classes and subjects derived from their teaching schedule
  const myOwnClasses = useMemo(() => {
    if (isWakaOrPiket) return classesQuery.data?.data || [];
    const seen = new Map<string, string>();
    for (const j of myJadwals) {
      if (j.kelasId && !seen.has(j.kelasId)) seen.set(j.kelasId, j.kelasNama);
    }
    return Array.from(seen.entries()).map(([id, nama]) => ({ id, nama }));
  }, [isWakaOrPiket, classesQuery.data?.data, myJadwals]);

  const myOwnMapels = useMemo(() => {
    if (isWakaOrPiket) return bundleQuery.data?.mapels || [];
    const seen = new Map<string, { id: string; kode: string; nama: string }>();
    for (const j of myJadwals) {
      if (j.mapelId && !seen.has(j.mapelId)) {
        seen.set(j.mapelId, { id: j.mapelId, kode: j.mapelKode, nama: j.mapelNama });
      }
    }
    return Array.from(seen.values());
  }, [isWakaOrPiket, bundleQuery.data?.mapels, myJadwals]);

  const selectedDayNum = getDayNumFromDateStr(jTanggal);
  const selectedDayName = HARI_LABEL[selectedDayNum] || "Senin";
  const isTodaySelected = jTanggal === todayWibStr();

  // Schedules for the selected date's day-of-week
  const dayJadwals = useMemo(() => {
    return myJadwals
      .filter((j) => j.hari === selectedDayNum)
      .sort((a, b) => a.jamMulai - b.jamMulai);
  }, [myJadwals, selectedDayNum]);

  // Weekly filter for Teacher ("Jadwal Mingguan Saya") and WAKA/PIKET ("Grid Jadwal")
  const filteredWeeklyJadwals = useMemo(() => {
    return myJadwals.filter((j) => {
      if (filterKelasId && j.kelasId !== filterKelasId) return false;
      if (isWakaOrPiket && filterGuruId && j.guruId !== filterGuruId) return false;
      return true;
    });
  }, [myJadwals, filterKelasId, isWakaOrPiket, filterGuruId]);

  const journals = historyQuery.data?.data || [];

  const findJournalForSlotOnDate = (sched: any, dateStr: string) => {
    return journals.find(
      (jm) =>
        jm.tanggal === dateStr &&
        (jm.jadwalId === sched.id ||
          (jm.kelasId === sched.kelasId && jm.mapelId === sched.mapelId && jm.guruId === sched.guruId))
    );
  };

  // Handle deep link ?jadwalId=...
  useEffect(() => {
    const paramId = searchParams.get("jadwalId");
    if (paramId && myJadwals.length > 0) {
      const found = myJadwals.find((j) => j.id === paramId);
      if (found) {
        setActiveJadwal(found);
        setIsCustomJurnal(false);
        const paramTgl = searchParams.get("tanggal");
        if (!paramTgl && getDayNumFromDateStr(jTanggal) !== found.hari) {
          setJTanggal(mostRecentDateForDay(found.hari, todayWibStr()));
        }
        setTab("isi-jurnal");
      }
    }
  }, [searchParams, myJadwals]);

  // Keep activeJadwal aligned with selected date's day-of-week when filling regular journal
  useEffect(() => {
    if (tab !== "isi-jurnal" || isCustomJurnal || bundleQuery.isLoading) return;
    if (activeJadwal && activeJadwal.hari === selectedDayNum) return;
    setActiveJadwal(dayJadwals[0] || null);
  }, [tab, isCustomJurnal, bundleQuery.isLoading, selectedDayNum, dayJadwals, activeJadwal]);

  useEffect(() => {
    if (isCustomJurnal) {
      setJNama("");
      setJKegiatan("");
      setJFoto("");
      setJFotoKet("");
      const initAtt: Record<string, string> = {};
      for (const st of sessionQuery.data?.students || []) initAtt[st.siswaId] = st.dailyStatus || "H";
      setJAtt(initAtt);
      return;
    }
    const d = sessionQuery.data;
    if (!d) return;
    if (d.existingJurnal) {
      setJNama(d.existingJurnal.namaJurnal || "");
      setJKegiatan(d.existingJurnal.kegiatan || "");
      setJRencana(d.existingJurnal.rencanaAksi || RENCANA_AKSI_LIST[0]);
      setJFoto(d.existingJurnal.foto || "");
      setJFotoKet(d.existingJurnal.fotoKeterangan || "");
      const initAtt: Record<string, string> = {};
      for (const st of d.students || []) {
        initAtt[st.siswaId] = d.existingJurnal.attendance?.[st.siswaId] || st.dailyStatus || "H";
      }
      setJAtt(initAtt);
    } else if (d.draft) {
      setJNama(d.draft.namaJurnal || "");
      setJKegiatan(d.draft.kegiatan || "");
      const initAtt: Record<string, string> = {};
      for (const st of d.students || []) initAtt[st.siswaId] = st.dailyStatus || "H";
      if (d.draft.attendanceJson) {
        try {
          const parsed = JSON.parse(d.draft.attendanceJson);
          for (const it of parsed) initAtt[it.siswaId] = it.status;
        } catch {
          // ignore
        }
      }
      setJAtt(initAtt);
    } else {
      setJNama("");
      setJKegiatan("");
      setJFoto("");
      setJFotoKet("");
      const initAtt: Record<string, string> = {};
      for (const st of d.students || []) initAtt[st.siswaId] = st.dailyStatus || "H";
      setJAtt(initAtt);
    }
  }, [sessionQuery.data, isCustomJurnal]);

  // Autosave draft debounce 1.5s
  useEffect(() => {
    if (!activeJadwal?.id || isCustomJurnal || sessionQuery.data?.existingJurnal || (!jNama && !jKegiatan)) return;
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch<{ savedAt: string }>("/api/jurnal/draft", {
          method: "POST",
          body: JSON.stringify({
            jadwalId: activeJadwal.id,
            namaJurnal: jNama,
            kegiatan: jKegiatan,
            attendanceJson: JSON.stringify(Object.entries(jAtt).map(([siswaId, status]) => ({ siswaId, status }))),
          }),
        });
        setDraftSavedAt(res.savedAt);
      } catch {
        // silent draft save error
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [activeJadwal?.id, isCustomJurnal, jNama, jKegiatan, jAtt, sessionQuery.data?.existingJurnal]);

  const submitJurnalMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/jurnal", {
        method: "POST",
        body: JSON.stringify({
          jurnalId: isCustomJurnal ? "" : sessionQuery.data?.existingJurnal?.id || "",
          jadwalId: isCustomJurnal ? "" : activeJadwal?.id || "",
          kelasId: isCustomJurnal ? customKelasId : "",
          mapelId: isCustomJurnal ? customMapelId : "",
          tanggal: jTanggal,
          namaJurnal: jNama,
          kegiatan: jKegiatan,
          rencanaAksi: jRencana,
          fotoBase64: jFoto,
          fotoKeterangan: jFotoKet,
          isCustom: isCustomJurnal,
          attendance: Object.entries(jAtt).map(([siswaId, status]) => ({ siswaId, status })),
        }),
      }),
    onSuccess: (res) => {
      toast.success(res.message);
      setDraftSavedAt("");
      setIsCustomJurnal(false);
      qc.invalidateQueries({ queryKey: ["jurnal-history"] });
      qc.invalidateQueries({ queryKey: ["jurnal-session"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const saveJadwalMut = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/jadwal", { method: "POST", body: JSON.stringify(newJadwal) }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpenAddJadwal(false);
      qc.invalidateQueries({ queryKey: ["jadwal-bundle"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const saveMapelMut = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/mata-pelajaran", { method: "POST", body: JSON.stringify(newMapel) }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpenAddMapel(false);
      setNewMapel({ kode: "", nama: "" });
      qc.invalidateQueries({ queryKey: ["jadwal-bundle"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const saveJamMut = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/jam-pelajaran", { method: "POST", body: JSON.stringify(newJam) }),
    onSuccess: (res) => {
      toast.success(res.message);
      setOpenAddJam(false);
      qc.invalidateQueries({ queryKey: ["jadwal-bundle"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const importJadwalMut = useMutation({
    mutationFn: (fileBase64: string) => apiFetch<{ message: string }>("/api/jadwal/import", { method: "POST", body: JSON.stringify({ fileBase64 }) }),
    onSuccess: (res) => {
      toast.success(res.message);
      qc.invalidateQueries({ queryKey: ["jadwal-bundle"] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const renderWeeklyGrid = (items: any[]) => (
    <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
      {[1, 2, 3, 4, 5].map((day) => {
        const dayItems = items.filter((j) => j.hari === day);
        return (
          <Card key={day}>
            <CardHeader className="py-3 border-b border-border">
              <CardTitle className="text-sm">{HARI_LABEL[day]} ({dayItems.length})</CardTitle>
            </CardHeader>
            <CardContent className="p-2.5 space-y-2">
              {dayItems.length === 0 ? (
                <div className="text-xs text-muted-foreground p-2">Tidak ada jadwal</div>
              ) : (
                dayItems.map((j) => (
                  <div key={j.id} className="rounded-md border border-border p-2.5 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-1 font-semibold">
                      <span>{j.kelasNama} • {j.mapelKode}</span>
                      <Badge variant="outline" className="text-[10px] tabular-nums">
                        Jam {j.jamMulai}-{j.jamSelesai}
                      </Badge>
                    </div>
                    <div className="text-muted-foreground truncate">{j.mapelNama}</div>
                    {isWakaOrPiket && (
                      <div className="text-muted-foreground truncate">{j.guruNama}</div>
                    )}
                    <div className="pt-1 flex justify-between items-center">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-[11px]"
                        onClick={() => {
                          setActiveJadwal(j);
                          setIsCustomJurnal(false);
                          setJTanggal(mostRecentDateForDay(j.hari, todayWibStr()));
                          setTab("isi-jurnal");
                        }}
                      >
                        <BookOpen className="h-3 w-3" />
                        <span>Isi Jurnal</span>
                      </Button>
                      {isWaka && (
                        <button
                          type="button"
                          aria-label="Hapus jadwal"
                          onClick={async () => {
                            await apiFetch(`/api/jadwal/${j.id}`, { method: "DELETE" });
                            qc.invalidateQueries({ queryKey: ["jadwal-bundle"] });
                            toast.success("Jadwal dihapus.");
                          }}
                          className="text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );

  return (
    <div className="space-y-4">
      <PageHeader
        title="Jadwal Pelajaran & Jurnal Mengajar"
        description={
          isWakaOrPiket
            ? "Kelola jadwal mingguan dengan deteksi bentrok otomatis serta pantau jurnal mengajar guru."
            : "Lihat jadwal mengajar Anda hari ini dan catat jurnal pembelajaran per sesi."
        }
        actions={
          isWaka && (
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium hover:bg-accent">
                <Upload className="h-3.5 w-3.5" />
                <span>Impor Jadwal Excel</span>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) importJadwalMut.mutate(await readFileAsDataURL(f));
                  }}
                />
              </label>
              <Button size="sm" onClick={() => setOpenAddJadwal(true)}>
                <Plus className="h-4 w-4" />
                <span>Tambah Jadwal</span>
              </Button>
            </div>
          )
        }
      />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          {isWakaOrPiket ? (
            <TabsTrigger value="jadwal">Grid Jadwal</TabsTrigger>
          ) : (
            <>
              <TabsTrigger value="jadwal">Jadwal Hari Ini</TabsTrigger>
              <TabsTrigger value="mingguan">Jadwal Mingguan Saya</TabsTrigger>
            </>
          )}
          <TabsTrigger value="isi-jurnal">Isi Jurnal Mengajar</TabsTrigger>
          <TabsTrigger value="riwayat">Riwayat Jurnal</TabsTrigger>
          {isWakaOrPiket && <TabsTrigger value="matriks">Matriks Harian</TabsTrigger>}
          {isWaka && <TabsTrigger value="pengaturan">Mapel & Jam Pelajaran</TabsTrigger>}
        </TabsList>

        {/* Primary tab: Teacher sees Today's schedule; WAKA/PIKET sees Full Grid */}
        <TabsContent value="jadwal" className="space-y-4">
          {!isWakaOrPiket ? (
            <>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-base font-semibold">
                    <CalendarDays className="h-4 w-4 text-primary" />
                    <span>Jadwal Mengajar Hari {selectedDayName}</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatFullDateIndo(jTanggal)} • Hanya menampilkan jadwal dan mata pelajaran Anda pada hari ini.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <Input
                      type="date"
                      value={jTanggal}
                      onChange={(e) => setJTanggal(e.target.value || todayWibStr())}
                      className="w-40"
                      aria-label="Tanggal jadwal mengajar"
                    />
                  </div>
                  {!isTodaySelected && (
                    <Button variant="outline" size="sm" onClick={() => setJTanggal(todayWibStr())}>
                      Hari Ini
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setActiveJadwal(null);
                      setIsCustomJurnal(true);
                      setTab("isi-jurnal");
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Jurnal di Luar Jadwal</span>
                  </Button>
                </div>
              </div>

              {bundleQuery.isLoading ? (
                <LoadingRows count={4} />
              ) : dayJadwals.length === 0 ? (
                <EmptyState
                  title={`Tidak ada jadwal mengajar pada hari ${selectedDayName}`}
                  description={`${formatFullDateIndo(jTanggal)}. Gunakan tombol Jurnal di Luar Jadwal jika ingin mencatat kegiatan tambahan.`}
                />
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {dayJadwals.map((j) => {
                    const existing = findJournalForSlotOnDate(j, jTanggal);
                    const filled = Boolean(existing);
                    return (
                      <Card key={j.id} className={filled ? "border-emerald-500/40" : undefined}>
                        <CardContent className="p-4 flex flex-col justify-between gap-4 h-full">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <Badge variant="outline" className="font-semibold">
                                Kelas {j.kelasNama}
                              </Badge>
                              <Badge variant={filled ? "default" : "secondary"}>
                                {filled ? "Sudah Diisi" : "Belum Diisi"}
                              </Badge>
                            </div>
                            <div>
                              <div className="font-semibold text-base leading-snug">{j.mapelNama}</div>
                              <div className="text-xs text-muted-foreground">{j.mapelKode}</div>
                            </div>
                            <div className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
                              <Clock className="h-3.5 w-3.5" />
                              <span>{formatJamRange(j.hari, j.jamMulai, j.jamSelesai, jams)}</span>
                            </div>
                          </div>

                          <div className="pt-2 border-t border-border">
                            <Button
                              size="sm"
                              variant={filled ? "outline" : "default"}
                              className="w-full"
                              onClick={() => {
                                setActiveJadwal(j);
                                setIsCustomJurnal(false);
                                setTab("isi-jurnal");
                              }}
                            >
                              <BookOpen className="h-3.5 w-3.5" />
                              <span>{filled ? "Edit Jurnal" : "Isi Jurnal Mengajar"}</span>
                            </Button>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <div className="w-44">
                  <NativeSelect aria-label="Filter kelas" value={filterKelasId} onChange={(e) => setFilterKelasId(e.target.value)}>
                    <option value="">Semua Kelas</option>
                    {(classesQuery.data?.data || []).map((c: any) => (
                      <option key={c.id} value={c.id}>{c.nama}</option>
                    ))}
                  </NativeSelect>
                </div>
                <div className="w-52">
                  <NativeSelect aria-label="Filter guru" value={filterGuruId} onChange={(e) => setFilterGuruId(e.target.value)}>
                    <option value="">Semua Guru</option>
                    {(bundleQuery.data?.gurus || []).map((g: any) => (
                      <option key={g.id} value={g.id}>{g.nama}</option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              {bundleQuery.isLoading ? (
                <LoadingRows count={5} />
              ) : filteredWeeklyJadwals.length === 0 ? (
                <EmptyState title="Belum ada jadwal pelajaran" />
              ) : (
                renderWeeklyGrid(filteredWeeklyJadwals)
              )}
            </>
          )}
        </TabsContent>

        {/* Teacher Secondary Tab: Jadwal Mingguan Saya */}
        {!isWakaOrPiket && (
          <TabsContent value="mingguan" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="w-48">
                <NativeSelect aria-label="Filter kelas saya" value={filterKelasId} onChange={(e) => setFilterKelasId(e.target.value)}>
                  <option value="">Semua Kelas Saya</option>
                  {myOwnClasses.map((c: any) => (
                    <option key={c.id} value={c.id}>{c.nama}</option>
                  ))}
                </NativeSelect>
              </div>
              <div className="text-xs text-muted-foreground">
                Menampilkan jadwal mengajar pribadi Anda ({myJadwals.length} sesi).
              </div>
            </div>

            {bundleQuery.isLoading ? (
              <LoadingRows count={5} />
            ) : filteredWeeklyJadwals.length === 0 ? (
              <EmptyState title="Belum ada jadwal mengajar untuk Anda" />
            ) : (
              renderWeeklyGrid(filteredWeeklyJadwals)
            )}
          </TabsContent>
        )}

        {/* Isi Jurnal Mengajar */}
        <TabsContent value="isi-jurnal" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-3">
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect
                aria-label="Pilih sesi jadwal"
                value={isCustomJurnal ? "" : activeJadwal?.id || ""}
                onChange={(e) => {
                  const found = dayJadwals.find((x) => x.id === e.target.value);
                  setActiveJadwal(found || null);
                  setIsCustomJurnal(false);
                }}
                className="w-72"
              >
                <option value="">
                  {dayJadwals.length === 0
                    ? `Tidak ada jadwal pada hari ${selectedDayName}`
                    : `Pilih sesi jadwal hari ${selectedDayName}...`}
                </option>
                {dayJadwals.map((j) => (
                  <option key={j.id} value={j.id}>
                    {HARI_LABEL[j.hari]} Jam {j.jamMulai}-{j.jamSelesai} • {j.kelasNama} ({j.mapelNama})
                  </option>
                ))}
              </NativeSelect>
              <Input
                type="date"
                value={jTanggal}
                onChange={(e) => setJTanggal(e.target.value || todayWibStr())}
                className="w-40"
                aria-label="Tanggal jurnal"
              />
              {!isTodaySelected && (
                <Button variant="outline" size="sm" onClick={() => setJTanggal(todayWibStr())}>
                  Hari Ini
                </Button>
              )}
            </div>
            <Button
              variant={isCustomJurnal ? "default" : "outline"}
              size="sm"
              onClick={() => {
                setActiveJadwal(null);
                setIsCustomJurnal(true);
              }}
            >
              Jurnal di Luar Jadwal
            </Button>
          </div>

          {!activeJadwal && !isCustomJurnal ? (
            <EmptyState
              title={
                dayJadwals.length === 0
                  ? `Tidak ada jadwal mengajar Anda pada hari ${selectedDayName}`
                  : "Pilih sesi jadwal atau klik Jurnal di Luar Jadwal"
              }
              description={
                dayJadwals.length === 0
                  ? `${formatFullDateIndo(jTanggal)} — pilih tanggal lain atau klik Jurnal di Luar Jadwal.`
                  : "Data siswa kelas dan indikator absensi harian akan dimuat otomatis."
              }
            />
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
              <Card className="lg:col-span-6">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>
                      {isCustomJurnal
                        ? "Jurnal Kegiatan di Luar Jadwal"
                        : `${activeJadwal.kelasNama} • ${activeJadwal.mapelNama}`}
                    </CardTitle>
                    {draftSavedAt && (
                      <Badge variant="outline" className="text-xs">
                        <Clock className="h-3 w-3" />
                        <span>Draft tersimpan {draftSavedAt}</span>
                      </Badge>
                    )}
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  {sessionQuery.data?.isHoliday && (
                    <Alert variant="warning">Hari libur: {sessionQuery.data.holidayName}</Alert>
                  )}

                  {isCustomJurnal && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1.5">
                        <Label htmlFor="jm-ckelas">Kelas (Opsional)</Label>
                        <NativeSelect
                          id="jm-ckelas"
                          value={customKelasId}
                          onChange={(e) => setCustomKelasId(e.target.value)}
                        >
                          <option value="">Kegiatan Umum (Tanpa Kelas)</option>
                          {myOwnClasses.map((c: any) => (
                            <option key={c.id} value={c.id}>{c.nama}</option>
                          ))}
                        </NativeSelect>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="jm-cmapel">Mata Pelajaran (Opsional)</Label>
                        <NativeSelect
                          id="jm-cmapel"
                          value={customMapelId}
                          onChange={(e) => setCustomMapelId(e.target.value)}
                        >
                          <option value="">Kegiatan Pembelajaran Umum</option>
                          {myOwnMapels.map((m: any) => (
                            <option key={m.id} value={m.id}>{m.nama}</option>
                          ))}
                        </NativeSelect>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="jm-nama">Topik / Pertemuan</Label>
                    <Input id="jm-nama" value={jNama} onChange={(e) => setJNama(e.target.value)} placeholder="Contoh: Pertemuan 4 - Persamaan Kuadrat" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="jm-keg">Deskripsi Kegiatan Pembelajaran</Label>
                    <Textarea id="jm-keg" value={jKegiatan} onChange={(e) => setJKegiatan(e.target.value)} rows={4} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="jm-ra">Rencana Aksi Kinerja</Label>
                    <NativeSelect id="jm-ra" value={jRencana} onChange={(e) => setJRencana(e.target.value)}>
                      {RENCANA_AKSI_LIST.map((r) => (
                        <option key={r} value={r}>{r}</option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="flex h-20 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:bg-accent">
                      <ImagePlus className="h-4 w-4" />
                      <span>{jFoto ? "Foto terlampir" : "Unggah Foto Kegiatan"}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (f) setJFoto(await readFileAsDataURL(f));
                        }}
                      />
                    </label>
                    <div className="space-y-1.5">
                      <Label htmlFor="jm-fket">Keterangan Foto</Label>
                      <Input id="jm-fket" value={jFotoKet} onChange={(e) => setJFotoKet(e.target.value)} placeholder="Opsional" />
                    </div>
                  </div>
                  <Button className="w-full h-11" onClick={() => submitJurnalMut.mutate()} disabled={submitJurnalMut.isPending}>
                    <Save className="h-4 w-4" />
                    <span>{submitJurnalMut.isPending ? "Mengirim Jurnal..." : "Kirim & Simpan Jurnal"}</span>
                  </Button>
                </CardContent>
              </Card>

              <Card className="lg:col-span-6">
                <CardHeader>
                  <CardTitle>
                    Absensi Siswa Per Jam ({sessionQuery.data?.kelasNama || activeJadwal?.kelasNama || "Umum"})
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {isCustomJurnal && !customKelasId ? (
                    <div className="text-xs text-muted-foreground">Jurnal kegiatan umum tidak memerlukan absensi per kelas.</div>
                  ) : sessionQuery.isLoading ? (
                    <LoadingRows count={6} />
                  ) : (
                    <div className="max-h-[460px] overflow-y-auto divide-y divide-border rounded-md border border-border">
                      {(sessionQuery.data?.students || []).map((st: any, idx: number) => (
                        <div key={st.siswaId} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5">
                          <div className="min-w-0">
                            <div className="text-sm font-medium truncate">
                              {idx + 1}. {st.nama}
                            </div>
                            {st.dailyStatus && st.dailyStatus !== "H" && (
                              <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                                <span>Absensi harian:</span>
                                <AttendanceBadge status={st.dailyStatus} />
                              </div>
                            )}
                          </div>
                          <AttendanceToggle
                            studentName={st.nama}
                            value={jAtt[st.siswaId] || "H"}
                            onChange={(v) => setJAtt((prev) => ({ ...prev, [st.siswaId]: v }))}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* Riwayat Jurnal */}
        <TabsContent value="riwayat">
          {historyQuery.isLoading ? (
            <LoadingRows count={5} />
          ) : journals.length === 0 ? (
            <EmptyState title="Belum ada riwayat jurnal mengajar" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Kelas & Mapel</TableHead>
                    <TableHead>Topik Jurnal</TableHead>
                    {isWakaOrPiket && <TableHead>Guru</TableHead>}
                    <TableHead className="text-right">Tidak Hadir</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {journals.map((jm) => (
                    <TableRow key={jm.id}>
                      <TableCell className="text-xs tabular-nums whitespace-nowrap">{jm.tanggal}</TableCell>
                      <TableCell>
                        <div className="font-medium text-sm">{jm.kelasNama}</div>
                        <div className="text-xs text-muted-foreground">{jm.mapelNama} (Jam {jm.jamMulai}-{jm.jamSelesai})</div>
                      </TableCell>
                      <TableCell className="max-w-sm whitespace-normal">
                        <div className="font-medium text-sm">{jm.namaJurnal}</div>
                        <div className="text-xs text-muted-foreground line-clamp-2">{jm.kegiatan}</div>
                      </TableCell>
                      {isWakaOrPiket && <TableCell className="text-xs">{jm.guruNama}</TableCell>}
                      <TableCell className="text-right text-xs tabular-nums">{jm.tidakHadirCount} siswa</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </TabsContent>

        {isWakaOrPiket && (
          <TabsContent value="matriks" className="space-y-3">
            <div className="flex items-center gap-2">
              <Input type="date" value={jTanggal} onChange={(e) => setJTanggal(e.target.value || todayWibStr())} className="w-40" aria-label="Tanggal matriks" />
            </div>
            {matrixQuery.isLoading ? (
              <LoadingRows count={6} />
            ) : (
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Kelas</TableHead>
                      <TableHead>Jam</TableHead>
                      <TableHead>Mata Pelajaran</TableHead>
                      <TableHead>Guru</TableHead>
                      <TableHead>Status Jurnal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(matrixQuery.data?.data || []).map((m) => (
                      <TableRow key={m.jadwalId}>
                        <TableCell className="font-medium">{m.kelasNama}</TableCell>
                        <TableCell className="tabular-nums text-xs">Jam {m.jamMulai}-{m.jamSelesai}</TableCell>
                        <TableCell className="text-sm">{m.mapelNama}</TableCell>
                        <TableCell className="text-xs">{m.guruNama}</TableCell>
                        <TableCell>
                          <Badge variant={m.filled ? "default" : "outline"}>
                            {m.filled ? <><CheckCircle2 className="h-3 w-3" /> Terisi</> : "Belum"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        )}

        {isWaka && (
          <TabsContent value="pengaturan" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Mata Pelajaran ({(bundleQuery.data?.mapels || []).length})</CardTitle>
                <Button size="sm" variant="outline" onClick={() => setOpenAddMapel(true)}>
                  <Plus className="h-3.5 w-3.5" /> Tambah
                </Button>
              </CardHeader>
              <CardContent>
                <div className="divide-y divide-border max-h-80 overflow-y-auto">
                  {(bundleQuery.data?.mapels || []).map((m) => (
                    <div key={m.id} className="flex items-center justify-between py-2 text-sm">
                      <div><strong>{m.kode}</strong> - {m.nama}</div>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={async () => {
                          await apiFetch(`/api/mata-pelajaran/${m.id}`, { method: "DELETE" });
                          qc.invalidateQueries({ queryKey: ["jadwal-bundle"] });
                        }}
                        aria-label={`Hapus ${m.nama}`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Pengaturan Jam Pelajaran ({jams.length})</CardTitle>
                <Button size="sm" variant="outline" onClick={() => setOpenAddJam(true)}>
                  <Plus className="h-3.5 w-3.5" /> Tambah
                </Button>
              </CardHeader>
              <CardContent>
                {jams.length === 0 ? (
                  <EmptyState title="Belum ada pengaturan jam pelajaran" />
                ) : (
                  <div className="divide-y divide-border max-h-80 overflow-y-auto">
                    {jams.map((jm) => (
                      <div key={jm.id} className="flex items-center justify-between py-2 text-sm tabular-nums">
                        <div>
                          <Badge variant="outline" className="mr-2">{jm.hariTipe}</Badge>
                          Jam {jm.jamKe} ({jm.waktuMulai} - {jm.waktuSelesai}) {jm.isIstirahat && "• Istirahat"}
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={async () => {
                            await apiFetch(`/api/jam-pelajaran/${jm.id}`, { method: "DELETE" });
                            qc.invalidateQueries({ queryKey: ["jadwal-bundle"] });
                          }}
                          aria-label="Hapus jam pelajaran"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* Dialogs for WAKA */}
      <Dialog open={openAddJadwal} onOpenChange={setOpenAddJadwal}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Jadwal Pelajaran</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <NativeSelect value={newJadwal.kelasId} onChange={(e) => setNewJadwal((p) => ({ ...p, kelasId: e.target.value }))}>
              <option value="">Pilih Kelas...</option>
              {(classesQuery.data?.data || []).map((c: any) => <option key={c.id} value={c.id}>{c.nama}</option>)}
            </NativeSelect>
            <NativeSelect value={newJadwal.guruId} onChange={(e) => setNewJadwal((p) => ({ ...p, guruId: e.target.value }))}>
              <option value="">Pilih Guru...</option>
              {(bundleQuery.data?.gurus || []).map((g: any) => <option key={g.id} value={g.id}>{g.nama}</option>)}
            </NativeSelect>
            <NativeSelect value={newJadwal.mapelId} onChange={(e) => setNewJadwal((p) => ({ ...p, mapelId: e.target.value }))}>
              <option value="">Pilih Mata Pelajaran...</option>
              {(bundleQuery.data?.mapels || []).map((m: any) => <option key={m.id} value={m.id}>{m.kode} - {m.nama}</option>)}
            </NativeSelect>
            <div className="grid grid-cols-3 gap-2">
              <NativeSelect value={String(newJadwal.hari)} onChange={(e) => setNewJadwal((p) => ({ ...p, hari: Number(e.target.value) }))}>
                {[1, 2, 3, 4, 5, 6].map((h) => <option key={h} value={h}>{HARI_LABEL[h]}</option>)}
              </NativeSelect>
              <Input type="number" min={1} max={12} value={newJadwal.jamMulai} onChange={(e) => setNewJadwal((p) => ({ ...p, jamMulai: Number(e.target.value) }))} placeholder="Jam Mulai" />
              <Input type="number" min={1} max={12} value={newJadwal.jamSelesai} onChange={(e) => setNewJadwal((p) => ({ ...p, jamSelesai: Number(e.target.value) }))} placeholder="Jam Selesai" />
            </div>
            <Button className="w-full" onClick={() => saveJadwalMut.mutate()} disabled={saveJadwalMut.isPending}>Simpan Jadwal</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={openAddMapel} onOpenChange={setOpenAddMapel}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Mata Pelajaran</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <Input value={newMapel.kode} onChange={(e) => setNewMapel((p) => ({ ...p, kode: e.target.value }))} placeholder="Kode (cth: MAT-01)" />
            <Input value={newMapel.nama} onChange={(e) => setNewMapel((p) => ({ ...p, nama: e.target.value }))} placeholder="Nama Mata Pelajaran" />
            <Button className="w-full" onClick={() => saveMapelMut.mutate()}>Simpan</Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={openAddJam} onOpenChange={setOpenAddJam}>
        <DialogContent>
          <DialogHeader><DialogTitle>Tambah Jam Pelajaran</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <NativeSelect value={newJam.hariTipe} onChange={(e) => setNewJam((p) => ({ ...p, hariTipe: e.target.value }))}>
              <option value="SENIN-KAMIS">SENIN-KAMIS</option>
              <option value="JUMAT">JUMAT</option>
            </NativeSelect>
            <div className="grid grid-cols-3 gap-2">
              <Input type="number" value={newJam.jamKe} onChange={(e) => setNewJam((p) => ({ ...p, jamKe: Number(e.target.value) }))} placeholder="Jam ke" />
              <Input value={newJam.waktuMulai} onChange={(e) => setNewJam((p) => ({ ...p, waktuMulai: e.target.value }))} placeholder="07:00" />
              <Input value={newJam.waktuSelesai} onChange={(e) => setNewJam((p) => ({ ...p, waktuSelesai: e.target.value }))} placeholder="07:45" />
            </div>
            <Button className="w-full" onClick={() => saveJamMut.mutate()}>Simpan</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
