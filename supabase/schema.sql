-- OdontoManager - Esquema Completo & Políticas de Segurança em Nuvem (RLS)
-- Clínica Odontológica Dra. Lorena Dourado
-- Arquivo canônico: tabelas, funções SECURITY DEFINER, grants, RLS e Storage.
-- Para bancos legados, execute em conjunto com supabase/harden_security.sql.

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. ESTRUTURA DAS TABELAS
-- ============================================================================

-- 1.1 Transações Financeiras (Fluxo de Caixa)
create table if not exists public.transacoes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  descricao text not null,
  valor numeric(10, 2) not null check (valor > 0),
  tipo text not null check (tipo in ('entrada', 'saida')),
  categoria text default 'Outros',
  data date default current_date
);

-- 1.2 Pacientes
create table if not exists public.pacientes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  nome text not null,
  telefone text,
  cpf text,
  data_nascimento date,
  observacoes text,
  codigo_acesso text default lpad(floor(random() * 1000000)::text, 6, '0')
);

alter table public.pacientes
  add column if not exists codigo_acesso text default lpad(floor(random() * 1000000)::text, 6, '0'),
  add column if not exists anamnese jsonb,
  add column if not exists anamnese_atualizada_em timestamp with time zone;

alter table public.transacoes
  add column if not exists paciente_id uuid references public.pacientes(id) on delete set null;

-- 1.3 Prontuário Visual: Fotos e Vídeos Clínicos
create table if not exists public.prontuario_midias (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  tipo text not null check (tipo in ('foto', 'video')),
  categoria text default 'Evolução',
  titulo text,
  url text not null,
  data_registro date default current_date,
  observacao text
);

-- 1.4 Agenda de Consultas
create table if not exists public.consultas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  paciente_id uuid references public.pacientes(id) on delete set null,
  nome_paciente_avulso text,
  data date not null default current_date,
  horario time not null,
  duracao_minutos integer default 60,
  procedimento text not null,
  status text not null default 'Agendado',
  observacoes text
);

alter table public.consultas drop constraint if exists consultas_status_check;
alter table public.consultas add constraint consultas_status_check
  check (status in ('Solicitado', 'Agendado', 'Confirmado', 'Atendido', 'Cancelado', 'Faltou'));

-- 1.5 Mural de Conteúdos Informativos e Anamnese
create table if not exists public.conteudos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamp with time zone default now(),
  titulo text not null,
  categoria text default 'Dicas Gerais',
  resumo text,
  corpo text not null,
  imagem_url text,
  publicado boolean default true
);

-- 1.6 Configurações da Clínica (Hash criptográfico da senha administrativa)
create table if not exists public.clinica_config (
  id integer primary key default 1,
  senha_admin text not null default encode(digest('lorena2026', 'sha256'), 'hex'),
  whatsapp_clinica text default ''
);

insert into public.clinica_config (id, senha_admin)
values (1, encode(digest('lorena2026', 'sha256'), 'hex'))
on conflict (id) do nothing;

-- 1.7 Controle de Rate Limiting / Anti-Força Bruta
create table if not exists public.login_tentativas (
  identificador text primary key,
  tentativas int not null default 1,
  bloqueado_ate timestamptz,
  ultimo_erro timestamptz default now()
);

-- 1.8 Sessões Administrativas Temporárias (Tokens efêmeros em vez de senha em cabeçalhos)
create table if not exists public.sessoes_admin (
  token text primary key,
  created_at timestamptz not null default now(),
  expira_em timestamptz not null default (now() + interval '12 hours')
);

alter table public.sessoes_admin enable row level security;

-- ============================================================================
-- 2. FUNÇÕES DE SEGURANÇA E CONTROLE DE ACESSO (SECURITY DEFINER)
-- ============================================================================

-- 2.0 Helpers Internos de Rate Limiting, Normalização & Autorização (Privados)
create or replace function public._rl_segundos_restantes(p_identificador text)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_bloqueado_ate timestamptz;
begin
  if p_identificador is null or length(trim(p_identificador)) = 0 then
    return 0;
  end if;

  select bloqueado_ate into v_bloqueado_ate
  from public.login_tentativas
  where identificador = p_identificador;

  if v_bloqueado_ate is not null and v_bloqueado_ate > now() then
    return greatest(1, ceil(extract(epoch from (v_bloqueado_ate - now())))::int);
  end if;

  return 0;
end;
$$;

revoke all on function public._rl_segundos_restantes(text) from public, anon, authenticated;

create or replace function public._rl_registrar_falha(
  p_identificador text,
  p_max_tentativas int default 5,
  p_janela_minutos int default 15
)
returns int
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_bloqueado_ate timestamptz;
  v_janela interval;
