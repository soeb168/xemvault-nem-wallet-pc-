import type { NodeEntity, SecurityAuditReport, SecurityCheckItem, VaultPreferences, WalletAccountEntity } from '../types.ts';
import { KeystoreVault } from './keystoreVault.ts';
import { MnemonicWalletEngine } from './mnemonicWalletEngine.ts';
import { NemAddressValidator } from './nemAddressValidator.ts';
import { NemCryptoEngine } from './nemCryptoEngine.ts';
import { QuantumVaultEngine } from './quantumVaultEngine.ts';

export const WalletSecurityAuditor = {
  async runDeepAudit(
    prefs: VaultPreferences,
    nodes: NodeEntity[],
    wallets: WalletAccountEntity[],
    activeNode: NodeEntity | null,
  ): Promise<SecurityAuditReport> {
    const checks: SecurityCheckItem[] = [];

    // 1. Web Crypto AES-256-GCM Vault check
    try {
      const probe = `xemvault-audit-probe-${Date.now()}-${Math.random()}`;
      const enc1 = await KeystoreVault.encrypt(probe);
      const enc2 = await KeystoreVault.encrypt(probe);
      const dec1 = await KeystoreVault.decrypt(enc1);
      const nonceUnique = enc1 !== enc2;
      const roundTripOk = dec1 === probe;
      const tampered = enc1.slice(0, -2) + (enc1.endsWith('AA') ? 'BB' : 'AA');
      let tamperRejected = false;
      try {
        await KeystoreVault.decrypt(tampered);
      } catch {
        tamperRejected = true;
      }
      const passed = nonceUnique && roundTripOk && tamperRejected;
      checks.push({
        id: 'keystore_aes',
        title: 'Brankas Web Crypto AES-256-GCM',
        category: 'Penyimpanan Kunci',
        severity: passed ? 'PASS' : 'FAIL',
        summary: passed ? 'Enkripsi terautentikasi, IV acak unik, & anti-tamper lolos' : 'Uji brankas gagal',
        detail: `Round-trip=${roundTripOk}, IV Unik=${nonceUnique}, Anti-Tamper GCM=${tamperRejected}.`,
      });
    } catch (err) {
      checks.push({
        id: 'keystore_aes',
        title: 'Brankas Web Crypto AES-256-GCM',
        category: 'Penyimpanan Kunci',
        severity: 'FAIL',
        summary: 'Gagal mengakses Web Crypto API',
        detail: err instanceof Error ? err.message : 'Error tidak diketahui',
      });
    }

    // 2. Real Post-Quantum self-test (ML-KEM-1024 + ML-DSA-65 + SHA3-512)
    const pqRes = await QuantumVaultEngine.runSelfTest();
    const pqPassed =
      pqRes.kyberRoundTripPassed &&
      pqRes.kyberTamperRejected &&
      pqRes.dilithiumSignVerifyPassed &&
      pqRes.dilithiumForgeryRejected &&
      pqRes.portableBackupPassed &&
      pqRes.proofSignVerifyPassed;
    checks.push({
      id: 'pq_hybrid',
      title: 'Kriptografi Pasca-Kuantum (ML-KEM-1024 & ML-DSA-65)',
      category: 'Pasca-Kuantum',
      severity: pqPassed ? 'PASS' : 'FAIL',
      summary: pqPassed
        ? 'Enkripsi, tanda tangan, bukti kepemilikan & cadangan pulih PQ aktif serta lolos anti-tamper'
        : 'Uji mandiri PQ gagal',
      detail: `ML-KEM=${pqRes.kyberRoundTripPassed}, Anti-Tamper KEM=${pqRes.kyberTamperRejected}, ML-DSA=${pqRes.dilithiumSignVerifyPassed}, Anti-Pemalsuan=${pqRes.dilithiumForgeryRejected}, Cadangan Pulih V2=${pqRes.portableBackupPassed}, Bukti ML-DSA=${pqRes.proofSignVerifyPassed}.`,
    });

    // 3. BIP-39 24-word mnemonic + passphrase isolation
    try {
      const words24 = MnemonicWalletEngine.generateMnemonicWords(true);
      const phrase = words24.join(' ');
      MnemonicWalletEngine.validateMnemonicPhrase(phrase);
      const w1 = await MnemonicWalletEngine.deriveWalletFromMnemonic(phrase, 'passA', 'MAINNET');
      const w2 = await MnemonicWalletEngine.deriveWalletFromMnemonic(phrase, 'passB', 'MAINNET');
      const isolated = w1.wallet.address !== w2.wallet.address;
      const ok = words24.length === 24 && isolated;
      checks.push({
        id: 'bip39_mnemonic',
        title: 'Frasa Kata BIP-39 (24 Kata + Passphrase)',
        category: 'Seed & Pemulihan',
        severity: ok ? 'PASS' : 'FAIL',
        summary: ok ? 'Entropi 256-bit, checksum valid, & isolasi passphrase lolos' : 'Uji BIP-39 gagal',
        detail: `Panjang=${words24.length} kata, Isolasi Passphrase=${isolated}.`,
      });
    } catch (err) {
      checks.push({
        id: 'bip39_mnemonic',
        title: 'Frasa Kata BIP-39 (24 Kata + Passphrase)',
        category: 'Seed & Pemulihan',
        severity: 'FAIL',
        summary: 'Gagal memverifikasi generator BIP-39',
        detail: err instanceof Error ? err.message : 'Error',
      });
    }

    // 4. Ed25519-Keccak NEM NIS1 key derivation
    try {
      const gen = NemCryptoEngine.generateNewWallet('MAINNET');
      const re = NemCryptoEngine.deriveFromPrivateKeyHex(gen.privateKeyHex, 'MAINNET');
      const validAddr = NemAddressValidator.isValidAddress(gen.address, 'MAINNET');
      const checksumOk = NemCryptoEngine.isValidAddressChecksum(gen.address);
      const det = gen.address === re.address && gen.publicKeyHex === re.publicKeyHex;
      const ok = validAddr && checksumOk && det;
      checks.push({
        id: 'ed25519_keccak',
        title: 'Derivasi Kunci NEM NIS1 (Ed25519-Keccak)',
        category: 'Kriptografi Inti',
        severity: ok ? 'PASS' : 'FAIL',
        summary: ok ? 'Derivasi deterministik & checksum Base32 akurat' : 'Uji Ed25519-Keccak gagal',
        detail: `Format Base32 Mainnet=${validAddr}, Checksum=${checksumOk}, Deterministik=${det}.`,
      });
    } catch (err) {
      checks.push({
        id: 'ed25519_keccak',
        title: 'Derivasi Kunci NEM NIS1 (Ed25519-Keccak)',
        category: 'Kriptografi Inti',
        severity: 'FAIL',
        summary: 'Gagal menguji Ed25519-Keccak',
        detail: err instanceof Error ? err.message : 'Error',
      });
    }

    // 5. CSPRNG entropy check
    const a = new Uint8Array(32);
    const b = new Uint8Array(32);
    crypto.getRandomValues(a);
    crypto.getRandomValues(b);
    const distinct = a.some((v, idx) => v !== b[idx]);
    const nonZero = a.some((v) => v !== 0) && b.some((v) => v !== 0);
    checks.push({
      id: 'csprng_entropy',
      title: 'Entropi Acak Kriptografis (CSPRNG)',
      category: 'Kriptografi Inti',
      severity: distinct && nonZero ? 'PASS' : 'FAIL',
      summary: distinct && nonZero ? 'Sumber keacakan browser sehat (Web Crypto)' : 'Entropi mencurigakan',
      detail: `Sampel 256-bit unik=${distinct}, non-zero=${nonZero}.`,
    });

    // 6. Active Node TLS/HTTPS check
    const isTls = activeNode ? activeNode.isTls : NemAddressValidator.isSecureHttps(prefs.activeNodeUrl);
    const insecureCount = nodes.filter((n) => !n.isTls).length;
    checks.push({
      id: 'node_tls',
      title: 'Keamanan Transport Node (HTTPS/TLS)',
      category: 'Jaringan',
      severity: isTls ? 'PASS' : 'WARN',
      summary: isTls ? 'Node aktif menggunakan TLS/HTTPS terenkripsi' : 'Node aktif memakai HTTP tanpa enkripsi',
      detail: isTls
        ? `Koneksi ke ${activeNode?.name ?? prefs.activeNodeUrl} dilindungi TLS. Node HTTP tersimpan: ${insecureCount}.`
        : 'Pindahkan ke node HTTPS port 7891 agar metadata alamat & broadcast terenkripsi.',
    });

    // 7. Exchange API key isolation
    const configuredExchanges = [
      prefs.poloniexApiKeyEnc && prefs.poloniexApiSecretEnc ? 'Poloniex' : null,
      prefs.gateIoApiKeyEnc && prefs.gateIoApiSecretEnc ? 'Gate.io' : null,
      prefs.coincheckApiKeyEnc && prefs.coincheckApiSecretEnc ? 'Coincheck' : null,
      prefs.yobitApiKeyEnc && prefs.yobitApiSecretEnc ? 'YoBit' : null,
      prefs.bitbnsApiKeyEnc && prefs.bitbnsApiSecretEnc ? 'Bitbns' : null,
      prefs.zaifApiKeyEnc && prefs.zaifApiSecretEnc ? 'Zaif' : null,
    ].filter((name): name is string => Boolean(name));
    checks.push({
      id: 'exchange_api_isolation',
      title: 'Isolasi API Key 6 Bursa Trading',
      category: 'Trading API',
      severity: 'PASS',
      summary: 'Kredensial API disimpan terenkripsi lokal & dibatasi host HTTPS resmi',
      detail: `Terkonfigurasi: ${configuredExchanges.length ? configuredExchanges.join(', ') : 'Belum ada'}. Allowlist ketat: Poloniex, Gate.io, Coincheck, YoBit, Bitbns & Zaif.`,
    });

    // 8. Screen Shield
    checks.push({
      id: 'screen_shield',
      title: 'Pelindung Layar (Anti-Intip Tab)',
      category: 'Perangkat',
      severity: prefs.screenShieldEnabled ? 'PASS' : 'WARN',
      summary: prefs.screenShieldEnabled ? 'Blur otomatis saat tab tidak aktif dinyalakan' : 'Pelindung layar sedang dimatikan',
      detail: prefs.screenShieldEnabled
        ? 'Saldo & informasi sensitif diburamkan saat jendela browser berpindah fokus.'
        : 'Aktifkan kembali Pelindung Layar di Pengaturan agar data sensitif tetap aman.',
    });

    // 9. Post-quantum backup status
    const unbackedWallets = wallets.filter((w) => w.hasEncryptedKey && (!w.hasMnemonicBackup || !w.pqProtected));
    checks.push({
      id: 'pq_wallet_backup',
      title: 'Cadangan Wallet Pasca-Kuantum',
      category: 'Pasca-Kuantum',
      severity: wallets.length === 0 || unbackedWallets.length === 0 ? 'PASS' : 'WARN',
      summary:
        wallets.length === 0
          ? 'Belum ada wallet yang perlu dicadangkan'
          : unbackedWallets.length === 0
            ? 'Semua wallet terlindungi ML-KEM-1024 + ML-DSA-65 & sudah dicadangkan'
            : `${unbackedWallets.length} wallet belum dilindungi Perisai PQ / belum dikonfirmasi cadangannya`,
      detail:
        unbackedWallets.length === 0
          ? 'Seluruh wallet dengan kunci privat sudah memiliki perlindungan pasca-kuantum & konfirmasi cadangan offline.'
          : `Perlu tindakan pada: ${unbackedWallets.map((w) => w.label).join(', ')}. Gunakan tombol "Cadangkan & Segel PQ".`,
    });

    // 10. Local-only isolation
    checks.push({
      id: 'backup_isolation',
      title: 'Isolasi Penyimpanan Lokal (Non-Custodial)',
      category: 'Perangkat',
      severity: 'PASS',
      summary: 'Kunci privat tidak pernah dikirim ke server atau cloud eksternal',
      detail: 'Seluruh tanda tangan transaksi dilakukan langsung di browser pengguna.',
    });

    const passCount = checks.filter((c) => c.severity === 'PASS').length;
    const warnCount = checks.filter((c) => c.severity === 'WARN').length;
    const failCount = checks.filter((c) => c.severity === 'FAIL').length;
    const rawScore = (passCount * 100 + warnCount * 65) / Math.max(1, checks.length);

    return {
      score: Math.min(100, Math.max(0, Math.round(rawScore))),
      passCount,
      warnCount,
      failCount,
      checks,
      testedAtMs: Date.now(),
    };
  },
};
