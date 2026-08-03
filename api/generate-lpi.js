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
  const departemen = payload.departemen || 'tidak disebutkan';

  if (!deskripsiSingkat.trim()) {
    return res.status(400).json({ error: 'deskripsiSingkat kosong.' });
  }

  const prompt = `Kamu adalah investigator HSE/K3 berpengalaman di industri pertambangan Indonesia, mengisi formulir resmi "Laporan Penyelidikan Insiden/Kecelakaan". Berdasarkan deskripsi singkat kejadian berikut, susun isi laporan yang profesional dan sesuai kaidah investigasi K3.

PENTING: kejadian ini boleh saja near miss atau ringan tanpa korban/kerusakan — tapi ANALISIS PENYEBAB (root cause, unsafe acting, unsafe condition, direct cause), KESIMPULAN, dan PICA tetap WAJIB diisi dengan analisis nyata berdasarkan deskripsi yang diberikan. Field-field itu TIDAK BOLEH dikosongkan atau diisi placeholder generik apapun tingkat keparahan kejadiannya — justru near miss adalah kesempatan investigasi paling penting untuk mencegah kejadian yang lebih parah. Hanya field korbanLuka, operasional, dan kerusakan yang boleh diisi "tidak ada" jika memang tidak relevan.

Jenis kejadian: ${jenisKejadian}
Departemen/area (kosong berarti belum diisi user): ${departemen || '(kosong)'}
Deskripsi singkat dari pelapor: "${deskripsiSingkat}"

Balas HANYA dengan JSON valid (tanpa markdown code fence, tanpa teks lain) mengikuti skema persis ini:
{
  "departemen": "hanya isi kalau departemen di atas kosong DAN deskripsi menyebutkan departemen/area secara eksplisit; kalau tidak, kosongkan string ini",
  "kronologi": "narasi kronologis kejadian secara detail, 3-5 kalimat, bahasa Indonesia formal — ini untuk kolom INSIDEN/KECELAKAAN",
  "korbanLuka": "nama/jabatan dan jenis cedera korban jika disebutkan; kalau tidak ada korban tulis 'Tidak ada korban luka'",
  "operasional": "dampak terhadap operasional (gangguan, lama berhenti, dsb) jika disebutkan; kalau tidak ada tulis 'Tidak ada gangguan operasional yang signifikan'",
  "kerusakan": "tingkat kerusakan properti/infrastruktur dan perkiraan dampaknya jika disebutkan; kalau tidak ada tulis 'Tidak ada kerusakan properti'",
  "rootCause": "WAJIB DIISI — a) Penyebab dasar/root cause: akar masalah sistemik (pelatihan, prosedur, pengawasan, desain) yang membuat unsafe act/condition di bawah ini bisa terjadi, 1-2 kalimat konkret berdasarkan deskripsi",
  "tta": "WAJIB DIISI — b) Tindakan tidak aman/unsafe acting: apa yang dilakukan orang yang menyimpang dari cara aman, 1-2 kalimat",
  "kta": "WAJIB DIISI — c) Kondisi tidak aman/unsafe condition: kondisi lingkungan/alat/tempat kerja yang tidak aman, 1-2 kalimat",
  "directCause": "WAJIB DIISI — II. Penyebab langsung/direct cause: gabungan unsafe act + unsafe condition yang bertemu secara langsung memicu kejadian ini, 1-2 kalimat (boleh mengulang inti dari tta+kta dalam satu kalimat kejadian, JANGAN dikosongkan)",
  "kesimpulan": "WAJIB DIISI — kesimpulan investigasi yang mengaitkan direct cause dengan root cause, 2-3 kalimat",
  "pica": [
    {"masalah": "masalah/temuan yang teridentifikasi ke-1 (WAJIB minimal 1 item, diturunkan dari rootCause di atas)", "tindakan": "tindakan korektif konkret ke-1", "pic": "jabatan/peran yang paling masuk akal jadi penanggung jawab (bukan nama orang)", "target": ""},
    {"masalah": "masalah/temuan yang teridentifikasi ke-2 (opsional)", "tindakan": "tindakan korektif konkret ke-2", "pic": "...", "target": ""}
  ]
}

Array "pica" WAJIB berisi minimal 1 item — tidak boleh array kosong, bahkan untuk near miss.
Field "target" di setiap item pica SELALU dikosongkan ("") — jangan mengarang tanggal, itu ranah investigator.
Kalau detail spesifik (nama orang, waktu pasti) tidak disebutkan di deskripsi, jangan mengarang — tapi analisis penyebab (root cause/tta/kta/directCause/kesimpulan/pica) tetap harus diisi berdasarkan pola sebab-akibat yang sudah tersirat dari deskripsi yang ada, bukan dikosongkan hanya karena detail administratif belum lengkap.`;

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
      await new Promise((r) => setTimeout(r, 1200 * retries)); // 1.2s, lalu 2.4s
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

    // Fallback: kalau Gemini mengembalikan string kosong/hilang untuk field naratif,
    // isi dengan default yang jelas — supaya form tidak terlihat "gagal" padahal
    // memang tidak ada apa-apa untuk dilaporkan di field itu.
    const defaults = {
      kronologi: '(AI tidak menghasilkan kronologi — isi manual berdasarkan deskripsi Anda)',
      korbanLuka: 'Tidak ada korban luka',
      operasional: 'Tidak ada gangguan operasional yang dilaporkan',
      kerusakan: 'Tidak ada kerusakan properti/alat yang dilaporkan',
      rootCause: '(perlu digali lebih lanjut oleh investigator)',
      tta: '(perlu diverifikasi oleh investigator)',
      kta: '(perlu diverifikasi oleh investigator)',
      directCause: '(perlu diverifikasi oleh investigator)',
      kesimpulan: '(perlu dilengkapi investigator setelah verifikasi lapangan)'
    };
    Object.keys(defaults).forEach(function (key) {
      if (!parsed[key] || !String(parsed[key]).trim()) {
        parsed[key] = defaults[key];
      }
    });
    if (!Array.isArray(parsed.pica) || !parsed.pica.length) {
      parsed.pica = [{
        masalah: '(perlu dirumuskan investigator berdasarkan root cause di atas)',
        tindakan: '(perlu dirumuskan investigator)',
        pic: '',
        target: ''
      }];
    }

    return res.status(200).json(parsed);
  } catch (err) {
    return res.status(500).json({ error: 'Gagal memanggil Gemini API: ' + err.message });
  }
};