begin
  if p_identificador is null or length(trim(p_identificador)) = 0 then
    return 0;
  end if;

  v_janela := make_interval(mins => greatest(1, p_janela_minutos));

  insert into public.login_tentativas (identificador, tentativas, bloqueado_ate, ultimo_erro)
  values (p_identificador, 1, null, now())
  on conflict (identificador) do update
  set tentativas = case
        when login_tentativas.ultimo_erro < now() - v_janela then 1
        else login_tentativas.tentativas + 1
      end,
      bloqueado_ate = case
        when (
          case
            when login_tentativas.ultimo_erro < now() - v_janela then 1
            else login_tentativas.tentativas + 1
          end
        ) >= greatest(1, p_max_tentativas)
        then now() + v_janela
        else null
      end,
      ultimo_erro = now()
  returning bloqueado_ate into v_bloqueado_ate;

  if v_bloqueado_ate is not null and v_bloqueado_ate > now() then
    return greatest(1, ceil(extract(epoch from (v_bloqueado_ate - now())))::int);
  end if;

  return 0;
end;
$$;

revoke all on function public._rl_registrar_falha(text, int, int) from public, anon, authenticated;

create or replace function public._rl_limpar(p_identificador text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_identificador is not null and length(trim(p_identificador)) > 0 then
    delete from public.login_tentativas where identificador = p_identificador;
  end if;
end;
$$;

revoke all on function public._rl_limpar(text) from public, anon, authenticated;

-- Normaliza telefone brasileiro removendo não-dígitos, zeros iniciais, DDI 55 e zero de tronco pós-55
-- sem remover o DDD 55 (RS) de números de 10 ou 11 dígitos.
create or replace function public._normalizar_telefone_br(p_raw text)
returns text
language plpgsql
immutable
set search_path = public, extensions
as $$
declare
  v_digits text;
begin
  v_digits := regexp_replace(coalesce(p_raw, ''), '\D', '', 'g');
  v_digits := regexp_replace(v_digits, '^0+', '');

  if length(v_digits) >= 12 and left(v_digits, 2) = '55' then
    v_digits := regexp_replace(substring(v_digits from 3), '^0+', '');
  end if;

  return v_digits;
end;
$$;

-- 2.1 Identificador de Administrador Autenticado
-- Aceita service_role, JWT com app_metadata.role = 'admin' ou cabeçalho x-admin-key validado.
-- NUNCA concede acesso admin apenas por auth.role() = 'authenticated'.
create or replace function public.is_admin()
returns boolean
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_headers json;
  v_token text;
  v_admin_pwd text;
begin
  if auth.role() = 'service_role'
     or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') = 'admin' then
    return true;
  end if;

  begin
    v_headers := current_setting('request.headers', true)::json;
    v_token := trim(coalesce(v_headers->>'x-admin-token', v_headers->>'x-admin-key', ''));

    if length(v_token) > 0 then
      -- 1. Verifica token temporário de sessão administrativa emitido por autenticar_admin_sessao
      if exists (
        select 1
        from public.sessoes_admin
        where token = v_token
          and expira_em > now()
      ) then
        return true;
      end if;

      -- 2. Fallback de transição: validação direta de credencial contra clinica_config.senha_admin
      select senha_admin into v_admin_pwd from public.clinica_config where id = 1;
      if v_admin_pwd is not null and length(trim(v_admin_pwd)) > 0 then
        -- 2.1 Validação por Hash SHA-256 (64 hex)
        if v_admin_pwd ~* '^[0-9a-f]{64}$' then
          return encode(digest(v_token, 'sha256'), 'hex') = lower(v_admin_pwd);
        -- 2.2 Validação por bcrypt
        elsif v_admin_pwd like '$2%' then
          return crypt(v_token, v_admin_pwd) = v_admin_pwd;
        -- 2.3 Transição de texto puro legado (somente se ainda não for hash)
        else
          return v_token = v_admin_pwd;
        end if;
      end if;
    end if;
  exception when others then
    return false;
  end;

  return false;
end;
$$;

-- 2.2 Verificação de Titularidade do Paciente via Cabeçalhos da Requisição
create or replace function public.is_paciente_owner(p_paciente_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_headers json;
  v_pid text;
  v_cod text;
begin
  if p_paciente_id is null then
    return false;
  end if;

  begin
    v_headers := current_setting('request.headers', true)::json;
    v_pid := trim(coalesce(v_headers->>'x-paciente-id', ''));
    v_cod := trim(coalesce(v_headers->>'x-paciente-codigo', ''));

    if v_pid !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      return false;
    end if;

    if length(v_cod) < 4 then
      return false;
    end if;

    if v_pid::uuid <> p_paciente_id then
      return false;
    end if;

    return exists (
      select 1
      from public.pacientes
      where id = p_paciente_id
        and codigo_acesso = v_cod
    );
  exception when others then
    return false;
  end;
end;
$$;

-- 2.3 Verificação de Titularidade para Pasta de Storage (<paciente_id>/...)
create or replace function public.is_paciente_owner_folder(p_folder text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
begin
  if p_folder is null or p_folder !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  return public.is_paciente_owner(p_folder::uuid);
end;
$$;

-- 2.3B Helper Interno de Autorização + Rate Limiting para RPCs do Paciente
create or replace function public._autorizar_paciente_rpc(
  p_paciente_id uuid,
  p_codigo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_rl_key text;
  v_seg int;
  v_cod text;
begin
  if public.is_admin() or public.is_paciente_owner(p_paciente_id) then
    return jsonb_build_object(
      'autorizado', true,
      'bloqueado_previamente', false,
      'bloqueado', false,
      'segundos_restantes', 0
    );
  end if;

  if p_paciente_id is null then
    return jsonb_build_object(
      'autorizado', false,
      'bloqueado_previamente', false,
      'bloqueado', false,
      'segundos_restantes', 0
    );
  end if;

  v_rl_key := 'pin_rpc:' || p_paciente_id::text;
  v_seg := public._rl_segundos_restantes(v_rl_key);
  if v_seg > 0 then
    return jsonb_build_object(
      'autorizado', false,
      'bloqueado_previamente', true,
      'bloqueado', true,
      'segundos_restantes', v_seg
    );
  end if;

  v_cod := trim(coalesce(p_codigo, ''));
  if length(v_cod) >= 4 and exists (
    select 1
    from public.pacientes
    where id = p_paciente_id
      and codigo_acesso = v_cod
  ) then
    perform public._rl_limpar(v_rl_key);
    return jsonb_build_object(
      'autorizado', true,
      'bloqueado_previamente', false,
      'bloqueado', false,
      'segundos_restantes', 0
    );
  end if;

  v_seg := public._rl_registrar_falha(v_rl_key, 5, 15);
  return jsonb_build_object(
    'autorizado', false,
    'bloqueado_previamente', false,
    'bloqueado', v_seg > 0,
    'segundos_restantes', v_seg
  );
end;
$$;

revoke all on function public._autorizar_paciente_rpc(uuid, text) from public, anon, authenticated;

-- 2.4 Verificação Segura de Senha Administrativa (Sem expor a senha ao cliente, com Rate Limiting)
create or replace function public.verificar_senha_admin(p_senha text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_senha text;
  v_correta text;
  v_seg int;
  v_valida boolean := false;
begin
  v_seg := public._rl_segundos_restantes('admin:auth');
  if v_seg > 0 then
    raise exception 'Muitas tentativas incorretas. Acesso administrativo bloqueado temporariamente. Tente novamente em % segundos.', v_seg
      using errcode = 'P0001';
  end if;

  v_senha := trim(coalesce(p_senha, ''));
  if length(v_senha) = 0 then
    perform public._rl_registrar_falha('admin:auth', 5, 15);
    return false;
  end if;

  select senha_admin into v_correta from public.clinica_config where id = 1;
  if v_correta is null or length(trim(v_correta)) = 0 then
    perform public._rl_registrar_falha('admin:auth', 5, 15);
    return false;
  end if;

  -- 1. Hash SHA-256 (64 hex)
  if v_correta ~* '^[0-9a-f]{64}$' then
    v_valida := encode(digest(v_senha, 'sha256'), 'hex') = lower(v_correta);
  -- 2. Hash bcrypt
  elsif v_correta like '$2%' then
    v_valida := crypt(v_senha, v_correta) = v_correta;
  -- 3. Migração automática estrita para senha legada ainda não hasheada
  else
    if v_senha = v_correta then
      update public.clinica_config
      set senha_admin = encode(digest(v_senha, 'sha256'), 'hex')
      where id = 1;
      v_valida := true;
    else
      v_valida := false;
    end if;
  end if;

  if v_valida then
    perform public._rl_limpar('admin:auth');
    return true;
  end if;

  perform public._rl_registrar_falha('admin:auth', 5, 15);
  return false;
end;
$$;

grant execute on function public.verificar_senha_admin(text) to anon, authenticated;

-- 2.4B Autenticação Administrativa com Token de Sessão Temporário (12h) e Rate Limiting
create or replace function public.autenticar_admin_sessao(p_senha text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_seg int;
  v_valida boolean;
  v_token text;
  v_expira timestamptz;
begin
  v_seg := public._rl_segundos_restantes('admin:auth');
  if v_seg > 0 then
    return jsonb_build_object(
      'ok', false,
      'bloqueado', true,
      'segundos_restantes', v_seg
    );
  end if;

  v_valida := public.verificar_senha_admin(p_senha);
  if not coalesce(v_valida, false) then
    v_seg := public._rl_segundos_restantes('admin:auth');
    return jsonb_build_object(
      'ok', false,
      'bloqueado', v_seg > 0,
      'segundos_restantes', v_seg
    );
  end if;

  delete from public.sessoes_admin where expira_em <= now();

  v_token := encode(gen_random_bytes(32), 'hex');
  v_expira := now() + interval '12 hours';

  insert into public.sessoes_admin (token, expira_em)
  values (v_token, v_expira);

  return jsonb_build_object(
    'ok', true,
    'token', v_token,
    'expira_em', v_expira
  );
end;
$$;

grant execute on function public.autenticar_admin_sessao(text) to anon, authenticated;

create or replace function public.encerrar_sessao_admin()
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_headers json;
  v_token text;
begin
  v_headers := current_setting('request.headers', true)::json;
  v_token := trim(coalesce(v_headers->>'x-admin-token', v_headers->>'x-admin-key', ''));
  if length(v_token) > 0 then
    delete from public.sessoes_admin where token = v_token;
  end if;
exception when others then
  null;
end;
$$;

grant execute on function public.encerrar_sessao_admin() to anon, authenticated;

-- 2.5 Alteração Segura de Senha Administrativa com Hashing Obrigatório e Rate Limiting
create or replace function public.alterar_senha_admin(p_senha_atual text, p_nova_senha text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_valida boolean;
  v_nova text;
  v_seg int;
begin
  v_seg := public._rl_segundos_restantes('admin:auth');
  if v_seg > 0 then
    raise exception 'Muitas tentativas incorretas. Acesso administrativo bloqueado temporariamente. Tente novamente em % segundos.', v_seg
      using errcode = 'P0001';
  end if;

  v_valida := public.verificar_senha_admin(p_senha_atual);
  if not v_valida then
    return false;
  end if;

  v_nova := trim(coalesce(p_nova_senha, ''));
  if length(v_nova) < 6 then
    return false;
  end if;

  insert into public.clinica_config (id, senha_admin)
  values (1, encode(digest(v_nova, 'sha256'), 'hex'))
  on conflict (id) do update
  set senha_admin = excluded.senha_admin;

  return true;
end;
$$;

grant execute on function public.alterar_senha_admin(text, text) to anon, authenticated;

-- 2.6 Identificação Segura de Paciente e Rate Limiting (CVSS 7.5 - Anti-Força Bruta)
create or replace function public.identificar_paciente(p_identificador text, p_codigo text)
returns setof public.pacientes
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id_digits text;
  v_id_norm text;
  v_rl_key text;
  v_cod_limpo text;
  v_seg int;
  v_minutos_restantes int;
  v_paciente public.pacientes%rowtype;
begin
  v_id_digits := regexp_replace(coalesce(p_identificador, ''), '\D', '', 'g');
  v_id_norm := public._normalizar_telefone_br(p_identificador);
  v_cod_limpo := trim(coalesce(p_codigo, ''));

  if length(v_cod_limpo) < 4 or (length(v_id_norm) < 10 and length(v_id_digits) <> 11) then
    return;
  end if;

  v_rl_key := 'login:' || coalesce(nullif(v_id_norm, ''), v_id_digits);

  -- 1. Rate Limiting: Verifica se o identificador está em período de bloqueio temporário
  v_seg := public._rl_segundos_restantes(v_rl_key);
  if v_seg > 0 then
    v_minutos_restantes := greatest(1, ceil(v_seg / 60.0)::int);
    raise exception 'Muitas tentativas incorretas. Conta bloqueada temporariamente por segurança. Tente novamente em % minutos.', v_minutos_restantes
      using errcode = 'P0001';
  end if;

  -- 2. Tenta autenticar o paciente por telefone canônico (>= 10 dígitos) ou CPF exato (11 dígitos) + PIN
  select * into v_paciente
  from public.pacientes
  where codigo_acesso = v_cod_limpo
    and (
      (length(v_id_norm) >= 10 and public._normalizar_telefone_br(telefone) = v_id_norm)
      or (length(v_id_digits) = 11 and regexp_replace(coalesce(cpf, ''), '\D', '', 'g') = v_id_digits)
    )
  order by created_at asc, id asc
  limit 1;

  -- 3. Caso não encontre: contabiliza tentativa falha e aciona bloqueio após 5 tentativas
  if v_paciente.id is null then
    perform public._rl_registrar_falha(v_rl_key, 5, 15);
    return;
  end if;

  -- 4. Sucesso: remove o histórico de erros e retorna o paciente autenticado
  perform public._rl_limpar(v_rl_key);
  return next v_paciente;
  return;
end;
$$;

grant execute on function public.identificar_paciente(text, text) to anon, authenticated;

-- 2.7 Solicitação Segura de Reenvio de PIN do Paciente (Sem vazamento de PII e com Rate Limiting/Deduplicação)
create or replace function public.solicitar_reenvio_pin(p_identificador text)
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_id_digits text;
  v_id_norm text;
  v_rl_key text;
  v_seg int;
  v_paciente public.pacientes%rowtype;
  v_whatsapp_clinica text;
begin
  v_id_digits := regexp_replace(coalesce(p_identificador, ''), '\D', '', 'g');
  v_id_norm := public._normalizar_telefone_br(p_identificador);

  if length(v_id_norm) < 10 and length(v_id_digits) <> 11 then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', false,
      'segundos_restantes', 0,
      'erro', 'Informe um telefone válido com DDD ou CPF completo.',
      'mensagem', 'Informe um telefone válido com DDD ou CPF completo.'
    );
  end if;

  v_rl_key := 'pin_resend:' || coalesce(nullif(v_id_norm, ''), v_id_digits);
  v_seg := public._rl_segundos_restantes(v_rl_key);
  if v_seg > 0 then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', true,
      'segundos_restantes', v_seg,
      'erro', 'Muitas solicitações seguidas. Aguarde antes de tentar novamente.',
      'mensagem', 'Muitas solicitações seguidas. Aguarde antes de tentar novamente.'
    );
  end if;

  perform public._rl_registrar_falha(v_rl_key, 3, 15);

  select whatsapp_clinica into v_whatsapp_clinica from public.clinica_config where id = 1;
  if v_whatsapp_clinica is null or length(trim(v_whatsapp_clinica)) = 0 then
    v_whatsapp_clinica := '74981084027';
  end if;

  select * into v_paciente
  from public.pacientes
  where (length(v_id_norm) >= 10 and public._normalizar_telefone_br(telefone) = v_id_norm)
     or (length(v_id_digits) = 11 and regexp_replace(coalesce(cpf, ''), '\D', '', 'g') = v_id_digits)
  order by created_at asc, id asc
  limit 1;

  if v_paciente.id is not null then
    -- Deduplicação: atualiza solicitação recente (< 15 min) do mesmo paciente em vez de inundar conteudos
    update public.conteudos
    set created_at = now(),
        titulo = 'Reenvio de PIN: ' || v_paciente.nome,
        corpo = json_build_object(
          'paciente_id', v_paciente.id,
          'nome', v_paciente.nome,
          'telefone', v_paciente.telefone,
          'cpf', v_paciente.cpf,
          'data_solicitacao', now()
        )::text,
        publicado = false
    where categoria = 'Solicitacao_PIN'
      and resumo = v_paciente.id::text
      and created_at > now() - interval '15 minutes';

    if not found then
      insert into public.conteudos (categoria, titulo, resumo, corpo, publicado)
      values (
        'Solicitacao_PIN',
        'Reenvio de PIN: ' || v_paciente.nome,
        v_paciente.id::text,
        json_build_object(
          'paciente_id', v_paciente.id,
          'nome', v_paciente.nome,
          'telefone', v_paciente.telefone,
          'cpf', v_paciente.cpf,
          'data_solicitacao', now()
        )::text,
        false
      );
    end if;
  end if;

  return json_build_object(
    'ok', true,
    'sucesso', true,
    'bloqueado', false,
    'segundos_restantes', 0,
    'whatsapp_clinica', v_whatsapp_clinica,
    'mensagem', 'Se o cadastro existir, sua solicitação foi registrada para reenvio via WhatsApp da clínica.'
  );
end;
$$;

grant execute on function public.solicitar_reenvio_pin(text) to anon, authenticated;

-- 2.8 Registro & Sincronização Segura de Anamnese na Ficha do Paciente
drop function if exists public.salvar_anamnese_paciente(uuid, jsonb, text, text);

create or replace function public.salvar_anamnese_paciente(
  p_paciente_id uuid,
  p_respostas jsonb,
  p_observacoes_gerais text default '',
  p_resumo_alerta text default '',
  p_codigo text default null
)
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_paciente_nome text;
  v_dados_completos jsonb;
  v_auth jsonb;
begin
  v_auth := public._autorizar_paciente_rpc(p_paciente_id, p_codigo);

  if not coalesce((v_auth->>'autorizado')::boolean, false) then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', coalesce((v_auth->>'bloqueado')::boolean, false),
      'segundos_restantes', coalesce((v_auth->>'segundos_restantes')::int, 0),
      'erro', 'Acesso não autorizado para alterar a anamnese deste paciente.',
      'mensagem', 'Acesso não autorizado para alterar a anamnese deste paciente.'
    );
  end if;

  select nome into v_paciente_nome from public.pacientes where id = p_paciente_id;
  if not found then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', false,
      'segundos_restantes', 0,
      'erro', 'Paciente não encontrado',
      'mensagem', 'Paciente não encontrado'
    );
  end if;

  v_dados_completos := jsonb_build_object(
    'pacienteId', p_paciente_id,
    'pacienteNome', v_paciente_nome,
    'dataAtualizacao', now(),
    'respostas', p_respostas,
    'observacoesGerais', coalesce(p_observacoes_gerais, ''),
    'alertaClinico', coalesce(p_resumo_alerta, '')
  );

  update public.pacientes
  set
    anamnese = v_dados_completos,
    anamnese_atualizada_em = now(),
    observacoes = case
      when p_resumo_alerta is not null and length(trim(p_resumo_alerta)) > 0
      then trim(p_resumo_alerta)
      else observacoes
    end
  where id = p_paciente_id;

  update public.conteudos
  set corpo = v_dados_completos::text, publicado = false
  where categoria = 'Anamnese_Paciente' and resumo = p_paciente_id::text;

  if not found then
    insert into public.conteudos (titulo, categoria, resumo, corpo, publicado)
    values (
      'Anamnese - ' || v_paciente_nome,
      'Anamnese_Paciente',
      p_paciente_id::text,
      v_dados_completos::text,
      false
    );
  end if;

  return json_build_object(
    'ok', true,
    'sucesso', true,
    'bloqueado', false,
    'segundos_restantes', 0,
    'dados', v_dados_completos
  );
end;
$$;

grant execute on function public.salvar_anamnese_paciente(uuid, jsonb, text, text, text) to anon, authenticated;

-- 2.9 RPCs Escopados ao Paciente (Eliminam exposição de SELECT/INSERT amplos via PostgREST)
drop function if exists public.cadastrar_paciente(text, text, text, text);

create or replace function public.cadastrar_paciente(
  p_nome text,
  p_telefone text,
  p_codigo_acesso text,
  p_cpf text default null
)
returns json
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_nome text;
  v_telefone text;
  v_tel_norm text;
  v_codigo text;
  v_cpf text;
  v_cpf_digits text;
  v_rl_key text;
  v_seg int;
  v_seg_global int;
  v_existente_id uuid;
  v_novo public.pacientes%rowtype;
begin
  v_nome := trim(coalesce(p_nome, ''));
  v_telefone := trim(coalesce(p_telefone, ''));
  v_tel_norm := public._normalizar_telefone_br(v_telefone);
  v_codigo := trim(coalesce(p_codigo_acesso, ''));
  v_cpf_digits := regexp_replace(coalesce(p_cpf, ''), '\D', '', 'g');
  v_cpf := nullif(trim(coalesce(p_cpf, '')), '');

  if length(v_nome) < 2 then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', false,
      'segundos_restantes', 0,
      'erro', 'Informe um nome válido.'
    );
  end if;

  if length(v_tel_norm) < 10 then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', false,
      'segundos_restantes', 0,
      'erro', 'Informe um telefone válido com DDD.'
    );
  end if;

  if length(v_codigo) < 4 or length(v_codigo) > 6 then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', false,
      'segundos_restantes', 0,
      'erro', 'O código de acesso deve ter entre 4 e 6 caracteres.'
    );
  end if;

  if length(v_cpf_digits) > 0 and length(v_cpf_digits) <> 11 then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', false,
      'segundos_restantes', 0,
      'erro', 'CPF inválido.'
    );
  end if;

  v_rl_key := 'cadastro:' || v_tel_norm;
  v_seg := greatest(
    public._rl_segundos_restantes(v_rl_key),
    public._rl_segundos_restantes('cadastro:global')
  );
  if v_seg > 0 then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'bloqueado', true,
      'segundos_restantes', v_seg,
      'erro', 'Muitas tentativas de cadastro. Aguarde antes de tentar novamente.'
    );
  end if;

  v_seg := public._rl_registrar_falha(v_rl_key, 3, 15);
  v_seg_global := public._rl_registrar_falha('cadastro:global', 20, 5);

  select id into v_existente_id
  from public.pacientes
  where public._normalizar_telefone_br(telefone) = v_tel_norm
     or (length(v_cpf_digits) = 11 and regexp_replace(coalesce(cpf, ''), '\D', '', 'g') = v_cpf_digits)
  order by created_at asc, id asc
  limit 1;

  if v_existente_id is not null then
    return json_build_object(
      'ok', false,
      'sucesso', false,
      'conflito', true,
      'bloqueado', greatest(v_seg, v_seg_global) > 0,
      'segundos_restantes', greatest(v_seg, v_seg_global),
      'erro', 'Já existe um cadastro com estes dados. Utilize seu código de acesso ou solicite o reenvio do PIN.'
    );
  end if;

  insert into public.pacientes (nome, telefone, cpf, codigo_acesso)
  values (v_nome, v_telefone, v_cpf, v_codigo)
  returning * into v_novo;

  return json_build_object(
    'ok', true,
    'sucesso', true,
    'bloqueado', false,
    'segundos_restantes', 0,
    'paciente', row_to_json(v_novo)
  );
