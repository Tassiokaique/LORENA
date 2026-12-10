-- ============================================================================
-- SCRIPT INCREMENTAL DE MIGRAÇÃO & ENDURECIMENTO DE SEGURANÇA (RLS HARDENING)
-- CLÍNICA ODONTOLÓGICA DRA. LORENA DOURADO
--
-- ORDEM DE EXECUÇÃO RECOMENDADA:
-- 1. Em bancos novos ou para atualizar funções/RPCs/políticas RLS canônicas:
--    execute primeiro `supabase/schema.sql`.
-- 2. Para migrar e higienizar bancos legados já existentes (colunas antigas,
--    senhas em texto puro, remoção de políticas permissivas antigas e limpeza
--    de registros internos em `conteudos`), execute este script idempotente
--    (`supabase/harden_security.sql`).
--
-- Este arquivo NÃO duplica definições de funções nem políticas de `schema.sql`.
-- ============================================================================

-- 1. EXTENSÃO CRIPTOGRÁFICA
create extension if not exists "pgcrypto";

-- 2. MIGRAÇÃO IDEMPOTENTE DE COLUNAS, CONSTRAINTS & TABELA DE RATE LIMITING
alter table public.pacientes
  add column if not exists codigo_acesso text default lpad(floor(random() * 1000000)::text, 6, '0'),
  add column if not exists anamnese jsonb,
  add column if not exists anamnese_atualizada_em timestamp with time zone;

alter table public.transacoes
  add column if not exists paciente_id uuid references public.pacientes(id) on delete set null;

alter table public.consultas drop constraint if exists consultas_status_check;
alter table public.consultas add constraint consultas_status_check
  check (status in ('Solicitado', 'Agendado', 'Confirmado', 'Atendido', 'Cancelado', 'Faltou'));

create table if not exists public.login_tentativas (
  identificador text primary key,
  tentativas int not null default 1,
  bloqueado_ate timestamptz,
  ultimo_erro timestamptz default now()
);

create table if not exists public.sessoes_admin (
  token text primary key,
  created_at timestamptz not null default now(),
  expira_em timestamptz not null default (now() + interval '12 hours')
);

alter table public.sessoes_admin enable row level security;

-- 3. HIGIENIZAÇÃO DE CREDENCIAIS E CONTEÚDOS INTERNOS
-- Converte senha administrativa legada em texto puro para SHA-256 (ignora SHA-256 64-hex e bcrypt $2*)
update public.clinica_config
set senha_admin = encode(digest(trim(senha_admin), 'sha256'), 'hex')
where id = 1
  and senha_admin is not null
  and length(trim(senha_admin)) > 0
  and senha_admin !~* '^[0-9a-f]{64}$'
  and senha_admin not like '$2%';

-- Garante que categorias internas nunca sejam expostas no mural público
update public.conteudos
set publicado = false
where categoria in ('Anamnese_Paciente', 'Config_Anamnese', 'Solicitacao_PIN')
  and publicado is distinct from false;

-- 4. HABILITAÇÃO DE RLS & BLOQUEIO DE PRIVILÉGIOS SENSÍVEIS
alter table public.transacoes enable row level security;
alter table public.pacientes enable row level security;
alter table public.prontuario_midias enable row level security;
alter table public.consultas enable row level security;
alter table public.conteudos enable row level security;
alter table public.clinica_config enable row level security;
alter table public.login_tentativas enable row level security;

revoke all on public.login_tentativas from anon, authenticated;

-- Revoga leitura da coluna sensível `senha_admin` para anon e authenticated
revoke select on public.clinica_config from anon, authenticated;
grant select (id, whatsapp_clinica) on public.clinica_config to anon, authenticated;

-- 5. REMOÇÃO DE POLÍTICAS PERMISSIVAS LEGADAS E POLÍTICAS ANTERIORES SUPEREXPOSTAS
drop policy if exists "Permitir acesso completo para dev" on public.transacoes;
drop policy if exists "Permitir acesso completo a pacientes" on public.pacientes;
drop policy if exists "Paciente consulta seu cadastro por codigo" on public.pacientes;
drop policy if exists "Permitir acesso completo a prontuario_midias" on public.prontuario_midias;
drop policy if exists "Permitir acesso completo a consultas" on public.consultas;
drop policy if exists "Permitir acesso completo a conteudos" on public.conteudos;
drop policy if exists "Publico visualiza artigos informativos" on public.conteudos;
drop policy if exists "Paciente envia sua propria anamnese" on public.conteudos;
drop policy if exists "Paciente atualiza sua propria anamnese" on public.conteudos;
drop policy if exists "Permitir acesso clinica_config" on public.clinica_config;
drop policy if exists "Acesso livre aos arquivos de prontuário" on storage.objects;
drop policy if exists "Leitura publica de arquivos de prontuario" on storage.objects;
drop policy if exists "Admin gerencia upload e remocao de arquivos" on storage.objects;

-- 6. GARANTIA DO BUCKET PRIVADO 'prontuarios'
insert into storage.buckets (id, name, public)
values ('prontuarios', 'prontuarios', false)
on conflict (id) do update set public = false;
