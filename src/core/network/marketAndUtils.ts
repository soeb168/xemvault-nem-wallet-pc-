import type { AppUpdateAsset, AppUpdateCheckResult, MarketState, UpdateAssetPlatform } from '../types.ts';
import QRCode from 'qrcode';
import jsQR from 'jsqr';

export async function fetchLiveMarketPrices(): Promise<MarketState> {
  const resp = await fetch('/api/market/prices');
  const data = (await resp.json()) as {
    xemUsdPrice?: number;
    change24hPercent?: number;
    source?: string;
    usdFxRates?: Record<string, number>;
    fetchedAtMs?: number;
    error?: string;
  };
  if (!resp.ok || !data.xemUsdPrice) {
    throw new Error(data.error || 'Gagal memuat harga live XEM');
  }
  return {
    xemUsdPrice: data.xemUsdPrice,
    change24hPercent: data.change24hPercent ?? 0,
    priceSource: data.source || 'Live',
    fxRates: { USD: 1.0, ...(data.usdFxRates || {}) },
    isLoading: false,
    lastUpdatedMs: data.fetchedAtMs || Date.now(),
  };
}

export function isValidPublicIpString(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const s = raw.trim();
  if (!s || s.length > 45) return false;
  // IPv4 strict check (0-255 octets)
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(s)) {
    const parts = s.split('.').map(Number);
    return parts.every((n) => n >= 0 && n <= 255);
  }
  // IPv6 conservative hex-colon check (rejects multiple '::' compressions and lone leading/trailing ':')
  if (s.includes(':') && /^[0-9a-fA-F:]+$/.test(s)) {
    const doubleColons = s.match(/::/g) || [];
    if (doubleColons.length > 1) return false;
    if (s.includes(':::')) return false;
    if ((s.startsWith(':') && !s.startsWith('::')) || (s.endsWith(':') && !s.endsWith('::'))) return false;
    const groups = s.split(':').filter((g) => g.length > 0);
    if (groups.some((g) => g.length > 4)) return false;
    if (doubleColons.length === 0) return groups.length === 8;
    return groups.length < 8;
  }
  return false;
}

export async function fetchPublicIp(): Promise<{ ipv4: string | null; ipv6: string | null }> {
  const resp = await fetch('/api/public-ip', { cache: 'no-store' });
  const data = (await resp.json()) as { ipv4?: unknown; ipv6?: unknown; error?: string };
  if (!resp.ok) {
    throw new Error(data.error || 'Gagal memuat alamat IP publik');
  }
  const ipv4 = isValidPublicIpString(data.ipv4) ? data.ipv4.trim() : null;
  const ipv6 = isValidPublicIpString(data.ipv6) ? data.ipv6.trim() : null;
  if (!ipv4 && !ipv6) {
    throw new Error('Alamat IP publik belum tersedia saat ini');
  }
  return { ipv4, ipv6 };
}

export function priceInCurrency(market: MarketState, currencyCode: string): number {
  if (market.xemUsdPrice <= 0) return 0;
  const upper = currencyCode.toUpperCase();
  if (upper === 'USD') return market.xemUsdPrice;
  const rate = market.fxRates[upper];
  return rate ? market.xemUsdPrice * rate : 0;
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '').split(/[-+]/)[0].trim();
}

export function isNewerVersion(latestTag: string, currentVersion: string): boolean {
  const l = normalizeVersion(latestTag).split('.').map(Number);
  const c = normalizeVersion(currentVersion).split('.').map(Number);
  if (l.some(Number.isNaN) || c.some(Number.isNaN)) return false;
  const len = Math.max(l.length, c.length);
  for (let i = 0; i < len; i++) {
    const lv = l[i] ?? 0;
    const cv = c[i] ?? 0;
    if (lv > cv) return true;
    if (lv < cv) return false;
  }
  return false;
}

