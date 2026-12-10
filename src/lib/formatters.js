/**
 * Funções puras de formatação, parsing e normalização de datas, moeda BRL,
 * telefones para WhatsApp e cálculo de idade em horário local (sem deslocamento UTC).
 */

const BRL_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

/**
 * Remove todos os caracteres não numéricos de um valor.
 *
 * @param {string | number | null | undefined} value
 * @returns {string}
 */
export function onlyDigits(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/\D/g, '');
}

/**
 * Valida e extrai `{ year, month, day }` (mês 1..12) de uma string `YYYY-MM-DD`
 * sem conversão para UTC. Retorna `null` se o calendário for inválido (ex.: 2026-02-30).
 *
 * @param {string} str
 * @returns {{ year: number, month: number, day: number } | null}
 */
function parseStrictYYYYMMDD(str) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const check = new Date(year, month - 1, day);
  if (
    check.getFullYear() !== year ||
    check.getMonth() !== month - 1 ||
    check.getDate() !== day
  ) {
    return null;
  }

  return { year, month, day };
}

/**
 * Extrai componentes locais `{ year, month, day }` (mês 1..12) de um `Date` válido.
 *
 * @param {Date} date
 * @returns {{ year: number, month: number, day: number } | null}
 */
function getLocalDateParts(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  return {
    year: date.getFullYear(),
    month: date.getMonth() + 1,
    day: date.getDate(),
  };
}

/**
 * Retorna a data no formato `'YYYY-MM-DD'` usando o calendário local (nunca UTC `toISOString()`).
 * Retorna `''` se o argumento informado for uma data inválida.
 *
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
export function getLocalDateISO(date = new Date()) {
  const parts = getLocalDateParts(date);
  if (!parts) return '';

  const yyyy = String(parts.year).padStart(4, '0');
  const mm = String(parts.month).padStart(2, '0');
  const dd = String(parts.day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Extrai componentes locais `{ year, month, day }` (mês 1..12) de `string` ou `Date`.
 * Para strings que iniciam com `YYYY-MM-DD` (incluindo timestamps ISO `YYYY-MM-DD[T ]...`),
 * extrai e valida estritamente o prefixo `YYYY-MM-DD` sem deslocamento UTC nem rollover.
 *
 * @param {string | Date | null | undefined} value
 * @returns {{ year: number, month: number, day: number } | null}
 */
function parseDateInputToLocalParts(value) {
  if (value === null || value === undefined || value === '') return null;

  if (value instanceof Date) {
    return getLocalDateParts(value);
  }

  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;

  const isoPrefix = /^(\d{4}-\d{2}-\d{2})(?:$|[T\s])/.exec(trimmed);
  if (isoPrefix) {
    if (trimmed.length > 10 && Number.isNaN(Date.parse(trimmed))) {
      return null;
    }
    return parseStrictYYYYMMDD(isoPrefix[1]);
  }

  const brMatch = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(trimmed);
  if (brMatch) {
    return parseStrictYYYYMMDD(`${brMatch[3]}-${brMatch[2]}-${brMatch[1]}`);
  }

  return getLocalDateParts(new Date(trimmed));
}

/**
 * Formata uma data ISO (`YYYY-MM-DD`), timestamp ISO ou objeto `Date` como `'DD/MM/YYYY'`
 * sem deslocamento de fuso horário. Retorna `''` para valores vazios ou inválidos.
 *
 * @param {string | Date | null | undefined} isoOrDate
 * @returns {string}
 */
export function formatDateBR(isoOrDate) {
  const parts = parseDateInputToLocalParts(isoOrDate);
  if (!parts) return '';
  return `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${String(parts.year).padStart(4, '0')}`;
}

/**
 * Converte entradas monetárias nos formatos brasileiro (`'1.250,50'`, `'R$ 1.250,50'`),
 * internacional (`'1250.50'`, `'1,250.50'`) ou numérico para `number`.
 * Quando há ponto único sem vírgula (ex.: `'1250.50'`, `'100.5'`, `'1.000'`), interpreta
 * o ponto único como separador decimal (padrão JS/US); múltiplos pontos (`'1.000.000'`)
 * ou ponto(s) antes de vírgula (`'1.250,50'`) exigem agrupamento estrito de 3 dígitos.
 * Retorna `NaN` para entradas inválidas, mal-agrupadas ou vazias.
 *
 * @param {string | number | null | undefined} raw
 * @returns {number}
 */
