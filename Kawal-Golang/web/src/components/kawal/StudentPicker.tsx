import { useEffect, useState } from "react";
import { Search, User, Check } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { cn, formatPoin } from "@/lib/utils";

export interface StudentOption {
  id: string;
  nis: string;
  nisn: string;
  nama: string;
  kelasId: string;
  kelasNama: string;
  netPoin: number;
}

interface StudentPickerProps {
  selectedIds: string[];
  onSelect: (students: StudentOption[]) => void;
  multiple?: boolean;
  placeholder?: string;
}

export function StudentPicker({ selectedIds, onSelect, multiple = false, placeholder = "Cari nama siswa, NIS, atau kelas..." }: StudentPickerProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<StudentOption[]>([]);
  const [selectedMap, setSelectedMap] = useState<Record<string, StudentOption>>({});
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch<{ data: StudentOption[] }>(`/api/siswa/search?q=${encodeURIComponent(query)}`);
        setResults(res.data || []);
      } catch {
        setResults([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const toggle = (st: StudentOption) => {
    if (!multiple) {
      setSelectedMap({ [st.id]: st });
      onSelect([st]);
      return;
    }
    const next = { ...selectedMap };
    if (next[st.id]) {
      delete next[st.id];
    } else {
      next[st.id] = st;
    }
    setSelectedMap(next);
    onSelect(Object.values(next));
  };

  return (
    <div className="space-y-2">
      <div className="relative">
        <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="pl-9"
          aria-label="Cari siswa"
        />
      </div>
      <div className="max-h-56 overflow-y-auto rounded-md border border-border divide-y divide-border bg-background">
        {loading ? (
          <div className="p-3 text-xs text-muted-foreground">Memuat daftar siswa...</div>
        ) : results.length === 0 ? (
          <div className="p-3 text-xs text-muted-foreground">Tidak ada siswa yang cocok dengan pencarian.</div>
        ) : (
          results.map((st) => {
            const isSelected = selectedIds.includes(st.id);
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => toggle(st)}
                className={cn(
                  "w-full flex items-center justify-between gap-2 px-3 py-2.5 text-left text-sm transition-colors hover:bg-accent",
                  isSelected && "bg-accent"
                )}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border bg-muted text-muted-foreground">
                    {isSelected ? <Check className="h-3.5 w-3.5 text-foreground" /> : <User className="h-3.5 w-3.5" />}
                  </div>
                  <div className="min-w-0">
                    <div className="font-medium truncate">{st.nama}</div>
                    <div className="text-xs text-muted-foreground tabular-nums">
                      NIS {st.nis} • {st.kelasNama}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-medium tabular-nums shrink-0 text-muted-foreground">
                  {formatPoin(st.netPoin)} Poin
                </span>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