end;
$$;

grant execute on function public.cadastrar_paciente(text, text, text, text) to anon, authenticated;

create or replace function public.solicitar_consulta_paciente(
  p_paciente_id uuid,
  p_codigo text,
  p_data date,
  p_horario time,
  p_procedimento text,
  p_observacoes text default '',
  p_duracao_minutos int default 60
)
returns setof public.consultas
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_auth jsonb;
  v_proc text;
  v_consulta public.consultas%rowtype;
begin
  v_auth := public._autorizar_paciente_rpc(p_paciente_id, p_codigo);

  if coalesce((v_auth->>'bloqueado_previamente')::boolean, false) then
    raise exception 'Muitas tentativas incorretas. Acesso temporariamente bloqueado. Tente novamente em % segundos.',
      coalesce((v_auth->>'segundos_restantes')::int, 60)
      using errcode = 'P0001';
  end if;

  if not coalesce((v_auth->>'autorizado')::boolean, false) then
    return;
  end if;

  v_proc := trim(coalesce(p_procedimento, ''));
  if p_data is null or p_horario is null or length(v_proc) = 0 then
    raise exception 'Data, horário e procedimento são obrigatórios.' using errcode = '22023';
  end if;

  insert into public.consultas (
    paciente_id,
    data,
    horario,
    duracao_minutos,
    procedimento,
    status,
    observacoes
  )
  values (
    p_paciente_id,
    p_data,
    p_horario,
    coalesce(nullif(p_duracao_minutos, 0), 60),
    v_proc,
    'Solicitado',
    nullif(trim(coalesce(p_observacoes, '')), '')
  )
  returning * into v_consulta;

  return next v_consulta;
  return;
