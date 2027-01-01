# XemVault — NEM (XEM) NIS1 Wallet (HP & PC) · v2.4.0

Satu nama repositori resmi (**`soeb168/xemvault-nem-wallet`**) untuk **2 versi non-custodial**: **Wallet HP (Android)** dan **Wallet PC (Web / Desktop)**.

> Dikembangkan dari sumber pengembang resmi **NEM (XEM)** NIS1: [GitHub NemProject](https://github.com/NemProject) • [Web Resmi nem.io](https://nem.io/) • [Dokumentasi Dev NEM](https://nemproject.github.io/nem-docs/)

---

## Struktur 2 Versi dalam 1 Repositori (Tanpa Menghapus Wallet HP)

Lihat panduan lengkap aman di **[`docs/GITHUB_DUAL_VERSION_GUIDE.md`](./docs/GITHUB_DUAL_VERSION_GUIDE.md)**.

- **Wallet HP (Android Kotlin/Compose)** → Tetap aman di branch **`main`** (atau folder **`android/`**).
- **Wallet PC (React / TypeScript / Vite / Express)** → Disimpan di branch **`pc-web`** (atau folder **`pc/`**).
- **Unduhan Siap Pakai (`.apk` & `.exe`)** → Diterbitkan bersama di **GitHub Releases**.
- **Build File `.exe` Otomatis (Windows)** → Lihat panduan **[`docs/BUILD_EXE_GUIDE.md`](./docs/BUILD_EXE_GUIDE.md)** (workflow `.github/workflows/build-exe.yml`).

---

## Fitur Versi PC (Web / Desktop) — v2.4.0

- **Multi-Wallet Vault**: Buat wallet 12/24-kata BIP-39 tahan kuantum (dengan kuis cadangan), pulihkan dari mnemonic, impor QR NanoWallet / JSON / private key, buat keypair cepat, atau tambahkan alamat Watch-Only.
- **Peringatan Simpan Offline**: Banner pengingat pencatatan kata pemulihan offline lengkap dengan panduan **Ide Simpan Aman** di Beranda & Manajemen Wallet.
- **Kriptografi & Pasca-Kuantum**: Ed25519-Keccak derivasi & signing transaksi NIS1, validasi checksum RIPEMD-160/Base32, serta segel cadangan hibrida FIPS 203 **ML-KEM-1024** + FIPS 204 **ML-DSA-65** + **AES-256-GCM**.
- **Penyimpanan Lokal Terenkripsi Penuh**: Seluruh isi penyimpanan (wallet, kontak, riwayat, API key bursa, pengaturan) dibungkus amplop terenkripsi **AES-256-GCM** dengan kunci utama **non-extractable di IndexedDB** serta opsi **Hapus Data** dengan konfirmasi aman di Pengaturan.
- **Node & Sinkronisasi Live Cepat**: Aktivasi progresif node NIS1 prioritas HTTPS/TLS, probe paralel, polling cepat & rekonsiliasi hash transaksi on-chain agar status konfirmasi selalu akurat, failover otomatis, dan penemuan node live dari nemscan.io.
- **Transfer & Offline Signing**: Transfer XEM langsung, generator QR pembayaran, pemindaian gambar QR, dan penandatanganan transaksi offline (*air-gapped*).
- **Ekosistem NEM**: Namespace, Mosaic, Multisig inspector, Apostille (`fe4e545901` + SHA-256), block explorer, dan catatan harvesting dengan sinkronisasi tahan gangguan per modul.
- **Terminal Spot Trading 6 Bursa (Poloniex Spot UI v2.4.0)**: **Poloniex**, **Gate.io**, **Coincheck**, **YoBit**, **Bitbns**, dan **Zaif** — tampilan gelap modern bergaya **Poloniex Spot** lengkap dengan grafik MA 5/10/30 + Volume SMA, Buku Pesanan & Perdagangan Pasar dengan bar kedalaman, tiket order Beli/Jual dengan slider 0%–100%, tab bawah (**Order Terbuka**, **Saldo Aset**, **Transaksi Pasar**, **IP Whitelist & API**), micro-cache publik anti-`HTTP 429`, serta perhitungan **Spread & Order Book seragam**.
- **Auto-Update Otomatis Langsung**: Pembaruan langsung satu klik tanpa perlu mengatur opsi manual tambahan.
- **Hubungi Kami**: Menu pesan langsung ke pemilik dompet yang dapat diakses dari sidebar dan Pengaturan.
- **Dukungan Terpusat**: Menu Traktir Kopi (sukarela) dipusatkan hanya di dalam halaman **Pengaturan**.
- **Ukuran Layar Dompet & Bahasa**: Pilihan ukuran **seluruh layar dompet** (**Full**, **Sedang**, **Kecil**), tema Gelap/Terang/Sistem, 65+ bahasa (dukungan RTL), dan konversi kurs fiat live.
- **Keamanan & Audit Live Poloniex**: Lencana keamanan aktif setiap pindah menu, kartu **Keamanan Trading Poloniex (Live)**, kunci **Password PBKDF2 / Pola 3×3**, pelindung layar kabur otomatis, dan guard desktop *fail-closed*.
- **Laporan Keamanan Pra-Rilis**: Lihat **[`SECURITY_TEST_REPORT.md`](./SECURITY_TEST_REPORT.md)** (**27/27 tes lulus**, 0 temuan berbahaya).

## Menjalankan Secara Lokal (Versi PC / Web)

```bash
npm install
npm run dev      # Menjalankan server Express + Vite di http://0.0.0.0:3000
npm run build    # Membangun frontend produksi ke dist/
npm run start    # Menjalankan server.ts di Node 22+
npm run lint     # Pemeriksaan tipe TypeScript (tsc --noEmit)
npx tsx scripts/security-check.ts   # Menjalankan 25 uji keamanan & malware
```

## Traktir Kopi (Sukarela)

- **USDT (BEP-20 / BSC)**: `0x8510d3bec1323fa223c3b5274cafde148b0ac166`
- **Koin XEM (NEM Mainnet)**: `NB3HYYXEBPMK3UI76BKQ7MCXK7B6YPGC3OZ3LZMD`
