# Sejarah NEM (XEM), Smart Asset vs Ethereum & Keamanan Tahan Kuantum

Dokumen ini menjelaskan latar belakang **NEM (New Economy Movement / XEM)**, arsitektur **Smart Asset System** yang pernah ramai bersaing dengan **Ethereum**, kelebihan teknisnya, serta penjelasan **jujur dan akurat** mengenai perlindungan **tahan kuantum** dan pengujian keamanan yang diterapkan pada rilis baru **XemVault v1.1.0**.

---

## 1. Sejarah Singkat NEM (XEM)

- **2014 — Kelahiran Proyek:** NEM dimulai dari diskusi komunitas forum Bitcointalk dengan tujuan menciptakan blockchain baru yang lebih adil, hemat energi, dan mudah diintegrasikan oleh bisnis. Berbeda dari banyak aset kripto generasi awal yang menyalin kode Bitcoin, NEM (NIS1) dibangun ulang dari nol menggunakan Java.
- **29 Maret 2015 — Peluncuran Mainnet NIS1:** Jaringan publik NEM resmi diluncurkan dengan pasokan tetap **8.999.999.999 XEM** (tanpa inflasi pencetakan koin baru).
- **Inovasi Konsensus *Proof-of-Importance* (PoI):** Alih-alih mengandalkan penambangan boros listrik (*Proof-of-Work*) atau sekadar jumlah saldo (*Proof-of-Stake*), PoI menilai seberapa besar **dan** seberapa aktif sebuah akun berkontribusi dalam transaksi jaringan, didukung sistem reputasi node **EigenTrust++**.
- **Supernodes & Delegated Harvesting:** Siapa pun dengan saldo memenuhi syarat dapat melakukan *harvesting* secara aman dari jarak jauh (*delegated harvesting*) tanpa pernah mengekspos *private key* utama ke node publik.
- **2016–2018 — Era Viral & Adopsi Enterprise:** Pada periode puncak *bull run* 2017–2018, NEM menembus jajaran 10 besar aset kripto dunia. Mesin blockchain privat **Mijin** (berbasis teknologi NEM) diuji oleh sejumlah institusi keuangan dan perbankan di Jepang, membuat NEM populer sebagai pesaing utama Ethereum untuk kebutuhan aset digital dan notarisasi perusahaan.
- **Evolusi Catapult / Symbol (XYM):** Teknologi generasi berikutnya dari tim NEM kemudian dikembangkan menjadi mesin **Catapult** yang menjadi fondasi jaringan **Symbol (XYM)** untuk kebutuhan korporasi, sementara **NEM NIS1 (XEM)** tetap berjalan sebagai jaringan mandiri yang ringan dan stabil.

---

## 2. Smart Asset System NEM vs Smart Contract Ethereum

Salah satu alasan NEM pernah sangat ramai dibandingkan dengan Ethereum adalah pendekatannya terhadap "smart contract":

- **Ethereum (EVM / Solidity):** Menggunakan *Turing-complete virtual machine* (EVM). Pengembang menulis kode bebas (Solidity) untuk membuat token, multisig, atau aturan bisnis apa pun. Pendekatan ini sangat fleksibel, namun setiap kode baru membawa risiko celah keamanan jika tidak diaudit secara ekstrem — seperti kasus historis *The DAO hack* (2016) dan bug kontrak multisig *Parity* (2017) yang saat itu membuat konsep **"built-in smart assets"** milik NEM semakin dilirik.
- **NEM (*Smart Asset System*):** Tidak mengharuskan pengembang menulis kode smart contract dari nol untuk fungsi-fungsi inti. Fitur-fitur penting sudah tersedia langsung di level protokol dan tinggal dipanggil melalui **REST API** dengan bahasa pemrograman apa pun:
  - **Namespaces** — nama domain on-chain (mirip sistem DNS) untuk identitas proyek/perusahaan.
  - **Mosaics** — aset/token kustom di atas blockchain NEM lengkap dengan aturan suplai dan biaya transfer.
  - **Native Multisig (M-of-N)** — akun dompet bersama multi-tanda tangan langsung di protokol tanpa menulis kontrak tambahan.
  - **Apostille** — notarisasi digital dan cap waktu dokumen (*timestamping*) on-chain yang dapat diverifikasi dan diperbarui.
  - **Encrypted & Plain Messaging** — lampiran pesan teks atau pesan terenkripsi langsung di dalam transaksi.

