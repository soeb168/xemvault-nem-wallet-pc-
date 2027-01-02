import type {
  NisAccountFullResponse,
  NisBlockResponse,
  NisMosaicAttachment,
  NisMosaicDef,
  NisMosaicSupplyResponse,
  NisNamespaceInfo,
  NisTransactionMetaPair,
} from '../types.ts';

export interface NodeProbeResult {
  url: string;
  online: boolean;
  latencyMs: number;
  blockHeight: number;
  nodeVersion: string;
  nodeIdentityName: string | null;
  statusMessage: string;
  isTls: boolean;
}

interface ProxyResponse<T = unknown> {
  ok: boolean;
  status: number;
  latencyMs: number;
  data?: T;
  error?: string;
}

async function nisProxy<T>(
  baseUrl: string,
  path: string,
  method: 'GET' | 'POST' = 'GET',
  body?: unknown,
  timeoutMs = 7000,
): Promise<ProxyResponse<T>> {
  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const resp = await fetch('/api/nis/proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ baseUrl: baseUrl.replace(/\/+$/, ''), path, method, body }),
      signal: ctrl.signal,
    });
    return (await resp.json()) as ProxyResponse<T>;
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      latencyMs: timeoutMs,
      error: isAbort ? 'Timeout koneksi node' : err instanceof Error ? err.message : 'Node tidak terjangkau',
    };
  } finally {
    globalThis.clearTimeout(timer);
  }
}

export function isTimestampRejection(rawMessage?: string | null): boolean {
  const upper = (rawMessage || '').trim().toUpperCase();
  return (
    upper.includes('TIMESTAMP_TOO_FAR_IN_FUTURE') ||
    upper.includes('TIMESTAMP_TOO_FAR_IN_PAST') ||
    upper.includes('PAST_DEADLINE') ||
    upper.includes('TOO_FAR_IN_PAST') ||
    upper.includes('TRANSACTION_EXPIRED') ||
    upper.includes('WAKTU TRANSAKSI TERLALU MAJU') ||
    upper.includes('DEADLINE')
  );
}

export function formatNisRejection(rawMessage?: string | null, code = 0): string {
  const raw = (rawMessage || '').trim();
  const upper = raw.toUpperCase();
  if (upper.includes('TIMESTAMP_TOO_FAR_IN_FUTURE')) {
    return 'Tenang, saldo XEM Anda aman dan tidak terpotong. Jam node sempat sedikit berbeda — silakan coba kirim ulang atau sinkronkan node.';
  }
  if (upper.includes('PAST_DEADLINE') || upper.includes('TOO_FAR_IN_PAST') || upper.includes('TRANSACTION_EXPIRED')) {
    return 'Tenang, saldo XEM Anda aman dan tidak terpotong. Batas waktu transaksi melewati jam node — silakan kirim ulang agar waktu otomatis diperbarui.';
  }
  if (upper.includes('SIGNATURE_NOT_VERIFIABLE')) {
    return 'Tenang, saldo XEM Anda tetap aman. Tanda tangan kriptografi belum cocok dengan jaringan — periksa kembali wallet dan jaringan aktif.';
  }
  if (upper.includes('INSUFFICIENT_FEE')) {
    return 'Tenang, saldo XEM Anda tetap aman. Biaya jaringan minimum NIS1 perlu disesuaikan sebelum transaksi dikirim.';
  }
  if (upper.includes('INSUFFICIENT_BALANCE')) {
    return 'Tenang, tidak ada transaksi yang terkirim. Saldo XEM belum mencukupi untuk jumlah dan biaya jaringan saat ini.';
  }
  if (upper.includes('WRONG_NETWORK') || upper.includes('INVALID_VERSION')) {
    return 'Tenang, saldo XEM Anda aman. Jaringan wallet (Mainnet/Testnet) berbeda dengan node aktif saat ini.';
  }
  if (raw) return code ? `${raw} (kode ${code})` : raw;
  return code ? `Transaksi ditolak node (kode ${code}).` : 'Transaksi ditolak node.';
}

