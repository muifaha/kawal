import React, { createContext, useContext, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";

export interface AuthUser {
  id: string;
  username: string;
  nama: string;
  role: string;
  nip?: string | null;
  whatsappNumber?: string | null;
  ttd?: string | null;
  kelasWalas?: { id?: string | null; nama?: string | null };
  kelasSekretaris?: { id?: string | null; nama?: string | null };
}

export interface TahunAjaran {
  id: string;
  nama: string;
  isActive: boolean;
  semesterAktif: string;
}

export interface SchoolSettings {
  schoolName?: string;
  schoolLogo?: string;
  provinceLogo?: string;
  schoolHeader?: string;
  schoolAddress?: string;
  schoolCity?: string;
  printPaperSize?: string;
  threshold1?: string;
  threshold2?: string;
  threshold3?: string;
}

interface AppContextValue {
  user: AuthUser | null;
  loadingUser: boolean;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
  theme: "light" | "dark";
  toggleTheme: () => void;
  settings: SchoolSettings;
  tahunAjarans: TahunAjaran[];
  selectedTaId: string;
  setSelectedTaId: (id: string) => void;
  isArchiveMode: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = localStorage.getItem("kawal_theme");
    return saved === "dark" ? "dark" : "light";
  });
  const [settings, setSettings] = useState<SchoolSettings>({});
  const [tahunAjarans, setTahunAjarans] = useState<TahunAjaran[]>([]);
  const [selectedTaId, setSelectedTaId] = useState<string>("");

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    localStorage.setItem("kawal_theme", theme);
  }, [theme]);

  const toggleTheme = () => setTheme((prev) => (prev === "light" ? "dark" : "light"));

  const loadSettings = async () => {
    try {
      const data = await apiFetch<SchoolSettings>("/api/settings");
      setSettings(data || {});
    } catch {
      // ignore on public routes if offline
    }
  };

  const refreshUser = async () => {
    setLoadingUser(true);
    try {
      const res = await apiFetch<{ user: AuthUser }>("/api/auth/me");
      setUser(res.user);
      const taRes = await apiFetch<{ data: TahunAjaran[] }>("/api/tahun-ajaran");
      const list = taRes.data || [];
      setTahunAjarans(list);
      if (!selectedTaId && list.length > 0) {
        const active = list.find((t) => t.isActive) || list[0];
        setSelectedTaId(active.id);
      }
    } catch {
      setUser(null);
    } finally {
      setLoadingUser(false);
    }
  };

  const logout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } finally {
      setUser(null);
      window.location.href = "/login";
    }
  };

  useEffect(() => {
    loadSettings();
    const path = window.location.pathname;
    if (!path.startsWith("/login") && !path.startsWith("/alumni") && !path.startsWith("/ppid") && !path.startsWith("/jurnal/cetak")) {
      refreshUser();
    } else {
      setLoadingUser(false);
    }
  }, []);

  const currentTa = tahunAjarans.find((t) => t.id === selectedTaId);
  const isArchiveMode = Boolean(currentTa && !currentTa.isActive);

  return (
    <AppContext.Provider
      value={{
        user,
        loadingUser,
        refreshUser,
        logout,
        theme,
        toggleTheme,
        settings,
        tahunAjarans,
        selectedTaId,
        setSelectedTaId,
        isArchiveMode,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used inside AppProvider");
  return ctx;
}
