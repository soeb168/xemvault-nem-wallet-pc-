# Panduan Mengubah XemVault Menjadi File `.exe` (Windows)

Proyek ini sudah dilengkapi konfigurasi **Electron + GitHub Actions** untuk menghasilkan dua file Windows siap pakai:
- **`XemVault-Setup-v1.3.0.exe`** (Installer Windows)
- **`XemVault-Portable-v1.3.0.exe`** (Langsung jalan tanpa install)
- **`SHA256SUMS.txt`** (Checksum verifikasi integritas file `.exe`)

## Cara 1 — Otomatis Lewat GitHub Actions (Tanpa Install Tools Berat di PC)

1. Push repositori versi PC ini ke GitHub (**disarankan ke repositori baru** agar Wallet HP tetap aman).
2. Buka repositori di GitHub → klik tab **Actions**.
3. Pilih workflow **`Build Windows EXE (XemVault PC)`** → klik **Run workflow** (atau otomatis berjalan setiap kali Anda push ke `main` / `pc-web` / tag `v*`).
4. GitHub akan otomatis:
   - Menjalankan cek tipe (`npm run lint`)
   - Menjalankan seluruh uji keamanan (`npx tsx scripts/security-check.ts`)
   - Membangun frontend (`dist/`) & server lokal (`dist-server/server.mjs`)
   - Membuat **`XemVault-Setup-v1.3.0.exe`**, **`XemVault-Portable-v1.3.0.exe`**, dan **`SHA256SUMS.txt`**
5. Setelah selesai (tanda centang hijau), buka run tersebut → bagian **Artifacts** → unduh **`XemVault-Windows-EXE`**.
6. Jika Anda membuat tag rilis (misal `git tag v1.3.0 && git push origin v1.3.0`), kedua file `.exe` dan checksum akan otomatis terpasang di halaman **GitHub Releases**.

## Cara 2 — Build Lokal di PC Windows

Pastikan **Node.js 22+** sudah terpasang, lalu jalankan di folder proyek ini:

```powershell
npm install
npm run lint
npx tsx scripts/security-check.ts
npm run build
npm install --no-save esbuild electron electron-builder
npx esbuild server.ts --bundle --platform=node --format=esm --target=node22 --external:vite --banner:js="import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" --outfile=dist-server/server.mjs
# Siapkan build-assets/icon-256.png (256x256), lalu:
npx electron-builder --win --x64 --config electron-builder.json
```

Hasil file `.exe` akan muncul di folder **`release/`**.

## Pengamanan Khusus Versi `.exe`

- Server lokal internal hanya mendengarkan di **`127.0.0.1`** (tidak terbuka ke jaringan Wi-Fi/LAN).
- Jendela Electron memakai `contextIsolation: true`, `nodeIntegration: false`, dan `sandbox: true`.
- Membuka popup/jendela liar dan navigasi di luar aplikasi lokal **diblokir otomatis**.
- Izin perangkat sensitif (kamera, mikrofon, lokasi) ditolak secara default.
