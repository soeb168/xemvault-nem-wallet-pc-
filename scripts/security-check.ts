/**
 * XemVault Pre-Build Security & Malware-Resilience Test Suite
 * Run with: npx tsx scripts/security-check.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { NemCryptoEngine } from '../src/core/security/nemCryptoEngine.ts';
import { QuantumVaultEngine } from '../src/core/security/quantumVaultEngine.ts';
import { WalletLockManager } from '../src/core/security/walletLockManager.ts';
import { NemAddressValidator } from '../src/core/security/nemAddressValidator.ts';
import { NemQrParser } from '../src/core/security/nemQrParser.ts';
import { KeystoreVault } from '../src/core/security/keystoreVault.ts';
import { MnemonicWalletEngine } from '../src/core/security/mnemonicWalletEngine.ts';
import {
  buildExchangeOrderPayload,
  computeOrderBookMetrics,
  formatSpreadPercent,
  normalizeOrderBook,
  normalizeOrderDecimal,
} from '../src/core/network/exchangeTradingClient.ts';
import { APP_VERSION } from '../src/core/types.ts';
import { formatCalmSendError, isTimestampRejection } from '../src/core/network/nemNisClient.ts';
import { isValidPublicIpString } from '../src/core/network/marketAndUtils.ts';

interface TestResult {
  id: string;
  category: string;
  name: string;
  passed: boolean;
  detail: string;
}

const results: TestResult[] = [];

function record(id: string, category: string, name: string, passed: boolean, detail: string) {
  results.push({ id, category, name, passed, detail });
  const icon = passed ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${id} | ${category} — ${name}: ${detail}`);
}

function collectSourceFiles(dir: string, exts = ['.ts', '.tsx', '.js', '.jsx']): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (['node_modules', 'dist', '.git'].includes(entry.name)) continue;
      out.push(...collectSourceFiles(full, exts));
    } else if (exts.some((e) => entry.name.endsWith(e))) {
      out.push(full);
    }
  }
  return out;
}

async function runAll() {
  // 1. Ed25519-Keccak Derivation, Signing & Tamper Detection
  try {
    const kp = NemCryptoEngine.generateNewWallet('MAINNET');
    const validAddr = NemAddressValidator.detectNetwork(kp.address) === 'MAINNET';
    const recipient = NemCryptoEngine.generateNewWallet('MAINNET').address;
    const signed = NemCryptoEngine.buildAndSignTransfer({
      privateKeyHex: kp.privateKeyHex,
      network: 'MAINNET',
      recipientAddress: recipient,
      amountMicro: 1_500_000,
      plainMessage: 'security-test',
      feeMicro: 100_000,
      nemTimestamp: 12345678,
    });
    const verified = NemCryptoEngine.verifySignedTransfer(signed.dataHex, signed.signatureHex);
    const badSig = (signed.signatureHex[0] === '0' ? '1' : '0') + signed.signatureHex.slice(1);
    const rejectedTamper = !NemCryptoEngine.verifySignedTransfer(signed.dataHex, badSig).signatureValid;
    record(
      'CRYPTO-01',
      'Kriptografi NEM',
      'Ed25519-Keccak keygen, signing & penolakan tanda tangan palsu',
      validAddr && verified.signatureValid && rejectedTamper,
      `Alamat valid=${validAddr}, Sign OK=${verified.signatureValid}, Tamper ditolak=${rejectedTamper}`,
    );
  } catch (err) {
    record('CRYPTO-01', 'Kriptografi NEM', 'Ed25519-Keccak self-test', false, String(err));
  }

  // 2. Post-Quantum ML-KEM-1024 + ML-DSA-65 + AES-256-GCM
  try {
    const pq = await QuantumVaultEngine.runSelfTest();
    const ok =
      pq.kyberRoundTripPassed &&
      pq.kyberTamperRejected &&
      pq.dilithiumSignVerifyPassed &&
      pq.dilithiumForgeryRejected;
    record(
      'PQ-01',
      'Pasca-Kuantum',
      'FIPS 203 ML-KEM-1024 & FIPS 204 ML-DSA-65 + Tamper Check',
      ok,
      `KEM round-trip=${pq.kyberRoundTripPassed}, KEM tamper ditolak=${pq.kyberTamperRejected}, DSA verify=${pq.dilithiumSignVerifyPassed}, DSA palsu ditolak=${pq.dilithiumForgeryRejected}`,
    );
  } catch (err) {
    record('PQ-01', 'Pasca-Kuantum', 'PQ self-test', false, String(err));
  }

  // 3. PBKDF2-HMAC-SHA256 Password Lock & Wrong-Secret Rejection
  try {
    const hashed = await WalletLockManager.hashSecret('Ku@tWallet2026!');
    const goodOk = await WalletLockManager.verifySecret('Ku@tWallet2026!', hashed.hashBase64, hashed.saltBase64);
    const badRejected = !(await WalletLockManager.verifySecret('SalahPassword!', hashed.hashBase64, hashed.saltBase64));
    record(
      'AUTH-01',
      'Kunci Dompet',
      'PBKDF2-HMAC-SHA256 (100.000 iterasi) & penolakan password salah',
      goodOk && badRejected,
      `Password benar diterima=${goodOk}, password salah ditolak=${badRejected}`,
    );
  } catch (err) {
    record('AUTH-01', 'Kunci Dompet', 'PBKDF2 self-test', false, String(err));
  }

  // 4. Encrypted QR Export / Import Round-Trip (PC ↔ HP) & Wrong-Password Rejection
  try {
    const kp = NemCryptoEngine.generateNewWallet('MAINNET');
    const json = await NemQrParser.encryptNanoWalletQr({
      walletName: 'TestPC',
      privateKeyHex: kp.privateKeyHex,
      network: 'MAINNET',
      password: 'QrPassword#123',
    });
    const parsed = NemQrParser.parse(json);
    let decryptOk = false;
    let wrongRejected = false;
    if (parsed.kind === 'encrypted_pc') {
      const recovered = await NemQrParser.decryptNanoWalletQr(
        parsed.encryptedPrivKeyHex,
        parsed.saltHex,
        'QrPassword#123',
      );
      decryptOk = recovered.toLowerCase() === kp.privateKeyHex.toLowerCase();
      try {
        await NemQrParser.decryptNanoWalletQr(parsed.encryptedPrivKeyHex, parsed.saltHex, 'WrongPass999');
      } catch {
        wrongRejected = true;
      }
    }
    record(
      'QR-01',
      'Barcode PC ↔ HP',
      'Enkripsi/Dekripsi AES-256-CBC QR NanoWallet & penolakan password salah',
      parsed.kind === 'encrypted_pc' && decryptOk && wrongRejected,
      `Format=${parsed.kind}, Dekripsi cocok=${decryptOk}, Password salah ditolak=${wrongRejected}`,
    );
  } catch (err) {
    record('QR-01', 'Barcode PC ↔ HP', 'QR round-trip test', false, String(err));
  }

  // 5. Malicious QR / XSS / Address Input Rejection
  try {
    const xssPayload = '{"v":2,"type":1,"data":{"addr":"<script>alert(1)</script>","name":"evil"}}';
    const jsPayload = 'javascript:alert(document.cookie)';
    const r1 = NemQrParser.parse(xssPayload);
    const r2 = NemQrParser.parse(jsPayload);
    const r3 = NemAddressValidator.detectNetwork('NINVALID!!!');
    const ok = r1.kind === 'invalid' && r2.kind === 'invalid' && r3 === null;
    record(
      'INPUT-01',
      'Validasi Input',
      'Penolakan payload QR XSS, javascript: URI & alamat palsu',
      ok,
      `QR XSS=${r1.kind}, JS URI=${r2.kind}, Alamat palsu=${String(r3)}`,
    );
  } catch (err) {
    record('INPUT-01', 'Validasi Input', 'Malicious input test', false, String(err));
  }

  // 5b. Encrypted QR with 6-digit PIN Round-Trip
  try {
    const kp = NemCryptoEngine.generateNewWallet('MAINNET');
    const json = await NemQrParser.encryptNanoWalletQr({
      walletName: 'TestPin',
      privateKeyHex: kp.privateKeyHex,
      network: 'MAINNET',
      password: 'PIN:654321',
    });
    const parsed = NemQrParser.parse(json);
    let pinOk = false;
    let badPinRejected = false;
    if (parsed.kind === 'encrypted_pc') {
      const rec = await NemQrParser.decryptNanoWalletQr(parsed.encryptedPrivKeyHex, parsed.saltHex, 'PIN:654321');
      pinOk = rec.toLowerCase() === kp.privateKeyHex.toLowerCase();
      try {
        await NemQrParser.decryptNanoWalletQr(parsed.encryptedPrivKeyHex, parsed.saltHex, 'PIN:000000');
      } catch {
        badPinRejected = true;
      }
    }
    record(
      'QR-02',
      'Barcode PIN 6 Digit',
      'Enkripsi/Dekripsi QR mode PIN 6 digit & penolakan PIN salah',
      pinOk && badPinRejected,
      `PIN benar cocok=${pinOk}, PIN salah ditolak=${badPinRejected}`,
    );
  } catch (err) {
    record('QR-02', 'Barcode PIN 6 Digit', 'QR PIN test', false, String(err));
  }

  // 6. Exchange Order Validation (Prevent Poloniex HTTP 400 / 24104 Invalid amount!)
  try {
    const lim = { symbol: 'XEM_USDT', priceScale: 5, quantityScale: 2, amountScale: 2, minAmount: 1, minQuantity: 10 };
    const normComma = normalizeOrderDecimal('12,3456', 2);
    const marketBuy = buildExchangeOrderPayload({
      exchange: 'POLONIEX',
      symbol: 'XEM_USDT',
      side: 'BUY',
      type: 'MARKET',
      price: null,
      quantityOrAmount: '5,509',
      limits: lim,
    });
    let belowMinBlocked = false;
    try {
      buildExchangeOrderPayload({
        exchange: 'POLONIEX',
        symbol: 'XEM_USDT',
        side: 'BUY',
        type: 'MARKET',
        price: null,
        quantityOrAmount: '0.5',
        limits: lim,
      });
    } catch {
      belowMinBlocked = true;
    }
    const gateLimit = buildExchangeOrderPayload({
      exchange: 'GATE_IO',
      symbol: 'XEM_USDT',
      side: 'SELL',
      type: 'LIMIT',
      price: '0,0255',
      quantityOrAmount: '100,5',
      limits: lim,
    });
    const coincheckMkt = buildExchangeOrderPayload({
      exchange: 'COINCHECK',
      symbol: 'BTC_JPY',
      side: 'BUY',
      type: 'MARKET',
      price: null,
      quantityOrAmount: '5000',
    });
    const yobitLimit = buildExchangeOrderPayload({
      exchange: 'YOBIT',
      symbol: 'XEM_BTC',
      side: 'BUY',
      type: 'LIMIT',
      price: '0.00000120',
      quantityOrAmount: '100',
    });
    const bitbnsLimit = buildExchangeOrderPayload({
      exchange: 'BITBNS',
      symbol: 'XEM_INR',
      side: 'SELL',
      type: 'LIMIT',
      price: '3.25',
      quantityOrAmount: '50',
    });
    const zaifLimit = buildExchangeOrderPayload({
      exchange: 'ZAIF',
      symbol: 'XEM_JPY',
      side: 'BUY',
      type: 'LIMIT',
      price: '4.5',
      quantityOrAmount: '200',
    });
    const ok =
      normComma === '12.34' &&
      marketBuy.payload.amount === '5.5' &&
      !('quantity' in marketBuy.payload) &&
      belowMinBlocked &&
      gateLimit.payload.price === '0.0255' &&
      gateLimit.payload.amount === '100.5' &&
      coincheckMkt.payload.order_type === 'market_buy' &&
      coincheckMkt.payload.market_buy_amount === '5000' &&
      yobitLimit.payload.pair === 'xem_btc' &&
      bitbnsLimit.payload.rate === '3.25' &&
      zaifLimit.payload.action === 'bid';
    record(
      'EXCH-01',
      'Trading Exchange',
      'Validasi order 6 bursa (Poloniex, Gate.io, Coincheck, YoBit, Bitbns, Zaif)',
      ok,
      `Poloniex 24104 guard OK, Gate.io OK, Coincheck=${coincheckMkt.payload.order_type}, YoBit=${yobitLimit.payload.pair}, Bitbns=${bitbnsLimit.payload.rate}, Zaif=${zaifLimit.payload.action}`,
    );
  } catch (err) {
    record('EXCH-01', 'Trading Exchange', 'Exchange order test', false, String(err));
  }

  // 7. Static Malware & Dangerous Sink Scan across src/ and server.ts
  const files = [...collectSourceFiles('src'), 'server.ts'];
  const dangerousPatterns: Array<{ label: string; regex: RegExp }> = [
    { label: 'eval()', regex: /\beval\s*\(/ },
    { label: 'new Function()', regex: /\bnew\s+Function\s*\(/ },
    { label: 'child_process', regex: /\bchild_process\b/ },
    { label: 'dangerouslySetInnerHTML', regex: /\bdangerouslySetInnerHTML\b/ },
    { label: 'innerHTML/outerHTML', regex: /\.(innerHTML|outerHTML)\s*=/ },
    { label: 'document.write', regex: /\bdocument\.write\s*\(/ },
    { label: 'Hardcoded AWS/OpenAI/GitHub token', regex: /\b(AKIA[0-9A-Z]{16}|sk-[a-zA-Z0-9]{24,}|ghp_[a-zA-Z0-9]{24,})\b/ },
    { label: 'WebAssembly obfuscated loader', regex: /WebAssembly\.instantiate\s*\(\s*atob/ },
  ];
  const hits: string[] = [];
  for (const file of files) {
    const content = fs.readFileSync(file, 'utf8');
    for (const p of dangerousPatterns) {
      if (p.regex.test(content)) {
        hits.push(`${file}: ${p.label}`);
      }
    }
  }
  record(
    'MALWARE-01',
    'Pemindaian Malware',
    'Pemindaian statis kode berbahaya, injection & token rahasia',
    hits.length === 0,
    hits.length === 0 ? `0 temuan berbahaya di ${files.length} file sumber` : `Temuan: ${hits.join('; ')}`,
  );

  // 8. Server Allowlist, Origin Confinement, Hop-by-Hop Redirect Guard & Headers
  try {
    const srv = fs.readFileSync('server.ts', 'utf8');
    const requiredHosts = [
      'api.poloniex.com',
      'api.gateio.ws',
      'coincheck.com',
      'yobit.net',
      'api.bitbns.com',
      'api.zaif.jp',
    ];
    const hasExchangeAllowlist =
      srv.includes('ALLOWED_EXCHANGE_HOSTS = new Set([') && requiredHosts.every((h) => srv.includes(`'${h}'`));
    const hasContactAllowlist = srv.includes("ALLOWED_CONTACT_HOSTS = new Set(['script.google.com', 'script.googleusercontent.com'])");
    const noBlindFollow = !srv.includes("redirect: 'follow'");
    const hasOriginCheck = srv.includes('parsedTarget.origin !== parsedBase.origin');
    const hasHeaders = srv.includes("X-Content-Type-Options', 'nosniff") && srv.includes("app.disable('x-powered-by')");
    const hasLoopbackBlock = srv.includes('169.254.169.254') && srv.includes('metadata.google.internal') && srv.includes('127');
    const noWildcardCors = !srv.includes("Access-Control-Allow-Origin', '*'");
    const ok =
      hasExchangeAllowlist &&
      hasContactAllowlist &&
      noBlindFollow &&
      hasOriginCheck &&
      hasHeaders &&
      hasLoopbackBlock &&
      noWildcardCors;
    record(
      'NET-01',
      'Keamanan Server',
      'Allowlist proxy, origin confinement, redirect hop guard & header',
      ok,
      `Allowlist=${hasExchangeAllowlist && hasContactAllowlist}, Tanpa redirect follow=${noBlindFollow}, Origin check=${hasOriginCheck}, Header=${hasHeaders}, Tanpa wildcard CORS=${noWildcardCors}`,
    );
  } catch (err) {
    record('NET-01', 'Keamanan Server', 'Server check', false, String(err));
  }

  // 9. URL Validator Blocks file://, javascript:, localhost, metadata IPs
  try {
    const badUrls = [
      'http://127.0.0.1:7890',
      'http://localhost:8080',
      'http://169.254.169.254/latest/meta-data/',
      'file:///etc/passwd',
      'javascript:alert(1)',
    ];
    let allBlocked = true;
    for (const u of badUrls) {
      try {
        NemAddressValidator.validateNodeUrl(u);
        allBlocked = false;
      } catch {
        // expected
      }
    }
    record(
      'NET-02',
      'Keamanan Jaringan',
      'Blokir URL node berbahaya (localhost, metadata, file://, javascript:)',
      allBlocked,
      allBlocked ? `Semua ${badUrls.length}/${badUrls.length} URL berbahaya diblokir` : 'Ada URL berbahaya yang lolos',
    );
  } catch (err) {
    record('NET-02', 'Keamanan Jaringan', 'URL validator test', false, String(err));
  }

  // 10. Exchange Input Rejection (negative/zero/NaN/missing limit price on YoBit, Bitbns, Zaif, Coincheck)
  try {
    const cases: Array<() => unknown> = [
      () => buildExchangeOrderPayload({ exchange: 'YOBIT', symbol: 'XEM_BTC', side: 'BUY', type: 'LIMIT', price: null, quantityOrAmount: '10' }),
      () => buildExchangeOrderPayload({ exchange: 'BITBNS', symbol: 'XEM_INR', side: 'SELL', type: 'LIMIT', price: '-5', quantityOrAmount: '10' }),
      () => buildExchangeOrderPayload({ exchange: 'ZAIF', symbol: 'XEM_JPY', side: 'BUY', type: 'LIMIT', price: '1e9', quantityOrAmount: '10' }),
      () => buildExchangeOrderPayload({ exchange: 'COINCHECK', symbol: 'BTC_JPY', side: 'BUY', type: 'LIMIT', price: '0', quantityOrAmount: '0.1' }),
    ];
    let blocked = 0;
    for (const fn of cases) {
      try {
        fn();
      } catch {
        blocked++;
      }
    }
    record(
      'EXCH-02',
      'Validasi Order Bursa',
      'Penolakan harga kosong, negatif, notasi ilmiah & nol di 4 bursa baru',
      blocked === cases.length,
      `${blocked}/${cases.length} input order berbahaya ditolak`,
    );
  } catch (err) {
    record('EXCH-02', 'Validasi Order Bursa', 'Negative order test', false, String(err));
  }

  // 11. Exchange Proxy Header Hardening, Content-Type Allowlist & Safe CSP
  try {
    const srv = fs.readFileSync('server.ts', 'utf8');
    const hasCrlfGuard = srv.includes('/[\\r\\n\\0]/.test(v)') && srv.includes('v.length > 512');
    const hasCtAllowlist = srv.includes('allowedContentTypes') && srv.includes("'application/x-www-form-urlencoded'");
    const hasCsp = srv.includes("object-src 'none'; base-uri 'self'");
    const hasBlockedHostOnExchange = srv.includes('isBlockedHost(parsed.hostname)') && srv.includes('ALLOWED_EXCHANGE_HOSTS.has');
    const ok = hasCrlfGuard && hasCtAllowlist && hasCsp && hasBlockedHostOnExchange;
    record(
      'NET-03',
      'Hardening Proxy Bursa',
      'Filter CRLF header, allowlist Content-Type, blokir host & CSP aman',
      ok,
      `CRLF guard=${hasCrlfGuard}, Content-Type allowlist=${hasCtAllowlist}, CSP=${hasCsp}, Host guard=${hasBlockedHostOnExchange}`,
    );
  } catch (err) {
    record('NET-03', 'Hardening Proxy Bursa', 'Proxy header hardening check', false, String(err));
  }

  // 12. UI Hygiene (no window.alert / window.open / document.cookie leaks) & Coming Soon isolation
  try {
    const srcFiles = collectSourceFiles('src');
    const uiHits: string[] = [];
    for (const file of srcFiles) {
      const content = fs.readFileSync(file, 'utf8');
      if (/\bwindow\.(alert|open|prompt|confirm)\s*\(/.test(content)) {
        uiHits.push(`${file}: window dialog/open`);
      }
      if (/\bdocument\.cookie\b/.test(content)) {
        uiHits.push(`${file}: document.cookie`);
      }
    }
    const coincheckClient = fs.readFileSync('src/core/network/exchangeTradingClient.ts', 'utf8');
    const hasMonotonicCoincheck = coincheckClient.includes('nextCoincheckNonce');
    record(
      'UI-01',
      'Keamanan Antarmuka',
      'Tanpa popup berbahaya, cookie leak & nonce Coincheck monotonik',
      uiHits.length === 0 && hasMonotonicCoincheck,
      uiHits.length === 0
        ? `0 pola berbahaya di ${srcFiles.length} file UI, Coincheck nonce monotonik=${hasMonotonicCoincheck}`
        : `Temuan: ${uiHits.join('; ')}`,
    );
  } catch (err) {
    record('UI-01', 'Keamanan Antarmuka', 'UI hygiene check', false, String(err));
  }

  // 13. Encrypted Local Storage Envelope, Non-Extractable Keystore & Hardened .gitignore
  try {
    const sample = JSON.stringify({ wallet: 'NB3TEST', note: 'rahasia' });
    const sealed = await KeystoreVault.sealEnvelope(sample);
    const opened = await KeystoreVault.openEnvelope(sealed);
    let tamperRejected = false;
    try {
      const tampered = sealed.slice(0, -2) + (sealed.endsWith('AA') ? 'BB' : 'AA');
      await KeystoreVault.openEnvelope(tampered);
    } catch {
      tamperRejected = true;
    }
    const kvSrc = fs.readFileSync('src/core/security/keystoreVault.ts', 'utf8');
    const usesNonExtractableIdb = kvSrc.includes('INDEXEDDB_NON_EXTRACTABLE') && kvSrc.includes('removeItem(MASTER_KEY_STORAGE)');
    const gitignore = fs.readFileSync('.gitignore', 'utf8');
    const requiredIgnores = ['.env', '*.keystore', '*.jks', '*.pem', '*.key', '*.enc', '*.vault', '*wallet*.json', '*backup*.json', 'node_modules/', 'dist/'];
    const gitignoreOk = requiredIgnores.every((entry) => gitignore.includes(entry));
    const ok =
      KeystoreVault.isSealedEnvelope(sealed) &&
      !sealed.includes('rahasia') &&
      opened === sample &&
      tamperRejected &&
      usesNonExtractableIdb &&
      gitignoreOk;
    record(
      'STORE-01',
      'Penyimpanan Lokal',
      'Enkripsi penuh AES-256-GCM, non-extractable keystore & .gitignore ketat',
      ok,
      `Envelope=${KeystoreVault.isSealedEnvelope(sealed)}, Tamper ditolak=${tamperRejected}, Non-extractable IDB=${usesNonExtractableIdb}, .gitignore=${gitignoreOk}`,
    );
  } catch (err) {
    record('STORE-01', 'Penyimpanan Lokal', 'Storage encryption check', false, String(err));
  }

  // 14. Swap Menu Direction Check (strictly one-way XYM -> XEM only)
  try {
    const cs = fs.readFileSync('src/screens/ComingSoonScreen.tsx', 'utf8');
    const oneWayOnly =
      cs.includes('Hanya satu arah: XYM ke XEM') &&
      !cs.includes('XYM ↔ XEM') &&
      !cs.includes('dan sebaliknya');
    record(
      'SWAP-01',
      'Menu Swap',
      'Arah swap dikunci satu arah hanya XYM ke XEM',
      oneWayOnly,
      `Satu arah XYM → XEM=${oneWayOnly}`,
    );
  } catch (err) {
    record('SWAP-01', 'Menu Swap', 'Swap direction check', false, String(err));
  }

  // 15. Windows EXE Desktop Wrapper Hardening & CI Security Gate
  try {
    const mainCjs = fs.readFileSync('electron/main.cjs', 'utf8');
    const wf = fs.readFileSync('.github/workflows/build-exe.yml', 'utf8');
    const hasElectronGuards =
      mainCjs.includes('contextIsolation: true') &&
      mainCjs.includes('nodeIntegration: false') &&
      mainCjs.includes('sandbox: true') &&
      mainCjs.includes('setWindowOpenHandler') &&
      mainCjs.includes("HOST: '127.0.0.1'") &&
      mainCjs.includes("win.webContents.on('will-navigate'");
    const hasWorkflowGate =
      wf.includes('scripts/security-check.ts') &&
      wf.includes('electron-builder --win') &&
      wf.includes('SHA256SUMS.txt') &&
      fs.existsSync('public/assets/img_xem_balance_logo.png');
    record(
      'EXE-01',
      'Build Windows EXE',
      'Hardening Electron & gerbang uji keamanan pada workflow GitHub Actions',
      hasElectronGuards && hasWorkflowGate,
      `Electron guards=${hasElectronGuards}, Workflow gate, ikon & SHA-256=${hasWorkflowGate}`,
    );
  } catch (err) {
    record('EXE-01', 'Build Windows EXE', 'Electron EXE check', false, String(err));
  }

  // 16. BIP-39 12/24-word mnemonic, checksum validation, determinism, passphrase & index isolation
  try {
    const words12 = MnemonicWalletEngine.generateMnemonicWords(false);
    const words24 = MnemonicWalletEngine.generateMnemonicWords(true);
    const phrase = words24.join(' ');
    const valid = MnemonicWalletEngine.validateMnemonicPhrase(phrase) === phrase;
    let invalidRejected = false;
    try {
      MnemonicWalletEngine.validateMnemonicPhrase('abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon invalid');
    } catch {
      invalidRejected = true;
    }
    const wA1 = await MnemonicWalletEngine.deriveWalletFromMnemonic(phrase, 'passA', 'MAINNET', 0);
    const wA2 = await MnemonicWalletEngine.deriveWalletFromMnemonic(phrase, 'passA', 'MAINNET', 0);
    const wB = await MnemonicWalletEngine.deriveWalletFromMnemonic(phrase, 'passB', 'MAINNET', 0);
    const wIdx1 = await MnemonicWalletEngine.deriveWalletFromMnemonic(phrase, 'passA', 'MAINNET', 1);
    const quiz = MnemonicWalletEngine.pickQuizPositions(words24.length, 3);
    const ok =
      words12.length === 12 &&
      words24.length === 24 &&
      valid &&
      invalidRejected &&
      wA1.wallet.address === wA2.wallet.address &&
      wA1.wallet.address !== wB.wallet.address &&
      wA1.wallet.address !== wIdx1.wallet.address &&
      quiz.length === 3 &&
      new Set(quiz).size === 3;
    record(
      'BIP39-01',
      'Frasa Kata BIP-39',
      'Generator 12/24 kata, checksum, deterministik, isolasi passphrase & indeks',
      ok,
      `12w/24w OK=${words12.length === 12 && words24.length === 24}, Invalid ditolak=${invalidRejected}, Deterministik=${wA1.wallet.address === wA2.wallet.address}, Isolasi passphrase=${wA1.wallet.address !== wB.wallet.address}, Isolasi indeks=${wA1.wallet.address !== wIdx1.wallet.address}`,
    );
  } catch (err) {
    record('BIP39-01', 'Frasa Kata BIP-39', 'BIP-39 self-test', false, String(err));
  }

  // 17. Hardened QR Parser (oversized / array / trailing dot) & Server DNS Rebinding / Bounded Reads
  try {
    const hugeQr = 'A'.repeat(20_000);
    const arrayQr = '[{"type":2,"addr":"NB3HYYXEBPMK3UI76BKQ7MCXK7B6YPGC3OZ3LZMD"}]';
    const oversizedRejected = NemQrParser.parse(hugeQr).kind === 'invalid';
    const arrayRejected = NemQrParser.parse(arrayQr).kind === 'invalid';
    const trailingDotBlocked = NemAddressValidator.isBlockedHost('localhost.') && NemAddressValidator.isBlockedHost('127.0.0.1.');
    const srv = fs.readFileSync('server.ts', 'utf8');
    const hasDnsGuard = srv.includes('assertPublicDnsHost') && srv.includes('dns.lookup');
    const hasBoundedRead = srv.includes('readTextLimited');
    const hasTraversalBlock = srv.includes("apiPath.includes('..')") && srv.includes("parsed.pathname.includes('..')");
    const hasFormActionCsp = srv.includes("form-action 'self'");
    const gitignore = fs.readFileSync('.gitignore', 'utf8');
    const tracksMnemonicEngine = gitignore.includes('!/src/core/security/mnemonicWalletEngine.ts');
    const marketSrc = fs.readFileSync('src/core/network/marketAndUtils.ts', 'utf8');
    const validatesGithubUrl = marketSrc.includes('safeGithubHttpsUrl');
    const lockGateSrc = fs.readFileSync('src/components/WalletLockGate.tsx', 'utf8');
    const hasCooldown = lockGateSrc.includes('lockedUntilMs') && lockGateSrc.includes('nextFail >= 5');
    const ok =
      oversizedRejected &&
      arrayRejected &&
      trailingDotBlocked &&
      hasDnsGuard &&
      hasBoundedRead &&
      hasTraversalBlock &&
      hasFormActionCsp &&
      tracksMnemonicEngine &&
      validatesGithubUrl &&
      hasCooldown;
    record(
      'HARDEN-01',
      'Penguatan Menyeluruh',
      'DNS rebinding guard, batas respons, path traversal, QR bounds, URL GitHub & cooldown lock',
      ok,
      `DNS=${hasDnsGuard}, BoundedRead=${hasBoundedRead}, Traversal=${hasTraversalBlock}, QR=${oversizedRejected && arrayRejected}, TrailingDot=${trailingDotBlocked}, GitIgnore=${tracksMnemonicEngine}, GitHubURL=${validatesGithubUrl}, LockCooldown=${hasCooldown}`,
    );
  } catch (err) {
    record('HARDEN-01', 'Penguatan Menyeluruh', 'Hardening check', false, String(err));
  }

  // 18. Restorable Portable Post-Quantum Backup (ML-KEM-1024 + ML-DSA-65 + AES-256-GCM + SHA3-512 + PBKDF2)
  try {
    const sample = JSON.stringify({ address: 'NB3TESTADDRESS', privateKeyHex: 'a'.repeat(64) });
    const sealed = await QuantumVaultEngine.sealPortableBackup(sample, 'Ku@ntumVault#2026', 100_000);
    const opened = await QuantumVaultEngine.openPortableBackup(sealed.bundleJson, 'Ku@ntumVault#2026');
    let wrongPwRejected = false;
    try {
      await QuantumVaultEngine.openPortableBackup(sealed.bundleJson, 'SalahPassword#123');
    } catch {
      wrongPwRejected = true;
    }
    const tamperedBundle = JSON.parse(sealed.bundleJson);
    const rawSig = Buffer.from(tamperedBundle.envelope.sealB64, 'base64');
    rawSig[0] ^= 0xff;
    tamperedBundle.envelope.sealB64 = rawSig.toString('base64');
    let forgeryRejected = false;
    try {
      await QuantumVaultEngine.openPortableBackup(JSON.stringify(tamperedBundle), 'Ku@ntumVault#2026');
    } catch {
      forgeryRejected = true;
    }
    const tamperedCt = JSON.parse(sealed.bundleJson);
    const rawCt = Buffer.from(tamperedCt.envelope.ciphertextB64, 'base64');
    rawCt[0] ^= 0xff;
    tamperedCt.envelope.ciphertextB64 = rawCt.toString('base64');
    let ctTamperRejected = false;
    try {
      await QuantumVaultEngine.openPortableBackup(JSON.stringify(tamperedCt), 'Ku@ntumVault#2026');
    } catch {
      ctTamperRejected = true;
    }
    const ok =
      opened.plaintext === sample &&
      opened.fingerprintHex === sealed.fingerprintHex &&
      wrongPwRejected &&
      forgeryRejected &&
      ctTamperRejected;
    record(
      'PQ-02',
      'Cadangan Kuantum V2',
      'Segel & pulihkan amplop ML-KEM-1024 + ML-DSA-65 + AES-256-GCM + PBKDF2',
      ok,
      `Round-trip=${opened.plaintext === sample}, Password salah ditolak=${wrongPwRejected}, Pemalsuan DSA ditolak=${forgeryRejected}, Tamper CT ditolak=${ctTamperRejected}`,
    );
  } catch (err) {
    record('PQ-02', 'Cadangan Kuantum V2', 'Portable PQ backup test', false, String(err));
  }

  // 19. Unified Order Book Normalization, Crossed-Book Guard & Spread Parity (All 6 Exchanges)
  try {
    const unsortedOb = {
      asks: [
        { price: '0.00059', quantity: '100' },
        { price: '0.00056', quantity: '50' },
        { price: '0.00056', quantity: '25' },
        { price: '-1', quantity: '10' },
        { price: 'NaN', quantity: '10' },
      ],
      bids: [
        { price: '0.00030', quantity: '100' },
        { price: '0.00034', quantity: '200' },
        { price: '0.00034', quantity: '50' },
        { price: '0', quantity: '10' },
      ],
    };
    const norm = normalizeOrderBook(unsortedOb, 20);
    const metrics = computeOrderBookMetrics(unsortedOb, 20);
    const normMetrics = computeOrderBookMetrics(norm, 20);
    const crossed = computeOrderBookMetrics({
      asks: [{ price: '0.9', quantity: '10' }],
      bids: [{ price: '1.1', quantity: '10' }],
    });
    const yobit = computeOrderBookMetrics({
      asks: [{ price: '8e-8', quantity: '500' }],
      bids: [{ price: '3e-8', quantity: '400' }],
    });
    const tightPct = formatSpreadPercent(0.0013);
    const normalPct = formatSpreadPercent(0.335);
    const ok =
      norm.asks.length === 2 &&
      norm.bids.length === 2 &&
      metrics.bestAsk === 0.00056 &&
      metrics.bestBid === 0.00034 &&
      metrics.asksAscending[0].quantity === 75 &&
      metrics.bidsDescending[0].quantity === 250 &&
      metrics.spread === normMetrics.spread &&
      metrics.spreadPct === normMetrics.spreadPct &&
      crossed.isCrossed &&
      crossed.spread === 0 &&
      Math.abs(yobit.spread - 5e-8) < 1e-12 &&
      tightPct === '0,0013%' &&
      normalPct === '0,335%';
    record(
      'SPREAD-01',
      'Akurasi Pasar & Spread',
      'Urutan order book, agregasi harga, guard crossed-book & presisi spread adaptif',
      ok,
      `BestAsk=${metrics.bestAsk}, BestBid=${metrics.bestBid}, DupAgg OK=${metrics.asksAscending[0].quantity === 75}, Crossed=0(${crossed.spread}), Tight=${tightPct}, YoBit=${yobit.spread.toExponential(1)}`,
    );
  } catch (err) {
    record('SPREAD-01', 'Akurasi Pasar & Spread', 'Spread parity test', false, String(err));
  }

  // 20. Anti-429 Micro-Cache, Request Coalescing & Separated Rate Limits
  try {
    const srv = fs.readFileSync('server.ts', 'utf8');
    const cli = fs.readFileSync('src/core/network/exchangeTradingClient.ts', 'utf8');
    const tr = fs.readFileSync('src/screens/TradingScreen.tsx', 'utf8');
    const hasPublicCache = srv.includes('exchangePublicCache') && srv.includes('getPublicMarketCacheTtlMs');
    const hasCoalesce = srv.includes('exchangeInFlight') && srv.includes('COALESCED');
    const hasSplitLimits =
      srv.includes('exchangePublicHits') && srv.includes('exchangePrivateHits') && srv.includes('contactHits');
    const hasRetryAfter = srv.includes("res.setHeader('Retry-After'");
    const hasClientCacheAndDedup = cli.includes('tradeLimitsCache') && cli.includes('inFlightPublicGets');
    const hasUiBackoff = tr.includes('rateLimitCooldownUntilRef');
    const ok = hasPublicCache && hasCoalesce && hasSplitLimits && hasRetryAfter && hasClientCacheAndDedup && hasUiBackoff;
    record(
      'RATE-01',
      'Perlindungan Anti-429',
      'Micro-cache publik, coalescing, pemisahan limit & cooldown otomatis',
      ok,
      `Cache=${hasPublicCache}, Coalesce=${hasCoalesce}, SplitLimit=${hasSplitLimits}, RetryAfter=${hasRetryAfter}, ClientDedup=${hasClientCacheAndDedup}, Backoff=${hasUiBackoff}`,
    );
  } catch (err) {
    record('RATE-01', 'Perlindungan Anti-429', 'Anti-429 check', false, String(err));
  }

  // 21. Fail-Closed Desktop Token, Safe JSON Handler & Prototype-Pollution Guard
  try {
    const srv = fs.readFileSync('server.ts', 'utf8');
    const failClosedDesktop =
      srv.includes('if (DESKTOP_MODE)') && srv.includes('!LOCAL_ACCESS_TOKEN || !safeTokenEqual');
    const hasJsonErrHandler = srv.includes('entity.parse.failed') && srv.includes('entity.too.large');
    const hasProtoGuard =
      srv.includes('Object.getPrototypeOf(value)') &&
      srv.includes("k === '__proto__'") &&
      srv.includes("k === 'constructor'");
    const hasPortBounds = srv.includes('RAW_PORT >= 1 && RAW_PORT <= 65535');
    const hasTimingSafe = srv.includes('crypto.timingSafeEqual');
    const ok = failClosedDesktop && hasJsonErrHandler && hasProtoGuard && hasPortBounds && hasTimingSafe;
    record(
      'DESKTOP-01',
      'Hardening Server & Desktop',
      'Fail-closed token desktop, handler JSON aman, anti-prototype pollution & timing-safe',
      ok,
      `FailClosed=${failClosedDesktop}, JsonErr=${hasJsonErrHandler}, ProtoGuard=${hasProtoGuard}, PortBounds=${hasPortBounds}, TimingSafe=${hasTimingSafe}`,
    );
  } catch (err) {
    record('DESKTOP-01', 'Hardening Server & Desktop', 'Desktop/server hardening check', false, String(err));
  }

  // 22. Env Prompt Hygiene (no optional internal vars exposed as required secrets)
  try {
    const hasEnvExample = fs.existsSync('.env.example');
    const envContent = hasEnvExample ? fs.readFileSync('.env.example', 'utf8') : '';
    const leaksInternalVars = /^(HOST|DIST_DIR|XEMVAULT_DESKTOP|XEMVAULT_LOCAL_TOKEN)=/m.test(envContent);
    const ok = !leaksInternalVars;
    record(
      'ENV-01',
      'Kebersihan Konfigurasi',
      'Tanpa kebocoran variabel internal sebagai prompt rahasia pengguna',
      ok,
      hasEnvExample ? `Leak ditemukan=${leaksInternalVars}` : 'Tidak ada .env.example yang meminta secret internal',
    );
  } catch (err) {
    record('ENV-01', 'Kebersihan Konfigurasi', 'Env hygiene check', false, String(err));
  }

  // 23. Release Version Parity (package.json == APP_VERSION == server.ts SERVER_VERSION)
  try {
    const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8')) as { version?: string };
    const srv = fs.readFileSync('server.ts', 'utf8');
    const srvVerMatch = /const\s+SERVER_VERSION\s*=\s*'([^']+)'/.exec(srv);
    const srvVer = srvVerMatch?.[1] || '';
    const ok = Boolean(pkg.version) && pkg.version === APP_VERSION && pkg.version === srvVer;
    record(
      'VER-01',
      'Konsistensi Rilis',
      'Versi selaras di package.json, APP_VERSION & server.ts',
      ok,
      `package.json=${pkg.version}, APP_VERSION=${APP_VERSION}, SERVER_VERSION=${srvVer}`,
    );
  } catch (err) {
    record('VER-01', 'Konsistensi Rilis', 'Version parity check', false, String(err));
  }

  // 24. Advanced SSRF Bypass Vector Resistance (hex, integer, octal, IPv6-mapped, metadata, credentials)
  try {
    const bypassVectors = [
      'http://0x7f000001:7890',
      'http://2130706433:7890',
      'http://0177.0.0.1:7890',
      'http://[::1]:7890',
      'http://[::ffff:127.0.0.1]:7890',
      'http://[fe80::1]:7890',
      'http://metadata.google.internal./computeMetadata/v1/',
      'https://admin:secret@nem09.symbol-node.com:7891',
    ];
    let blockedCount = 0;
    for (const v of bypassVectors) {
      try {
        NemAddressValidator.validateNodeUrl(v);
      } catch {
        blockedCount++;
      }
    }
    const ok = blockedCount === bypassVectors.length;
    record(
      'SSRF-02',
      'Ketahanan SSRF Lanjutan',
      'Blokir bypass hex, desimal, oktal, IPv6, metadata & kredensial URL',
      ok,
      `${blockedCount}/${bypassVectors.length} vektor bypass SSRF diblokir`,
    );
  } catch (err) {
    record('SSRF-02', 'Ketahanan SSRF Lanjutan', 'SSRF bypass test', false, String(err));
  }

  // 25. Data Source Integrity, Official NEM Links & Menu Hygiene (nemscan.io + no HOST prompt + no Casino/Game)
  try {
    const srv = fs.readFileSync('server.ts', 'utf8');
    const attr = fs.readFileSync('src/components/NemOfficialAttribution.tsx', 'utf8');
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    const walletScr = fs.readFileSync('src/screens/WalletScreen.tsx', 'utf8');
    const usesNemscan = srv.includes("const NEMSCAN_URL = 'https://nemscan.io/';") && !/scanxemvault/i.test(srv);
    const fixedHost =
      srv.includes("const HOST = DESKTOP_MODE ? '127.0.0.1' : '0.0.0.0';") && !srv.includes('process.env.HOST');
    const officialLinksOk =
      attr.includes('https://github.com/NemProject') &&
      attr.includes('https://nem.io/') &&
      attr.includes('https://nemproject.github.io/nem-docs/') &&
      attr.includes('rel="noreferrer"');
    const legacyRemoved =
      !fs.existsSync('src/screens/GameScreen.tsx') &&
      !fs.existsSync('src/screens/CasinoLotteryScreen.tsx') &&
      !app.includes('DonateModal') &&
      !walletScr.includes('Traktir Kopi') &&
      !walletScr.includes('Menu Ekosistem');
    const ok = usesNemscan && fixedHost && officialLinksOk && legacyRemoved;
    record(
      'SRC-01',
      'Integritas Sumber & UI',
      'Sumber nemscan.io, HOST adaptif aman, tautan resmi NEM HTTPS & kebersihan menu',
      ok,
      `nemscan=${usesNemscan}, fixedHost=${fixedHost}, officialLinks=${officialLinksOk}, legacyRemoved=${legacyRemoved}`,
    );
  } catch (err) {
    record('SRC-01', 'Integritas Sumber & UI', 'Source & UI hygiene check', false, String(err));
  }

  // 26. IP-Pinned Outbound Proxy Guard, Least-Privilege Permissions-Policy, QR Bounds & Contact Link Guard
  try {
    const srv = fs.readFileSync('server.ts', 'utf8');
    const market = fs.readFileSync('src/core/network/marketAndUtils.ts', 'utf8');
    const settings = fs.readFileSync('src/screens/SettingsScreen.tsx', 'utf8');
    const hasPinnedHelper =
      srv.includes('function pinnedHttpRequest(') &&
      srv.includes('isBlockedHost(targetIp.address)') &&
      srv.includes('rejectUnauthorized: true');
    const pinnedCallCount = (srv.match(/await pinnedHttpRequest\(/g) || []).length;
    const noResidualAssertDns = !srv.includes('await assertPublicDnsHost(');
    const strictCameraPolicy =
      srv.includes("'Permissions-Policy'") &&
      srv.includes('camera=()') &&
      srv.includes('microphone=()') &&
      srv.includes('geolocation=()');
    const qrBoundedAndClosed =
      market.includes('MAX_QR_IMAGE_BYTES') &&
      market.includes('MAX_QR_IMAGE_DIMENSION') &&
      market.includes('bitmap.close()');
    const contactLinkGuarded = settings.includes("contactBrowserUrl.startsWith('https://docs.google.com/')");
    const ok =
      hasPinnedHelper &&
      pinnedCallCount >= 4 &&
      noResidualAssertDns &&
      strictCameraPolicy &&
      qrBoundedAndClosed &&
      contactLinkGuarded;
    record(
      'DNS-02',
      'Penguatan Mendalam',
      'Koneksi outbound terkunci IP, Permissions-Policy ketat, batas QR & guard tautan',
      ok,
      `pinnedHelper=${hasPinnedHelper}, pinnedCalls=${pinnedCallCount}, noLegacyDnsGap=${noResidualAssertDns}, cameraPolicy=${strictCameraPolicy}, qrBounds=${qrBoundedAndClosed}, contactGuard=${contactLinkGuarded}`,
    );
  } catch (err) {
    record('DNS-02', 'Penguatan Mendalam', 'Deep hardening check', false, String(err));
  }

  // 27. Node Timestamp Rejection Detection & Calm Failure Messaging
  try {
    const detectsFuture = isTimestampRejection('FAILURE_TIMESTAMP_TOO_FAR_IN_FUTURE');
    const detectsPast = isTimestampRejection('FAILURE_TIMESTAMP_TOO_FAR_IN_PAST');
    const detectsDeadline = isTimestampRejection('FAILURE_PAST_DEADLINE');
    const ignoresUnrelated = !isTimestampRejection('FAILURE_INSUFFICIENT_BALANCE');
    const calmFuture = formatCalmSendError('FAILURE_TIMESTAMP_TOO_FAR_IN_FUTURE').startsWith('Tenang,');
    const calmTimeout = formatCalmSendError('Timeout koneksi node').startsWith('Tenang,');
    const calmUnknown = formatCalmSendError('RANDOM_NODE_ERROR', 2).startsWith('Tenang,');
    const ok =
      detectsFuture &&
      detectsPast &&
      detectsDeadline &&
      ignoresUnrelated &&
      calmFuture &&
      calmTimeout &&
      calmUnknown;
    record(
      'TIME-01',
      'Sinkronisasi Waktu Node',
      'Deteksi error timestamp node & pesan gagal yang menenangkan pengguna',
      ok,
      `future=${detectsFuture}, past=${detectsPast}, deadline=${detectsDeadline}, calmMessages=${calmFuture && calmTimeout && calmUnknown}`,
    );
  } catch (err) {
    record('TIME-01', 'Sinkronisasi Waktu Node', 'Timestamp error check', false, String(err));
  }

  // 28. Contact Memo Sanitization & 1024-Byte UTF-8 Boundary Enforcement
  try {
    const encoder = new TextEncoder();
    const cleaned = NemAddressValidator.sanitizeContactMemo('  Order\x00\x07\x1b#123\nOK  ');
    const noControlChars = !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(cleaned) && cleaned.includes('Order#123');
    const hugeAscii = NemAddressValidator.sanitizeContactMemo('A'.repeat(2500));
    const hugeEmoji = NemAddressValidator.sanitizeContactMemo('🚀'.repeat(400));
    const asciiBounded = encoder.encode(hugeAscii).length <= 1024;
    const emojiBytes = encoder.encode(hugeEmoji).length;
    const emojiBounded = emojiBytes <= 1024 && emojiBytes > 0 && !hugeEmoji.includes('\uFFFD');
    const nonStringSafe = NemAddressValidator.sanitizeContactMemo(null) === '';
    const ok = noControlChars && asciiBounded && emojiBounded && nonStringSafe;
    record(
      'MEMO-01',
      'Sanitasi Memo Kontak',
      'Pembersihan karakter kontrol & batas 1024 byte UTF-8 aman untuk Unicode',
      ok,
      `noCtrl=${noControlChars}, asciiBytes=${encoder.encode(hugeAscii).length}, emojiBytes=${emojiBytes}, nullSafe=${nonStringSafe}`,
    );
  } catch (err) {
    record('MEMO-01', 'Sanitasi Memo Kontak', 'Contact memo sanitization check', false, String(err));
  }

  // 29. Public IP Strict Validation (Rejects XSS, Malformed IPv4/IPv6 & Oversized Strings)
  try {
    const validSamples = ['203.0.113.45', '8.8.8.8', '2001:db8::1', '::1', '2001:0db8:85a3:0000:0000:8a2e:0370:7334'];
    const invalidSamples = [
      '',
      '999.999.999.999',
      '1.2.3',
      '<script>alert(1)</script>',
      'javascript:alert(1)',
      '1::2::3',
      '2001:db8:::1',
      ':2001:db8:1',
      '2001:db8:12345::1',
      'a'.repeat(60),
    ];
    const allValidOk = validSamples.every((ip) => isValidPublicIpString(ip));
    const allInvalidRejected = invalidSamples.every((ip) => !isValidPublicIpString(ip));
    const ok = allValidOk && allInvalidRejected;
    record(
      'IP-01',
      'Validasi IP Publik',
      'Penerimaan IPv4/IPv6 valid & penolakan string XSS atau format IP rusak',
      ok,
      `validAccepted=${allValidOk}, invalidRejected=${allInvalidRejected}`,
    );
  } catch (err) {
    record('IP-01', 'Validasi IP Publik', 'Public IP validation check', false, String(err));
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  console.log(`\nSUMMARY: ${passedCount}/${results.length} PASSED, ${failedCount} FAILED`);
  if (failedCount > 0) process.exit(1);
}

void runAll();
