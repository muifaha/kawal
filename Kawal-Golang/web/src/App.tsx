import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { AppProvider, useApp } from "@/contexts/AppContext";
import { AppShell } from "@/components/AppShell";
import { LoadingRows } from "@/components/kawal/StateViews";
import { LoginPage } from "@/pages/LoginPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { AbsensiPage } from "@/pages/AbsensiPage";
import { PelanggaranPage } from "@/pages/PelanggaranPage";
import { ApprovalPage } from "@/pages/ApprovalPage";
import { RekapPelanggaranPage } from "@/pages/RekapPelanggaranPage";
import { RemisiPage } from "@/pages/RemisiPage";
import { PrestasiPage } from "@/pages/PrestasiPage";
import { PenangananPage } from "@/pages/PenangananPage";
import { BimbinganPage, RujukanPage } from "@/pages/BimbinganRujukanPage";
import { JadwalJurnalPage } from "@/pages/JadwalJurnalPage";
import { JurnalCetakPage } from "@/pages/JurnalCetakPage";
import { MateriPage, PenilaianPage } from "@/pages/PenilaianMateriPage";
import { AdministrasiPage } from "@/pages/AdministrasiPage";
import { KesiswaanPage } from "@/pages/KesiswaanPage";
import { PengaturanPage } from "@/pages/PengaturanPage";
import { AlumniPublicPage, RekapAlumniPage } from "@/pages/AlumniPages";
import { PpidPublicPage, RekapPpidPage } from "@/pages/PpidPages";
import { ProfilePage } from "@/pages/ProfilePage";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15_000,
    },
  },
});

function Protected({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user, loadingUser } = useApp();
  if (loadingUser) {
    return (
      <div className="p-8 max-w-4xl mx-auto">
        <LoadingRows count={6} />
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  if (roles && roles.length > 0 && !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AppProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/alumni" element={<AlumniPublicPage />} />
            <Route path="/ppid" element={<PpidPublicPage />} />
            <Route path="/jurnal/cetak" element={<JurnalCetakPage />} />

            <Route path="/dashboard" element={<Protected><DashboardPage /></Protected>} />
            <Route path="/absensi" element={<Protected roles={["SEKRETARIS", "WAKA", "BK"]}><AbsensiPage /></Protected>} />
            <Route path="/rekap-kedisiplinan" element={<Protected roles={["BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET", "OSIS"]}><RekapPelanggaranPage /></Protected>} />
            <Route path="/rekap-absensi" element={<Protected roles={["BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET"]}><RekapPelanggaranPage /></Protected>} />
            <Route path="/pelanggaran" element={<Protected roles={["BK", "WALAS", "GURU", "OSIS", "PIKET", "WAKA"]}><PelanggaranPage /></Protected>} />
            <Route path="/approval" element={<Protected roles={["BK", "WAKA"]}><ApprovalPage /></Protected>} />
            <Route path="/rekap-pelanggaran" element={<Protected roles={["BK", "WAKA", "WALAS", "GURU", "SEKRETARIS", "PIKET", "OSIS"]}><RekapPelanggaranPage /></Protected>} />
            <Route path="/remisi" element={<Protected roles={["BK", "WAKA"]}><RemisiPage /></Protected>} />
            <Route path="/prestasi" element={<Protected roles={["WAKA", "BK", "GURU", "PEMBINA_OSIS", "WALAS"]}><PrestasiPage /></Protected>} />
            <Route path="/penanganan" element={<Protected roles={["BK", "WAKA", "WALAS"]}><PenangananPage /></Protected>} />
            <Route path="/bimbingan" element={<Protected roles={["BK", "WAKA", "WALAS"]}><BimbinganPage /></Protected>} />
            <Route path="/rujukan" element={<Protected roles={["BK", "WAKA", "WALAS", "GURU"]}><RujukanPage /></Protected>} />
            <Route path="/jadwal" element={<Protected roles={["WAKA", "WALAS", "GURU", "PIKET"]}><JadwalJurnalPage /></Protected>} />
            <Route path="/penilaian" element={<Protected roles={["WAKA", "WALAS", "GURU"]}><PenilaianPage /></Protected>} />
            <Route path="/materi" element={<Protected roles={["WAKA", "WALAS", "GURU"]}><MateriPage /></Protected>} />
            <Route path="/administrasi" element={<Protected roles={["WAKA", "WALAS", "GURU"]}><AdministrasiPage /></Protected>} />
            <Route path="/kesiswaan" element={<Navigate to="/kesiswaan/tahun-ajaran" replace />} />
            <Route path="/kesiswaan/:section" element={<Protected roles={["WAKA"]}><KesiswaanPage /></Protected>} />
            <Route path="/pengaturan" element={<Navigate to="/pengaturan/hari-libur" replace />} />
            <Route path="/pengaturan/:section" element={<Protected roles={["WAKA"]}><PengaturanPage /></Protected>} />
            <Route path="/rekap-alumni" element={<Protected roles={["WAKA", "BK", "WALAS", "GURU"]}><RekapAlumniPage /></Protected>} />
            <Route path="/rekap-ppid" element={<Protected roles={["WAKA", "BK"]}><RekapPpidPage /></Protected>} />
            <Route path="/profile" element={<Protected><ProfilePage /></Protected>} />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Routes>
        </BrowserRouter>
        <Toaster richColors position="top-right" />
      </AppProvider>
    </QueryClientProvider>
  );
}

export default App;
