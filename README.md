# Nexus SDR - Web Console

A premium web-based SDR (Software Defined Radio) visualizer that connects to an RTL-SDR receiver backend. It displays real-time RF spectrum analysis and waterfall graphs.

## Fitur Utama
*   **Dual Mode Backend**: Berjalan dalam mode **Simulasi** (untuk pengujian tanpa hardware) atau mode **RTL-SDR Fisik** (membaca dongle nyata).
*   **Visualisasi Kinerja Tinggi**: Menggunakan HTML5 Canvas yang cepat untuk rendering spektrum frekuensi dan diagram waterfall.
*   **Kustomisasi Tampilan**: Memiliki 4 skema warna waterfall (Rainbow, Plasma, Magma, Green Phosphor) dan pengaturan kecepatan gulir.
*   **Siap Vercel**: Struktur folder telah diatur agar bagian frontend dapat dideploy langsung ke Vercel secara gratis.

---

## Struktur Folder
```
rtl-sdr-web/
├── backend/
│   ├── main.py          # Server FastAPI (WebSocket & REST API)
│   └── requirements.txt # Dependensi Python
├── frontend/
│   ├── index.html       # Struktur dashboard web
│   ├── style.css        # Desain premium glassmorphism dark-mode
│   └── app.js           # Logika JS & rendering canvas
└── vercel.json          # Konfigurasi routing Vercel
```

---

## Cara Menjalankan Lokal

### 1. Menjalankan Backend (Python)

#### Persiapan Driver RTL-SDR di PC/Laptop (Penerima Utama)
Agar Python dapat mendeteksi RTL-SDR secara langsung, pastikan driver RTL-SDR sudah terinstal di sistem operasi Anda:
*   **Windows**: Unduh [Zadig](https://zadig.akeo.ie/) dan instal driver `WinUSB` untuk dongle RTL-SDR Anda. Pastikan berkas `rtlsdr.dll` berada di folder sistem atau path Python Anda.
*   **macOS**: Jalankan `brew install librtlsdr`.
*   **Linux (Ubuntu/Debian)**: Jalankan `sudo apt-get install librtlsdr-dev`.

#### Jalankan Backend:
1.  Buka terminal/CMD dan masuk ke direktori `backend/`:
    ```bash
    cd backend
    ```
2.  Instal dependensi Python:
    ```bash
    pip install -r requirements.txt
    ```
3.  Jalankan server:
    ```bash
    python main.py
    ```
    Server backend akan berjalan di `http://localhost:8000`.

### 2. Menjalankan Frontend (Lokal)
Anda cukup membuka berkas `frontend/index.html` langsung di browser Anda, atau jalankan local web server sederhana:
```bash
cd frontend
python -m http.server 3000
```
Buka `http://localhost:3000` pada browser, lalu klik tombol **Hubungkan** pada panel kontrol web.

---

## Menjalankan di Android (Termux PRoot)

Jika Anda ingin menjalankan backend langsung di ponsel Android menggunakan Termux PRoot:
1.  Instal aplikasi **RTL-SDR Driver** oleh Martin Marinov (Tersedia di Play Store / F-Droid).
2.  Hubungkan dongle RTL-SDR menggunakan kabel USB OTG, buka aplikasi driver tersebut, lalu klik **Start Service**. Aplikasi ini akan bertindak sebagai server `rtl_tcp` di port `127.0.0.1:1234`.
3.  Buka kontainer PRoot Ubuntu Anda di Termux, jalankan backend Python `main.py`.
4.  Secara default, Python backend akan mendeteksi server lokal tersebut dan melakukan streaming data ke web browser.

---

## Cara Deploy ke Vercel

Frontend proyek ini dirancang agar dapat di-deploy secara statis di Vercel:

1.  Buat repositori Git baru dan masukkan seluruh folder `rtl-sdr-web`.
2.  Buka [Vercel Dashboard](https://vercel.com/) dan hubungkan dengan repositori GitHub Anda.
3.  Impor proyek `rtl-sdr-web`. Vercel akan otomatis membaca file `vercel.json` dan menyajikan folder `frontend` sebagai halaman utama.
4.  Setelah dideploy, buka tautan dari Vercel.
5.  **Penting**: Di panel kontrol website Vercel, masukkan alamat API backend lokal PC Anda pada kolom **Alamat Backend API** (misalnya `localhost:8000`), lalu klik **Hubungkan**.

> [!NOTE]
> Karena Vercel menggunakan HTTPS, browser modern mengizinkan koneksi WebSocket tidak aman (`ws://`) jika tujuannya adalah `localhost` atau `127.0.0.1`. Jika Anda menghubungkannya ke alamat IP eksternal non-localhost, pastikan backend Anda telah dikonfigurasi menggunakan SSL/HTTPS (`wss://`).
