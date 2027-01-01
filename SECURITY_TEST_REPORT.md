# Laporan Uji Keamanan & Ketahanan Malware — XemVault v2.4.0

> Dokumen ini berisi hasil pengujian keamanan menyeluruh pra-rilis untuk **XemVault v2.4.0** sebelum kode diterbitkan ke GitHub dan dibungkus menjadi aplikasi desktop.

- **Tanggal Uji**: 1 Januari 2027
- **Skrip Uji**: `npx tsx scripts/security-check.ts`
- **Ringkasan Hasil**: **27/27 Lulus (0 Gagal)** · **0 Pola Malware/Injeksi di 39 File Sumber** · **0 Pola Berbahaya di 38 File UI**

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
| `BIP39-01` | Frasa Kata BIP-39 | Generator 12/24 kata, checksum, deterministik, isolasi passphrase & indeks | **PASS** | 12w/24w OK=`true`, Invalid ditolak=`true`, Isolasi=`true` |
| `HARDEN-01` | Penguatan Menyeluruh | DNS rebinding guard, batas respons, path traversal, QR bounds, URL GitHub & cooldown lock | **PASS** | Semua 8/8 pemeriksaan aktif=`true` |
| `PQ-02` | Cadangan Kuantum V2 | Segel & pulihkan amplop ML-KEM-1024 + ML-DSA-65 + AES-256-GCM + PBKDF2 | **PASS** | Round-trip=`true`, Tamper CT & DSA ditolak=`true` |
| `SPREAD-01` | Akurasi Pasar & Spread | Urutan order book, agregasi harga, guard *crossed-book* & presisi spread adaptif | **PASS** | BestAsk=`0.00056`, BestBid=`0.00034`, DupAgg=`true`, Crossed=`0`, Tight=`0,0013%`, YoBit=`5.0e-8` |
| `RATE-01` | Perlindungan Anti-429 | Micro-cache publik, *request coalescing*, pemisahan limit & cooldown otomatis | **PASS** | Cache=`true`, Coalesce=`true`, SplitLimit=`true`, RetryAfter=`true`, ClientDedup=`true`, Backoff=`true` |
| `DESKTOP-01` | Hardening Server & Desktop | *Fail-closed* token desktop, handler JSON aman, anti-prototype pollution & timing-safe | **PASS** | FailClosed=`true`, JsonErr=`true`, ProtoGuard=`true`, PortBounds=`true`, TimingSafe=`true` |
| `ENV-01` | Kebersihan Konfigurasi | Tanpa kebocoran variabel internal sebagai prompt rahasia pengguna | **PASS** | Tidak ada `.env.example` yang meminta secret internal |
| `VER-01` | Konsistensi Rilis | Versi selaras di `package.json`, `APP_VERSION` & `server.ts` | **PASS** | Semua `2.4.0` |
| `SSRF-02` | Ketahanan SSRF Lanjutan | Blokir bypass hex, desimal, oktal, IPv6, metadata & kredensial URL | **PASS** | **8/8 vektor bypass SSRF diblokir** |
| `SRC-01` | Integritas Sumber & UI | Sumber `nemscan.io`, `HOST` adaptif aman, tautan resmi NEM HTTPS & kebersihan menu | **PASS** | `nemscan=true`, `fixedHost=true`, `officialLinks=true`, `legacyRemoved=true` |
| `DNS-02` | Penguatan Mendalam | Koneksi outbound terkunci IP, `Permissions-Policy` ketat, batas QR & guard tautan | **PASS** | `pinnedHelper=true`, `pinnedCalls=4`, `noLegacyDnsGap=true`, `cameraPolicy=true`, `qrBounds=true`, `contactGuard=true` |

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

## 4. Ringkasan Pembaruan Rilis v2.4.0

- **Audit Keamanan Live & Trading Poloniex**: Pemeriksaan keamanan kini berjalan paralel lebih cepat dengan kartu **Keamanan Trading Poloniex (Live)** untuk menguji koneksi HTTPS, latensi, dan status enkripsi API key secara langsung.
- **Node & Aktivitas On-Chain Lebih Responsif**: Seleksi node TLS kini aktif secara progresif dengan probe paralel dan failover otomatis; rekonsiliasi hash transaksi langsung ke node mencegah transaksi yang sudah terkonfirmasi tertahan di status "Menunggu Konfirmasi".
- **Kunci Dompet Disederhanakan**: Menu kunci sidik jari/biometrik telah dihapus agar fokus pada **Password PBKDF2** dan **Pola 3×3**, sementara segel kriptografi pasca-kuantum tetap aktif penuh.
- **Auto-Update Otomatis Langsung & Rilis v2.4.0**: Pembaruan berjalan langsung tanpa pengaturan tambahan, respons API rilis tetap aman (HTTP 200), dan versi disinkronkan di seluruh kode & dokumentasi (`v2.4.0`).
- **Tampilan Trading Poloniex & Ekosistem NEM**: Antarmuka trading diperbarui bergaya Poloniex Spot (MA 5/10/30, Volume SMA, Buku Pesanan & slider order 0%–100%), serta modul Ekosistem NEM lebih tahan gangguan parsial dengan pencarian cepat dan status offline yang jelas.

