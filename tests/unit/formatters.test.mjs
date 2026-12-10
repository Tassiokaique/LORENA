import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  CLINIC_WHATSAPP_DEFAULT,
  MASTER_ADMIN_CPF,
  STORAGE_KEYS,
  CONTEUDOS_CATEGORIAS_INTERNAS,
  STORAGE_BUCKET_PRONTUARIOS,
  STORAGE_PUBLIC_PREFIX,
  STORAGE_CONTEUDOS_PREFIX,
} from '../../src/lib/constants.js';

import {
  onlyDigits,
  getLocalDateISO,
  formatDateBR,
  parseCurrencyInput,
  formatCurrencyBRL,
  buildWhatsAppUrl,
  calcularIdadeLocal,
} from '../../src/lib/formatters.js';

describe('constants.js', () => {
  it('importa em Node sem falhar por ausência de import.meta.env', () => {
    assert.equal(CLINIC_WHATSAPP_DEFAULT, '74981084027');
    assert.equal(MASTER_ADMIN_CPF, '05493992590');
    assert.equal(STORAGE_BUCKET_PRONTUARIOS, 'prontuarios');
    assert.equal(STORAGE_PUBLIC_PREFIX, 'public/');
    assert.equal(STORAGE_CONTEUDOS_PREFIX, 'conteudos/');
  });

  it('expõe todas as chaves de armazenamento e categorias internas esperadas', () => {
    assert.equal(STORAGE_KEYS.SESSAO, 'odontomanager_sessao_v1');
    assert.equal(STORAGE_KEYS.ADMIN_PWD, 'odontomanager_admin_pwd');
    assert.equal(STORAGE_KEYS.ADMIN_HASH, 'odontomanager_admin_hash');
    assert.equal(STORAGE_KEYS.PACIENTES_CACHE, 'odontomanager_pacientes_cache_v1');
    assert.equal(STORAGE_KEYS.TRANSACOES_CACHE, 'odontomanager_transacoes_cache_v1');
    assert.equal(STORAGE_KEYS.TRANSACOES_QUEUE, 'odontomanager_sync_queue_v1');
    assert.equal(STORAGE_KEYS.DEVICE_ENTROPY, '__odonto_device_entropy__');
    assert.equal(STORAGE_KEYS.RATE_LIMIT_PREFIX, 'odontomanager_login_ratelimit_v1');
    assert.equal(STORAGE_KEYS.AGENDA_CACHE, 'odontomanager_agenda_cache_v1');
    assert.equal(STORAGE_KEYS.CONTEUDOS_CACHE, 'odontomanager_conteudos_cache_v1');
    assert.equal(STORAGE_KEYS.ANAMNESE_PERGUNTAS, 'odontomanager_perguntas_anamnese_v1');
    assert.equal(STORAGE_KEYS.ANAMNESE_PREFIX, 'odontomanager_anamnese_');
    assert.equal(STORAGE_KEYS.MIDIAS_PREFIX, 'odontomanager_midias_');
    assert.equal(STORAGE_KEYS.PERFIL_DRA_LORENA, 'odontomanager_perfil_dra_lorena_v1');
    assert.equal(STORAGE_KEYS.PORTFOLIO_DELETADOS, 'odontomanager_portfolio_deletados');
    assert.equal(STORAGE_KEYS.DESKTOP_REMEMBER, 'odontomanager_desktop_remember');

    assert.deepEqual(CONTEUDOS_CATEGORIAS_INTERNAS, [
      'Anamnese_Paciente',
      'Config_Anamnese',
      'Perfil_Quem_Sou_Eu',
    ]);
  });
});

describe('onlyDigits', () => {
  it('extrai apenas dígitos e trata nulos/vazios', () => {
    assert.equal(onlyDigits('(74) 98108-4027'), '74981084027');
    assert.equal(onlyDigits('054.939.925-90'), '05493992590');
    assert.equal(onlyDigits(12345), '12345');
    assert.equal(onlyDigits(''), '');
    assert.equal(onlyDigits(null), '');
    assert.equal(onlyDigits(undefined), '');
  });
});

