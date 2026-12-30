export interface WorldLanguage {
  code: string;
  nativeName: string;
  englishName: string;
  region: string;
  isRtl?: boolean;
}

export interface WorldCurrency {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
}

const PRIORITY_CURRENCIES = [
  'IDR', 'USD', 'EUR', 'JPY', 'GBP', 'SGD', 'MYR', 'CNY', 'KRW', 'THB',
  'PHP', 'VND', 'AUD', 'CAD', 'CHF', 'HKD', 'TWD', 'INR', 'AED', 'SAR',
  'TRY', 'BRL', 'MXN', 'RUB', 'ZAR', 'NZD', 'PLN', 'SEK', 'NOK', 'DKK',
];

const ZERO_DECIMAL_CURRENCIES = new Set([
  'IDR', 'JPY', 'KRW', 'VND', 'CLP', 'ISK', 'PYG', 'UGX', 'RWF', 'BIF', 'DJF', 'GNF', 'KMF', 'XAF', 'XOF', 'XPF',
]);

const SYMBOL_OVERRIDES: Record<string, string> = {
  IDR: 'Rp', USD: '$', EUR: '€', GBP: '£', JPY: '¥', CNY: '¥', KRW: '₩',
  SGD: 'S$', MYR: 'RM', THB: '฿', PHP: '₱', VND: '₫', INR: '₹', TRY: '₺',
  RUB: '₽', BRL: 'R$', AUD: 'A$', CAD: 'C$', HKD: 'HK$', TWD: 'NT$',
  NZD: 'NZ$', CHF: 'CHF', AED: 'د.إ', SAR: '﷼',
};

const CURRENCY_NAMES: Record<string, string> = {
  IDR: 'Indonesian Rupiah', USD: 'US Dollar', EUR: 'Euro', JPY: 'Japanese Yen',
  GBP: 'British Pound', SGD: 'Singapore Dollar', MYR: 'Malaysian Ringgit',
  CNY: 'Chinese Yuan', KRW: 'South Korean Won', THB: 'Thai Baht',
  PHP: 'Philippine Peso', VND: 'Vietnamese Dong', AUD: 'Australian Dollar',
  CAD: 'Canadian Dollar', CHF: 'Swiss Franc', HKD: 'Hong Kong Dollar',
  TWD: 'New Taiwan Dollar', INR: 'Indian Rupee', AED: 'UAE Dirham',
  SAR: 'Saudi Riyal', TRY: 'Turkish Lira', BRL: 'Brazilian Real',
  MXN: 'Mexican Peso', RUB: 'Russian Ruble', ZAR: 'South African Rand',
  NZD: 'New Zealand Dollar', PLN: 'Polish Zloty', SEK: 'Swedish Krona',
  NOK: 'Norwegian Krone', DKK: 'Danish Krone',
};

export const WORLD_LANGUAGES: WorldLanguage[] = [
  { code: 'id', nativeName: 'Bahasa Indonesia', englishName: 'Indonesian', region: 'Asia Tenggara' },
  { code: 'en', nativeName: 'English', englishName: 'English', region: 'Global' },
  { code: 'ms', nativeName: 'Bahasa Melayu', englishName: 'Malay', region: 'Asia Tenggara' },
  { code: 'zh', nativeName: '中文 (简体)', englishName: 'Chinese (Simplified)', region: 'Asia Timur' },
  { code: 'zh-TW', nativeName: '中文 (繁體)', englishName: 'Chinese (Traditional)', region: 'Asia Timur' },
  { code: 'ja', nativeName: '日本語', englishName: 'Japanese', region: 'Asia Timur' },
  { code: 'ko', nativeName: '한국어', englishName: 'Korean', region: 'Asia Timur' },
  { code: 'ar', nativeName: 'العربية', englishName: 'Arabic', region: 'Timur Tengah', isRtl: true },
  { code: 'he', nativeName: 'עברית', englishName: 'Hebrew', region: 'Timur Tengah', isRtl: true },
  { code: 'fa', nativeName: 'فارسی', englishName: 'Persian', region: 'Timur Tengah', isRtl: true },
  { code: 'ur', nativeName: 'اردو', englishName: 'Urdu', region: 'Asia Selatan', isRtl: true },
  { code: 'hi', nativeName: 'हिन्दी', englishName: 'Hindi', region: 'Asia Selatan' },
  { code: 'bn', nativeName: 'বাংলা', englishName: 'Bengali', region: 'Asia Selatan' },
  { code: 'ta', nativeName: 'தமிழ்', englishName: 'Tamil', region: 'Asia Selatan' },
  { code: 'th', nativeName: 'ไทย', englishName: 'Thai', region: 'Asia Tenggara' },
  { code: 'vi', nativeName: 'Tiếng Việt', englishName: 'Vietnamese', region: 'Asia Tenggara' },
  { code: 'fil', nativeName: 'Filipino / Tagalog', englishName: 'Filipino', region: 'Asia Tenggara' },
  { code: 'es', nativeName: 'Español', englishName: 'Spanish', region: 'Eropa & Amerika' },
  { code: 'pt', nativeName: 'Português', englishName: 'Portuguese', region: 'Eropa & Amerika' },
  { code: 'pt-BR', nativeName: 'Português (Brasil)', englishName: 'Portuguese (Brazil)', region: 'Amerika' },
  { code: 'fr', nativeName: 'Français', englishName: 'French', region: 'Eropa & Afrika' },
  { code: 'de', nativeName: 'Deutsch', englishName: 'German', region: 'Eropa' },
  { code: 'it', nativeName: 'Italiano', englishName: 'Italian', region: 'Eropa' },
  { code: 'nl', nativeName: 'Nederlands', englishName: 'Dutch', region: 'Eropa' },
  { code: 'ru', nativeName: 'Русский', englishName: 'Russian', region: 'Eropa & Asia' },
  { code: 'uk', nativeName: 'Українська', englishName: 'Ukrainian', region: 'Eropa' },
  { code: 'pl', nativeName: 'Polski', englishName: 'Polish', region: 'Eropa' },
  { code: 'tr', nativeName: 'Türkçe', englishName: 'Turkish', region: 'Eropa & Asia' },
  { code: 'sv', nativeName: 'Svenska', englishName: 'Swedish', region: 'Eropa Utara' },
  { code: 'no', nativeName: 'Norsk', englishName: 'Norwegian', region: 'Eropa Utara' },
  { code: 'da', nativeName: 'Dansk', englishName: 'Danish', region: 'Eropa Utara' },
  { code: 'fi', nativeName: 'Suomi', englishName: 'Finnish', region: 'Eropa Utara' },
  { code: 'cs', nativeName: 'Čeština', englishName: 'Czech', region: 'Eropa' },
  { code: 'hu', nativeName: 'Magyar', englishName: 'Hungarian', region: 'Eropa' },
  { code: 'ro', nativeName: 'Română', englishName: 'Romanian', region: 'Eropa' },
  { code: 'el', nativeName: 'Ελληνικά', englishName: 'Greek', region: 'Eropa' },
  { code: 'sw', nativeName: 'Kiswahili', englishName: 'Swahili', region: 'Afrika' },
];