### Riwayat Rilis Sebelumnya (v2.2.0)

- **Penguatan Keamanan Mendalam (`DNS-02`, 27/27 Lulus)**: Binding lokal khusus mode desktop (`127.0.0.1`), helper `pinnedHttpRequest` untuk mengunci alamat IP publik pada proxy node NIS1, penemuan peer P2P, webhook kontak, dan ping payout, kebijakan `Permissions-Policy: camera=(), microphone=(), geolocation=()`, batas ukuran/dimensi gambar QR (`10 MB` / `4096×4096`) disertai pembersihan memori `bitmap.close()`, serta penjagaan awalan HTTPS resmi pada tautan formulir kontak.
- **Verifikasi Live Server v2.2.0**: Header keamanan aktif (`nosniff`, `no-referrer`, `camera=()`, `CSP`, tanpa `X-Powered-By`), `/api/market/prices` (`200`), `/api/nodes/discover` (`30/30` node TLS dari `https://nemscan.io/`), `/api/nis/proxy` live (`/chain/height` → `200 ok:true`), blokir SSRF loopback/metadata/IPv6/hex/oktal (`502`), path traversal (`400`), domain exchange & webhook asing (`403`), kredensial pada URL kontak (`403`), JSON rusak (`400`), `Sec-Fetch-Site: cross-site` (`403`), dan `Origin` asing (`403`).
- **Menu Lebih Bersih**: Menu **Scan Barcode / QR ke HP (impor wallet PC ke HP)** telah dihapus sambil tetap menjaga impor JSON / private key hex.
- **Sinkronisasi Versi**: Versi dinaikkan serentak menjadi **v2.2.0** pada `package.json`, `APP_VERSION`, `SERVER_VERSION`, `README.md`, dan `SECURITY_TEST_REPORT.md`.

### Riwayat Rilis Sebelumnya (v2.1.0)

- **Sumber Node Live `https://nemscan.io/`**: Seluruh penemuan node NIS1, daftar seed, label, dan tautan sumber beralih sepenuhnya dari ScanXemVault ke **`https://nemscan.io/`**.
- **Atribusi Resmi Pengembang NEM (XEM)**: Kartu **"Dikembangkan dari Sumber Pengembang Resmi NEM (XEM)"** dengan logo **XemVault** & **NEM (XEM)** serta tautan resmi ke **GitHub NemProject**, **nem.io**, dan **Dokumentasi Dev** ditampilkan rapi di bagian paling bawah sidebar navigasi.

### Riwayat Rilis Sebelumnya (v2.0.0)

- **Antarmuka Lebih Bersih & Fokus**: Menghapus menu **Kasino XEM**, **Game**, dan kartu **Menu Ekosistem** di Beranda, serta memusatkan **Traktir Kopi (Opsional)** hanya di dalam menu **Pengaturan**.
- **Kebersihan Konfigurasi Server**: Menghapus `.env.example` dan mengunci binding `HOST` langsung ke `0.0.0.0` di `server.ts` agar tidak memicu permintaan variabel rahasia `HOST`.
- **Sinkronisasi Versi**: Versi dinaikkan serentak menjadi **v2.0.0** pada `package.json`, `APP_VERSION`, dan `SERVER_VERSION`.

### Riwayat Rilis Sebelumnya (v1.9.0)

- **Terminal Spot Trading 3 Kolom Standar Bursa**: Menata ulang menu Trading agar setara dengan terminal pasar spot di ke-6 bursa (Poloniex, Gate.io, Coincheck, YoBit, Bitbns, Zaif): bar atas gabungan pair + pencarian pair kustom + statistik 24 jam, area utama **Grafik (Candlestick default / Garis / Kedalaman)**, **Order Book & Transaksi Pasar** (filter Semua/Beli/Jual + rasio kedalaman), serta **Form Order Beli/Jual** (saldo tersedia, tombol harga **Terbaik**, persentase cepat, estimasi total) dalam satu layar.
- **Panel Tab Bawah Terpadu**: Menggabungkan **Order Terbuka**, **Saldo Aset**, **Transaksi Pasar**, dan **IP Whitelist & API** dalam panel tab bawah yang rapi.

