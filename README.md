# Backend AI untuk Dashboard HSE/K3 (Gemini Flash)

Backend kecil ini menyediakan **2 endpoint** yang dipanggil dashboard secara otomatis:

- `api/generate-pdca.js` → mengisi kartu **Interpretasi & PDCA** dari data bulanan
- `api/generate-lpi.js` → mengisi draft **Kronologi, Analisis Penyebab, dan Tindakan Korektif** di form LPI, dari deskripsi singkat yang Anda ketik

Keduanya sama-sama menyimpan API key aman di server — **tidak pernah** ditaruh di file HTML dashboard, karena file HTML bisa dilihat siapa saja lewat "View Source".

## 1. Ambil API key Gemini gratis

1. Buka https://aistudio.google.com/apikey
2. Login dengan akun Google, klik **"Create API key"**
3. Salin key-nya (bentuknya seperti `AIzaSy...`)

Gemini API punya tingkat gratis (free tier) tanpa perlu kartu kredit — cukup untuk
pemakaian dashboard ini. Cek batas terbaru di https://ai.google.dev/pricing kalau
pemakaian Anda tinggi.

> **Catatan model:** kode ini pakai `gemini-flash-latest`, alias resmi dari Google
> yang otomatis mengarah ke model Flash generasi terbaru. Ini supaya kode tidak perlu
> diupdate manual tiap kali Google merilis model baru atau menghentikan versi lama
> (yang biasa terjadi — model dengan nama versi eksplisit seperti `gemini-2.5-flash`
> bisa berhenti tersedia untuk API key baru kapan saja).

## 2. Deploy ke Vercel (gratis)

Cara termudah tanpa command line:

1. Buat akun di https://vercel.com (bisa login pakai GitHub)
2. Upload folder `backend/` ini ke repo GitHub baru (atau pakai `vercel deploy`
   dari CLI kalau familiar terminal: `npm i -g vercel` lalu `vercel` di folder ini)
3. Di Vercel, import repo tersebut jadi project baru
4. Sebelum/sesudah deploy pertama, buka **Project Settings → Environment Variables**,
   tambahkan:
   - Key: `GEMINI_API_KEY`
   - Value: (API key dari langkah 1)
5. Deploy / redeploy project

Setelah selesai, Vercel kasih URL seperti:
```
https://nama-project-anda.vercel.app
```

Endpoint backend-nya otomatis jadi:
```
https://nama-project-anda.vercel.app/api/generate-pdca
```

## 3. Hubungkan ke dashboard

Buka dashboard HTML, masuk tab **"Interpretasi & aksi (PDCA)"**, tempel URL endpoint
di atas ke kolom **"URL backend"**, lalu klik **Generate**. Kartu interpretasi &
PDCA akan terisi dari jawaban Gemini Flash.

## Format request/response (kalau ingin ganti provider AI lain)

**Dashboard mengirim POST** ke backend dengan body JSON:
```json
{
  "monthlyTable": [{"bulan":"JAN","pekerja":765,"jam_kerja":242903,"mti":0,"fa":0,"pd":3,"total_kecelakaan":4,"hari_hilang":10,"ltifr":4.12,"isr":41.17}, ...],
  "correlations": [{"a":"Property Dmg","b":"Total Kecelakaan","r":0.95}, ...],
  "totalKecelakaan": 46, "totalFatal": 0,
  "kategoriDominan": "Property Damage", "kategoriDominanJumlah": 37,
  "bulanPuncakISR": "NOV", "isrTertinggi": 133.05, "hariHilangTertinggi": 31
}
```

**Backend harus balas** dengan JSON:
```json
{
  "interpretasi": [
    {"judul": "...", "isi": "..."}
  ],
  "pdca": {
    "plan": ["...", "..."],
    "do": ["...", "..."],
    "check": ["...", "..."],
    "act": ["...", "..."]
  }
}
```

Kalau nanti ingin ganti ke provider lain (OpenAI, Claude API, dst), cukup ubah
bagian pemanggilan API di dalam `api/generate-pdca.js` — kontrak request/response
ke dashboard tetap sama sehingga dashboard.html tidak perlu diubah.

### Endpoint LPI (`api/generate-lpi.js`)

**Dashboard mengirim POST** dengan body:
```json
{
  "deskripsiSingkat": "forklift menabrak rak material saat mundur di gudang...",
  "jenisKejadian": "Property Damage (PD)",
  "lokasi": "Gudang material A"
}
```

**Backend balas** dengan JSON:
```json
{
  "lokasi": "",
  "pihakTerlibat": [{"nama": "...", "jabatan": "...", "dampak": "..."}],
  "kronologi": "...",
  "tta": "Tindakan Tidak Aman — ...",
  "kta": "Kondisi Tidak Aman — ...",
  "whyChain": ["Why 1...", "Why 2...", "Why 3...", "Why 4...", "Why 5 (akar masalah)..."],
  "pica": [
    {"tindakan": "...", "pic": "jabatan/peran, bukan nama", "target": ""}
  ]
}
```

Field lain di form LPI (nomor laporan, tanggal, jenis kejadian, tanda tangan,
serta tanggal target PICA) sengaja **tidak** digenerate AI — itu data faktual
atau keputusan yang harus diisi manual oleh investigator, bukan sesuatu yang
bisa "ditebak" dari deskripsi singkat.

## Biaya & batas

- Vercel: gratis untuk pemakaian skala kecil/personal (Hobby plan)
- Gemini API free tier: gratis, tapi ada limit request per menit/hari — cek
  dashboard penggunaan di https://aistudio.google.com

## Troubleshooting

- **"GEMINI_API_KEY belum diset"** → environment variable belum ditambahkan di Vercel,
  atau belum redeploy setelah menambahkannya.
- **CORS error di browser** → pastikan pakai file `api/generate-pdca.js` ini apa
  adanya (sudah ada header `Access-Control-Allow-Origin`).
- **"Gemini API error (429)"** → kena rate limit free tier, tunggu sebentar atau
  cek kuota di AI Studio.
