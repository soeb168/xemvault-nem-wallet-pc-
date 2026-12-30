# Laporan Uji Keamanan & Ketahanan Malware — XemVault v1.3.0

> Dokumen ini berisi hasil pengujian keamanan menyeluruh pra-rilis sebelum kode diunggah ke GitHub dan dibungkus menjadi file `.exe` desktop.

- **Tanggal Uji**: 30 Desember 2026
- **Skrip Uji**: `npx tsx scripts/security-check.ts`
- **Audit Dependensi**: `bun audit` (246 paket diperiksa)
- **Ringkasan Hasil**: **16/16 Lulus (0 Gagal)** · **0 Kerentanan Dependensi** · **0 Pola Malware/Injeksi di 36 File Sumber**

---

## 1. Hasil Uji Otomatis (Runtime & Statis)

| Kode | Kategori | Pengujian | Status | Hasil Aktual |
|---|---|---|---|---|
| `CRYPTO-01` | Kriptografi NEM | Ed25519-Keccak keygen, signing NIS1 & penolakan tanda tangan palsu | **PASS** | Alamat valid=`true`, Sign OK=`true`, Tamper ditolak=`true` |
| `PQ-01` | Pasca-Kuantum | FIPS 203 **ML-KEM-1024** + FIPS 204 **ML-DSA-65** + AES-256-GCM & tamper check | **PASS** | KEM round-trip=`true`, KEM tamper ditolak=`true`, DSA verify=`true`, DSA palsu ditolak=`true` |
| `AUTH-01` | Kunci Dompet | PBKDF2-HMAC-SHA256 (100.000 iterasi) & penolakan password salah | **PASS** | Password benar diterima=`true`, password salah ditolak=`true` |
| `QR-01` | Parser QR NanoWallet | Enkripsi/dekripsi AES-256-CBC QR NanoWallet & penolakan password salah | **PASS** | Format=`encrypted_pc`, Dekripsi cocok=`true`, Password salah ditolak=`true` |
| `QR-02` | Parser QR PIN | Enkripsi/dekripsi QR mode PIN 6 digit & penolakan PIN salah | **PASS** | PIN benar cocok=`true`, PIN salah ditolak=`true` |
| `INPUT-01` | Validasi Input | Penolakan payload QR berbahaya (`<script>`, `javascript:`) & alamat palsu | **PASS** | QR XSS=`invalid`, JS URI=`invalid`, Alamat palsu=`null` |
| `EXCH-01` | Trading 6 Bursa | Validasi order **Poloniex**, **Gate.io**, **Coincheck**, **YoBit**, **Bitbns**, & **Zaif** | **PASS** | Poloniex 24104 guard OK, Gate.io OK, Coincheck=`market_buy`, YoBit=`xem_btc`, Bitbns=`3.25`, Zaif=`bid` |
| `EXCH-02` | Validasi Order Bursa | Penolakan harga kosong, negatif, notasi ilmiah & nol di 4 bursa baru | **PASS** | **4/4 input order berbahaya ditolak** |
| `MALWARE-01` | Pemindaian Malware | Pemindaian statis kode berbahaya (`eval`, `new Function`, `child_process`, injeksi HTML, token rahasia hardcoded, loader WebAssembly terobfuskasi) | **PASS** | **0 temuan berbahaya** di **36 file sumber** (`src/` & `server.ts`) |
| `NET-01` | Keamanan Server | Allowlist 6 bursa resmi, *origin confinement*, penolakan `redirect: 'follow'` tanpa batas, header keamanan HTTP & tanpa CORS wildcard | **PASS** | Allowlist=`true`, Tanpa redirect follow=`true`, Origin check=`true`, Header=`true`, Tanpa wildcard CORS=`true` |
| `NET-02` | Keamanan Jaringan | Blokir URL node berbahaya (`127.0.0.1`, `localhost`, `169.254.169.254`, `file://`, `javascript:`) | **PASS** | **5/5 URL berbahaya diblokir** |
| `NET-03` | Hardening Proxy Bursa | Filter CRLF header & batas panjang, allowlist `Content-Type`, blokir host internal & CSP dasar aman | **PASS** | CRLF guard=`true`, Content-Type allowlist=`true`, CSP=`true`, Host guard=`true` |
| `UI-01` | Keamanan Antarmuka | Tanpa `window.alert`/`open`/`confirm`/`prompt`, tanpa `document.cookie` & nonce Coincheck monotonik | **PASS** | **0 pola berbahaya** di **35 file UI**, Coincheck nonce monotonik=`true` |
| `STORE-01` | Penyimpanan Lokal | Enkripsi penuh AES-256-GCM, *non-extractable* keystore (IndexedDB) & `.gitignore` ketat | **PASS** | Envelope=`true`, Tamper ditolak=`true`, Non-extractable IDB=`true`, `.gitignore`=`true` |
| `SWAP-01` | Menu Swap | Arah swap dikunci satu arah hanya **XYM ke XEM** | **PASS** | Satu arah `XYM → XEM`=`true` |
| `EXE-01` | Build Windows EXE | Hardening Electron & gerbang uji keamanan pada workflow GitHub Actions | **PASS** | Electron guards=`true`, Workflow gate & SHA-256=`true` |