---

## 3. Kelebihan NEM (Smart Asset) Dibandingkan Ethereum

| Aspek | NEM (NIS1 — Smart Asset) | Ethereum (EVM — Solidity) |
| --- | --- | --- |
| **Keamanan Fitur Inti** | Fitur aset, multisig, dan notarisasi sudah tertanam di protokol (meminimalkan bug kode kustom seperti *reentrancy*). | Bergantung pada kualitas dan audit kode Solidity tiap pengembang. |
| **Kemudahan Pengembangan** | Cukup memanggil **REST API** standar dari bahasa pemrograman apa pun (Java, Kotlin, JS, Python, dll.). | Wajib mempelajari Solidity, EVM, tooling audit, serta biaya deployment kontrak. |
| **Multisig (Dompet Bersama)** | Bawaan protokol (1-ke-N / M-of-N) sejak awal. | Memerlukan kontrak multisig terpisah (mis. Safe). |
| **Biaya & Prediktabilitas** | Biaya transfer sangat rendah dan terstruktur jelas (berdasarkan kelipatan nominal dan ukuran pesan). | Biaya *gas* bisa melonjak tinggi saat jaringan padat. |
| **Efisiensi Energi** | *Proof-of-Importance* hemat energi sejak peluncuran **2015**. | Awalnya *Proof-of-Work* (beralih ke *Proof-of-Stake* pada **2022**). |

> **Catatan Objektif:** Ethereum unggul sangat jauh untuk ekosistem **DeFi**, aplikasi terdesentralisasi (*dApps*) kompleks, dan logika *programmable* bebas. Sementara itu, NEM dirancang untuk **kesederhanaan, keamanan aset inti, multisig bawaan, notarisasi Apostille, dan biaya yang stabil**.

---

## 4. Keamanan & Ketahanan Kuantum pada XemVault

Penting untuk membedakan dua lapisan kriptografi secara **akurat dan jujur**:

### A. Lapisan Blockchain (NEM NIS1 Layer-1)
Protokol publik **NEM NIS1** menggunakan tanda tangan kriptografi kurva eliptik **Ed25519 (dengan Keccak-512)** — sekelas dengan kriptografi klasik yang saat ini juga digunakan di banyak blockchain besar (Bitcoin, Ethereum, Solana). Artinya, transaksi di jaringan publik NIS1 sendiri **belum bersifat *native post-quantum* di level protokol**.

### B. Lapisan Perlindungan Wallet (XemVault — Post-Quantum Vault)
Untuk melindungi kunci pribadi dan cadangan (*backup*) pengguna dari ancaman masa depan (*"harvest now, decrypt later"*), **XemVault** menambahkan perlindungan kriptografi pasca-kuantum di sisi perangkat menggunakan standar **NIST**:

1. **ML-KEM-1024 (FIPS 203)** — enkapsulasi kunci pasca-kuantum berbasis *lattice* untuk membungkus dan melindungi materi kunci cadangan.
2. **ML-DSA-65 (FIPS 204)** — tanda tangan digital pasca-kuantum untuk menyegel dan memverifikasi keaslian paket cadangan (*backup bundle*).
3. **SHA3-512 & AES-256-GCM** — kombinasi *hashing* kuat dan enkripsi terautentikasi di dalam **Android Keystore** perangkat keras.
4. **Higiene Alamat Kuantum (*Quantum Address Hygiene*):**
   - Pada alamat Ed25519 yang belum pernah mengirim transaksi keluar, **public key belum terekspos di blockchain** (yang terlihat publik hanyalah hash alamat).
   - **Audit Keamanan** di XemVault memeriksa status eksposur kunci ini dan membantu pengguna menyiapkan cadangan tersegel pasca-kuantum (*Segel PQ*) serta opsi memisahkan dana ke alamat dingin (*cold reserve*) yang belum terekspos.

