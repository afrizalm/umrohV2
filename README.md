# Aplikasi Umroh Pasangan

Panduan umroh untuk pasangan suami-istri: 6 tahapan, kumpulan doa (Arab, Latin, dan arti Bahasa Indonesia), panduan visual 3D Ka'bah / Mataf / Sa'i, penghitung Tawaf–Sa'i–tasbih, checklist perlengkapan, jurnal berdua, dan penerjemah Indonesia ⇄ Arab. Progres suami dan istri terpisah, tetapi tersimpan bersama di satu server sehingga tersinkron antar perangkat.

Panduan selaras buku **"Meraih Haji Mabrur — Tuntunan Manasik Haji dan Umrah" 1447 H / 2026 M**, Bab III A Umrah: syarat umroh 5, rukun umroh 5 (niat ihram, tawaf, sa'i, cukur, tertib), wajib umroh 1 (ihram dari miqat), miqat Gelombang I Bi'r Ali dan Gelombang II.

> Ini adalah versi SPACE (bukan versi Docker).

## Cara menjalankan

Syarat: **Node.js 22.5 atau lebih baru** (backend memakai modul bawaan `node:sqlite`, tanpa dependensi eksternal — tidak perlu `npm install`).

```bash
npm start
```

Lalu buka <http://localhost:3000> di browser.

- Port bisa diubah dengan variabel lingkungan `PORT`, misalnya `PORT=8080 npm start`.
- Data tersimpan di SQLite pada `data/umroh.db` (dibuat otomatis saat pertama dijalankan).

## Fitur

- **6 tahapan umroh** (Ihram, Niat & Talbiyah, Tawaf, Maqam Ibrahim & Zamzam, Sa'i, Tahallul) dengan doa Arab + Latin + arti Indonesia. Arti tersembunyi secara default, ketuk untuk membukanya.
- **Bacakan doa** memakai Web Speech API — suara TTS dari perangkat masing-masing, bukan rekaman manusia.
- **Panduan 3D** Ka'bah, Mataf, dan jalur Sa'i memakai Three.js yang tersimpan lokal di aplikasi (tanpa CDN), bisa diputar dan di-zoom, dengan hotspot dan panel penjelasan. Yang ditampilkan hanya pintu-pintu masuk utama Masjidil Haram beserta lokasinya — tidak ada informasi pintu Ka'bah.
- **Profil pasangan**: nama suami & istri tersimpan di server dan tampil di judul, progres, checklist, dan jurnal.
- **Progres terpisah** suami & istri, penghitung Tawaf 7 putaran, Sa'i 7 kali, dan tasbih.
- **Penerjemah** Indonesia ⇄ Arab, 12 frasa umum umroh, dan riwayat 10 terakhir.
- **PWA offline**: manifest dan service worker menyimpan aset lokal di cache; indikator online/offline tampil di bagian atas. Perubahan saat offline tersimpan di perangkat (localStorage) lalu tersinkron ke server saat online kembali; aplikasi menarik perubahan dari perangkat lain tiap 5 detik.

## API

| Metode | Endpoint | Keterangan |
| --- | --- | --- |
| GET | `/api/health` | Status server dan versi state |
| GET | `/api/state` | Seluruh state pasangan (nama, progres, penghitung, checklist, jurnal, riwayat terjemah) |
| PUT | `/api/state` | Simpan state (body JSON, maks 256 KB) |
| POST | `/api/journal` | Tambah satu entri jurnal (`{ "text": "..." }`) |
| DELETE | `/api/journal/:id` | Hapus satu entri jurnal |

## Keamanan — baca dulu

**Aplikasi ini tanpa login.** Siapa pun yang bisa membuka URL aplikasi bisa melihat dan mengubah nama, progres, checklist, dan jurnal pasangan. Jangan membukanya ke internet publik tanpa pengaman.

Bila ingin menguncinya, pasang di depan aplikasi sebuah reverse proxy (misalnya Nginx atau Caddy) dengan **basic auth**, dan batasi siapa yang tahu URL serta kredensialnya. Jangan pernah menaruh kata sandi apa pun di dalam repo ini.

## Backup data

Seluruh data pasangan ada di satu file: `data/umroh.db`. Untuk backup, cukup salin file itu saat server sedang tidak berjalan:

```bash
# hentikan server dulu, lalu:
cp data/umroh.db umroh-backup-$(date +%Y%m%d).db
```

Untuk memulihkan, letakkan kembali file tersebut sebagai `data/umroh.db` lalu jalankan server seperti biasa. Folder `data/` tidak ikut masuk ke git (lihat `.gitignore`).

## Cara update

1. Ambil perubahan terbaru dari repo ini (`git pull`).
2. Hentikan server yang sedang berjalan, lalu jalankan lagi:

   ```bash
   npm start
   ```

3. Data di `data/umroh.db` tidak tertimpa oleh update kode — tetapi tetap buat backup (lihat di atas) sebelum update besar.

## Struktur repo

```
umrohV2/
├── server.js          # Backend Node.js (modul bawaan saja) + SQLite
├── package.json       # npm start -> node server.js
├── public/
│   ├── index.html     # Tampilan aplikasi
│   ├── app.js         # Logika frontend: tahapan, 3D, sinkronisasi, terjemah
│   ├── styles.css
│   ├── three.min.js   # Three.js lokal (tanpa CDN)
│   ├── manifest.json  # PWA
│   ├── sw.js          # Service worker (cache offline)
│   ├── icon.svg
│   ├── icon-192.png
│   └── icon-512.png
├── data/              # Dibuat otomatis; berisi umroh.db (tidak masuk git)
├── .gitignore
├── LICENSE            # MIT
└── README.md
```

## Lisensi

MIT — lihat `LICENSE`.
