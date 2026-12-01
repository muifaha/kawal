import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Save } from "lucide-react";
import { useApp } from "@/contexts/AppContext";
import { apiFetch } from "@/lib/api";
import { readFileAsDataURL } from "@/lib/utils";
import { PageHeader } from "@/components/kawal/StateViews";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ProfilePage() {
  const { user, refreshUser } = useApp();
  const [nama, setNama] = useState(user?.nama || "");
  const [username, setUsername] = useState(user?.username || "");
  const [nip, setNip] = useState(user?.nip || "");
  const [wa, setWa] = useState(user?.whatsappNumber || "");
  const [password, setPassword] = useState("");
  const [ttdData, setTtdData] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (user) {
      setNama(user.nama);
      setUsername(user.username);
      setNip(user.nip || "");
      setWa(user.whatsappNumber || "");
    }
  }, [user]);

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch<{ message: string }>("/api/profile", {
        method: "PUT",
        body: JSON.stringify({
          nama,
          username,
          nip,
          whatsappNumber: wa,
          password,
          ttdData,
        }),
      }),
    onSuccess: async (res) => {
      toast.success(res.message);
      setPassword("");
      await refreshUser();
    },
    onError: (e: any) => toast.error(e.message),
  });

  return (
    <div className="space-y-4 max-w-xl">
      <PageHeader title="Profil Saya" description={`Peran aktif: ${user?.role || "-"}`} />

      <Card>
        <CardHeader><CardTitle>Informasi Akun & Tanda Tangan Digital</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pr-nama">Nama Lengkap</Label>
            <Input id="pr-nama" value={nama} onChange={(e) => setNama(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-user">Username</Label>
            <Input id="pr-user" value={username} onChange={(e) => setUsername(e.target.value)} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="pr-nip">NIP</Label>
              <Input id="pr-nip" value={nip} onChange={(e) => setNip(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pr-wa">Nomor WhatsApp</Label>
              <Input id="pr-wa" value={wa} onChange={(e) => setWa(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pr-pass">Password Baru (Kosongkan jika tidak diubah)</Label>
            <Input id="pr-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Tanda Tangan Digital (PNG/JPG transparan)</Label>
            {(ttdData || user?.ttd) && (
              <div className="rounded border border-border p-2 bg-white w-fit">
                <img src={ttdData || user?.ttd || ""} alt="Tanda tangan" className="h-20 object-contain" />
              </div>
            )}
            <input
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (f) setTtdData(await readFileAsDataURL(f));
              }}
              className="text-xs"
            />
          </div>
          <Button onClick={() => saveMut.mutate()} disabled={saveMut.isPending}>
            <Save className="h-4 w-4" />
            <span>{saveMut.isPending ? "Menyimpan..." : "Simpan Profil"}</span>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