export const WorldCatalog = {
  languages: WORLD_LANGUAGES,

  resolveDeviceLanguageCode(): string {
    const raw = (typeof navigator !== 'undefined' ? navigator.language : 'id').toLowerCase();
    if (raw.startsWith('id') || raw.startsWith('in')) return 'id';
    if (raw.startsWith('zh-tw') || raw.startsWith('zh-hk')) return 'zh-TW';
    if (raw.startsWith('pt-br')) return 'pt-BR';
    const base = raw.split('-')[0];
    const match = WORLD_LANGUAGES.find((l) => l.code.toLowerCase() === base);
    return match ? match.code : 'en';
  },

  findLanguage(code: string): WorldLanguage {
    const eff = !code || code.toUpperCase() === 'SYSTEM' ? this.resolveDeviceLanguageCode() : code;
    return (
      WORLD_LANGUAGES.find((l) => l.code.toLowerCase() === eff.toLowerCase()) ||
      WORLD_LANGUAGES.find((l) => l.code === 'id') ||
      WORLD_LANGUAGES[0]
    );
  },

  buildCurrency(code: string): WorldCurrency {
    const upper = code.toUpperCase();
    let name = CURRENCY_NAMES[upper] || upper;
    if (!CURRENCY_NAMES[upper] && typeof Intl !== 'undefined' && 'DisplayNames' in Intl) {
      try {
        name = new Intl.DisplayNames(['en'], { type: 'currency' }).of(upper) || upper;
      } catch {
        // ignore
      }
    }
    return {
      code: upper,
      name,
      symbol: SYMBOL_OVERRIDES[upper] || upper,
      decimals: ZERO_DECIMAL_CURRENCIES.has(upper) ? 0 : 2,
    };
  },

  getAllCurrencies(extraCodes: string[] = []): WorldCurrency[] {
    const set = new Set<string>(PRIORITY_CURRENCIES);
    extraCodes.forEach((c) => {
      const u = c.toUpperCase();
      if (/^[A-Z]{3}$/.test(u)) set.add(u);
    });
    return Array.from(set).map((c) => this.buildCurrency(c));
  },

  formatFiatAmount(amount: number, currencyCode: string, isUnitPrice = false): string {
    const meta = this.buildCurrency(currencyCode);
    const maxDecimals =
      isUnitPrice && amount > 0 && amount < 0.01 ? 6 : isUnitPrice && amount > 0 && amount < 1 ? 4 : meta.decimals;
    const minDecimals = isUnitPrice && amount > 0 && amount < 1 ? Math.min(2, maxDecimals) : meta.decimals;
    const formatted = amount.toLocaleString('en-US', {
      minimumFractionDigits: minDecimals,
      maximumFractionDigits: maxDecimals,
    });
    return meta.symbol.length <= 3 && !/^[A-Z]+$/.test(meta.symbol)
      ? `${meta.symbol}${formatted}`
      : `${meta.symbol} ${formatted}`;
  },
};
