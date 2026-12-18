const UPPERCASE_ACRONYMS = new Set([
  'LTDA',
  'ME',
  'EPP',
  'EIRELI',
  'MEI',
  'SA',
  'S/A',
  'S.A.',
  'SPE',
  'CNPJ',
  'PDV',
  'BR',
  'SP',
  'RJ',
  'MG',
  'RS',
  'PR',
  'SC',
  'BA',
  'DF',
  'CE',
  'PE',
  'GO',
  'ES',
  'PA',
  'AM',
]);

const LOWERCASE_CONNECTORS = new Set([
  'de',
  'da',
  'do',
  'das',
  'dos',
  'e',
  'em',
  'para',
  'com',
  'por',
  'a',
  'o',
  'as',
  'os',
]);

const PLAN_MAP = {
  planocobalto: { label: 'Cobalto', shortLabel: 'Cobalto', tone: 'cobalto' },
  planotitaniotier1: { label: 'Titânio · Tier 1', shortLabel: 'Titânio T1', tone: 'titanio' },
  planotitaniotier2: { label: 'Titânio · Tier 2', shortLabel: 'Titânio T2', tone: 'titanio' },
  planotitaniotier3: { label: 'Titânio · Tier 3', shortLabel: 'Titânio T3', tone: 'titanio' },
  planotitanio: { label: 'Titânio', shortLabel: 'Titânio', tone: 'titanio' },
  planodiamante: { label: 'Diamante', shortLabel: 'Diamante', tone: 'diamante' },
  planomercurio: { label: 'Mercúrio', shortLabel: 'Mercúrio', tone: 'neutral' },
  planocromo: { label: 'Cromo', shortLabel: 'Cromo', tone: 'neutral' },
  planoplatina: { label: 'Platina', shortLabel: 'Platina', tone: 'diamante' },
};

const STORE_LABELS = {
  mercadolivre: 'Mercado Livre',
  lojaintegrada: 'Loja Integrada',
  magaluopenapi: 'Magalu',
  magalu: 'Magalu',
  amazonfbaclassic: 'Amazon FBA',
  amazon: 'Amazon',
  tiktok: 'TikTok Shop',
  tiktokshop: 'TikTok Shop',
  shopee: 'Shopee',
  pdv: 'PDV',
  nuvemshop: 'Nuvemshop',
  shopify: 'Shopify',
  shein: 'Shein',
  tray: 'Tray',
  wbuy: 'WBuy',
  dooca: 'Dooca',
  netshoes: 'Netshoes',
  woocommerce: 'WooCommerce',
  vtex: 'VTEX',
  olist: 'Olist',
  americanas: 'Americanas',
  casasbahia: 'Casas Bahia',
  via: 'Via',
  b2w: 'B2W',
  madeiramadeira: 'MadeiraMadeira',
  dafiti: 'Dafiti',
  leroymerlin: 'Leroy Merlin',
  kabum: 'KaBuM!',
  carrefour: 'Carrefour',
};

const LOGISTICS_LABELS = {
  melhorenvio: 'Melhor Envio',
  amazondba: 'Amazon DBA',
  mandae: 'Mandaê',
  customlogistic: 'Logística Própria',
  correioslog: 'Correios Log',
  logisticanuvemshop: 'Nuvem Envio',
  blingenvios: 'Bling Envios',
  correios: 'Correios',
  jadlog: 'Jadlog',
  envvias: 'Envvias',
  enviali: 'Enviali',
  loggi: 'Loggi',
  totalexpress: 'Total Express',
  frenet: 'Frenet',
  kangu: 'Kangu',
  intelipost: 'Intelipost',
  azulcargo: 'Azul Cargo',
  braspress: 'Braspress',
  jamef: 'Jamef',
  mercadoenvios: 'Mercado Envios',
};

export function onlyDigits(value) {
  return String(value ?? '').replace(/\D/g, '');
}

