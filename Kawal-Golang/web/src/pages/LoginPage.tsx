import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Sun, Moon, LogIn, GraduationCap, FileText } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";

export function LoginPage() {
  const { refreshUser, settings, theme, toggleTheme } = useApp();
  const navigate = useNavigate();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await apiFetch("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ username: username.trim(), password }),
      });
      await refreshUser();
      navigate("/dashboard", { replace: true });
    } catch (err: any) {
      setError(err.message || "Gagal masuk ke sistem.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      <header className="flex items-center justify-between px-4 sm:px-8 h-14 border-b border-border">
        <div className="flex items-center gap-2.5">
          {settings.schoolLogo ? (
            <img src={settings.schoolLogo} alt="Logo sekolah" className="h-7 w-7 rounded object-contain border border-border p-0.5" />
          ) : (
            <div className="h-7 w-7 rounded bg-primary text-primary-foreground flex items-center justify-center text-xs font-bold">
              K
            </div>
          )}
          <span className="text-sm font-semibold">{settings.schoolName || "SMAN 6 Tangerang"}</span>
        </div>
        <Button variant="outline" size="icon" onClick={toggleTheme} aria-label="Ganti tema tampilan" className="h-8 w-8">
          {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </Button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-5">
          <Card>
            <CardHeader>
              <CardTitle className="text-xl">Masuk ke Kawal</CardTitle>
              <CardDescription>
                Sistem Monitoring Kehadiran, Jurnal Mengajar, dan Kedisiplinan Siswa
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmit} className="space-y-4">
                {error && <Alert variant="destructive">{error}</Alert>}
                <div className="space-y-1.5">
                  <Label htmlFor="login-username">Username</Label>
                  <Input
                    id="login-username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Masukkan username"
                    autoComplete="username"
                    required
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="login-password">Password</Label>
                  <Input
                    id="login-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Masukkan password"
                    autoComplete="current-password"
                    required
                  />
                </div>
                <Button type="submit" className="w-full h-10" disabled={submitting}>
                  <LogIn className="h-4 w-4" aria-hidden="true" />
                  <span>{submitting ? "Memproses..." : "Masuk"}</span>
                </Button>
              </form>
            </CardContent>
          </Card>

          <div className="grid grid-cols-2 gap-2">
            <Link
              to="/alumni"
              className="flex items-center justify-center gap-2 rounded-md border border-border bg-card px-3 py-2.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <GraduationCap className="h-4 w-4" aria-hidden="true" />
              <span>Tracer Study Alumni</span>
            </Link>
            <Link
              to="/ppid"
              className="flex items-center justify-center gap-2 rounded-md border border-border bg-card px-3 py-2.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>Layanan PPID</span>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
