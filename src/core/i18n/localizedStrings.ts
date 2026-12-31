import { WorldCatalog } from './worldCatalog.ts';

export interface AppStrings {
  navHome: string;
  navNodes: string;
  navTrading: string;
  navSend: string;
  navFeatures: string;
  totalBalance: string;
  xemUnitPrice: string;
  allCurrencies: string;
  send: string;
  receive: string;
  sync: string;
  payout: string;
  trading: string;
  settings: string;
  securityAudit: string;
  language: string;
  currency: string;
  quantumShield: string;
  addWallet: string;
  screenShield: string;
  onChainActivity: string;
  spotTradingTitle: string;
  buy: string;
  sell: string;
  search: string;
  aboutNem: string;
  contactUs: string;
  followDeviceLang: string;
}

const DEFAULT_ID: AppStrings = {
  navHome: 'Beranda',
  navNodes: 'Node',
  navTrading: 'Trading',
  navSend: 'Kirim / Terima',
  navFeatures: 'Fitur',
  totalBalance: 'Total Saldo',
  xemUnitPrice: 'Harga 1 XEM',
  allCurrencies: 'Semua Mata Uang',
  send: 'Kirim',
  receive: 'Terima',
  sync: 'Sinkron',
  payout: 'Payout',
  trading: 'Trading',
  settings: 'Pengaturan',
  securityAudit: 'Audit Keamanan',
  language: 'Bahasa',
  currency: 'Mata Uang',
  quantumShield: 'Perisai Kuantum',
  addWallet: 'Tambah Wallet',
  screenShield: 'Pelindung Layar (Anti-Intip)',
  onChainActivity: 'Aktivitas On-Chain',
  spotTradingTitle: 'Trading Spot API',
  buy: 'Beli',
  sell: 'Jual',
  search: 'Cari…',
  aboutNem: 'Tentang NEM (XEM)',
  contactUs: 'Hubungi Kami',
  followDeviceLang: 'Ikuti Bahasa Browser (Otomatis)',
};

