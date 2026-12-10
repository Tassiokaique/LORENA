/**
 * Constantes centralizadas do sistema OdontoManager — Dra. Lorena Dourado.
 * Segura para importação tanto no navegador (Vite `import.meta.env`) quanto em Node (`node --test`).
 */

const ENV =
  typeof import.meta !== 'undefined' && import.meta && import.meta.env
    ? import.meta.env
    : {};

/** Telefone padrão da clínica (WhatsApp) caso não configurado no banco ou env. */
export const CLINIC_WHATSAPP_DEFAULT =
  ENV.VITE_CLINIC_WHATSAPP || '74981084027';

/** CPF padrão de fallback para acesso master administrativo quando configurado. */
export const MASTER_ADMIN_CPF =
  ENV.VITE_MASTER_CPF || '05493992590';

/** Chaves de armazenamento local (localStorage / secureStorage / sessionStorage). */
export const STORAGE_KEYS = Object.freeze({
  SESSAO: 'odontomanager_sessao_v1',
  ADMIN_TOKEN: 'odontomanager_admin_session_token_v1',
  ADMIN_PWD: 'odontomanager_admin_pwd',
  ADMIN_HASH: 'odontomanager_admin_hash',
  PACIENTES_CACHE: 'odontomanager_pacientes_cache_v1',
  TRANSACOES_CACHE: 'odontomanager_transacoes_cache_v1',
  TRANSACOES_QUEUE: 'odontomanager_sync_queue_v1',
  DEVICE_ENTROPY: '__odonto_device_entropy__',
  RATE_LIMIT_PREFIX: 'odontomanager_login_ratelimit_v1',
  AGENDA_CACHE: 'odontomanager_agenda_cache_v1',
  CONTEUDOS_CACHE: 'odontomanager_conteudos_cache_v1',
  ANAMNESE_PERGUNTAS: 'odontomanager_perguntas_anamnese_v1',
  ANAMNESE_PREFIX: 'odontomanager_anamnese_',
  MIDIAS_PREFIX: 'odontomanager_midias_',
  PERFIL_DRA_LORENA: 'odontomanager_perfil_dra_lorena_v1',
  PORTFOLIO_DELETADOS: 'odontomanager_portfolio_deletados',
  DESKTOP_REMEMBER: 'odontomanager_desktop_remember',
});

/** Categorias internas da tabela `conteudos` que não devem aparecer no mural público de artigos. */
export const CONTEUDOS_CATEGORIAS_INTERNAS = Object.freeze([
  'Anamnese_Paciente',
  'Config_Anamnese',
  'Perfil_Quem_Sou_Eu',
]);

/** Bucket privado e prefixos de armazenamento no Supabase Storage. */
export const STORAGE_BUCKET_PRONTUARIOS = 'prontuarios';
export const STORAGE_PUBLIC_PREFIX = 'public/';
export const STORAGE_CONTEUDOS_PREFIX = 'conteudos/';