### Riwayat Rilis Sebelumnya (v1.8.0)

- **Perbaikan Endpoint Mosaic Supply (`nem:xem` & Mosaic Kustom)**: Mengubah parameter query `/mosaic/supply` ke format standar NIS1 `?mosaicId=namespace:name` sehingga tidak lagi mengembalikan HTTP 500.
- **Penyempurnaan Menu Ekosistem NEM**: Menambahkan penanganan error menyeluruh, status kosong yang jelas, penanganan namespace sistem bawaan `nem`, daftar cosignatory pada inspektor Multisig, validasi & reset file pada Apostille, serta pemuatan otomatis blok terbaru dan detail TX/blok di Explorer.
- **Peningkatan Menu Transfer & Offline Signing**: Menambahkan penghitung dan validasi batas pesan 1024 byte UTF-8 serta tombol **Ambil Waktu Node** langsung di tab tanda tangan offline.
- **Stabilitas Trading, Lotere, Pengaturan & Audit**: Reset data pasar saat berpindah pasangan, sinkronisasi saldo otomatis setelah menyimpan API Key, pembersihan timer undian Lotere saat keluar layar, tautan formulir Hubungi Kami yang aman di dalam aplikasi, serta pembaruan audit keamanan mencakup ke-6 bursa trading.

### Riwayat Rilis Sebelumnya (v1.7.0)
- **Kebersihan Variabel Lingkungan**: Menghapus `.env.example` yang sebelumnya memicu permintaan nilai rahasia palsu untuk variabel opsional internal (`HOST`, `DIST_DIR`, `XEMVAULT_DESKTOP`, `XEMVAULT_LOCAL_TOKEN`). Seluruh nilai bawaan dikelola aman langsung di `server.ts`.
- **Perbaikan Total `Exchange HTTP 429`**: Menambahkan *micro-cache* memori berbatas (1,5–10 detik untuk data pasar publik, 5 menit untuk batas trading), *in-flight request coalescing*, pemisahan kuota laju antara pembacaan publik (180/mnt), trading terautentikasi (90/mnt), dan formulir kontak (20/mnt), header `Retry-After`, cache `tradeLimits` sisi klien (10 menit), deduplikasi request paralel, serta *cooldown backoff* otomatis 15 detik di layar Trading.
- **Keseragaman Order Book & Spread di 6 Bursa**: Fungsi bersama `normalizeOrderBook`, `computeOrderBookMetrics`, dan `formatSpreadPercent` menyelaraskan urutan bid/ask, agregasi level harga duplikat, guard *crossed-book*, serta presisi spread adaptif (hingga 4 desimal untuk pasangan ketat seperti `BTC_USDT`). Panel Order Book kini menampilkan **Harga Terakhir** beserta spread absolut & persen yang identik dengan grafik kedalaman dan bursa aslinya, serta kartu Ticker menampilkan **Bid / Ask Terbaik**.
- **Penguatan Keamanan Server v1.7.0**: Mode desktop `XEMVAULT_DESKTOP` kini *fail-closed* (menolak `/api/*` jika token lokal kosong), handler JSON rusak/kebesaran mengembalikan JSON bersih `400`/`413`, validasi rentang `PORT`, dan proteksi *prototype pollution* pada objek & header.
- **Uji Keamanan Diperluas (25/25 Lulus)**: Menambahkan 6 pengujian baru (`SPREAD-01`, `RATE-01`, `DESKTOP-01`, `ENV-01`, `VER-01`, `SSRF-02`) dan verifikasi langsung ke server aktif (blokir `403`, JSON rusak `400`, 12/12 burst cache `HIT`, `0` error `429`).

### Riwayat Rilis Sebelumnya (v1.6.0)
- **Proxy Bursa Anti-`ECONNRESET` (Poloniex & 6 Bursa)**, **data pasar publik Bitbns tanpa API Key**, **Kasino XEM — Lotere (BETA)**, **Peringatan Simpan Kata Pemulihan Offline**, **Menu Hubungi Kami**, **Ukuran Layar Dompet (Full / Sedang / Kecil)**, dan penghapusan menu Wallet BTC.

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