export function detectClientPlatform(): 'WINDOWS' | 'LINUX' | 'ANDROID' | 'OTHER' {
  if (typeof navigator === 'undefined') return 'OTHER';
  const ua = (navigator.userAgent || '').toLowerCase();
  if (ua.includes('android')) return 'ANDROID';
  if (ua.includes('win')) return 'WINDOWS';
  if (ua.includes('linux')) return 'LINUX';
  return 'OTHER';
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function classifyReleaseAsset(fileName: string): UpdateAssetPlatform {
  const lower = fileName.toLowerCase();
  if (lower.includes('sha256') || lower.endsWith('.sha256') || lower.endsWith('.txt')) return 'CHECKSUM';
  if (lower.endsWith('.exe') || lower.endsWith('.msi')) return 'WINDOWS';
  if (lower.endsWith('.appimage') || lower.endsWith('.deb') || lower.endsWith('.rpm')) return 'LINUX';
  if (lower.endsWith('.apk')) return 'ANDROID';
  return 'OTHER';
}

export async function checkLatestGithubRelease(
  currentVersion: string,
  forceRefresh = false,
  onProgress?: (info: { bytesReceived: number; totalBytes: number; elapsedMs: number; speedBps: number; stage: 'connect' | 'download' | 'verify' }) => void,
): Promise<AppUpdateCheckResult> {
  const startMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const elapsedNow = () =>
    Math.max(1, Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - startMs));

  onProgress?.({ bytesReceived: 0, totalBytes: 0, elapsedMs: 0, speedBps: 0, stage: 'connect' });

  const params = new URLSearchParams({ currentVersion });
  if (forceRefresh) params.set('refresh', '1');
  const resp = await fetch(`/api/update/check?${params.toString()}`, { cache: 'no-store' });

  const contentLengthHeader = Number(resp.headers.get('content-length') || 0);
  let totalBytes = Number.isFinite(contentLengthHeader) && contentLengthHeader > 0 ? contentLengthHeader : 0;
  let bytesReceived = 0;
  let rawText = '';

  if (resp.body && typeof resp.body.getReader === 'function') {
    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        bytesReceived += value.byteLength;
        rawText += decoder.decode(value, { stream: true });
        const el = elapsedNow();
        onProgress?.({
          bytesReceived,
          totalBytes: Math.max(totalBytes, bytesReceived),
          elapsedMs: el,
          speedBps: Math.round((bytesReceived * 1000) / Math.max(1, el)),
          stage: 'download',
        });
      }
    }
    rawText += decoder.decode();
  } else {
    rawText = await resp.text();
    bytesReceived = new TextEncoder().encode(rawText).byteLength;
  }

  const verifyElapsed = elapsedNow();
  onProgress?.({
    bytesReceived,
    totalBytes: Math.max(totalBytes, bytesReceived),
    elapsedMs: verifyElapsed,
    speedBps: Math.round((bytesReceived * 1000) / Math.max(1, verifyElapsed)),
    stage: 'verify',
  });

  const json = JSON.parse(rawText || '{}') as {
    tag_name?: string;
    name?: string;
    body?: string;
    published_at?: string;
    html_url?: string;
    cached?: boolean;
    stale?: boolean;
    noReleaseYet?: boolean;
    upToDate?: boolean;
    responseTimeMs?: number;
    payloadBytes?: number;
    assets?: Array<{ name?: string; size?: number; browser_download_url?: string }>;
    error?: string;
  };
  if (!resp.ok || !json.tag_name) {
    throw new Error(json.error || 'Gagal memeriksa rilis GitHub');
  }
  const safeGithubHttpsUrl = (raw?: string | null, allowObjects = false): string | null => {
    if (!raw || typeof raw !== 'string') return null;
    try {
      const parsed = new URL(raw.trim());
      if (parsed.protocol !== 'https:') return null;
      const host = parsed.hostname.toLowerCase();
      const allowed =
        host === 'github.com' ||
        (allowObjects &&
          (host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com'));
      return allowed ? parsed.toString() : null;
    } catch {
      return null;
    }
  };
  const fallbackReleaseUrl = 'https://github.com/soeb168/xemvault-nem-wallet-pc-/releases/latest';
  const clientPlatform = detectClientPlatform();
  const parsedAssets: AppUpdateAsset[] = [];
  for (const a of json.assets || []) {
    const name = (a.name || '').trim();
    const url = safeGithubHttpsUrl(a.browser_download_url, true);
    if (!name || !url) continue;
    const platform = classifyReleaseAsset(name);
    parsedAssets.push({
      name,
      url,
      sizeBytes: typeof a.size === 'number' && Number.isFinite(a.size) ? a.size : 0,
      platform,
    });
  }

  // Pick best recommended installer matching user's OS
  const pickPrimary = (): AppUpdateAsset | undefined => {
    if (clientPlatform === 'ANDROID') {
      return parsedAssets.find((a) => a.platform === 'ANDROID');
    }
    if (clientPlatform === 'LINUX') {
      return (
        parsedAssets.find((a) => a.name.toLowerCase().endsWith('.appimage')) ||
        parsedAssets.find((a) => a.platform === 'LINUX')
      );
    }
    return (
      parsedAssets.find((a) => a.platform === 'WINDOWS' && a.name.toLowerCase().includes('setup')) ||
      parsedAssets.find((a) => a.platform === 'WINDOWS') ||
      parsedAssets.find((a) => a.platform === 'LINUX') ||
      parsedAssets.find((a) => a.platform === 'ANDROID')
    );
  };
  const primaryAsset = pickPrimary();
  if (primaryAsset) {
    primaryAsset.recommended = true;
  }
  const checksumAsset = parsedAssets.find((a) => a.platform === 'CHECKSUM');
  const noReleaseYet = Boolean(json.noReleaseYet);
  const hasUpdate = noReleaseYet ? false : isNewerVersion(json.tag_name, currentVersion);

  return {
    currentVersion: normalizeVersion(currentVersion),
    latestVersion: normalizeVersion(json.tag_name),
    releaseTitle: (json.name || `XemVault ${json.tag_name}`).slice(0, 120),
    releaseNotes: (json.body || '').slice(0, 2000),
    releasePageUrl: safeGithubHttpsUrl(json.html_url) || fallbackReleaseUrl,
    apkDownloadUrl: primaryAsset?.url || null,
    checksumUrl: checksumAsset?.url || null,
    publishedAt: json.published_at || '',
    assets: parsedAssets,
    cached: Boolean(json.cached),
    stale: Boolean(json.stale),
    noReleaseYet,
    upToDate: Boolean(json.upToDate) || !hasUpdate,
    hasUpdate,
    checkedAtMs: Date.now(),
    responseTimeMs: Math.max(elapsedNow(), json.responseTimeMs || 0),
    payloadBytes: Math.max(bytesReceived, json.payloadBytes || 0),
  };
}

export async function submitContactSheet(params: {
  webhookUrl: string;
  senderName: string;
  senderContact: string;
  message: string;
  languageCode: string;
  network: string;
  appVersion: string;
}): Promise<{ kind: 'sent' | 'browser'; message: string; url?: string }> {
  const cleanMsg = params.message.trim();
  if (cleanMsg.length < 3) throw new Error('Tulis pesan minimal 3 karakter.');
  if (cleanMsg.length > 2000) throw new Error('Pesan maksimal 2000 karakter.');
  const url = params.webhookUrl.trim();
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:') throw new Error('Link wajib menggunakan protokol https://');
  if (parsed.hostname.toLowerCase() === 'docs.google.com') {
    return {
      kind: 'browser',
      url,
      message: 'Tautan pesan dibuka di browser. Untuk pengiriman langsung dari aplikasi, gunakan URL layanan penerima pesan HTTPS.',
    };
  }
  const resp = await fetch('/api/contact/submit', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      webhookUrl: url,
      payload: {
        timestamp: new Date().toISOString(),
        name: params.senderName.trim().slice(0, 120),
        contact: params.senderContact.trim().slice(0, 160),
        message: cleanMsg,
        language: params.languageCode,
        network: params.network,
        appVersion: params.appVersion,
      },
    }),
  });
  const data = (await resp.json()) as { ok?: boolean; error?: string; body?: string };
  if (!resp.ok || data.ok === false) {
    throw new Error(data.error || 'Server menolak pengiriman pesan.');
  }
  return { kind: 'sent', message: 'Pesan Anda berhasil dikirim ke pemilik XemVault.' };
}