describe('getLocalDateISO', () => {
  it('usa calendário local sem virar o dia em horário noturno (UTC-3)', () => {
    const lateNightLocal = new Date(2026, 10, 15, 23, 45, 0);
    assert.equal(getLocalDateISO(lateNightLocal), '2026-11-15');
    assert.equal(getLocalDateISO(new Date(2026, 0, 5, 0, 1, 0)), '2026-01-05');
  });

  it('retorna string vazia para Date inválido e usa hoje quando omitido', () => {
    assert.equal(getLocalDateISO(new Date('invalid')), '');
    assert.equal(getLocalDateISO(null), '');
    assert.match(getLocalDateISO(), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('formatDateBR', () => {
  it('formata YYYY-MM-DD sem deslocamento de fuso horário', () => {
    assert.equal(formatDateBR('2026-05-01'), '01/05/2026');
    assert.equal(formatDateBR('2000-02-29'), '29/02/2000');
  });

  it('aceita objetos Date, timestamps ISO e strings DD/MM/YYYY', () => {
    assert.equal(formatDateBR(new Date(2026, 10, 15, 23, 45, 0)), '15/11/2026');
    assert.equal(formatDateBR('15/11/2026'), '15/11/2026');
    const localMidday = new Date(2026, 6, 20, 12, 0, 0).toISOString();
    assert.equal(formatDateBR(localMidday), '20/07/2026');
  });

  it('rejeita timestamps ISO com datas inválidas no calendário e evita deslocamento UTC-meia-noite', () => {
    assert.equal(formatDateBR('2026-02-29T12:00:00Z'), '');
    assert.equal(formatDateBR('2026-04-31T12:00:00'), '');
    assert.equal(formatDateBR('2026-05-01T00:00:00.000Z'), '01/05/2026');
    assert.equal(formatDateBR('2024-02-29T23:59:59Z'), '29/02/2024');
    assert.equal(formatDateBR('2026-05-15T99:99:99Z'), '');
  });

  it('retorna vazio para entradas inválidas ou nulas', () => {
    assert.equal(formatDateBR(''), '');
    assert.equal(formatDateBR(null), '');
    assert.equal(formatDateBR(undefined), '');
    assert.equal(formatDateBR('2026-02-30'), '');
    assert.equal(formatDateBR('data-invalida'), '');
  });
});

describe('parseCurrencyInput', () => {
  it('interpreta formatos BRL, US e numéricos corretamente', () => {
    assert.equal(parseCurrencyInput('1.250,50'), 1250.5);
    assert.equal(parseCurrencyInput('1250.50'), 1250.5);
    assert.equal(parseCurrencyInput('100.5'), 100.5);
    assert.equal(parseCurrencyInput('1.000'), 1);
    assert.equal(parseCurrencyInput('1.000,00'), 1000);
    assert.equal(parseCurrencyInput('R$ 1.250,50'), 1250.5);
    assert.equal(parseCurrencyInput('R$\u00a01.250,50'), 1250.5);
    assert.equal(parseCurrencyInput('1,250.50'), 1250.5);
    assert.equal(parseCurrencyInput('1250,5'), 1250.5);
    assert.equal(parseCurrencyInput('1.250.000'), 1250000);
    assert.equal(parseCurrencyInput('1.000.000,25'), 1000000.25);
    assert.equal(parseCurrencyInput('-R$ 350,75'), -350.75);
    assert.equal(parseCurrencyInput(1250.5), 1250.5);
    assert.equal(parseCurrencyInput(0), 0);
  });

  it('retorna NaN para entradas inválidas, mal-agrupadas ou parciais', () => {
    assert.ok(Number.isNaN(parseCurrencyInput('')));
    assert.ok(Number.isNaN(parseCurrencyInput('abc')));
    assert.ok(Number.isNaN(parseCurrencyInput('12abc')));
    assert.ok(Number.isNaN(parseCurrencyInput('R$ ')));
    assert.ok(Number.isNaN(parseCurrencyInput('12..50')));
    assert.ok(Number.isNaN(parseCurrencyInput('1.25,50')));
    assert.ok(Number.isNaN(parseCurrencyInput('1,25.50')));
    assert.ok(Number.isNaN(parseCurrencyInput('1.250,')));
    assert.ok(Number.isNaN(parseCurrencyInput(null)));
    assert.ok(Number.isNaN(parseCurrencyInput(undefined)));
    assert.ok(Number.isNaN(parseCurrencyInput(NaN)));
  });
});

describe('formatCurrencyBRL', () => {
  it('formata valores numéricos e strings monetárias com espaço ASCII', () => {
    assert.equal(formatCurrencyBRL(1250.5), 'R$ 1.250,50');
    assert.equal(formatCurrencyBRL('1.250,50'), 'R$ 1.250,50');
    assert.equal(formatCurrencyBRL('1250.50'), 'R$ 1.250,50');
    assert.equal(formatCurrencyBRL(0), 'R$ 0,00');
    assert.equal(formatCurrencyBRL(-0), 'R$ 0,00');
    assert.equal(formatCurrencyBRL(null), 'R$ 0,00');
    assert.equal(formatCurrencyBRL(''), 'R$ 0,00');
    assert.equal(formatCurrencyBRL(-1250.5), '-R$ 1.250,50');
  });
});

describe('buildWhatsAppUrl', () => {
  it('normaliza telefones brasileiros, DDI 55, zeros à esquerda, zero pós-55 e DDD 55 (RS)', () => {
    assert.equal(buildWhatsAppUrl('74981084027'), 'https://wa.me/5574981084027');
    assert.equal(buildWhatsAppUrl('(74) 98108-4027'), 'https://wa.me/5574981084027');
    assert.equal(buildWhatsAppUrl('074981084027'), 'https://wa.me/5574981084027');
    assert.equal(buildWhatsAppUrl('5574981084027'), 'https://wa.me/5574981084027');
    assert.equal(buildWhatsAppUrl('+55 (074) 98108-4027'), 'https://wa.me/5574981084027');
    assert.equal(buildWhatsAppUrl('5533334444'), 'https://wa.me/555533334444');
    assert.equal(buildWhatsAppUrl('+55 (055) 3333-4444'), 'https://wa.me/555533334444');
  });

  it('codifica mensagem opcional e suporta link de compartilhamento sem telefone', () => {
    assert.equal(
      buildWhatsAppUrl('74981084027', 'Olá Dra. Lorena!'),
      'https://wa.me/5574981084027?text=Ol%C3%A1%20Dra.%20Lorena!'
    );
    assert.equal(
      buildWhatsAppUrl('', 'Artigo sobre saúde bucal'),
      'https://wa.me/?text=Artigo%20sobre%20sa%C3%BAde%20bucal'
    );
    assert.equal(buildWhatsAppUrl('', ''), '');
    assert.equal(buildWhatsAppUrl(null), '');
  });
});

describe('calcularIdadeLocal', () => {
  it('calcula idade exata em aniversário, véspera, dia seguinte e ano bissexto', () => {
    assert.equal(calcularIdadeLocal('1990-05-15', new Date(2026, 4, 15)), 36);
    assert.equal(calcularIdadeLocal('1990-05-15', new Date(2026, 4, 14)), 35);
    assert.equal(calcularIdadeLocal('1990-05-15', new Date(2026, 4, 16)), 36);
    assert.equal(calcularIdadeLocal('1990-05-15T00:00:00Z', new Date(2026, 4, 14)), 35);
    assert.equal(calcularIdadeLocal('1990-05-15T00:00:00Z', new Date(2026, 4, 15)), 36);
    assert.equal(calcularIdadeLocal('2000-02-29', new Date(2025, 1, 28)), 24);
    assert.equal(calcularIdadeLocal('2000-02-29', new Date(2025, 2, 1)), 25);
    assert.equal(calcularIdadeLocal('2000-02-29', new Date(2024, 1, 29)), 24);
  });

  it('retorna null para datas inválidas, inexistentes ou futuras', () => {
    assert.equal(calcularIdadeLocal('2026-02-30', new Date(2026, 5, 1)), null);
    assert.equal(calcularIdadeLocal('2026-02-29T12:00:00Z', new Date(2026, 5, 1)), null);
    assert.equal(calcularIdadeLocal('2026-04-31T12:00:00', new Date(2026, 5, 1)), null);
    assert.equal(calcularIdadeLocal('2030-01-01', new Date(2026, 5, 1)), null);
    assert.equal(calcularIdadeLocal('', new Date(2026, 5, 1)), null);
    assert.equal(calcularIdadeLocal(null, new Date(2026, 5, 1)), null);
    assert.equal(calcularIdadeLocal('1990-05-15', new Date('invalid')), null);
  });
});
