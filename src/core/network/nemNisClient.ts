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

export function formatNisRejection(rawMessage?: string | null, code = 0): string {
  const raw = (rawMessage || '').trim();
  const upper = raw.toUpperCase();
  if (upper.includes('TIMESTAMP_TOO_FAR_IN_FUTURE')) {
    return 'Waktu transaksi terlalu maju dari jam jaringan node. Gunakan tombol Ambil Waktu Node.';
  }
  if (upper.includes('PAST_DEADLINE') || upper.includes('TOO_FAR_IN_PAST')) {
    return 'Batas waktu (deadline) transaksi sudah kedaluwarsa. Silakan buat ulang.';
  }
  if (upper.includes('SIGNATURE_NOT_VERIFIABLE')) {
    return 'Tanda tangan kriptografi tidak valid atau tidak cocok dengan pengirim/jaringan.';
  }
  if (upper.includes('INSUFFICIENT_FEE')) {
    return 'Biaya jaringan NIS1 kurang dari minimum yang diminta node.';
  }
  if (upper.includes('INSUFFICIENT_BALANCE')) {
    return 'Saldo XEM akun pengirim tidak mencukupi (termasuk biaya jaringan).';
  }
  if (upper.includes('WRONG_NETWORK') || upper.includes('INVALID_VERSION')) {
    return 'Jaringan transaksi (Mainnet/Testnet) tidak cocok dengan node tujuan.';
  }
  if (raw) return code ? `${raw} (kode ${code})` : raw;
  return code ? `Transaksi ditolak node (kode ${code}).` : 'Transaksi ditolak node.';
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

  async getNetworkTimeSeconds(baseUrl: string): Promise<number> {
    const res = await nisProxy<{ sendTimeStamp?: number; receiveTimeStamp?: number }>(
      baseUrl,
      '/time-sync/network-time',
    );
    if (!res.ok || !res.data) throw new Error(res.error || 'Gagal sinkron waktu node');
    const ms = res.data.receiveTimeStamp || res.data.sendTimeStamp || 0;
    if (ms <= 0) throw new Error('Timestamp jaringan tidak valid');
    return Math.floor(ms / 1000);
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