export async function generateQrDataUrl(text: string, width = 280): Promise<string> {
  return QRCode.toDataURL(text, {
    width,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: { dark: '#0B0F17', light: '#FFFFFF' },
  });
}

const MAX_QR_IMAGE_BYTES = 10 * 1024 * 1024;
const MAX_QR_IMAGE_DIMENSION = 4096;

export async function decodeQrFromImageFile(file: File): Promise<string> {
  if (file.size > MAX_QR_IMAGE_BYTES) {
    throw new Error('Ukuran gambar QR melebihi batas maksimum 10 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width > MAX_QR_IMAGE_DIMENSION || bitmap.height > MAX_QR_IMAGE_DIMENSION) {
      throw new Error('Dimensi gambar QR terlalu besar (maksimal 4096×4096 piksel).');
    }
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Gagal membaca gambar QR');
    ctx.drawImage(bitmap, 0, 0);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    // First try normal luminance
    let code = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'attemptBoth' });
    if (code?.data) return code.data;

    // Fallback high-contrast inversion pass for dark-screen NanoWallet PC photos
    const inv = new Uint8ClampedArray(imgData.data);
    for (let i = 0; i < inv.length; i += 4) {
      inv[i] = 255 - inv[i];
      inv[i + 1] = 255 - inv[i + 1];
      inv[i + 2] = 255 - inv[i + 2];
    }
    code = jsQR(inv, imgData.width, imgData.height);
    if (code?.data) return code.data;
    throw new Error('Tidak dapat mendeteksi kode QR pada gambar. Pastikan gambar jelas & tidak terpotong.');
  } finally {
    bitmap.close();
  }
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  }
}

export const APPS_SCRIPT_SNIPPET = `function doPost(e) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var data = JSON.parse(e.postData.contents);
  sheet.appendRow([
    new Date(),
    data.name || "",
    data.contact || "",
    data.message || "",
    data.language || "",
    data.network || "",
    data.appVersion || ""
  ]);
  return ContentService
    .createTextOutput(JSON.stringify({ ok: true }))
    .setMimeType(ContentService.MimeType.JSON);
}`;