end;
$$;

grant execute on function public.solicitar_consulta_paciente(uuid, text, date, time, text, text, int) to anon, authenticated;

create or replace function public.obter_consultas_paciente(
  p_paciente_id uuid,
  p_codigo text default null
)
returns setof public.consultas
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_auth jsonb;
begin
  v_auth := public._autorizar_paciente_rpc(p_paciente_id, p_codigo);

  if coalesce((v_auth->>'bloqueado_previamente')::boolean, false) then
    raise exception 'Muitas tentativas incorretas. Acesso temporariamente bloqueado. Tente novamente em % segundos.',
      coalesce((v_auth->>'segundos_restantes')::int, 60)
      using errcode = 'P0001';
  end if;

  if not coalesce((v_auth->>'autorizado')::boolean, false) then
    return;
  end if;

  return query
  select *
  from public.consultas
  where paciente_id = p_paciente_id
  order by data asc, horario asc;
end;
$$;

grant execute on function public.obter_consultas_paciente(uuid, text) to anon, authenticated;

create or replace function public.obter_midias_paciente(
  p_paciente_id uuid,
  p_codigo text default null
)
returns setof public.prontuario_midias
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_auth jsonb;
begin
  v_auth := public._autorizar_paciente_rpc(p_paciente_id, p_codigo);

  if coalesce((v_auth->>'bloqueado_previamente')::boolean, false) then
    raise exception 'Muitas tentativas incorretas. Acesso temporariamente bloqueado. Tente novamente em % segundos.',
      coalesce((v_auth->>'segundos_restantes')::int, 60)
      using errcode = 'P0001';
  end if;

  if not coalesce((v_auth->>'autorizado')::boolean, false) then
    return;
  end if;

  return query
  select *
  from public.prontuario_midias
  where paciente_id = p_paciente_id
  order by data_registro desc, created_at desc;
