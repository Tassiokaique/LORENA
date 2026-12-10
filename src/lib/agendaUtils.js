import { getLocalDateISO } from './formatters.js';

const DIAS_SEMANA_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function parseISOToLocalDate(dataISO) {
  if (typeof dataISO === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataISO.trim());
    if (match) {
      const ano = Number(match[1]);
      const mes = Number(match[2]);
      const dia = Number(match[3]);
      const d = new Date(ano, mes - 1, dia);
      if (d.getFullYear() === ano && d.getMonth() === mes - 1 && d.getDate() === dia) {
        return d;
      }
    }
  }
  const hoje = new Date();
  return new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
}

/**
 * Retorna os 7 dias (segunda a domingo) da semana contendo `dataISO`.
 *
 * @param {string} dataISO
 * @param {string} [hojeISO=getLocalDateISO()]
 * @returns {Array<{ iso: string, diaSemanaCurto: string, diaNumero: number, isHoje: boolean, isSelecionada: boolean }>}
 */
export function obterSemanaDaData(dataISO, hojeISO = getLocalDateISO()) {
  const base = parseISOToLocalDate(dataISO);
  const selecionadaISO = getLocalDateISO(base);
  const offsetParaSegunda = (base.getDay() + 6) % 7;

  const segunda = new Date(base.getFullYear(), base.getMonth(), base.getDate() - offsetParaSegunda);
  const dias = [];

  for (let i = 0; i < 7; i += 1) {
    const d = new Date(segunda.getFullYear(), segunda.getMonth(), segunda.getDate() + i);
    const iso = getLocalDateISO(d);
    dias.push({
      iso,
      diaSemanaCurto: DIAS_SEMANA_CURTOS[d.getDay()],
      diaNumero: d.getDate(),
      isHoje: iso === hojeISO,
      isSelecionada: iso === selecionadaISO,
    });
  }

  return dias;
}

/**
 * Formata o intervalo semanal retornado por `obterSemanaDaData` no padrão `"DD/MM a DD/MM/YYYY"`.
 *
 * @param {Array<{ iso: string }>} diasSemana
 * @returns {string}
 */
export function formatarIntervaloSemana(diasSemana) {
  if (!Array.isArray(diasSemana) || diasSemana.length === 0) return '';
  const primeiroISO = diasSemana[0]?.iso;
  const ultimoISO = diasSemana[diasSemana.length - 1]?.iso;
  if (!primeiroISO || !ultimoISO) return '';

  const [, mesIni, diaIni] = primeiroISO.split('-');
  const [anoFim, mesFim, diaFim] = ultimoISO.split('-');
  if (!diaIni || !mesIni || !anoFim || !mesFim || !diaFim) return '';

  return `${diaIni}/${mesIni} a ${diaFim}/${mesFim}/${anoFim}`;
}

/**
 * Converte string de horário `"HH:MM"` ou `"HH:MM:SS"` em minutos desde `00:00`.
 * Retorna `NaN` para valores inválidos.
 *
 * @param {string | null | undefined} horarioStr
 * @returns {number}
 */
export function horarioParaMinutos(horarioStr) {
  if (typeof horarioStr !== 'string') return NaN;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(horarioStr.trim());
  if (!match) return NaN;

  const horas = Number(match[1]);
  const minutos = Number(match[2]);
  if (!Number.isInteger(horas) || !Number.isInteger(minutos) || horas < 0 || horas > 23 || minutos < 0 || minutos > 59) {
    return NaN;
  }

  return horas * 60 + minutos;
}

/**
 * Detecta conflito de horário na mesma data ignorando agendamentos cancelados, faltas ou `ignoreId`.
 * Intervalos apenas encostados (ex.: 09:00-10:00 e 10:00-11:00) não constituem conflito.
 *
 * @param {Array<object>} consultas
 * @param {{ data: string, horario: string, duracao_minutos?: number, ignoreId?: string | number | null }} alvo
 * @returns {object | null}
 */
export function detectarConflitoHorario(
  consultas,
  { data, horario, duracao_minutos = 60, ignoreId = null } = {}
) {
  if (!Array.isArray(consultas) || !data) return null;
  const novoInicio = horarioParaMinutos(horario);
  if (!Number.isFinite(novoInicio)) return null;

  const duracaoNova = Number(duracao_minutos);
  const novaDuracao = Number.isFinite(duracaoNova) && duracaoNova > 0 ? duracaoNova : 60;
  const novoFim = novoInicio + novaDuracao;

  for (const item of consultas) {
    if (!item || typeof item !== 'object') continue;
    if (ignoreId !== null && ignoreId !== undefined && String(item.id) === String(ignoreId)) continue;
    if (item.data !== data) continue;
    if (item.status === 'Cancelado' || item.status === 'Faltou') continue;

    const existenteInicio = horarioParaMinutos(item.horario);
    if (!Number.isFinite(existenteInicio)) continue;

    const duracaoExistenteNum = Number(item.duracao_minutos);
    const duracaoExistente = Number.isFinite(duracaoExistenteNum) && duracaoExistenteNum > 0 ? duracaoExistenteNum : 60;
    const existenteFim = existenteInicio + duracaoExistente;

    if (novoInicio < existenteFim && existenteInicio < novoFim) {
      return item;
    }
  }

  return null;
}

/**
 * Agrupa consultas pelos dias informados em `diasISO` e ordena cada dia por horário crescente.
 *
 * @param {Array<object>} consultas
 * @param {Array<string>} diasISO
 * @returns {Record<string, Array<object>>}
 */
export function agruparConsultasPorDia(consultas, diasISO) {
  const mapa = {};
  if (!Array.isArray(diasISO)) return mapa;

  for (const iso of diasISO) {
    if (iso) mapa[iso] = [];
  }

  if (Array.isArray(consultas)) {
    for (const c of consultas) {
      if (!c || typeof c !== 'object' || !c.data) continue;
      if (Object.prototype.hasOwnProperty.call(mapa, c.data)) {
        mapa[c.data].push(c);
      }
    }
  }

  for (const iso of Object.keys(mapa)) {
    mapa[iso].sort((a, b) => String(a?.horario || '').localeCompare(String(b?.horario || '')));
  }

  return mapa;
}
