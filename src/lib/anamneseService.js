import { STORAGE_KEYS } from './constants.js';
import { supabase, isSupabaseConfigured } from './supabase.js';
import { secureStorage } from './secureStorage.js';

export const PERGUNTAS_PADRAO = [
  {
    id: 'anamnese-1',
    texto: 'Possui alguma alergia conhecida (ex: dipirona, penicilina, anti-inflamatórios, anestésicos, látex ou alimentos)?',
    tipo: 'sim_nao_obs',
    categoria: 'Alergias & Reações',
    placeholderObs: 'Descreva a qual substância e qual tipo de reação você apresenta...'
  },
  {
    id: 'anamnese-2',
    texto: 'Faz uso contínuo de algum medicamento atualmente?',
    tipo: 'sim_nao_obs',
    categoria: 'Medicamentos em Uso',
    placeholderObs: 'Informe os nomes das medicações e as dosagens, se souber...'
  },
  {
    id: 'anamnese-3',
    texto: 'Possui problemas cardiovasculares (pressão alta, histórico de infarto, arritmia, sopro cardíaco ou marcapasso)?',
    tipo: 'sim_nao_obs',
    categoria: 'Saúde Geral',
    placeholderObs: 'Especifique a condição cardíaca e se está controlada...'
  },
  {
    id: 'anamnese-4',
    texto: 'É diabético(a) ou possui alterações na taxa de glicose?',
    tipo: 'sim_nao_obs',
    categoria: 'Saúde Geral',
    placeholderObs: 'Informe se faz uso de insulina ou medicamentos orais e a última média de glicemia...'
  },
  {
    id: 'anamnese-5',
    texto: 'Apresenta facilidade para sangramento excessivo, hemorragia ou problemas de coagulação / cicatrização?',
    tipo: 'sim_nao_obs',
    categoria: 'Saúde Geral',
    placeholderObs: 'Descreva como ocorrem os sangramentos ou se toma anticoagulantes...'
  },
  {
    id: 'anamnese-6',
    texto: 'Já passou por cirurgias, internações hospitalares ou tratamentos médicos relevantes?',
    tipo: 'sim_nao_obs',
    categoria: 'Histórico Médico',
    placeholderObs: 'Informe quais procedimentos e quando foram realizados...'
  },
  {
    id: 'anamnese-7',
    texto: 'Possui problemas respiratórios (como asma, bronquite, sinusite crônica ou falta de ar)?',
    tipo: 'sim_nao_obs',
    categoria: 'Saúde Geral',
    placeholderObs: 'Usa bombinha ou medicação respiratória? Em quais situações?'
  },
  {
    id: 'anamnese-8',
    texto: 'Sente dores de cabeça frequentes, estalos ao abrir a boca ou hábito de ranger/apertar os dentes (bruxismo)?',
    tipo: 'sim_nao_obs',
    categoria: 'Saúde Bucal & ATM',
    placeholderObs: 'Descreva em quais momentos do dia ou se já usa placa de bruxismo...'
  },
  {
    id: 'anamnese-9',
    texto: 'Já teve alguma reação desagradável ou complicação com anestesia odontológica?',
    tipo: 'sim_nao_obs',
    categoria: 'Histórico Odontológico',
    placeholderObs: 'Conte-nos o que sentiu (ex: taquicardia, tontura, mal-estar)...'
  },
  {
    id: 'anamnese-10',
    texto: 'Fuma ou consome bebidas alcoólicas regularmente?',
    tipo: 'sim_nao_obs',
    categoria: 'Hábitos de Vida',
    placeholderObs: 'Informe frequência média aproximada...'
  },
  {
    id: 'anamnese-11',
    texto: 'Está gestante ou em fase de amamentação?',
    tipo: 'sim_nao_obs',
    categoria: 'Informação Específica',
    placeholderObs: 'Quantas semanas de gestação ou tempo de amamentação?'
  },
  {
    id: 'anamnese-12',
    texto: 'Qual é o principal motivo ou desejo para sua consulta odontológica com a Dra. Lorena Dourado hoje?',
    tipo: 'texto',
    categoria: 'Queixa Principal',
    placeholderObs: 'Ex: dor em dente específico, avaliação preventiva, limpeza, clareamento, estética do sorriso...'
  }
];