end;
$$;

grant execute on function public.obter_midias_paciente(uuid, text) to anon, authenticated;

create or replace function public.obter_anamnese_paciente(
  p_paciente_id uuid,
  p_codigo text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_auth jsonb;
  v_anamnese jsonb;
  v_corpo text;
begin
  v_auth := public._autorizar_paciente_rpc(p_paciente_id, p_codigo);

  if coalesce((v_auth->>'bloqueado_previamente')::boolean, false) then
    raise exception 'Muitas tentativas incorretas. Acesso temporariamente bloqueado. Tente novamente em % segundos.',
      coalesce((v_auth->>'segundos_restantes')::int, 60)
      using errcode = 'P0001';
  end if;

  if not coalesce((v_auth->>'autorizado')::boolean, false) then
    return null;
  end if;

  select anamnese into v_anamnese
  from public.pacientes
  where id = p_paciente_id;

  if v_anamnese is not null then
    return v_anamnese;
  end if;

  select corpo into v_corpo
  from public.conteudos
  where categoria = 'Anamnese_Paciente'
    and resumo = p_paciente_id::text
  order by created_at desc
  limit 1;

  if v_corpo is not null then
    begin
      return v_corpo::jsonb;
    exception when others then
      return null;
    end;
  end if;

  return null;
end;
$$;

grant execute on function public.obter_anamnese_paciente(uuid, text) to anon, authenticated;

-- ============================================================================
-- 3. HABILITAÇÃO DO ROW LEVEL SECURITY (RLS)
-- ============================================================================
alter table public.transacoes enable row level security;
alter table public.pacientes enable row level security;
alter table public.prontuario_midias enable row level security;
alter table public.consultas enable row level security;
alter table public.conteudos enable row level security;
alter table public.clinica_config enable row level security;
alter table public.login_tentativas enable row level security;
revoke all on public.login_tentativas from anon, authenticated;

-- ============================================================================
-- 4. POLÍTICAS DE ACESSO ENDURECIDAS (ANTI-VANDALISMO E ANTI-VAZAMENTO)
-- ============================================================================

-- 4.1 Transações Financeiras:
drop policy if exists "Permitir acesso completo para dev" on public.transacoes;
drop policy if exists "Admin gerencia transacoes" on public.transacoes;

create policy "Admin gerencia transacoes"
  on public.transacoes for all
  using (public.is_admin())
  with check (public.is_admin());

-- 4.2 Pacientes:
-- Apenas admin gerencia todos os pacientes.
-- Pacientes autenticados (headers x-paciente-id + x-paciente-codigo) consultam apenas seu próprio registro.
drop policy if exists "Permitir acesso completo a pacientes" on public.pacientes;
drop policy if exists "Admin gerencia todos os pacientes" on public.pacientes;
drop policy if exists "Permitir auto-cadastro de novos pacientes" on public.pacientes;
drop policy if exists "Paciente consulta seu cadastro por codigo" on public.pacientes;
drop policy if exists "Paciente consulta seu proprio cadastro" on public.pacientes;

create policy "Admin gerencia todos os pacientes"
  on public.pacientes for all
  using (public.is_admin())
  with check (public.is_admin());

-- Política transitória mantida para compatibilidade M1 até M2 migrar SplashIntro.jsx para RPC cadastrar_paciente.
create policy "Permitir auto-cadastro de novos pacientes"
  on public.pacientes for insert
  with check (
    nome is not null and length(trim(nome)) >= 2
    and telefone is not null and length(public._normalizar_telefone_br(telefone)) >= 10
    and codigo_acesso is not null and length(trim(codigo_acesso)) between 4 and 6
    and anamnese is null
  );

create policy "Paciente consulta seu proprio cadastro"
  on public.pacientes for select
  using (public.is_paciente_owner(id));

-- 4.3 Prontuário Visual (Fotos & Vídeos):
drop policy if exists "Permitir acesso completo a prontuario_midias" on public.prontuario_midias;
drop policy if exists "Admin gerencia prontuario_midias" on public.prontuario_midias;
drop policy if exists "Paciente visualiza suas fotos clinicas" on public.prontuario_midias;

create policy "Admin gerencia prontuario_midias"
  on public.prontuario_midias for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Paciente visualiza suas fotos clinicas"
  on public.prontuario_midias for select
  using (public.is_paciente_owner(paciente_id));

-- 4.4 Agenda de Consultas:
drop policy if exists "Permitir acesso completo a consultas" on public.consultas;
drop policy if exists "Admin gerencia consultas" on public.consultas;
drop policy if exists "Paciente solicita consulta" on public.consultas;
drop policy if exists "Paciente visualiza suas consultas" on public.consultas;

create policy "Admin gerencia consultas"
  on public.consultas for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Paciente solicita consulta"
  on public.consultas for insert
  with check (
    status = 'Solicitado'
    and procedimento is not null
    and length(trim(procedimento)) > 0
    and public.is_paciente_owner(paciente_id)
  );

create policy "Paciente visualiza suas consultas"
  on public.consultas for select
  using (public.is_paciente_owner(paciente_id));

-- 4.5 Mural de Conteúdos & Anamnese:
-- Perfil_Quem_Sou_Eu permanece legível publicamente quando publicado = true.
-- Escrita de Anamnese_Paciente ocorre exclusivamente via RPC salvar_anamnese_paciente.
drop policy if exists "Permitir acesso completo a conteudos" on public.conteudos;
drop policy if exists "Admin gerencia conteudos" on public.conteudos;
drop policy if exists "Publico visualiza artigos informativos" on public.conteudos;
drop policy if exists "Publico visualiza apenas artigos informativos" on public.conteudos;
drop policy if exists "Leitura de perguntas de anamnese" on public.conteudos;
drop policy if exists "Paciente visualiza sua propria anamnese" on public.conteudos;
drop policy if exists "Paciente envia sua propria anamnese" on public.conteudos;
drop policy if exists "Paciente atualiza sua propria anamnese" on public.conteudos;

create policy "Admin gerencia conteudos"
  on public.conteudos for all
  using (public.is_admin())
  with check (public.is_admin());

update public.conteudos
set publicado = false
where categoria in ('Anamnese_Paciente', 'Config_Anamnese', 'Solicitacao_PIN')
  and publicado is distinct from false;

create policy "Publico visualiza apenas artigos informativos"
  on public.conteudos for select
  using (
    publicado = true
    and categoria not in ('Anamnese_Paciente', 'Config_Anamnese', 'Solicitacao_PIN')
  );

create policy "Leitura de perguntas de anamnese"
  on public.conteudos for select
  using (categoria = 'Config_Anamnese');

create policy "Paciente visualiza sua propria anamnese"
  on public.conteudos for select
  using (
    categoria = 'Anamnese_Paciente'
    and resumo ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    and public.is_paciente_owner(resumo::uuid)
  );

-- 4.6 Configurações da Clínica:
-- Impede leitura direta de senha_admin para anon e authenticated.
drop policy if exists "Permitir acesso clinica_config" on public.clinica_config;
drop policy if exists "Admin gerencia clinica_config" on public.clinica_config;
drop policy if exists "Publico consulta whatsapp clinica" on public.clinica_config;

revoke select on public.clinica_config from anon, authenticated;
grant select (id, whatsapp_clinica) on public.clinica_config to anon, authenticated;

create policy "Admin gerencia clinica_config"
  on public.clinica_config for all
  using (public.is_admin())
  with check (public.is_admin());

create policy "Publico consulta whatsapp clinica"
  on public.clinica_config for select
  to anon, authenticated
  using (id = 1);

-- ============================================================================
-- 5. STORAGE SEGURO & PRIVADO (BUCKET 'prontuarios')
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('prontuarios', 'prontuarios', false)
on conflict (id) do update set public = false;

drop policy if exists "Acesso livre aos arquivos de prontuário" on storage.objects;
drop policy if exists "Leitura publica de arquivos de prontuario" on storage.objects;
drop policy if exists "Admin gerencia upload e remocao de arquivos" on storage.objects;
drop policy if exists "Acesso seguro aos arquivos de prontuario" on storage.objects;
drop policy if exists "Apenas admin pode fazer upload no storage" on storage.objects;
drop policy if exists "Apenas admin pode excluir arquivos do storage" on storage.objects;
drop policy if exists "Apenas admin pode atualizar arquivos no storage" on storage.objects;

create policy "Acesso seguro aos arquivos de prontuario"
  on storage.objects for select
  using (
    bucket_id = 'prontuarios' and (
      public.is_admin()
      or (storage.foldername(name))[1] in ('public', 'conteudos')
      or public.is_paciente_owner_folder((storage.foldername(name))[1])
    )
  );

create policy "Apenas admin pode fazer upload no storage"
  on storage.objects for insert
  with check (
    bucket_id = 'prontuarios'
    and public.is_admin()
  );

create policy "Apenas admin pode atualizar arquivos no storage"
  on storage.objects for update
  using (
    bucket_id = 'prontuarios'
    and public.is_admin()
  )
  with check (
    bucket_id = 'prontuarios'
    and public.is_admin()
  );

create policy "Apenas admin pode excluir arquivos do storage"
  on storage.objects for delete
  using (
    bucket_id = 'prontuarios'
    and public.is_admin()
  );
