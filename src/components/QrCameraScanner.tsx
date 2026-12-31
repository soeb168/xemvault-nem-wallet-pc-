import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { CameraOff, Loader2 } from 'lucide-react';

interface QrCameraScannerProps {
  onScan: (decoded: string) => void;
  onCancel: () => void;
}

export const QrCameraScanner: React.FC<QrCameraScannerProps> = ({ onScan, onCancel }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const handledRef = useRef(false);
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  const [status, setStatus] = useState<'starting' | 'scanning' | 'error'>('starting');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;

    const stopAll = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };

    const tick = () => {
      if (!active || handledRef.current) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState >= video.HAVE_ENOUGH_DATA) {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (w > 0 && h > 0) {
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const imgData = ctx.getImageData(0, 0, w, h);
            const code = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
            if (code?.data) {
              handledRef.current = true;
              stopAll();
              onScanRef.current(code.data);
              return;
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    const start = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!active) return;
        setStatus('error');
        setErrorMsg('Browser tidak mendukung akses kamera. Gunakan tempel teks JSON QR atau alamat secara manual.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        if (!active) {
          stopAll();
          return;
        }
        setStatus('scanning');
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        if (!active) return;
        setStatus('error');
        const msg = err instanceof Error ? err.message : '';
        if (/denied|permission|NotAllowed/i.test(msg)) {
          setErrorMsg('Izin kamera ditolak. Izinkan akses kamera di pengaturan browser untuk memindai barcode.');
        } else if (/NotFound|device/i.test(msg)) {
          setErrorMsg('Kamera tidak ditemukan pada perangkat ini.');
        } else {
          setErrorMsg('Gagal membuka kamera pada perangkat ini.');
        }
      }
    };

    void start();
    return () => {
      active = false;
      stopAll();
    };
  }, []);

  return (
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-2xl bg-black border border-nem-teal/40 aspect-square max-h-72 mx-auto flex items-center justify-center">
        {status === 'error' ? (
          <div className="p-4 text-center space-y-2 text-vault-text-secondary">
            <CameraOff className="w-8 h-8 mx-auto text-vault-error" />
            <p className="text-xs leading-relaxed text-vault-text">{errorMsg}</p>
          </div>
        ) : (
          <>
            <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
            <div className="pointer-events-none absolute inset-6 border-2 border-nem-teal/80 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
            {status === 'starting' && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/70 text-xs text-white gap-2">
                <Loader2 className="w-6 h-6 animate-spin text-nem-teal" />
                <span>Membuka kamera…</span>
              </div>
            )}
          </>
        )}
        <canvas ref={canvasRef} className="hidden" />
      </div>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-vault-text-secondary">
          {status === 'scanning' ? 'Arahkan kamera ke barcode QR Wallet.' : 'Pemindai kamera.'}
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg bg-vault-card border border-vault-border text-vault-text font-medium hover:bg-vault-elevated cursor-pointer"
        >
          Tutup Kamera
        </button>
      </div>
    </div>
  );
};