export const ALERTA_CLINICO_MAP = Object.freeze({
  'anamnese-1': 'ALERGIA',
  'anamnese-2': 'MEDICAÇÃO CONTÍNUA',
  'anamnese-3': 'CARDIOVASCULAR',
  'anamnese-4': 'DIABETES',
  'anamnese-5': 'COAGULAÇÃO/SANGRAMENTO',
  'anamnese-9': 'REAÇÃO A ANESTESIA',
  'anamnese-11': 'GESTANTE/LACTANTE',
});

function isNetworkOnline() {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function canUseRemote(client) {
  return Boolean(client && (client !== supabase || isSupabaseConfigured) && isNetworkOnline());
}

function clonarPerguntasPadrao() {
  return PERGUNTAS_PADRAO.map((item) => ({ ...item }));
}

function lerPerguntasCacheLocal() {
  const cached = secureStorage.getItem(STORAGE_KEYS.ANAMNESE_PERGUNTAS, null);
  if (Array.isArray(cached) && cached.length > 0) {
    return cached;
  }
  return null;
}

function salvarPerguntasCacheLocal(perguntas) {
  secureStorage.setItem(STORAGE_KEYS.ANAMNESE_PERGUNTAS, perguntas);
}

async function upsertConteudoInterno(client, { categoria, resumoEq = null }, payload) {
  let selectQuery = client
    .from('conteudos')
    .select('id')
    .eq('categoria', categoria);

  if (resumoEq !== null && resumoEq !== undefined) {
    selectQuery = selectQuery.eq('resumo', resumoEq);
  }

  const { data: existentes, error: selectError } = await selectQuery.limit(1);
  if (selectError) throw selectError;

  if (Array.isArray(existentes) && existentes.length > 0) {
    const { error: updateError } = await client
      .from('conteudos')
      .update(payload)
      .eq('id', existentes[0].id);
    if (updateError) throw updateError;
    return;
  }

  const { error: insertError } = await client
    .from('conteudos')
    .insert([payload]);
  if (insertError) throw insertError;
}

/**
 * Busca a lista de perguntas ativas configuradas pela dentista.
 * Carrega do Supabase ou recorre ao cache seguro local/padrão.
 */
export async function getPerguntasAnamnese(client = supabase) {
  if (canUseRemote(client)) {
    try {
      const { data, error } = await client
        .from('conteudos')
        .select('*')
        .eq('categoria', 'Config_Anamnese')
        .limit(1);

      if (error) {
        console.warn('Erro ao carregar perguntas da anamnese do Supabase:', error);
      } else if (data && data.length > 0 && data[0].corpo) {
        const parsed = JSON.parse(data[0].corpo);
        if (Array.isArray(parsed) && parsed.length > 0) {
          salvarPerguntasCacheLocal(parsed);
          return parsed;
        }
      }
    } catch (err) {
      console.warn('Falha ao processar perguntas da anamnese do Supabase:', err);
    }
  }

  const cached = lerPerguntasCacheLocal();
  if (cached) return cached;

  return clonarPerguntasPadrao();
}

/**
 * Salva a lista de perguntas configurada pela Dra. Lorena no cache seguro e sincroniza com o Supabase.
 */
export async function salvarPerguntasAnamnese(perguntas, client = supabase) {
  if (!Array.isArray(perguntas)) {
    throw new Error('Lista de perguntas inválida.');
  }

  salvarPerguntasCacheLocal(perguntas);

  if (canUseRemote(client)) {
    const payload = {
      titulo: 'Questionário de Anamnese Oficial',
      categoria: 'Config_Anamnese',
      resumo: `${perguntas.length} perguntas cadastradas`,
      corpo: JSON.stringify(perguntas),
      publicado: false,
    };
    await upsertConteudoInterno(client, { categoria: 'Config_Anamnese' }, payload);
  }

  return true;
}

/**
 * Gera um resumo executivo de alertas clínicos com base nas respostas da anamnese
 * para exibição prioritária no prontuário, agenda e lista de pacientes.
 */
export function gerarResumoAlertaClinico(respostas) {
  if (!respostas || typeof respostas !== 'object') return '';

  const alertas = [];

  for (const [key, label] of Object.entries(ALERTA_CLINICO_MAP)) {
    const item = respostas[key];
    if (item?.resposta === 'sim') {
      const obs = typeof item.observacao === 'string' ? item.observacao.trim() : '';
      alertas.push(obs ? `${label}: ${obs}` : label);
    }
  }

  for (const key of Object.keys(respostas)) {
    if (key in ALERTA_CLINICO_MAP || key === 'anamnese-12') continue;
    const item = respostas[key];
    if (item?.resposta === 'sim') {
      const obs = typeof item.observacao === 'string' ? item.observacao.trim() : '';
      if (obs) {
        alertas.push(obs);
      }
    }
  }

  if (alertas.length === 0) return '';
  return `⚠️ [ALERTA CLÍNICO] ${alertas.join(' • ')}`;
}

/**
 * Busca a anamnese respondida por um paciente específico.
 * Prioriza a coluna direta 'anamnese' na tabela 'pacientes', recorre a 'conteudos' e ao cache seguro.
 */
export async function getAnamnesePaciente(pacienteId, client = supabase) {
  if (!pacienteId) return null;

  const idString = String(pacienteId);

  if (canUseRemote(client)) {
    try {
      if (!idString.startsWith('offline-')) {
        const { data: pacData, error: pacError } = await client
          .from('pacientes')
          .select('anamnese, observacoes')
          .eq('id', idString)
          .maybeSingle();

        if (pacError) {
          console.warn('Erro ao consultar anamnese na tabela pacientes:', pacError);
        } else if (pacData?.anamnese) {
          secureStorage.setItem(STORAGE_KEYS.ANAMNESE_PREFIX + idString, pacData.anamnese);
          return pacData.anamnese;
        }
      }

      const { data, error } = await client
        .from('conteudos')
        .select('*')
        .eq('categoria', 'Anamnese_Paciente')
        .eq('resumo', idString)
        .order('created_at', { ascending: false })
        .limit(1);

      if (error) {
        console.warn('Erro ao consultar anamnese na tabela conteudos:', error);
      } else if (data && data.length > 0 && data[0].corpo) {
        const parsed = JSON.parse(data[0].corpo);
        secureStorage.setItem(STORAGE_KEYS.ANAMNESE_PREFIX + idString, parsed);
        return parsed;
      }
    } catch (err) {
      console.warn('Erro ao consultar anamnese no Supabase:', err);
    }
  }

  return secureStorage.getItem(STORAGE_KEYS.ANAMNESE_PREFIX + idString, null);
}

/**
 * Monta o payload estruturado da anamnese preservando `dataCriacao`.
 */
export function montarDadosAnamnese({
  pacienteId,
  pacienteNome,
  respostas,
  observacoesGerais = '',
  existente = null,
  agora = new Date().toISOString(),
}) {
  const idString = String(pacienteId);
  const resumoAlerta = gerarResumoAlertaClinico(respostas);

  return {
    pacienteId: idString,
    pacienteNome: pacienteNome || 'Paciente',
    dataCriacao: existente?.dataCriacao || agora,
    dataAtualizacao: agora,
    respostas: respostas || {},
    observacoesGerais: observacoesGerais || '',
    alertaClinico: resumoAlerta,
  };
}

/**
 * Atualiza o cache criptografado local da anamnese e do cadastro de pacientes em memória/storage.
 */
export function atualizarCacheLocalAnamnese(idString, dadosAnamnese, agora) {
  secureStorage.setItem(STORAGE_KEYS.ANAMNESE_PREFIX + idString, dadosAnamnese);

  const cachePacientes = secureStorage.getItem(STORAGE_KEYS.PACIENTES_CACHE, null);
  if (Array.isArray(cachePacientes)) {
    const idx = cachePacientes.findIndex((p) => String(p.id) === idString);
    if (idx !== -1) {
      cachePacientes[idx].anamnese = dadosAnamnese;
      cachePacientes[idx].anamnese_atualizada_em = agora;
      if (dadosAnamnese.alertaClinico) {
        cachePacientes[idx].observacoes = dadosAnamnese.alertaClinico;
      }
      secureStorage.setItem(STORAGE_KEYS.PACIENTES_CACHE, cachePacientes);
    }
  }
}

function obterCodigoPacienteSessao(idString) {
  const sessao = secureStorage.getItem(STORAGE_KEYS.SESSAO, null);
  if (
    sessao?.tipo === 'paciente' &&
    String(sessao?.paciente?.id || '') === idString &&
    sessao?.paciente?.codigo_acesso
  ) {
    return String(sessao.paciente.codigo_acesso).trim() || null;
  }
  return null;
}

/**
 * Sincroniza a anamnese no Supabase via RPC seguro `salvar_anamnese_paciente`,
 * propagando rejeições explícitas (`ok: false` / rate-limit) e erros de fallback.
 */
export async function sincronizarAnamneseSupabase(client, idString, dadosAnamnese, pCodigo = null) {
  const backupPayload = {
    titulo: `Anamnese - ${dadosAnamnese.pacienteNome || 'Paciente'}`,
    categoria: 'Anamnese_Paciente',
    resumo: idString,
    corpo: JSON.stringify(dadosAnamnese),
    publicado: false,
  };

  if (!idString.startsWith('offline-')) {
    const { data: rpcData, error: rpcError } = await client.rpc('salvar_anamnese_paciente', {
      p_paciente_id: idString,
      p_respostas: dadosAnamnese.respostas,
      p_observacoes_gerais: dadosAnamnese.observacoesGerais,
      p_resumo_alerta: dadosAnamnese.alertaClinico,
      p_codigo: pCodigo || null,
    });

    if (rpcData && typeof rpcData === 'object' && rpcData.ok === false) {
      const erroAuth = new Error(
        rpcData.erro || rpcData.mensagem || 'Acesso não autorizado para alterar a anamnese deste paciente.'
      );
      erroAuth.bloqueado = Boolean(rpcData.bloqueado);
      erroAuth.segundosRestantes = Number(rpcData.segundos_restantes || 0);
      throw erroAuth;
    }

    if (!rpcError) {
      return rpcData?.dados || dadosAnamnese;
    }

    console.warn('RPC salvar_anamnese_paciente retornou erro, tentando fallback direto:', rpcError);

    const { error: directError } = await client
      .from('pacientes')
      .update({
        anamnese: dadosAnamnese,
        anamnese_atualizada_em: dadosAnamnese.dataAtualizacao,
        ...(dadosAnamnese.alertaClinico ? { observacoes: dadosAnamnese.alertaClinico } : {}),
      })
      .eq('id', idString);

    let conteudoError = null;
    try {
      await upsertConteudoInterno(
        client,
        { categoria: 'Anamnese_Paciente', resumoEq: idString },
        backupPayload
      );
    } catch (err) {
      conteudoError = err;
    }

    if (directError && conteudoError) {
      throw new Error(
        directError.message || conteudoError.message || rpcError.message || 'Falha ao sincronizar anamnese.'
      );
    }

    if (directError) {
      throw new Error(directError.message || rpcError.message || 'Falha ao atualizar anamnese do paciente.');
    }

    return dadosAnamnese;
  }

  await upsertConteudoInterno(
    client,
    { categoria: 'Anamnese_Paciente', resumoEq: idString },
    backupPayload
  );
  return dadosAnamnese;
}

/**
 * Salva ou atualiza a anamnese de um paciente, gravando no cache seguro e sincronizando com a ficha oficial.
 */
export async function salvarAnamnesePaciente(
  pacienteId,
  pacienteNome,
  respostas,
  observacoesGerais = '',
  client = supabase
) {
  if (!pacienteId) throw new Error('ID do paciente obrigatório');

  const idString = String(pacienteId);
  const agora = new Date().toISOString();
  const existente = await getAnamnesePaciente(pacienteId, client);

  const dadosAnamnese = montarDadosAnamnese({
    pacienteId: idString,
    pacienteNome,
    respostas,
    observacoesGerais,
    existente,
    agora,
  });

  atualizarCacheLocalAnamnese(idString, dadosAnamnese, agora);

  if (canUseRemote(client)) {
    const codigoPaciente = obterCodigoPacienteSessao(idString);
    return await sincronizarAnamneseSupabase(client, idString, dadosAnamnese, codigoPaciente);
  }

  return dadosAnamnese;
}