function splitCamelCase(text) {
  return String(text || '')
    .replace(/(OpenApi|Api|Classic)$/i, '')
    .replace(/([a-zà-ÿ])([A-ZÀ-Ý])/g, '$1 $2')
    .replace(/([A-ZÀ-Ý]+)([A-ZÀ-Ý][a-zà-ÿ])/g, '$1 $2')
    .replace(/([a-zA-Z])(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();
}

export function humanizeCompanyName(raw) {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Empresa sem nome';

  // Preserve intentional mixed case unless the string is mostly ALL CAPS or all lowercase
  const letters = cleaned.replace(/[^A-Za-zÀ-ÿ]/g, '');
  const upperCount = (cleaned.match(/[A-ZÀ-Ý]/g) || []).length;
  const lowerCount = (cleaned.match(/[a-zà-ÿ]/g) || []).length;
  const shouldNormalize =
    letters.length > 0 && (upperCount / letters.length > 0.75 || lowerCount / letters.length > 0.9);

  if (!shouldNormalize) return cleaned;

  return cleaned
    .split(' ')
    .map((word, index) => {
      const upper = word.toUpperCase();
      const plainUpper = upper.replace(/[.,;:()]+$/g, '');
      if (UPPERCASE_ACRONYMS.has(plainUpper)) {
        return upper;
      }
      const lower = word.toLowerCase();
      if (index > 0 && LOWERCASE_CONNECTORS.has(lower)) {
        return lower;
      }
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

export function formatCnpj(raw, digitsFallback = '') {
  const digits = onlyDigits(digitsFallback || raw);
  if (digits.length === 14) {
    return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12)}`;
  }
  const trimmed = String(raw || '').trim();
  return trimmed || '';
}

export function formatCompanyId(raw, digitsFallback = '') {
  const trimmed = String(raw || '').trim();
  if (trimmed) return trimmed;
  const digits = onlyDigits(digitsFallback);
  if (!digits) return '';
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function formatPlan(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return { label: '', shortLabel: '', tone: 'neutral' };
  }

  const key = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (PLAN_MAP[key]) {
    return PLAN_MAP[key];
  }

  const withoutPrefix = trimmed.replace(/^plano/i, '');
  const spaced = splitCamelCase(withoutPrefix)
    .replace(/\bTitanio\b/gi, 'Titânio')
    .replace(/\bMercurio\b/gi, 'Mercúrio')
    .replace(/\bTier\s*(\d+)/gi, '· Tier $1')
    .trim();

  const label = spaced || trimmed;
  return { label, shortLabel: label, tone: 'neutral' };
}

function parseDelimitedList(raw, dictionary) {
  const text = String(raw || '').trim();
  if (!text) return [];

  const seen = new Set();
  const out = [];

  for (const part of text.split(/[,;|]+/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const mapped = dictionary[key] || splitCamelCase(clean);
    if (mapped) out.push(mapped);
  }

  return out;
}

export function parseStores(raw) {
  return parseDelimitedList(raw, STORE_LABELS);
}

export function parseLogistics(raw) {
  return parseDelimitedList(raw, LOGISTICS_LABELS);
}

export function formatPhoneBR(raw) {
  let digits = onlyDigits(raw);
  if (!digits) return null;

  // Remove country code 55 if present
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }

  if (digits.length === 11) {
    return {
      digits,
      formatted: `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`,
      isMobile: digits[2] === '9',
    };
  }

  if (digits.length === 10) {
    return {
      digits,
      formatted: `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`,
      isMobile: false,
    };
  }

  return {
    digits,
    formatted: String(raw).trim(),
    isMobile: digits.length === 11 && digits[2] === '9',
  };
}

export function buildWhatsAppUrl(phoneDigits) {
  const d = onlyDigits(phoneDigits);
  if (d.length < 10 || d.length > 13) return '';
  const withCountry = d.startsWith('55') && d.length >= 12 ? d : `55${d}`;
  return `https://wa.me/${withCountry}`;
}

export function deduplicateEmails(companyEmail, adminEmail) {
  const e1 = String(companyEmail || '').trim().toLowerCase();
  const e2 = String(adminEmail || '').trim().toLowerCase();
  const list = [];

  if (e1 && e2 && e1 === e2) {
    list.push({ value: e1, tag: 'Empresa' });
    return list;
  }

  if (e1) list.push({ value: e1, tag: 'Empresa' });
  if (e2) list.push({ value: e2, tag: 'Admin' });
  return list;
}

export function deduplicatePhones({ mobile, registrationMobile, phone }) {
  const candidates = [
    { raw: mobile, tag: 'Celular', preferMobile: true },
    { raw: phone, tag: 'Telefone', preferMobile: false },
    { raw: registrationMobile, tag: 'Inscrição', preferMobile: true },
  ];

  const seen = new Set();
  const list = [];

  for (const c of candidates) {
    const parsed = formatPhoneBR(c.raw);
    if (!parsed || !parsed.digits) continue;
    if (seen.has(parsed.digits)) continue;
    seen.add(parsed.digits);

    list.push({
      value: parsed.formatted,
      digits: parsed.digits,
      tag: c.tag,
      isMobile: parsed.isMobile || (c.preferMobile && parsed.digits.length === 11),
      whatsappUrl: parsed.isMobile ? buildWhatsAppUrl(parsed.digits) : '',
    });
  }

  return list;
}

export function normalizePhoneKey(raw) {
  let digits = onlyDigits(raw);
  if (digits.length >= 12 && digits.startsWith('55')) {
    digits = digits.slice(2);
  }
  return digits;
}

export function getPhoneVerification(opp, rawPhone) {
  const key = normalizePhoneKey(rawPhone);
  if (!key || !Array.isArray(opp?.phone_verifications)) return null;
  return opp.phone_verifications.find((pv) => normalizePhoneKey(pv.phone_digits) === key) || null;
}

export function getPrimaryContact(opp) {
  const verifications = Array.isArray(opp?.phone_verifications) ? opp.phone_verifications : [];
  const validEntry = verifications.find((pv) => pv?.status === 'valid' && pv?.phone_digits);
  if (validEntry) {
    const parsed = formatPhoneBR(validEntry.phone_digits);
    if (parsed) {
      return {
        type: 'phone',
        value: parsed.formatted,
        digits: parsed.digits,
        validity: 'valid',
      };
    }
  }

  const phones = deduplicatePhones({
    mobile: opp.empresa_celular,
    registrationMobile: opp.empresa_celular_inscricao,
    phone: opp.empresa_fone,
  });

  const nonInvalidPhone = phones.find((p) => {
    const v = getPhoneVerification(opp, p.digits);
    return v?.status !== 'invalid';
  });

  if (nonInvalidPhone) {
    return {
      type: 'phone',
      value: nonInvalidPhone.value,
      digits: nonInvalidPhone.digits,
      validity: null,
    };
  }

  const emails = deduplicateEmails(opp.empresa_email, opp.email_usuario_admin);
  if (emails.length > 0) {
    return { type: 'email', value: emails[0].value, validity: null };
  }

  if (phones.length > 0) {
    return {
      type: 'phone',
      value: phones[0].value,
      digits: phones[0].digits,
      validity: 'invalid',
    };
  }

  return null;
}

export function formatShortDate(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}