## 2. Penguatan Keamanan Terbaru (`server.ts` & Client)

1. **Hardening Proxy 6 Bursa (`/api/exchange/proxy`)**:
   - Allowlist HTTPS ketat hanya untuk `api.poloniex.com`, `api.gateio.ws`, `coincheck.com`, `yobit.net`, `api.bitbns.com`, dan `api.zaif.jp`.
   - Menambahkan pengecekan host internal/loopback (`isBlockedHost`), penolakan karakter CRLF/NUL serta batas panjang (`512` byte) pada header yang diteruskan, dan allowlist `Content-Type` (`application/json` atau `application/x-www-form-urlencoded`).
2. **Nonce Monotonik pada Trading API**:
   - `Coincheck`, `YoBit`, dan `Zaif` menggunakan counter nonce yang selalu meningkat agar panggilan API beruntun tidak bentrok.
3. **Header Keamanan Dasar**:
   - `X-Powered-By` dinonaktifkan, serta mengirim `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, dan `Content-Security-Policy: object-src 'none'; base-uri 'self'`.
4. **Isolasi Menu "Akan Datang"**:
   - Menu **Wallet BTC**, **Wallet XYM**, **Swap XYM ke XEM**, **Kasino XEM**, dan **Game** sepenuhnya bersifat halaman informasi pratinjau tanpa akses ke kunci privat, tanpa deposit/taruhan aktif, dan tanpa tautan pihak ketiga.

## 3. Audit Dependensi (`bun audit`)

- Perintah: `bun audit --audit-level=low`
- Paket diperiksa: **246 paket**
- Hasil: **No vulnerabilities found (0 kerentanan diketahui)**

## 4. Ringkasan Pembaruan Aplikasi

- **Ukuran Layar Dompet (Full / Sedang / Kecil)**: Mengatur skala font dan bingkai **seluruh layar dompet** (termasuk sidebar, konten utama, dan navigasi bawah). Pada mode **Kecil**, tampilan dompet berubah menjadi bingkai ponsel ringkas terpusat (`430px`).
- **Menu Akan Datang**: Menambahkan **Wallet BTC**, **Wallet XYM**, **Swap XYM ke XEM**, dan **Kasino XEM** (berdampingan dengan **Game**) di sidebar kiri dan kartu **Menu Ekosistem — Akan Datang** di Beranda.
- **Trading 6 Bursa**: Dukungan REST API **Poloniex**, **Gate.io**, **Coincheck**, **YoBit**, **Bitbns**, dan **Zaif** dengan penyimpanan API Key terenkripsi AES-256-GCM lokal.
- **Menu PC ke HP dihapus** sesuai permintaan terbaru.

## 5. Catatan Risiko & Checklist Sebelum Upload ke GitHub / Build `.exe`

1. **Prinsip penyimpanan kunci (Lokal vs Luar/Server)**:
   - **Dompet non-custodial (private key & frasa 24-kata)**: **WAJIB di lokal** (terenkripsi di perangkat pengguna), bukan di server luar/cloud. Kini kunci enkripsi utama disimpan sebagai **kunci non-extractable** di **IndexedDB** sehingga tidak dapat diekspor sebagai teks mentah, dan seluruh data penyimpanan (wallet, kontak, riwayat, API key bursa, pengaturan) dibungkus amplop terenkripsi **AES-256-GCM**.
   - **Secret aplikasi bersama (bila ada)**: selalu di **server (`process.env`)**, tidak pernah di browser atau GitHub.
   - **File cadangan & folder proyek**: `.gitignore` diperketat agar `.env`, kunci privat, sertifikat, backup wallet, log, database lokal, dan file hasil build tidak pernah ikut terunggah ke GitHub.
   - **Saat dibungkus ke `.exe` desktop (Electron/Tauri)**: gunakan **Windows Credential Manager / OS Keystore** agar kunci utama terikat pada akun OS perangkat.
   - Untuk API Key bursa, **jangan pernah** mengaktifkan izin **Withdraw**; aktifkan hanya **Read & Trade**.
2. Jalankan ulang sebelum membuat rilis `.exe`:
   ```bash
   npm run lint
   npm run build
   npx tsx scripts/security-check.ts
   bun audit --audit-level=low
   ```
3. Jika membungkus ke **Electron / Tauri** (`.exe`):
   - Aktifkan `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`.
   - Batasi navigasi luar (`will-navigate` / `setWindowOpenHandler`).
   - Publikasikan **SHA-256 checksum** file `.exe` pada GitHub Releases.
4. Pengujian ini mencakup kriptografi, validasi input, keamanan proxy server, dependensi, dan pemindaian statis kode, namun **bukan** pengganti audit keamanan pihak ketiga independen atau pemindaian antivirus OS pada file biner `.exe` akhir.

---

## 6. Traktir Kopi (Sukarela)

- **USDT (BEP-20 / BSC)**: `0x8510d3bec1323fa223c3b5274cafde148b0ac166`
- **Koin XEM (NEM Mainnet)**: `NB3HYYXEBPMK3UI76BKQ7MCXK7B6YPGC3OZ3LZMD`
