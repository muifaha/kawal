import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  CalendarCheck,
  ClipboardList,
  AlertTriangle,
  CheckSquare,
  Sparkles,
  Trophy,
  HeartHandshake,
  BookOpen,
  Award,
  Printer,
  CalendarOff,
  Building2,
  GraduationCap,
  FileText,
  User,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { NativeSelect } from "@/components/ui/select";

interface NavItem {
  label: string;
  href: string;
  icon: any;
  roles: string[];
}

interface NavGroup {
  group: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: "Utama",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        roles: ["WAKA", "BK", "WALAS", "GURU", "OSIS", "SEKRETARIS", "PIKET", "PEMBINA_OSIS"],
      },
    ],
  },
  {
    group: "Kehadiran",
    items: [
      { label: "Absensi Harian", href: "/absensi", icon: CalendarCheck, roles: ["SEKRETARIS", "WAKA", "BK"] },
    ],
  },
  {
    group: "Pembelajaran",
    items: [
      { label: "Jadwal & Jurnal", href: "/jadwal", icon: BookOpen, roles: ["WAKA", "WALAS", "GURU", "PIKET"] },
      { label: "Penilaian Siswa", href: "/penilaian", icon: Award, roles: ["WAKA", "WALAS", "GURU"] },
      { label: "Manajemen Materi", href: "/materi", icon: FileText, roles: ["WAKA", "WALAS", "GURU"] },
      { label: "Cetak Administrasi", href: "/administrasi", icon: Printer, roles: ["WAKA", "WALAS", "GURU"] },
    ],
  },
  {
    group: "Kedisiplinan",
    items: [
      { label: "Lapor Pelanggaran", href: "/pelanggaran", icon: AlertTriangle, roles: ["BK", "WALAS", "GURU", "OSIS", "PIKET", "WAKA"] },
      { label: "Persetujuan BK", href: "/approval", icon: CheckSquare, roles: ["BK", "WAKA"] },
      { label: "Rekap Kedisiplinan", href: "/rekap-kedisiplinan", icon: ShieldAlert, roles: ["BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET", "OSIS"] },
      { label: "Remisi Poin", href: "/remisi", icon: Sparkles, roles: ["BK", "WAKA"] },
      { label: "Prestasi Siswa", href: "/prestasi", icon: Trophy, roles: ["WAKA", "BK", "GURU", "PEMBINA_OSIS", "WALAS"] },
    ],
  },
  {
    group: "Layanan Siswa",
    items: [
      { label: "Penanganan & Panggilan", href: "/penanganan", icon: UserCheck, roles: ["BK", "WAKA", "WALAS"] },
      { label: "Bimbingan Konseling", href: "/bimbingan", icon: HeartHandshake, roles: ["BK", "WAKA", "WALAS"] },
      { label: "Rujukan BK", href: "/rujukan", icon: ClipboardList, roles: ["BK", "WAKA", "WALAS", "GURU"] },
    ],
  },
  {
    group: "Layanan Publik",
    items: [
      { label: "Alumni & Tracer", href: "/rekap-alumni", icon: GraduationCap, roles: ["WAKA", "BK", "WALAS", "GURU"] },
      { label: "Layanan PPID", href: "/rekap-ppid", icon: FileText, roles: ["WAKA", "BK"] },
    ],
  },
  {
    group: "Master Data",
    items: [
      { label: "Tahun Ajaran", href: "/kesiswaan/tahun-ajaran", icon: CalendarCheck, roles: ["WAKA"] },
      { label: "Siswa", href: "/kesiswaan/siswa", icon: GraduationCap, roles: ["WAKA"] },
      { label: "Kelas", href: "/kesiswaan/kelas", icon: BookOpen, roles: ["WAKA"] },
      { label: "Pengguna", href: "/kesiswaan/pengguna", icon: User, roles: ["WAKA"] },
      { label: "Poin Pelanggaran", href: "/kesiswaan/pelanggaran", icon: ShieldAlert, roles: ["WAKA"] },
      { label: "Remisi", href: "/kesiswaan/remisi", icon: Sparkles, roles: ["WAKA"] },
    ],
  },
  {
    group: "Pengaturan Sekolah",
    items: [
      { label: "Hari Libur", href: "/pengaturan/hari-libur", icon: CalendarOff, roles: ["WAKA"] },
      { label: "Instansi", href: "/pengaturan/instansi", icon: Building2, roles: ["WAKA"] },
    ],
  },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout, theme, toggleTheme, settings, tahunAjarans, selectedTaId, setSelectedTaId, isArchiveMode } = useApp();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  if (!user) return null;

  const visibleGroups = NAV_GROUPS.map((g) => ({
    ...g,
    items: g.items.filter((it) => it.roles.includes(user.role)),
  })).filter((g) => g.items.length > 0);

  const mobileTabs: NavItem[] = (() => {
    if (user.role === "SEKRETARIS") {
      return [
        { label: "Beranda", href: "/dashboard", icon: LayoutDashboard, roles: [] },
        { label: "Absensi", href: "/absensi", icon: CalendarCheck, roles: [] },
        { label: "Riwayat", href: "/rekap-kedisiplinan?tab=bulanan", icon: ClipboardList, roles: [] },
        { label: "Profil", href: "/profile", icon: User, roles: [] },
      ];
    }
    if (user.role === "GURU") {
      return [
        { label: "Beranda", href: "/dashboard", icon: LayoutDashboard, roles: [] },
        { label: "Jurnal", href: "/jadwal", icon: BookOpen, roles: [] },
        { label: "Nilai", href: "/penilaian", icon: Award, roles: [] },
        { label: "Profil", href: "/profile", icon: User, roles: [] },
      ];
    }
    if (user.role === "PIKET") {
      return [
        { label: "Beranda", href: "/dashboard", icon: LayoutDashboard, roles: [] },
        { label: "Absensi", href: "/rekap-kedisiplinan?tab=bulanan", icon: ClipboardList, roles: [] },
        { label: "Lapor", href: "/pelanggaran", icon: AlertTriangle, roles: [] },
        { label: "Profil", href: "/profile", icon: User, roles: [] },
      ];
    }
    return [];
  })();

  const schoolName = settings.schoolName || "SMAN 6 Tangerang";

  const renderNavLinks = (isMobile = false) => (
    <nav className="flex-1 space-y-4 px-3 py-4 overflow-y-auto" aria-label="Menu utama">
      {visibleGroups.map((g) => (
        <div key={g.group} className="space-y-1">
          {(!collapsed || isMobile) && (
            <div className="px-2.5 pb-1 text-[11px] font-medium text-muted-foreground">{g.group}</div>
          )}
          {g.items.map((item) => {
            const Icon = item.icon;
            const active = location.pathname === item.href || location.pathname.startsWith(item.href + "/");
            return (
              <Link
                key={item.href}
                to={item.href}
                onClick={() => setMobileOpen(false)}
                title={collapsed && !isMobile ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-screen flex bg-background text-foreground">
      {/* Desktop Sidebar */}
      <aside
        className={cn(
          "no-print hidden md:flex md:flex-col md:fixed md:inset-y-0 border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-all duration-150",
          collapsed ? "md:w-16" : "md:w-64"
        )}
      >
        <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-3">
          {!collapsed && (
            <Link to="/dashboard" className="flex items-center gap-2.5 min-w-0">
              {settings.schoolLogo ? (
                <img src={settings.schoolLogo} alt="Logo sekolah" className="h-7 w-7 rounded object-contain bg-background border border-border p-0.5 shrink-0" />
              ) : (
                <div className="flex h-7 w-7 items-center justify-center rounded bg-primary text-primary-foreground text-xs font-bold shrink-0">
                  K
                </div>
              )}
              <div className="min-w-0">
                <div className="text-sm font-semibold truncate">{schoolName}</div>
                <div className="text-[11px] text-muted-foreground leading-none">Kawal Sekolah</div>
              </div>
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            className="h-8 w-8 shrink-0"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </Button>
        </div>

        {renderNavLinks(false)}

        <div className="border-t border-sidebar-border p-3 space-y-1">
          <Link
            to="/profile"
            className={cn(
              "flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
              location.pathname === "/profile"
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            )}
          >
            <User className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span className="truncate">Profil Saya</span>}
          </Link>
          <button
            type="button"
            onClick={logout}
            className="w-full flex items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium text-muted-foreground hover:bg-destructive/10 hover:text-destructive transition-colors"
          >
            <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!collapsed && <span>Keluar</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="no-print fixed inset-0 z-50 md:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <div className="fixed inset-y-0 left-0 w-72 max-w-[85vw] bg-sidebar border-r border-sidebar-border flex flex-col">
            <div className="flex h-14 items-center justify-between border-b border-sidebar-border px-4">
              <div className="flex items-center gap-2 min-w-0">
                {settings.schoolLogo && (
                  <img src={settings.schoolLogo} alt="Logo" className="h-7 w-7 rounded object-contain border border-border p-0.5" />
                )}
                <span className="text-sm font-semibold truncate">{schoolName}</span>
              </div>
              <Button variant="ghost" size="icon" onClick={() => setMobileOpen(false)} aria-label="Tutup menu">
                <X className="h-5 w-5" />
              </Button>
            </div>
            {renderNavLinks(true)}
            <div className="border-t border-sidebar-border p-3 space-y-1">
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <User className="h-4 w-4" />
                <span>Profil Saya</span>
              </Link>
              <button
                type="button"
                onClick={logout}
                className="w-full flex items-center gap-3 rounded-md px-3 py-2.5 text-sm font-medium text-destructive hover:bg-destructive/10"
              >
                <LogOut className="h-4 w-4" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content */}
      <div className={cn("flex-1 flex flex-col min-w-0 transition-all duration-150", collapsed ? "md:pl-16" : "md:pl-64")}>
        <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <Button variant="ghost" size="icon" className="md:hidden h-9 w-9" onClick={() => setMobileOpen(true)} aria-label="Buka menu navigasi">
              <Menu className="h-5 w-5" />
            </Button>
            <div className="hidden sm:flex items-center gap-2 text-xs text-muted-foreground">
              <span className="font-medium text-foreground">{schoolName}</span>
              <span>/</span>
              <Badge variant="outline" className="text-[11px] font-medium">
                {user.role}
              </Badge>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            {tahunAjarans.length > 0 && (
              <div className="w-32 sm:w-44">
                <NativeSelect
                  aria-label="Pilih Tahun Ajaran"
                  value={selectedTaId}
                  onChange={(e) => setSelectedTaId(e.target.value)}
                  className="h-8 text-xs truncate"
                >
                  {tahunAjarans.map((ta) => (
                    <option key={ta.id} value={ta.id}>
                      TA {ta.nama} {ta.isActive ? "(Aktif)" : "(Arsip)"}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            )}

            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              className="h-8 w-8 shrink-0"
              aria-label={theme === "dark" ? "Aktifkan Mode Terang" : "Aktifkan Mode Gelap"}
              title={theme === "dark" ? "Mode Terang" : "Mode Gelap"}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </Button>

            <Link to="/profile" className="hidden sm:flex flex-col items-end text-right hover:opacity-80">
              <span className="text-xs font-medium leading-tight max-w-[160px] truncate">{user.nama}</span>
              <span className="text-[11px] text-muted-foreground">@{user.username}</span>
            </Link>
          </div>
        </header>

        {isArchiveMode && (
          <div className="no-print border-b border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-medium text-amber-800 dark:text-amber-300">
            Mode arsip tahun ajaran nonaktif sedang dipilih. Gunakan tahun ajaran aktif untuk input data harian.
          </div>
        )}

        <main className={cn("flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto", mobileTabs.length > 0 && "pb-20 md:pb-6")}>
          {children}
        </main>

        {mobileTabs.length > 0 && (
          <nav
            aria-label="Navigasi cepat mobile"
            className="no-print fixed bottom-0 left-0 right-0 z-30 flex md:hidden border-t border-border bg-background"
          >
            {mobileTabs.map((t) => {
              const Icon = t.icon;
              const active = location.pathname === t.href;
              return (
                <Link
                  key={t.href}
                  to={t.href}
                  className={cn(
                    "flex-1 flex flex-col items-center justify-center gap-1 py-2 text-[11px] font-medium min-h-[52px]",
                    active ? "text-foreground bg-muted/60" : "text-muted-foreground"
                  )}
                >
                  <Icon className="h-4 w-4" aria-hidden="true" />
                  <span>{t.label}</span>
                </Link>
              );
            })}
          </nav>
        )}
      </div>
    </div>
  );
}
