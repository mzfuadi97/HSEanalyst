// Backend serverless function (Vercel) — draft Laporan Penyelidikan Insiden (LPI)
// via Gemini Flash. API key disimpan aman di environment variable server.
//
// Deploy: satukan dengan generate-pdca.js di folder api/ yang sama — lihat README.md.

const GEMINI_MODEL = 'gemini-flash-latest'; // alias resmi Google — otomatis ikut model Flash terbaru

module.exports = async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Gunakan method POST.' });

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: 'GEMINI_API_KEY belum diset di environment variable server. Lihat README.md.' });
  }

  const payload = req.body || {};
  const deskripsiSingkat = (payload.deskripsiSingkat || '').toString().slice(0, 2000);
  const jenisKejadian = payload.jenisKejadian || 'tidak disebutkan';
  const lokasi = payload.lokasi || 'tidak disebutkan';

  if (!deskripsiSingkat.trim()) {
    return res.status(400).json({ error: 'deskripsiSingkat kosong.' });
  }

  const prompt = `Kamu adalah investigator HSE/K3 berpengalaman di industri pertambangan Indonesia. Berdasarkan deskripsi singkat kejadian berikut, susun draft Laporan Penyelidikan Insiden (LPI) yang profesional dan sesuai kaidah investigasi K3 (bedakan penyebab langsung dari akar penyebab, gunakan pendekatan 5-Why untuk akar penyebab).

Jenis kejadian: ${jenisKejadian}
Lokasi (kosong berarti belum diisi user): ${lokasi || '(kosong)'}
Deskripsi singkat dari pelapor: "${deskripsiSingkat}"

Balas HANYA dengan JSON valid (tanpa markdown code fence, tanpa teks lain) mengikuti skema persis ini:
{
  "lokasi": "hanya isi field ini kalau lokasi di atas kosong DAN deskripsi menyebutkan lokasi secara eksplisit; kalau tidak, kosongkan string ini",
  "pihakTerlibat": [
    {"nama": "nama jika disebutkan eksplisit, kalau tidak disebutkan tulis 'Belum diketahui'", "jabatan": "jabatan/peran jika disebutkan, kalau tidak kosongkan", "dampak": "dampak/cedera terhadap orang ini jika disebutkan, kalau tidak kosongkan"}
  ],
  "kronologi": "narasi kronologis kejadian, 3-5 kalimat, bahasa Indonesia formal",
  "tta": "Tindakan Tidak Aman (unsafe act) — apa yang dilakukan orang yang menyimpang dari cara aman, 1-2 kalimat",
  "kta": "Kondisi Tidak Aman (unsafe condition) — kondisi lingkungan/alat/tempat kerja yang tidak aman, 1-2 kalimat",
  "whyChain": [
    "Why 1: jawaban atas 'kenapa kejadian ini terjadi', 1 kalimat singkat",
    "Why 2: jawaban atas why 1, 1 kalimat singkat",
    "Why 3: jawaban atas why 2, 1 kalimat singkat",
    "Why 4: jawaban atas why 3, 1 kalimat singkat",
    "Why 5 (akar masalah/basic cause — biasanya soal sistem: pelatihan, prosedur, pengawasan, desain): jawaban atas why 4, 1 kalimat singkat"
  ],
  "pica": [
    {"tindakan": "tindakan korektif konkret ke-1", "pic": "jabatan/peran yang paling masuk akal jadi penanggung jawab (bukan nama orang, karena tidak diketahui)", "target": ""},
    {"tindakan": "tindakan korektif konkret ke-2", "pic": "...", "target": ""},
    {"tindakan": "tindakan korektif konkret ke-3 (opsional, kalau relevan)", "pic": "...", "target": ""}
  ]
}

Array "pihakTerlibat" HARUS kosong ([]) kalau deskripsi tidak menyebutkan ada orang yang terlibat langsung (misalnya kejadian murni kerusakan alat tanpa orang disebut) — jangan mengarang nama.
Field "target" di setiap item pica SELALU dikosongkan ("") — jangan mengarang tanggal, itu ranah investigator.
Rantai 5-Why HARUS logis berurutan (tiap Why menjawab pertanyaan "kenapa" dari Why sebelumnya), dan Why 5 harus mengarah ke akar sistemik (bukan sekadar mengulang penyebab langsung).
Kalau informasi di deskripsi singkat tidak cukup untuk menyimpulkan sesuatu dengan pasti, tulis dengan bahasa yang mengindikasikan itu perlu diverifikasi investigator (jangan mengarang detail spesifik seperti waktu pasti yang tidak disebutkan).`;

  try {
    const geminiRes = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );

    if (!geminiRes.ok) {
      const errBody = await geminiRes.text();
      return res.status(502).json({ error: 'Gemini API error (' + geminiRes.status + '): ' + errBody.slice(0, 300) });
    }

    const data = await geminiRes.json();
    const text = data && data.candidates && data.candidates[0] && data.candidates[0].content &&
      data.candidates[0].content.parts && data.candidates[0].content.parts[0] &&
      data.candidates[0].content.parts[0].text;

    if (!text) {
      return res.status(502).json({ error: 'Respons Gemini kosong/tidak terduga.', raw: data });
    }

    let cleanText = text.trim();
    if (cleanText.startsWith('```')) {
      cleanText = cleanText.replace(/^```(json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    }

    let parsed;
    try {
      parsed = JSON.parse(cleanText);
    } catch (e) {
      return res.status(502).json({ error: 'Gagal parse JSON dari Gemini: ' + e.message, raw: text });
    }

    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memanggil Gemini API: ' + err.message });
  }
};