const OVERRIDES: Record<string, Partial<AppStrings>> = {
  id: {},
  ms: {
    navHome: 'Utama', navNodes: 'Nod', navTrading: 'Dagang', navSend: 'Hantar / Terima', navFeatures: 'Ciri',
    totalBalance: 'Jumlah Baki', xemUnitPrice: 'Harga 1 XEM', allCurrencies: 'Semua Mata Wang',
    send: 'Hantar', receive: 'Terima', sync: 'Segerak', payout: 'Bayaran', settings: 'Tetapan',
    securityAudit: 'Audit Keselamatan', language: 'Bahasa', currency: 'Mata Wang', addWallet: 'Tambah Dompet',
    buy: 'Beli', sell: 'Jual',
  },
  en: {
    navHome: 'Home', navNodes: 'Nodes', navTrading: 'Trade', navSend: 'Send / Receive', navFeatures: 'Tools',
    totalBalance: 'Total Balance', xemUnitPrice: '1 XEM Price', allCurrencies: 'All Currencies',
    send: 'Send', receive: 'Receive', sync: 'Sync', payout: 'Payout', trading: 'Trading',
    settings: 'Settings', securityAudit: 'Security Audit', language: 'Language', currency: 'Currency',
    quantumShield: 'Quantum Shield', addWallet: 'Add Wallet', screenShield: 'Screen Shield (Anti-Peek)',
    onChainActivity: 'On-Chain Activity', spotTradingTitle: 'Spot Trading API', buy: 'Buy', sell: 'Sell',
    search: 'Search…', aboutNem: 'About NEM (XEM)', contactUs: 'Contact Us', followDeviceLang: 'Follow Browser Language (Auto)',
  },
  ar: {
    navHome: 'الرئيسية', navNodes: 'العقد', navTrading: 'تداول', navSend: 'إرسال / استلام', navFeatures: 'الأدوات',
    totalBalance: 'إجمالي الرصيد', xemUnitPrice: 'سعر 1 XEM', allCurrencies: 'جميع العملات',
    send: 'إرسال', receive: 'استلام', sync: 'مزامنة', payout: 'المدفوعات', settings: 'الإعدادات',
    securityAudit: 'تدقيق الأمان', language: 'اللغة', currency: 'العملة', addWallet: 'إضافة محفظة',
    buy: 'شراء', sell: 'بيع', search: 'بحث…',
  },
  zh: {
    navHome: '首页', navNodes: '节点', navTrading: '交易', navSend: '发送 / 接收', navFeatures: '功能',
    totalBalance: '总余额', xemUnitPrice: '1 XEM 价格', allCurrencies: '全部货币',
    send: '发送', receive: '接收', sync: '同步', payout: '收益', settings: '设置',
    securityAudit: '安全审计', language: '语言', currency: '货币', addWallet: '添加钱包',
    buy: '买入', sell: '卖出', search: '搜索…',
  },
  ja: {
    navHome: 'ホーム', navNodes: 'ノード', navTrading: '取引', navSend: '送金 / 受取', navFeatures: '機能',
    totalBalance: '総残高', xemUnitPrice: '1 XEM 価格', allCurrencies: '全通貨',
    send: '送金', receive: '受取', sync: '同期', payout: '報酬', settings: '設定',
    securityAudit: 'セキュリティ診断', language: '言語', currency: '通貨', addWallet: 'ウォレット追加',
    buy: '買い', sell: '売り', search: '検索…',
  },
  ko: {
    navHome: '홈', navNodes: '노드', navTrading: '거래', navSend: '전송 / 수신', navFeatures: '도구',
    totalBalance: '총 잔액', xemUnitPrice: '1 XEM 가격', allCurrencies: '모든 통화',
    send: '보내기', receive: '받기', sync: '동기화', payout: '보상', settings: '설정',
    securityAudit: '보안 감사', language: '언어', currency: '통화', addWallet: '지갑 추가',
    buy: '매수', sell: '매도', search: '검색…',
  },
  es: {
    navHome: 'Inicio', navNodes: 'Nodos', navTrading: 'Trading', navSend: 'Enviar / Recibir', navFeatures: 'Más',
    totalBalance: 'Saldo Total', xemUnitPrice: 'Precio 1 XEM', send: 'Enviar', receive: 'Recibir',
    sync: 'Sincr.', settings: 'Ajustes', securityAudit: 'Auditoría', language: 'Idioma', currency: 'Moneda',
    buy: 'Comprar', sell: 'Vender', search: 'Buscar…',
  },
  fr: {
    navHome: 'Accueil', navNodes: 'Nœuds', navTrading: 'Trader', navSend: 'Envoyer / Recevoir', navFeatures: 'Outils',
    totalBalance: 'Solde Total', send: 'Envoyer', receive: 'Recevoir', settings: 'Paramètres',
    language: 'Langue', currency: 'Devise', buy: 'Acheter', sell: 'Vendre', search: 'Chercher…',
  },
  de: {
    navHome: 'Start', navNodes: 'Nodes', navTrading: 'Handel', navSend: 'Senden / Empfangen', navFeatures: 'Tools',
    totalBalance: 'Gesamtguthaben', send: 'Senden', receive: 'Empfangen', settings: 'Einstellungen',
    language: 'Sprache', currency: 'Währung', buy: 'Kaufen', sell: 'Verkaufen', search: 'Suchen…',
  },
};

export function getLocalizedStrings(code: string): AppStrings {
  const eff = (!code || code.toUpperCase() === 'SYSTEM' ? WorldCatalog.resolveDeviceLanguageCode() : code).toLowerCase();
  const patch = OVERRIDES[eff] || (eff !== 'id' ? OVERRIDES.en : {});
  return { ...DEFAULT_ID, ...patch };
}
