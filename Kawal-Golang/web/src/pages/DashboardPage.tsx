import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import {
  CalendarCheck,
  AlertTriangle,
  Users,
  Send,
  BookOpen,
  Bell,
  ArrowRight,
  CheckCircle2,
  Clock,
  Trophy,
  Globe,
  Zap,
  UserPlus,
  ShieldAlert,
  Pencil,
  Plus,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { formatDateIndo, formatDateTimeIndo, formatPoin } from "@/lib/utils";
import { PageHeader, LoadingRows, ErrorBanner, EmptyState } from "@/components/kawal/StateViews";
import { PoinMeter } from "@/components/kawal/PoinMeter";
import { AttendanceBadge, ViolationStatusBadge } from "@/components/kawal/StatusBadge";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function TodaySchedulesCard({ schedules }: { schedules: any[] }) {
  if (!schedules || schedules.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          <span>Jadwal Mengajar Hari Ini</span>
        </CardTitle>
        <CardDescription>Klik sesi untuk langsung mengisi atau melengkapi jurnal mengajar</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {schedules.map((s: any) => (
            <Link
              key={s.jadwalId}
              to={`/jadwal?jadwalId=${encodeURIComponent(s.jadwalId)}`}
              className="flex items-center justify-between rounded-md border border-border p-3 hover:bg-accent transition-colors"
            >
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{s.kelasNama} - {s.mapelNama}</div>
                <div className="text-xs text-muted-foreground tabular-nums">Jam ke {s.jamMulai} s/d {s.jamSelesai}</div>
              </div>
              <Badge variant={s.status === "TERKIRIM" ? "default" : "outline"} className="shrink-0">
                {s.status === "TERKIRIM" ? (
                  <><CheckCircle2 className="h-3 w-3" /> Terkirim</>
                ) : s.status === "DRAFT" ? (
                  <><Clock className="h-3 w-3" /> Draft</>
                ) : (
                  "Belum"
                )}
              </Badge>
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

function TopStudentsCard({ topStudents, thresholds }: { topStudents: any[]; thresholds: { t1: number; t2: number; t3: number } }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Pemantauan Poin & Alfa Siswa</CardTitle>
        <CardDescription>Siswa dengan akumulasi poin pelanggaran tertinggi atau alfa berulang</CardDescription>
      </CardHeader>
      <CardContent>
        {topStudents.length === 0 ? (
          <EmptyState title="Belum ada siswa melewati ambang perhatian" />
        ) : (
          <div className="divide-y divide-border">
            {topStudents.slice(0, 6).map((st: any) => (
              <div key={st.id} className="py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <span className="font-medium truncate">{st.nama}</span>
                    <span className="text-xs text-muted-foreground ml-2">{st.kelas}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 text-xs tabular-nums">
                    {st.alfaCount >= 3 && (
                      <Badge variant="outline" className="border-[var(--alfa)]/40 text-[var(--alfa)]">
                        Alfa {st.alfaCount}x
                      </Badge>
                    )}
                    <Link
                      to={`/rekap-kedisiplinan?siswaId=${encodeURIComponent(st.id)}`}
                      className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
                    >
                      <span>{formatPoin(st.netPoin)}</span>
                      <ArrowRight className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
                <PoinMeter poin={st.netPoin} t1={thresholds.t1} t2={thresholds.t2} t3={thresholds.t3} compact />
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MissingTodayCard({ missingToday, emptyTitle }: { missingToday: any[]; emptyTitle: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Kelengkapan Absensi Hari Ini</CardTitle>
        <CardDescription>Daftar kelas yang belum mengisi daftar hadir harian</CardDescription>
      </CardHeader>
      <CardContent>
        {missingToday.length === 0 ? (
          <EmptyState title={emptyTitle} description="Tidak ada kelas aktif yang tertinggal pada hari berjalan." />
        ) : (
          <div className="flex flex-wrap gap-2">
            {missingToday.map((mc: any) => (
              <Link
                key={mc.kelasId}
                to={`/absensi?kelasId=${encodeURIComponent(mc.kelasId)}`}
                className="inline-flex items-center gap-1.5 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-accent transition-colors"
              >
                <span>{mc.kelasNama}</span>
                <span className="text-muted-foreground tabular-nums">({mc.totalSiswa})</span>
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function WakaBkDashboard({ user, d, waMutation }: { user: any; d: any; waMutation: any }) {
  const att = d.attendance || {};
  const th = d.thresholds || { t1: 25, t2: 50, t3: 75 };
  const pct = att.totalSiswa > 0 ? Math.round((att.hadir / att.totalSiswa) * 100) : 0;
  const assigned: any[] = d.assignedClasses || [];
  const uncreatedSummons: any[] = d.uncreatedSummons || [];
  const pendingReferrals: any[] = d.pendingReferrals || [];
  const trend: any[] = d.violationTrend || [];
  const journalSummary = d.journalSummary;
  const maxTrend = Math.max(1, ...trend.map((t) => t.jumlah || 0));

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.nama || "Pengguna"}`}
        description={
          user?.role === "BK"
            ? `Dashboard Guru BK (${d.today || "-"}) • ${assigned.length > 0 ? `Kelas binaan: ${assigned.map((c) => c.nama).join(", ")}` : "Belum ada kelas binaan"}`
            : `Ringkasan operasional harian sekolah (${d.today || "-"}) • Waka Kesiswaan`
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/absensi">
                <CalendarCheck className="h-4 w-4" />
                <span>Isi Absensi</span>
              </Link>
            </Button>
            <Button variant="outline" size="sm" onClick={() => waMutation.mutate()} disabled={waMutation.isPending}>
              <Send className="h-4 w-4" />
              <span>{waMutation.isPending ? "Mengirim..." : "Kirim Rekap WA Sekolah"}</span>
            </Button>
          </div>
        }
      />

      {d.isHoliday && (
        <Alert variant="warning">
          Hari ini tercatat sebagai hari libur: <strong>{d.holidayName}</strong>.
        </Alert>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>{user?.role === "BK" ? "Kehadiran Kelas Binaan" : "Kehadiran Hari Ini"}</span>
              <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{pct}%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            Hadir {att.hadir || 0} dari {att.totalSiswa || 0} siswa aktif (S:{att.sakit || 0} I:{att.izin || 0} A:{att.alfa || 0} D:{att.dispensasi || 0})
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Kelas Belum Absen</span>
              <CalendarCheck className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{(d.missingToday || []).length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {user?.role === "BK" ? "Kelas binaan belum absen hari ini" : "Kelas belum mengirim absensi hari ini"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Antrean Persetujuan BK</span>
              <AlertTriangle className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{d.pendingViolations || 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs">
            <Link to="/approval" className="text-foreground underline underline-offset-4">
              Tinjau antrean laporan
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center justify-between">
              <span>Pemanggilan Aktif</span>
              <Bell className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">{d.pendingSummons || 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs">
            <Link to="/penanganan" className="text-foreground underline underline-offset-4">
              Kelola pemanggilan
            </Link>
          </CardContent>
        </Card>
      </div>

      {user?.role === "WAKA" && (journalSummary || trend.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {journalSummary && (
            <Card>
              <CardHeader>
                <CardTitle>Monitoring Jurnal Mengajar Hari Ini</CardTitle>
                <CardDescription>Keterisian jurnal pembelajaran seluruh kelas pada jadwal hari ini</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-baseline justify-between">
                  <div className="text-2xl font-bold tabular-nums">
                    {journalSummary.filledSessions || 0} / {journalSummary.totalSessions || 0} sesi
                  </div>
                  <Link to="/jadwal" className="text-xs underline underline-offset-4">
                    Lihat Matriks Jurnal
                  </Link>
                </div>
                <div className="h-2 w-full rounded-full bg-muted overflow-hidden">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{
                      width: `${journalSummary.totalSessions > 0 ? Math.min(100, Math.round((journalSummary.filledSessions / journalSummary.totalSessions) * 100)) : 0}%`,
                    }}
                  />
                </div>
              </CardContent>
            </Card>
          )}

          {trend.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Tren Pelanggaran 7 Hari Terakhir</CardTitle>
                <CardDescription>Jumlah laporan pelanggaran masuk per hari</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex items-end gap-2 h-24 pt-2">
                  {trend.map((t) => (
                    <div key={t.tanggal} className="flex-1 flex flex-col items-center gap-1">
                      <div className="text-[10px] font-medium tabular-nums text-muted-foreground">{t.jumlah}</div>
                      <div className="w-full rounded-t bg-muted flex items-end h-14 overflow-hidden">
                        <div className="w-full bg-primary rounded-t" style={{ height: `${Math.max(12, Math.round((t.jumlah / maxTrend) * 100))}%` }} />
                      </div>
                      <div className="text-[10px] tabular-nums text-muted-foreground">{t.tanggal.slice(5)}</div>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      <TodaySchedulesCard schedules={d.todaySchedules || []} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <MissingTodayCard
          missingToday={d.missingToday || []}
          emptyTitle={user?.role === "BK" ? "Semua kelas binaan sudah mengisi absensi" : "Semua kelas sudah mengisi absensi"}
        />
        <TopStudentsCard topStudents={d.topStudents || []} thresholds={th} />
      </div>

      {(uncreatedSummons.length > 0 || pendingReferrals.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <Card>
            <CardHeader>
              <CardTitle>Siswa Melewati Ambang Poin Belum Dipanggil</CardTitle>
              <CardDescription>Siswa melewati ambang poin ({th.t1}/{th.t2}/{th.t3}) yang belum memiliki catatan pemanggilan</CardDescription>
            </CardHeader>
            <CardContent>
              {uncreatedSummons.length === 0 ? (
                <EmptyState title="Semua siswa di atas ambang sudah diproses" />
              ) : (
                <div className="rounded-lg border border-border bg-card">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Nama Siswa</TableHead>
                        <TableHead>Kelas</TableHead>
                        <TableHead className="text-right">Poin</TableHead>
                        <TableHead className="text-right">Aksi</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {uncreatedSummons.slice(0, 6).map((us: any) => (
                        <TableRow key={`${us.siswaId}-${us.thresholdPoints}`}>
                          <TableCell className="font-medium text-sm">{us.nama}</TableCell>
                          <TableCell className="text-xs">{us.kelas}</TableCell>
                          <TableCell className="text-right tabular-nums text-xs font-semibold">{formatPoin(us.netPoin)}</TableCell>
                          <TableCell className="text-right">
                            <Link to="/penanganan" className="text-xs underline underline-offset-4">
                              Proses ({us.thresholdPoints})
                            </Link>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserPlus className="h-4 w-4" aria-hidden="true" />
                <span>Rujukan BK Menunggu Tindak Lanjut</span>
              </CardTitle>
              <CardDescription>Rujukan terbaru dari Guru Mapel atau Wali Kelas berstatus PENDING</CardDescription>
            </CardHeader>
            <CardContent>
              {pendingReferrals.length === 0 ? (
                <EmptyState title="Tidak ada rujukan PENDING saat ini" />
              ) : (
                <div className="divide-y divide-border">
                  {pendingReferrals.map((rf: any) => (
                    <div key={rf.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-medium truncate">
                          {rf.siswaNama} <span className="text-xs text-muted-foreground">({rf.kelasNama})</span>
                        </div>
                        <div className="text-xs text-muted-foreground truncate">
                          Dari {rf.pembuatNama} • {rf.kategori}: {rf.deskripsi}
                        </div>
                      </div>
                      <Button asChild size="sm" variant="outline" className="shrink-0">
                        <Link to="/rujukan">Tindak Lanjuti</Link>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}

function WalasDashboard({ user, d }: { user: any; d: any }) {
  const att = d.attendance || {};
  const th = d.thresholds || { t1: 25, t2: 50, t3: 75 };
  const pct = att.totalSiswa > 0 ? Math.round((att.hadir / att.totalSiswa) * 100) : 0;
  const classNames = (d.assignedClasses || []).map((c: any) => c.nama).join(", ") || "-";
  const absentToday: any[] = d.todayAbsentStudents || [];
  const isMissing = (d.missingToday || []).length > 0;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.nama || "Wali Kelas"}`}
        description={`Dashboard Wali Kelas ${classNames} • ${d.today || "-"}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/jadwal">
                <BookOpen className="h-4 w-4" />
                <span>Jadwal & Jurnal</span>
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/rekap-kedisiplinan?tab=bulanan">Rekap Kelas</Link>
            </Button>
          </div>
        }
      />

      {d.isHoliday && (
        <Alert variant="warning">
          Hari ini tercatat sebagai hari libur: <strong>{d.holidayName}</strong>.
        </Alert>
      )}

      {isMissing && (
        <Alert variant="warning">
          Sekretaris kelas <strong>{classNames}</strong> belum mengisi absensi harian hari ini.
        </Alert>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Kehadiran Kelas Hari Ini</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{pct}%</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            Hadir {att.hadir || 0} dari {att.totalSiswa || 0} siswa perwalian
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Status Absensi Kelas</CardDescription>
            <CardTitle className="text-2xl">{isMissing ? "Belum Diisi" : "Tercatat"}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {isMissing ? "Hubungi sekretaris kelas" : "Absensi hari ini sudah tersimpan"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Tidak Hadir Hari Ini</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{absentToday.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground tabular-nums">
            S:{att.sakit || 0} I:{att.izin || 0} A:{att.alfa || 0} D:{att.dispensasi || 0}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Pemanggilan Aktif Kelas</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{d.pendingSummons || 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs">
            <Link to="/penanganan" className="underline underline-offset-4">
              Lihat pemanggilan & penanganan
            </Link>
          </CardContent>
        </Card>
      </div>

      <TodaySchedulesCard schedules={d.todaySchedules || []} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Siswa Tidak Hadir Hari Ini ({classNames})</CardTitle>
            <CardDescription>Daftar siswa perwalian berstatus Sakit, Izin, Alpha, atau Dispensasi</CardDescription>
          </CardHeader>
          <CardContent>
            {absentToday.length === 0 ? (
              <EmptyState title="Tidak ada siswa absen hari ini" />
            ) : (
              <div className="rounded-lg border border-border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-12">No</TableHead>
                      <TableHead>NIS</TableHead>
                      <TableHead>Nama Siswa</TableHead>
                      <TableHead className="text-right">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {absentToday.map((st: any, idx: number) => (
                      <TableRow key={st.id}>
                        <TableCell className="tabular-nums text-xs text-muted-foreground">{idx + 1}</TableCell>
                        <TableCell className="tabular-nums text-xs">{st.nis}</TableCell>
                        <TableCell className="font-medium text-sm">{st.nama}</TableCell>
                        <TableCell className="text-right"><AttendanceBadge status={st.status} /></TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <TopStudentsCard topStudents={d.topStudents || []} thresholds={th} />
      </div>
    </div>
  );
}

function GuruDashboard({ user, d }: { user: any; d: any }) {
  const schedules: any[] = d.todaySchedules || [];
  const filledToday = schedules.filter((s) => s.status === "TERKIRIM").length;
  const recentJournals: any[] = d.recentJournals || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.nama || "Guru"}`}
        description={`Dashboard Guru Mata Pelajaran • ${d.today || "-"}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/jadwal">
                <BookOpen className="h-4 w-4" />
                <span>Jadwal & Jurnal</span>
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/pelanggaran">Lapor Pelanggaran</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/rujukan">Rujukan BK</Link>
            </Button>
          </div>
        }
      />

      {d.isHoliday && (
        <Alert variant="warning">
          Hari ini tercatat sebagai hari libur: <strong>{d.holidayName}</strong>.
        </Alert>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Sesi Mengajar Hari Ini</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{schedules.length}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Jadwal pelajaran terjadwal hari ini</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Jurnal Terisi Hari Ini</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{filledToday}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Sesi sudah dilaporkan ke jurnal mengajar</CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Jurnal Tercatat</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{d.guruStats?.totalJurnalCount || 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Akumulasi riwayat jurnal Anda</CardContent>
        </Card>
      </div>

      {schedules.length > 0 ? (
        <TodaySchedulesCard schedules={schedules} />
      ) : (
        <Card>
          <CardHeader><CardTitle>Jadwal Mengajar Hari Ini</CardTitle></CardHeader>
          <CardContent><EmptyState title="Tidak ada agenda mengajar hari ini" /></CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Riwayat Jurnal Mengajar Terakhir</CardTitle>
          <CardDescription>8 catatan jurnal pembelajaran terbaru yang Anda kirim</CardDescription>
        </CardHeader>
        <CardContent>
          {recentJournals.length === 0 ? (
            <EmptyState title="Belum ada riwayat jurnal mengajar" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Kelas</TableHead>
                    <TableHead>Mata Pelajaran</TableHead>
                    <TableHead>Jam Ke</TableHead>
                    <TableHead>Materi / Kegiatan</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {recentJournals.map((j: any) => (
                    <TableRow key={j.id}>
                      <TableCell className="tabular-nums text-xs">{formatDateIndo(j.tanggal)}</TableCell>
                      <TableCell className="text-xs font-medium">{j.kelasNama}</TableCell>
                      <TableCell className="text-xs">{j.mapelNama}</TableCell>
                      <TableCell className="tabular-nums text-xs">{j.jamMulai} s/d {j.jamSelesai}</TableCell>
                      <TableCell className="text-xs max-w-[260px] truncate">{j.materi || j.jenisKegiatan}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PiketDashboard({ user, d }: { user: any; d: any }) {
  const [classFilter, setClassFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const att = d.attendance || {};
  const absentAll: any[] = d.todayAbsentStudents || [];
  const classes: any[] = d.assignedClasses || [];

  const filtered = absentAll.filter((it) => {
    if (classFilter !== "ALL" && it.kelasId !== classFilter) return false;
    if (statusFilter !== "ALL" && it.status !== statusFilter) return false;
    if (search.trim() && !it.nama.toLowerCase().includes(search.toLowerCase()) && !it.nis.includes(search)) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.nama || "Guru Piket"}`}
        description={`Monitoring Kehadiran & Kedisiplinan Harian (${d.today || "-"}) • Guru Piket`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/pelanggaran">
                <Plus className="h-4 w-4" />
                <span>Lapor Pelanggaran</span>
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/rekap-kedisiplinan?tab=bulanan">Rekap Absensi</Link>
            </Button>
          </div>
        }
      />

      {d.isHoliday && (
        <Alert variant="warning">
          Hari ini tercatat sebagai hari libur: <strong>{d.holidayName}</strong>.
        </Alert>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2"><CardDescription>Sakit (S)</CardDescription><CardTitle className="text-2xl tabular-nums">{att.sakit || 0}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Siswa tercatat sakit hari ini</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription>Izin (I)</CardDescription><CardTitle className="text-2xl tabular-nums">{att.izin || 0}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Siswa tercatat izin hari ini</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription>Alpha (A)</CardDescription><CardTitle className="text-2xl tabular-nums">{att.alfa || 0}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Siswa tanpa keterangan hari ini</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription>Dispensasi (D)</CardDescription><CardTitle className="text-2xl tabular-nums">{att.dispensasi || 0}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Siswa tugas/dispensasi hari ini</CardContent>
        </Card>
      </div>

      <MissingTodayCard missingToday={d.missingToday || []} emptyTitle="Seluruh kelas sudah mengisi absensi hari ini" />

      <Card>
        <CardHeader>
          <CardTitle>Siswa Tidak Hadir Hari Ini (Seluruh Kelas)</CardTitle>
          <CardDescription>Daftar siswa berstatus Sakit, Izin, Alpha, atau Dispensasi di seluruh kelas</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap gap-2">
            <NativeSelect className="w-40" value={classFilter} onChange={(e) => setClassFilter(e.target.value)} aria-label="Filter kelas piket">
              <option value="ALL">Semua Kelas</option>
              {classes.map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}
            </NativeSelect>
            <NativeSelect className="w-40" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter status ketidakhadiran">
              <option value="ALL">Semua Status</option>
              <option value="S">Sakit (S)</option>
              <option value="I">Izin (I)</option>
              <option value="A">Alpha (A)</option>
              <option value="D">Dispensasi (D)</option>
            </NativeSelect>
            <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama / NIS..." className="w-56" />
          </div>

          {filtered.length === 0 ? (
            <EmptyState title="Tidak ada data siswa tidak hadir yang cocok" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-12">No</TableHead>
                    <TableHead>Kelas</TableHead>
                    <TableHead>NIS</TableHead>
                    <TableHead>Nama Lengkap</TableHead>
                    <TableHead className="text-right">Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((st: any, idx: number) => (
                    <TableRow key={st.id}>
                      <TableCell className="tabular-nums text-xs text-muted-foreground">{idx + 1}</TableCell>
                      <TableCell className="text-xs font-medium">{st.kelasNama}</TableCell>
                      <TableCell className="tabular-nums text-xs">{st.nis}</TableCell>
                      <TableCell className="font-medium text-sm">{st.nama}</TableCell>
                      <TableCell className="text-right"><AttendanceBadge status={st.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function PembinaOsisDashboard({ user, d }: { user: any; d: any }) {
  const ps = d.prestasiStats || {};
  const list: any[] = d.recentPrestasi || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.nama || "Pembina OSIS"}`}
        description="Pusat Pendokumentasian Kejuaraan & Prestasi Siswa Terpadu"
        actions={
          <Button asChild size="sm">
            <Link to="/prestasi">
              <Trophy className="h-4 w-4" />
              <span>Kelola & Input Prestasi</span>
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardHeader className="pb-2"><CardDescription className="flex items-center justify-between"><span>Total Prestasi</span><Trophy className="h-4 w-4 text-muted-foreground" /></CardDescription><CardTitle className="text-2xl tabular-nums">{ps.totalPrestasi || 0}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Kejuaraan tercatat di sistem</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription className="flex items-center justify-between"><span>Tingkat Nasional+</span><Globe className="h-4 w-4 text-muted-foreground" /></CardDescription><CardTitle className="text-2xl tabular-nums">{ps.nationalPlusCount || 0}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Nasional & Internasional</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription className="flex items-center justify-between"><span>Siswa Berprestasi</span><Users className="h-4 w-4 text-muted-foreground" /></CardDescription><CardTitle className="text-2xl tabular-nums">{ps.uniqueStudentsCount || 0}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Penerima individu & tim</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2"><CardDescription className="flex items-center justify-between"><span>Total Remisi Poin</span><Zap className="h-4 w-4 text-muted-foreground" /></CardDescription><CardTitle className="text-2xl tabular-nums">-{formatPoin(ps.totalRemisiPoin || 0)}</CardTitle></CardHeader>
          <CardContent className="text-xs text-muted-foreground">Pengurangan poin pelanggaran otomatis</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Kejuaraan & Prestasi Siswa Terkini</CardTitle>
          <CardDescription>Daftar prestasi terbaru yang tercatat di sistem</CardDescription>
        </CardHeader>
        <CardContent>
          {list.length === 0 ? (
            <EmptyState title="Belum ada data prestasi siswa" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama Kejuaraan</TableHead>
                    <TableHead>Penerima / Anggota</TableHead>
                    <TableHead>Tingkat</TableHead>
                    <TableHead>Penyelenggara & Waktu</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((p: any) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-medium text-sm">{p.namaPrestasi}</TableCell>
                      <TableCell className="text-xs">{p.anggota}</TableCell>
                      <TableCell><Badge variant="outline">{p.tingkat}</Badge></TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {p.penyelenggara} • {formatDateIndo(p.waktuPelaksanaan)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SekretarisDashboard({ user, d }: { user: any; d: any }) {
  const att = d.attendance || {};
  const classNama = d.assignedClasses?.[0]?.nama || "-";
  const isSubmitted = (d.missingToday || []).length === 0 && (att.recorded || 0) > 0;
  const weekly: any[] = d.weeklyAbsent || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.nama || "Sekretaris"}`}
        description={`Sekretaris Kelas ${classNama} • ${d.today || "-"}`}
        actions={
          <Button asChild size="sm">
            <Link to="/absensi">
              {isSubmitted ? <Pencil className="h-4 w-4" /> : <CalendarCheck className="h-4 w-4" />}
              <span>{isSubmitted ? "Perbarui Absensi Hari Ini" : "Catat Absensi Hari Ini"}</span>
            </Link>
          </Button>
        }
      />

      {d.isHoliday && (
        <Alert variant="warning">
          Hari ini tercatat sebagai hari libur: <strong>{d.holidayName}</strong>.
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Status Absensi Kelas {classNama} Hari Ini</CardTitle>
          <CardDescription>Pencatatan dan pembaruan daftar hadir khusus hari berjalan</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge variant={isSubmitted ? "default" : "outline"}>
                {isSubmitted ? "Sudah Disimpan Hari Ini" : "Belum Diisi Hari Ini"}
              </Badge>
              <span className="text-xs text-muted-foreground tabular-nums">
                Total siswa aktif: {att.totalSiswa || 0}
              </span>
            </div>
            <div className="text-sm text-muted-foreground tabular-nums">
              H:{att.hadir || 0} • S:{att.sakit || 0} • I:{att.izin || 0} • A:{att.alfa || 0} • D:{att.dispensasi || 0}
            </div>
          </div>
          <Button asChild>
            <Link to="/absensi">
              <CalendarCheck className="h-4 w-4" />
              <span>{isSubmitted ? "Ubah Absensi Hari Ini" : "Isi Absensi Sekarang"}</span>
            </Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Ketidakhadiran Kelas Minggu Ini (Senin s/d Jumat)</CardTitle>
          <CardDescription>Siswa berstatus Sakit, Izin, Alpha, atau Dispensasi selama minggu berjalan</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {weekly.map((day: any) => (
            <div key={day.tanggal} className="rounded-lg border border-border p-3 space-y-2">
              <div className="flex items-center justify-between text-xs border-b border-border pb-2">
                <span className="font-semibold">{day.hari}, {formatDateIndo(day.tanggal)}</span>
                <span className="text-muted-foreground tabular-nums">
                  {day.absentStudents.length > 0 ? `${day.absentStudents.length} siswa tidak hadir` : "Nihil (Hadir Semua)"}
                </span>
              </div>
              {day.absentStudents.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {day.absentStudents.map((st: any) => (
                    <div key={st.id} className="flex items-center justify-between rounded-md border border-border/70 px-3 py-1.5 text-xs">
                      <span className="font-medium truncate">{st.nama}</span>
                      <AttendanceBadge status={st.status} />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}

function OsisDashboard({ user, d }: { user: any; d: any }) {
  const os = d.osisStats || {};
  const list: any[] = d.recentViolations || [];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Selamat datang, ${user?.nama || "OSIS"}`}
        description={`Dashboard Kedisiplinan OSIS • ${d.today || "-"}`}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link to="/pelanggaran">
                <ShieldAlert className="h-4 w-4" />
                <span>Lapor Pelanggaran</span>
              </Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link to="/rekap-kedisiplinan">Rekap Kedisiplinan</Link>
            </Button>
          </div>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Laporan Pelanggaran Hari Ini</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{os.todayReportsCount || 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Total laporan masuk di seluruh sekolah hari ini</CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Laporan Anda (7 Hari Terakhir)</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{os.myWeekReportsCount || 0}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">Kontribusi pencatatan kedisiplinan Anda</CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Laporan Pelanggaran Terbaru</CardTitle>
          <CardDescription>Riwayat laporan kedisiplinan terbaru yang tercatat di sistem</CardDescription>
        </CardHeader>
        <CardContent>
          {list.length === 0 ? (
            <EmptyState title="Belum ada laporan pelanggaran terbaru" />
          ) : (
            <div className="rounded-lg border border-border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Waktu</TableHead>
                    <TableHead>Siswa</TableHead>
                    <TableHead>Kelas</TableHead>
                    <TableHead>Pelanggaran</TableHead>
                    <TableHead className="text-right">Poin</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {list.map((v: any) => (
                    <TableRow key={v.id}>
                      <TableCell className="text-xs tabular-nums">{formatDateTimeIndo(v.tanggal)}</TableCell>
                      <TableCell className="font-medium text-sm">{v.siswaNama}</TableCell>
                      <TableCell className="text-xs">{v.kelasNama}</TableCell>
                      <TableCell className="text-xs max-w-[220px] truncate">{v.detailNama}</TableCell>
                      <TableCell className="text-right tabular-nums text-xs font-semibold">{formatPoin(v.poin)}</TableCell>
                      <TableCell><ViolationStatusBadge status={v.status} /></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function DashboardPage() {
  const { user, selectedTaId } = useApp();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ["dashboard", selectedTaId, user?.role],
    queryFn: () => apiFetch<{ data: any }>(`/api/dashboard?tahunAjaranId=${encodeURIComponent(selectedTaId)}`),
  });

  const waMutation = useMutation({
    mutationFn: () => apiFetch<{ message: string }>("/api/absensi/send-wa-sekolah", { method: "POST" }),
    onSuccess: (res) => toast.success(res.message || "Rekap dikirim ke Grup WA Sekolah."),
    onError: (err: any) => toast.error(err.message || "Gagal mengirim rekap ke Grup WA."),
  });

  if (isLoading) return <LoadingRows count={6} />;
  if (error) return <ErrorBanner message={(error as Error).message} onRetry={() => refetch()} />;

  const d = data?.data || {};
  switch (user?.role) {
    case "WALAS":
      return <WalasDashboard user={user} d={d} />;
    case "GURU":
      return <GuruDashboard user={user} d={d} />;
    case "PIKET":
      return <PiketDashboard user={user} d={d} />;
    case "PEMBINA_OSIS":
      return <PembinaOsisDashboard user={user} d={d} />;
    case "SEKRETARIS":
      return <SekretarisDashboard user={user} d={d} />;
    case "OSIS":
      return <OsisDashboard user={user} d={d} />;
    default:
      return <WakaBkDashboard user={user} d={d} waMutation={waMutation} />;
  }
}
