package db

import "testing"

func TestTierFromPoin(t *testing.T) {
	cases := []struct {
		poin float64
		want string
	}{
		{3, "RINGAN"},
		{10, "RINGAN"},
		{15, "SEDANG"},
		{25, "SEDANG"},
		{30, "BERAT"},
		{70, "BERAT"},
		{75, "SANGAT_BERAT"},
		{100, "SANGAT_BERAT"},
	}
	for _, tc := range cases {
		if got := TierFromPoin(tc.poin); got != tc.want {
			t.Fatalf("TierFromPoin(%v) = %s, want %s", tc.poin, got, tc.want)
		}
	}
}

func TestCheckClassHoliday(t *testing.T) {
	holidays := []Holiday{
		{Date: "2026-11-30", Keterangan: "Ujian Praktik", Jenjang: "XII"},
		{Date: "2026-12-25", Keterangan: "Natal", Jenjang: "ALL"},
	}
	settings := map[string]string{"libur_sabtu": "true", "libur_minggu": "true"}

	if hol, _, _ := CheckClassHoliday("2026-11-30", "XII A1", holidays, settings); !hol {
		t.Fatal("expected XII A1 to be holiday on 2026-11-30")
	}
	if hol, _, _ := CheckClassHoliday("2026-11-30", "X 1", holidays, settings); hol {
		t.Fatal("expected X 1 not to be holiday on 2026-11-30")
	}
	if hol, _, _ := CheckClassHoliday("2026-12-25", "X 1", holidays, settings); !hol {
		t.Fatal("expected X 1 to be holiday on 2026-12-25")
	}
}