export function parseCurrencyInput(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  if (typeof raw !== 'string') return NaN;

  let cleaned = raw.replace(/R\$/gi, '').replace(/[\s\u00a0]+/g, '');
  if (!cleaned) return NaN;

  let sign = '';
  if (cleaned[0] === '-' || cleaned[0] === '+') {
    sign = cleaned[0];
    cleaned = cleaned.slice(1);
  }

  if (!cleaned || !/^[\d.,]+$/.test(cleaned) || !/\d/.test(cleaned)) {
    return NaN;
  }

  const lastDot = cleaned.lastIndexOf('.');
  const lastComma = cleaned.lastIndexOf(',');
  let normalized = cleaned;

  if (lastDot !== -1 && lastComma !== -1) {
    if (lastComma > lastDot) {
      // Formato BR: 1.250,50 (uma única vírgula decimal e agrupamento de milhar estrito de 3 dígitos)
      if (cleaned.indexOf(',') !== lastComma) return NaN;
      const [intPart, decPart] = cleaned.split(',');
      if (!/^\d{1,3}(\.\d{3})+$/.test(intPart) || !/^\d+$/.test(decPart)) {
        return NaN;
      }
      normalized = `${intPart.replace(/\./g, '')}.${decPart}`;
    } else {
      // Formato US: 1,250.50 (um único ponto decimal e agrupamento de milhar estrito de 3 dígitos)
      if (cleaned.indexOf('.') !== lastDot) return NaN;
      const [intPart, decPart] = cleaned.split('.');
      if (!/^\d{1,3}(,\d{3})+$/.test(intPart) || !/^\d+$/.test(decPart)) {
        return NaN;
      }
      normalized = `${intPart.replace(/,/g, '')}.${decPart}`;
    }
  } else if (lastComma !== -1) {
    if (cleaned.indexOf(',') !== lastComma) {
      // Múltiplas vírgulas só são válidas como separador de milhar (ex.: 1,250,000)
      if (!/^\d{1,3}(,\d{3})+$/.test(cleaned)) return NaN;
      normalized = cleaned.replace(/,/g, '');
    } else {
      normalized = cleaned.replace(',', '.');
    }
  } else if (lastDot !== -1) {
    if (cleaned.indexOf('.') !== lastDot) {
      // Múltiplos pontos só são válidos como separador de milhar (ex.: 1.250.000)
      if (!/^\d{1,3}(\.\d{3})+$/.test(cleaned)) return NaN;
      normalized = cleaned.replace(/\./g, '');
    }
  }

  if (!/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(normalized)) {
    return NaN;
  }

  const result = Number(`${sign}${normalized}`);
  return Number.isFinite(result) ? result : NaN;
}

/**
 * Formata um valor numérico ou string monetária como moeda brasileira (`'R$ 1.250,50'`).
 * Normaliza espaço não quebrável (`\u00a0`) para espaço ASCII `' '`.
 *
 * @param {number | string | null | undefined} value
 * @returns {string}
 */
export function formatCurrencyBRL(value) {
  let num = 0;
  if (typeof value === 'number') {
    num = Number.isFinite(value) ? value : 0;
  } else if (value !== null && value !== undefined && value !== '') {
    const parsed = parseCurrencyInput(value);
    num = Number.isFinite(parsed) ? parsed : 0;
  }

  if (Object.is(num, -0)) num = 0;
  return BRL_FORMATTER.format(num).replace(/\u00a0/g, ' ');
}

/**
 * Monta uma URL `https://wa.me/...` normalizada com DDI `55` (Brasil) quando aplicável,
 * removendo zeros iniciais e zero de tronco após o DDI `55` (ex.: `+55 (074) 98108-4027`),
 * além do parâmetro `?text=` devidamente codificado.
 *
 * @param {string | number | null | undefined} phone
 * @param {string} [message]
 * @returns {string}
 */
export function buildWhatsAppUrl(phone, message) {
  let digits = onlyDigits(phone).replace(/^0+/, '');
  const hasMessage = typeof message === 'string' && message.length > 0;
  const query = hasMessage ? `?text=${encodeURIComponent(message)}` : '';

  if (!digits) {
    return hasMessage ? `https://wa.me/${query}` : '';
  }

  if (digits.length >= 12 && digits.startsWith('55')) {
    const semDdi = digits.slice(2).replace(/^0+/, '');
    if (!semDdi) {
      return hasMessage ? `https://wa.me/${query}` : '';
    }
    digits = `55${semDdi}`;
  }

  const normalized = digits.length <= 11 ? `55${digits}` : digits;
  return `https://wa.me/${normalized}${query}`;
}

/**
 * Calcula a idade em anos completos usando datas locais sem conversão UTC.
 * Retorna `null` para datas inválidas, inexistentes no calendário ou futuras.
 *
 * @param {string | Date | null | undefined} birthDateISO
 * @param {Date} [referenceDate=new Date()]
 * @returns {number | null}
 */
export function calcularIdadeLocal(birthDateISO, referenceDate = new Date()) {
  const refParts = getLocalDateParts(referenceDate);
  if (!refParts) {
    return null;
  }

  const birthParts = parseDateInputToLocalParts(birthDateISO);
  if (!birthParts) return null;

  let age = refParts.year - birthParts.year;
  if (
    refParts.month < birthParts.month ||
    (refParts.month === birthParts.month && refParts.day < birthParts.day)
  ) {
    age -= 1;
  }

  return age < 0 ? null : age;
}
