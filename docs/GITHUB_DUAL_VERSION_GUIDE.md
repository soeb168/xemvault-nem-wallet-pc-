# Panduan Menyimpan Wallet HP & Wallet PC dalam 1 Repositori GitHub

Repositori target: **`https://github.com/soeb168/xemvault-nem-wallet`**

> **Peringatan Penting:**
> Jangan langsung menjalankan `git push --force` dari folder versi PC ini ke branch **`main`** repositori Wallet HP Anda. Jika dipaksa ke branch `main` dengan struktur root yang sama, file **Wallet HP (Android)** bisa tertimpa atau terhapus dari branch tersebut.

Pilih salah satu cara aman di bawah ini agar **Wallet HP tidak terganggu sama sekali**:

---

## Opsi 1 (Paling Aman & Mudah): 1 Nama Repo, 2 Branch Terpisah

- Branch **`main`** → Tetap berisi **Wallet HP (Android)** (tidak tersentuh 100%).
- Branch **`pc-web`** → Berisi **Wallet PC (Web / Desktop)**.

Langkah dari folder proyek PC ini:

```bash
git init
git checkout -b pc-web
git remote add origin https://github.com/soeb168/xemvault-nem-wallet.git
git add .
git commit -m "Add XemVault PC (Web/Desktop) v1.3.0"
git push -u origin pc-web
```

Hasil di GitHub:
- Orang yang membuka repo tetap melihat **Wallet HP** di `main`.
- Orang bisa pindah ke tab branch **`pc-web`** untuk kode **Wallet PC**, sementara nama repositorinya tetap satu: **`soeb168/xemvault-nem-wallet`**.

---

## Opsi 2 (Monorepo Rapi): 1 Repo, 1 Branch `main`, 2 Folder (`android/` & `pc/`)

Jika Anda ingin keduanya langsung terlihat berdampingan di halaman utama GitHub:

1. Di repositori GitHub **`soeb168/xemvault-nem-wallet`** (branch `main`), clone ke komputer:
   ```bash
   git clone https://github.com/soeb168/xemvault-nem-wallet.git
   cd xemvault-nem-wallet
   git checkout -b backup-wallet-hp   # simpan cadangan aman dulu!
   git push -u origin backup-wallet-hp
   git checkout main
   ```
2. Pindahkan file proyek Android yang ada ke subfolder **`android/`** (dengan `git mv` agar riwayat Git tetap utuh).
3. Salin seluruh file proyek PC ini (tanpa `node_modules/` dan `dist/`) ke subfolder **`pc/`**.
4. Salin `README.md` (yang berisi 2 video Wallet HP & Wallet PC di atas) ke root repositori, lalu commit & push:
   ```bash
   git add .
   git commit -m "Organize monorepo: android/ (Wallet HP) and pc/ (Wallet PC)"
   git push origin main
   ```

---

## Cara Menampilkan Video Langsung di Atas `README.md` GitHub

GitHub Markdown tidak memutar file `.mp4` relatif dari folder dengan tag HTML `<video>`, jadi gunakan cara resmi GitHub ini agar video langsung bisa diputar:

1. Rekam video singkat demo **Wallet HP** (`.mp4`) dan **Wallet PC** (`.mp4`).
2. (Opsional) Simpan salinannya di folder `docs/media/`:
   - `docs/media/xemvault-hp-demo.mp4`
   - `docs/media/xemvault-pc-demo.mp4`
3. Buka `README.md` langsung di web GitHub → klik **Edit** (ikon pensil).
4. **Seret & lepas (*drag-and-drop*)** file `.mp4` tersebut ke dalam kolom **Wallet HP** dan **Wallet PC** di bagian paling atas `README.md`.
5. GitHub otomatis mengunggah video dan menyisipkan tautan `https://github.com/user-attachments/assets/...` yang tampil sebagai **pemutar video interaktif langsung**.

---

## Membagikan `.apk` (HP) dan `.exe` (PC) di 1 Tempat

Di repositori yang sama, buka menu **Releases → Create a new release** (misal tag `v1.3.0`), lalu unggah kedua file dalam satu rilis:
- `XemVault-Android-v1.3.0.apk` (Wallet HP)
- `XemVault-PC-Setup-v1.3.0.exe` (Wallet PC)
- Sertakan checksum **SHA-256** masing-masing file di deskripsi rilis.
