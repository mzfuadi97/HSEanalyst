// Backend serverless function (Vercel) — memanggil Gemini Flash dengan API key
// yang disimpan aman di environment variable server, BUKAN di file HTML dashboard.
//
// Deploy: lihat README.md di folder ini.

const GEMINI_MODEL = 'gemini-flash-latest'; // alias resmi Google — otomatis ikut model Flash terbaru, tidak perlu update manual saat Google ganti versi

module.exports = async function handler(req, res) {
  // Izinkan dashboard (file HTML manapun) memanggil endpoint ini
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
  const {
    monthlyTable = [], correlations = [], totalKecelakaan, totalFatal,
    kategoriDominan, kategoriDominanJumlah, bulanPuncakISR, isrTertinggi, hariHilangTertinggi
  } = payload;

  const tableText = monthlyTable.map(function (r) {
    return r.bulan + ': pekerja=' + r.pekerja + ', jam_kerja=' + r.jam_kerja +
      ', MTI=' + r.mti + ', FA=' + r.fa + ', PD=' + r.pd +
      ', total_kecelakaan=' + r.total_kecelakaan + ', hari_hilang=' + r.hari_hilang +
      ', LTIFR=' + r.ltifr + ', ISR=' + r.isr;
  }).join('\n');

  const corrText = correlations.map(function (c) {
    return c.a + ' vs ' + c.b + ': r=' + c.r;
  }).join('\n') || 'tidak ada korelasi >= 0.4';

  const prompt = `Kamu adalah spesialis HSE/K3 di industri pertambangan Indonesia. Analisis data rekap kecelakaan kerja bulanan berikut, lalu tulis interpretasi dan rencana aksi PDCA yang SPESIFIK ke data ini (sebutkan angka nyata), bukan saran generik.

DATA BULANAN:
${tableText}

RINGKASAN:
- Total kecelakaan setahun: ${totalKecelakaan}
- Total fatality: ${totalFatal}
- Kategori paling dominan: ${kategoriDominan} (${kategoriDominanJumlah} kejadian)
- Bulan dengan ISR/keparahan tertinggi: ${bulanPuncakISR} (ISR=${isrTertinggi}, hari hilang=${hariHilangTertinggi})

KORELASI ANTAR VARIABEL (Pearson r, |r|>=0.4):
${corrText}

Balas HANYA dengan JSON valid (tanpa markdown code fence, tanpa teks lain) mengikuti skema persis ini:
{
  "interpretasi": [
    {"judul": "string singkat", "isi": "1-2 kalimat, sebutkan angka spesifik, bahasa Indonesia, to the point"},
    ... total 3-5 item
  ],
  "pdca": {
    "plan": ["poin singkat 1", "poin singkat 2", "poin singkat 3"],
    "do": ["poin singkat 1", "poin singkat 2", "poin singkat 3"],
    "check": ["poin singkat 1", "poin singkat 2", "poin singkat 3"],
    "act": ["poin singkat 1", "poin singkat 2", "poin singkat 3"]
  }
}`;

  const callGemini = async () => fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8192 }
      })
    }
  );

  try {
    let geminiRes = await callGemini();
    let retries = 0;
    while (!geminiRes.ok && geminiRes.status === 503 && retries < 2) {
      retries++;
      await new Promise((r) => setTimeout(r, 1200 * retries));
      geminiRes = await callGemini();
    }

    if (!geminiRes.ok) {
      const errBody = await geminiRes.text();
      const friendly = geminiRes.status === 503
        ? 'Server Gemini sedang sibuk (bukan masalah di kode Anda) — sudah dicoba ulang otomatis 2x tapi tetap gagal. Coba klik Generate lagi sebentar lagi.'
        : 'Gemini API error (' + geminiRes.status + '): ' + errBody.slice(0, 300);
      return res.status(502).json({ error: friendly });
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
      return res.status(502).json({ error: 'Respons Gemini terpotong/tidak lengkap (kemungkinan kehabisan token limit) — coba klik Generate lagi. Detail teknis: ' + e.message, raw: text });
    }

    if (!parsed.interpretasi || !parsed.pdca) {
      return res.status(502).json({ error: 'JSON dari Gemini tidak sesuai skema (kurang field interpretasi/pdca).', raw: parsed });
    }

    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memanggil Gemini API: ' + err.message });
  }
};