export function formatCalmSendError(rawMessage?: string | null, code = 0): string {
  const raw = (rawMessage || '').trim();
  const upper = raw.toUpperCase();
  if (raw.startsWith('Tenang,')) return raw;
  if (isTimestampRejection(raw)) {
    return 'Tenang, saldo XEM Anda aman dan tidak terpotong. Waktu jaringan node sempat tidak sinkron — silakan tunggu beberapa detik lalu coba kirim ulang.';
  }
  if (upper.includes('TIMEOUT') || upper.includes('ABORT') || upper.includes('ECONNRESET') || upper.includes('FETCH')) {
    return 'Tenang, saldo XEM Anda tetap aman. Koneksi ke node sedang lambat atau terputus sementara. Cek Aktivitas On-Chain beberapa saat lagi sebelum mengirim ulang.';
  }
  if (upper.includes('TIDAK ADA NODE') || upper.includes('UNREACHABLE') || upper.includes('OFFLINE') || upper.includes('TIDAK TERJANGKAU')) {
    return 'Tenang, saldo XEM Anda aman dan tidak terpotong. Saat ini belum ada node NIS1 yang merespons — tekan tombol Cek Node lalu coba kembali.';
  }
  const formatted = formatNisRejection(raw, code);
  if (formatted.startsWith('Tenang,')) return formatted;
  return `Tenang, saldo XEM Anda aman dan tidak terpotong. ${formatted}`;
}