### C. Pengujian Keamanan Aplikasi yang Sudah Dilakukan pada Rilis v1.1.0
Sebelum dirilis, kode sumber XemVault telah ditinjau dan dilengkapi **unit test otomatis** (`./gradlew :app:testDebugUnitTest`) yang mencakup:

- **Enkripsi & Kriptografi NEM:** Derivasi kunci Ed25519-Keccak NIS1, penandatanganan transaksi offline, serta verifikasi integritas transaksi.
- **Validasi Checksum Alamat Base32 (Keccak-256):** Menolak alamat penerima yang salah ketik meskipun hanya 1 karakter.
- **Perlindungan Payload Transaksi:** Menolak payload transaksi yang memiliki byte sisa, nominal negatif, overflow `amount + fee`, atau modifikasi pada tipe transfer (`0x0101`).
- **Verifikasi Kecocokan Kunci Pemilik:** Memastikan kunci hasil dekripsi QR PC atau *backup PQ* benar-benar cocok dengan alamat wallet tujuan.
- **Validasi Ketat URL Node, Exchange & Webhook:** Memblokir alamat lokal/internal (termasuk format IPv6-mapped, desimal, heksadesimal, oktal, `user:pass@`, serta port non-standar), menonaktifkan *redirect* otomatis pada endpoint sensitif, dan melakukan *encoding* parameter alamat.
- **Kunci Wallet & Anti-Brute-Force:** Hash **PBKDF2-HMAC-SHA256** (100.000 iterasi, salt acak 128-bit, perbandingan waktu konstan), validasi ukuran minimum salt/hash, jeda *lockout* bertahap setelah 5 kali gagal, autentikasi ulang sebelum mengubah/menonaktifkan kunci aktif, dan verifikasi di background thread.
- **Pembersihan Memori & Privasi UI:** Blok `try/finally` untuk mengosongkan buffer sensitif di memori, `FLAG_SECURE` anti-screenshot, clipboard sensitif pada Android 13+, serta `allowBackup="false"`.
- **Kebersihan Repositori Git:** `.gitignore` diperbarui agar file keystore lokal (`*.keystore`, `*.jks`, `*.p12`, `debug.keystore.base64`) dan `.env.*` tidak ikut terunggah. Tidak ada API key pribadi yang tertanam di kode sumber.

> *Catatan transparansi:* Pengujian di atas merupakan tinjauan kode internal dan *automated unit tests* di lingkungan pengembangan, bukan sertifikasi audit kriptografi dari pihak ketiga independen.

---

## 5. Rilis Terbaru Di Atas Versi Sebelumnya: **XemVault v1.2.0**

Rilis **`v1.2.0`** (`versionCode = 3`) disusun sebagai pembaruan **di atas rilis `v1.1.0` dan `v1.0.0`** dengan peningkatan utama:

- **Pemeriksa Update Otomatis Aman (GitHub Releases HTTPS):** Tersedia tombol **Cek Update Sekarang**, sakelar **Cek Update Otomatis**, tombol **Unduh Update**, serta panduan update di HP dengan validasi allowlist domain resmi GitHub.
- **Kotak IP API Trading Ringkas:** Bar alamat IP publik di menu Trading dibuat lebih kecil, hemat ruang, dan tetap menyediakan tombol **Salin** serta **Refresh**.
- **Hubungi Kami Lebih Bersih:** Link Google Sheet dan panduan konfigurasi internal disembunyikan dari tampilan pengguna akhir.
- **Logo Shortcut Baru:** Logo NEM berukuran kecil di dalam kotak putih berbingkai biru-sian terang (dengan siluet 3 kelopak untuk ikon bertema).
- **Seluruh Penguatan v1.1.0 Tetap Terjaga:** Validasi checksum Base32 Keccak-256, pemeriksaan payload/overflow, proteksi URL ketat, anti-brute-force Wallet Lock, pembersihan memori rahasia, notifikasi koin masuk & kirim bersuara dengan logo NEM, dan `.gitignore` ketat.
- **GitHub Actions CI/CD:** Menjalankan seluruh unit test wajib sebelum menerbitkan **`XemVault-v1.2.0.apk`** sebagai rilis terbaru (`make_latest: true`).
