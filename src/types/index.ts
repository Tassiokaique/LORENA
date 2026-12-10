/**
 * Definições de Tipagem TypeScript para o Sistema Dra. Lorena Dourado
 * Alinhadas ao esquema oficial em `supabase/schema.sql`.
 * Stack: TypeScript + React + Tauri (Rust) + Supabase
 */

export interface AnamnesePergunta {
  id: string;
  texto: string;
  tipo: 'sim_nao_obs' | 'texto' | string;
  categoria: string;
  placeholderObs?: string;
}

export interface AnamneseRespostaItem {
  resposta?: 'sim' | 'nao' | string;
  observacao?: string;
}

export interface AnamnesePaciente {
  pacienteId: string;
  pacienteNome: string;
  dataCriacao?: string;
  dataAtualizacao: string;
  respostas: Record<string, AnamneseRespostaItem>;
  observacoesGerais?: string;
  alertaClinico?: string;
}

export interface Paciente {
  id: string;
  created_at?: string;
  nome: string;
  telefone?: string | null;
  cpf?: string | null;
  data_nascimento?: string | null;
  observacoes?: string | null;
  codigo_acesso: string; // Código de 4 a 6 dígitos para acesso mobile
  anamnese?: AnamnesePaciente | Record<string, unknown> | null;
  anamnese_atualizada_em?: string | null;
}

export interface Consulta {
  id: string;
  created_at?: string;
  paciente_id?: string | null;
  nome_paciente_avulso?: string | null;
  data: string; // YYYY-MM-DD
  horario: string; // HH:mm
  duracao_minutos?: number;
  procedimento: string;
  status: 'Solicitado' | 'Agendado' | 'Confirmado' | 'Atendido' | 'Cancelado' | 'Faltou';
  observacoes?: string | null;
  pacientes?: Partial<Paciente> | null;
  /** @deprecated Legado — preferir `pacientes` */
  paciente?: Paciente;
}

export interface TransacaoFinanceira {
  id: string;
  created_at?: string;
  descricao: string;
  valor: number;
  tipo: 'entrada' | 'saida';
  categoria: string;
  data: string;
  paciente_id?: string | null;
  parcela_atual?: number | null;
  total_parcelas?: number | null;
  pacientes?: Pick<Paciente, 'nome'> | null;
  isOffline?: boolean;
}

export type Transacao = TransacaoFinanceira;

export interface ProntuarioMidia {
  id: string;
  created_at?: string;
  paciente_id: string;
  tipo: 'foto' | 'video';
  categoria: 'Antes' | 'Depois' | 'Evolução' | 'Raio-X' | 'Outro' | 'Exame' | 'Evolucao' | string;
  url: string;
  titulo?: string | null;
  observacao?: string | null;
  /** @deprecated Legado — preferir `observacao` */
  descricao?: string | null;
  data_registro?: string;
}

export interface ConteudoInformativo {
  id: string;
  created_at?: string;
  titulo: string;
  resumo?: string | null;
  corpo: string;
  /** @deprecated Legado — preferir `corpo` */
  conteudo?: string;
  categoria: string;
  imagem_url?: string | null;
  publicado: boolean;
}

export interface ClinicaConfig {
  id: number;
  whatsapp_clinica?: string | null;
  senha_admin?: string;
}

export type TipoSessao = 'admin' | 'paciente' | 'visitante';

export interface SessaoUsuario {
  tipo: TipoSessao;
  paciente?: Paciente;
  isMaster?: boolean;
  nome?: string;
  cpf?: string;
  telefone?: string;
}

export interface PlatformInfo {
  isNativeDesktop: boolean;
  platform: string;
}

export interface MutacaoOffline {
  queueId?: string;
  tabela: string;
  operacao: 'insert' | 'update' | 'delete';
  payload?: Record<string, unknown>;
  filtro?: Record<string, unknown>;
  localId?: string;
  createdAt?: string;
}