export const NemNisClient = {
  async probeNode(baseUrl: string): Promise<NodeProbeResult> {
    const cleanUrl = baseUrl.replace(/\/+$/, '');
    const isTls = cleanUrl.toLowerCase().startsWith('https://');
    try {
      const [hb, heightRes, infoRes] = await Promise.all([
        nisProxy<{ code?: number; message?: string }>(cleanUrl, '/heartbeat'),
        nisProxy<{ height?: number }>(cleanUrl, '/chain/height').catch(() => null),
        nisProxy<{ metaData?: { version?: string }; identity?: { name?: string } }>(cleanUrl, '/node/info').catch(() => null),
      ]);

      if (!hb.ok || !hb.data || hb.data.code !== 1) {
        return {
          url: cleanUrl,
          online: false,
          latencyMs: hb.latencyMs || 0,
          blockHeight: 0,
          nodeVersion: '—',
          nodeIdentityName: null,
          statusMessage: hb.error || hb.data?.message || (hb.status ? `HTTP ${hb.status}` : 'Timeout'),
          isTls,
        };
      }

      return {
        url: cleanUrl,
        online: true,
        latencyMs: hb.latencyMs,
        blockHeight: heightRes?.data?.height ?? 0,
        nodeVersion: infoRes?.data?.metaData?.version ?? 'NIS1',
        nodeIdentityName: infoRes?.data?.identity?.name ?? null,
        statusMessage: 'Aktif',
        isTls,
      };
    } catch {
      return {
        url: cleanUrl,
        online: false,
        latencyMs: 0,
        blockHeight: 0,
        nodeVersion: '—',
        nodeIdentityName: null,
        statusMessage: 'Offline',
        isTls,
      };
    }
  },

  async getAccount(baseUrl: string, address: string): Promise<NisAccountFullResponse> {
    const res = await nisProxy<NisAccountFullResponse>(
      baseUrl,
      `/account/get?address=${encodeURIComponent(address.trim())}`,
    );
    if (!res.ok || !res.data) throw new Error(res.error || `HTTP ${res.status} dari node`);
    return res.data;
  },

  async getTransfers(baseUrl: string, address: string): Promise<NisTransactionMetaPair[]> {
    const res = await nisProxy<{ data?: NisTransactionMetaPair[] }>(
      baseUrl,
      `/account/transfers/all?address=${encodeURIComponent(address.trim())}`,
    );
    if (!res.ok || !res.data) throw new Error(res.error || `HTTP ${res.status} dari node`);
    return res.data.data || [];
  },

  async getHarvests(
    baseUrl: string,
    address: string,
  ): Promise<Array<{ id: number; height: number; totalFee: number; timeStamp: number; hash?: { data?: string } }>> {
    const res = await nisProxy<{
      data?: Array<{ id: number; height: number; totalFee: number; timeStamp: number; hash?: { data?: string } }>;
    }>(baseUrl, `/account/harvests?address=${encodeURIComponent(address.trim())}`);
    if (!res.ok || !res.data) throw new Error(res.error || `HTTP ${res.status} dari node`);
    return res.data.data || [];
  },

  async getNetworkTimeSeconds(baseUrl: string, safetyOffsetSeconds = 3): Promise<number> {
    const res = await nisProxy<{ sendTimeStamp?: number; receiveTimeStamp?: number }>(
      baseUrl,
      '/time-sync/network-time',
      'GET',
      undefined,
      4500,
    );
    if (!res.ok || !res.data) throw new Error(res.error || 'Gagal sinkron waktu node');
    const sendMs = typeof res.data.sendTimeStamp === 'number' && Number.isFinite(res.data.sendTimeStamp) ? res.data.sendTimeStamp : 0;
    const recvMs = typeof res.data.receiveTimeStamp === 'number' && Number.isFinite(res.data.receiveTimeStamp) ? res.data.receiveTimeStamp : 0;
    const midMs = sendMs > 0 && recvMs > 0 ? Math.floor((sendMs + recvMs) / 2) : Math.max(sendMs, recvMs);
    if (midMs <= 0) throw new Error('Timestamp jaringan tidak valid');
    const safeOffset = Math.max(0, Math.min(30, Math.floor(safetyOffsetSeconds)));
    return Math.max(1, Math.floor(midMs / 1000) - safeOffset);
  },

  async announceTransaction(baseUrl: string, dataHex: string, signatureHex: string) {
    const res = await nisProxy<{
      type?: number;
      code?: number;
      message?: string;
      transactionHash?: { data?: string };
    }>(baseUrl, '/transaction/announce', 'POST', { data: dataHex.trim(), signature: signatureHex.trim() });
    if (!res.ok || !res.data) {
      throw new Error(formatNisRejection(res.error || (res.data as { message?: string })?.message, res.status));
    }
    if (res.data.code !== 1) {
      return { ...res.data, message: formatNisRejection(res.data.message, res.data.code ?? 0) };
    }
    return res.data;
  },

  async lookupNamespace(baseUrl: string, fqn: string): Promise<NisNamespaceInfo | null> {
    const res = await nisProxy<NisNamespaceInfo>(baseUrl, `/namespace?namespace=${encodeURIComponent(fqn.trim().toLowerCase())}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(res.error || `HTTP ${res.status}`);
    if (!res.data || !res.data.fqn) return null;
    return res.data;
  },

  async getAccountNamespaces(baseUrl: string, address: string): Promise<NisNamespaceInfo[]> {
    const res = await nisProxy<{ data?: Array<NisNamespaceInfo | { namespace?: NisNamespaceInfo }> }>(
      baseUrl,
      `/account/namespace/page?address=${encodeURIComponent(address.trim())}`,
    );
    if (!res.ok || !res.data) return [];
    const list = res.data.data || [];
    return list
      .map((item) => ('namespace' in item && item.namespace ? item.namespace : (item as NisNamespaceInfo)))
      .filter((n) => Boolean(n && n.fqn));
  },

  async getOwnedMosaics(baseUrl: string, address: string): Promise<NisMosaicAttachment[]> {
    const res = await nisProxy<{ data?: NisMosaicAttachment[] }>(
      baseUrl,
      `/account/mosaic/owned?address=${encodeURIComponent(address.trim())}`,
    );
    if (!res.ok || !res.data) return [];
    return res.data.data || [];
  },

  async getAccountMosaicDefinitions(baseUrl: string, address: string): Promise<NisMosaicDef[]> {
    const res = await nisProxy<{ data?: Array<{ mosaic?: NisMosaicDef }> }>(
      baseUrl,
      `/account/mosaic/definition/page?address=${encodeURIComponent(address.trim())}`,
    );
    if (!res.ok || !res.data) return [];
    return (res.data.data || []).map((x) => x.mosaic).filter((m): m is NisMosaicDef => Boolean(m));
  },

  async getMosaicSupply(baseUrl: string, namespaceId: string, name: string): Promise<NisMosaicSupplyResponse> {
    const ns = namespaceId.trim().toLowerCase();
    const nm = name.trim().toLowerCase();
    if (!ns || !nm) throw new Error('Namespace dan nama mosaic wajib diisi');
    const mosaicId = encodeURIComponent(`${ns}:${nm}`);
    const res = await nisProxy<NisMosaicSupplyResponse>(baseUrl, `/mosaic/supply?mosaicId=${mosaicId}`);
    if (!res.ok || !res.data) throw new Error(res.error || 'Mosaic tidak ditemukan');
    return res.data;
  },

  async getUnconfirmedTransactions(baseUrl: string, address: string): Promise<NisTransactionMetaPair[]> {
    const res = await nisProxy<{ data?: NisTransactionMetaPair[] }>(
      baseUrl,
      `/account/unconfirmedTransactions?address=${encodeURIComponent(address.trim())}`,
    );
    if (!res.ok || !res.data) return [];
    return res.data.data || [];
  },

  async getChainHeight(baseUrl: string): Promise<number> {
    const res = await nisProxy<{ height?: number }>(baseUrl, '/chain/height');
    if (!res.ok || !res.data?.height) throw new Error(res.error || 'Tinggi blok tidak tersedia');
    return res.data.height;
  },

  async getChainScore(baseUrl: string): Promise<string> {
    const res = await nisProxy<{ score?: string }>(baseUrl, '/chain/score');
    return res.data?.score || '';
  },

  async getBlockAtHeight(baseUrl: string, height: number): Promise<NisBlockResponse> {
    const res = await nisProxy<NisBlockResponse>(baseUrl, '/block/at/public', 'POST', { height });
    if (!res.ok || !res.data) throw new Error(res.error || 'Blok tidak ditemukan');
    return res.data;
  },

  async getRecentBlocks(baseUrl: string, count = 8): Promise<{ tipHeight: number; blocks: NisBlockResponse[] }> {
    const tipHeight = await this.getChainHeight(baseUrl);
    const safeCount = Math.min(12, Math.max(1, count));
    const heights = Array.from({ length: safeCount }, (_, i) => tipHeight - i).filter((h) => h > 0);
    const results = await Promise.all(heights.map((h) => this.getBlockAtHeight(baseUrl, h).catch(() => null)));
    const blocks = results.filter((b): b is NisBlockResponse => Boolean(b)).sort((a, b) => b.height - a.height);
    if (!blocks.length) throw new Error('Gagal memuat blok terbaru dari node aktif');
    return { tipHeight, blocks };
  },

  async getTransactionByHash(baseUrl: string, hash: string): Promise<NisTransactionMetaPair> {
    const res = await nisProxy<NisTransactionMetaPair>(baseUrl, `/transaction/get?hash=${encodeURIComponent(hash.trim())}`);
    if (!res.ok || !res.data) throw new Error(res.error || 'Transaksi tidak ditemukan');
    return res.data;
  },

  async discoverNodes(network: 'MAINNET' | 'TESTNET') {
    const resp = await fetch(`/api/nodes/discover?network=${network}`);
    if (!resp.ok) throw new Error('Gagal memuat daftar node dari nemscan.io');
    const data = (await resp.json()) as {
      source?: string;
      nodes: Array<{ url: string; name: string; region: string; network: 'MAINNET' | 'TESTNET'; isTls: boolean; source: string }>;
    };
    return data.nodes || [];
  },

  async pingPayoutEndpoint(url: string): Promise<{ code: number; latencyMs: number }> {
    const resp = await fetch('/api/payout/ping', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = (await resp.json()) as { code?: number; latencyMs?: number; error?: string };
    if (!resp.ok || !data.code) throw new Error(data.error || 'Endpoint tidak dapat dijangkau');
    return { code: data.code, latencyMs: data.latencyMs || 1 };
  },
};
