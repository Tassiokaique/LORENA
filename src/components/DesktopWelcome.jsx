import React, { useEffect, useState } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { secureStorage } from '../lib/secureStorage';
import { STORAGE_KEYS } from '../lib/constants';
import { getLocalDateISO } from '../lib/formatters';
import {
  Sparkles,
  Calendar,
  Clock,
  MessageSquareText,
  Bell,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  AlertCircle
} from 'lucide-react';

export default function DesktopWelcome({ onFinish }) {
  const [consultasHoje, setConsultasHoje] = useState([]);
  const [solicitacoesPendentes, setSolicitacoesPendentes] = useState([]);
  const [loading, setLoading] = useState(true);

  // Saudação personalizada pelo horário
  const agora = new Date();
  const hora = agora.getHours();
  let saudacao = 'Olá, Dra. Lorena!';
  if (hora >= 5 && hora < 12) saudacao = 'Bom dia, Dra. Lorena!';
  else if (hora >= 12 && hora < 18) saudacao = 'Boa tarde, Dra. Lorena!';
  else saudacao = 'Boa noite, Dra. Lorena!';

  // Data formatada em português
  const dataFormatada = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  }).format(agora);
  // Primeira letra maiúscula
  const dataFormatadaCapitalizada = dataFormatada.charAt(0).toUpperCase() + dataFormatada.slice(1);

  // Carrega notificações reais do dia (agendamentos de hoje e solicitações/mensagens não lidas)
  useEffect(() => {
    const hojeStr = getLocalDateISO();

    // 1. Carregamento instantâneo do cache local seguro
    try {
      const parsed = secureStorage.getItem(STORAGE_KEYS.AGENDA_CACHE, []);
      if (Array.isArray(parsed)) {
        const doDia = parsed.filter((c) => c.data === hojeStr && c.status !== 'Cancelado');
        const pendentes = parsed.filter((c) => c.status === 'Solicitado');
        setConsultasHoje(doDia);
        setSolicitacoesPendentes(pendentes);
        setLoading(false);
      }
    } catch (e) {
      console.warn('Erro ao ler cache de agenda no DesktopWelcome:', e);
    }

    // 2. Sincronização em tempo real com Supabase
    async function sincronizarNotificacoes() {
      if (!isSupabaseConfigured || !navigator.onLine) {
        setLoading(false);
        return;
      }
      try {
        const { data, error } = await supabase
          .from('consultas')
          .select('*, pacientes(nome, telefone)')
          .order('data', { ascending: true })
          .order('horario', { ascending: true });

        if (!error && data) {
          secureStorage.setItem(STORAGE_KEYS.AGENDA_CACHE, data);
          const doDia = data.filter((c) => c.data === hojeStr && c.status !== 'Cancelado');
          const pendentes = data.filter((c) => c.status === 'Solicitado');
          setConsultasHoje(doDia);
          setSolicitacoesPendentes(pendentes);
        }
      } catch (err) {
        console.warn('Erro ao sincronizar notificações no DesktopWelcome:', err);
      } finally {
        setLoading(false);
      }
    }

    sincronizarNotificacoes();
  }, []);

  // Permite avançar pelo teclado (Enter ou Espaço) sem avanço automático por timer
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        onFinish();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [onFinish]);

  return (
    <div className="fixed inset-0 z-50 bg-gradient-to-br from-[#1C100A] via-[#2B1910] to-[#120905] text-[#FAF5F0] flex flex-col items-center justify-center p-4 sm:p-6 select-none overflow-y-auto font-sans animate-in fade-in duration-500">
      {/* Luz radial dourada de fundo */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-[#E2C17C]/18 rounded-full blur-[120px] pointer-events-none" />

      {/* Card Central Glassmorphism */}
      <div className="relative z-10 w-full max-w-2xl bg-[#23150D]/85 backdrop-blur-2xl border border-[#E2C17C]/35 rounded-3xl p-6 sm:p-10 shadow-[0_30px_70px_rgba(0,0,0,0.85)] text-center flex flex-col items-center my-auto">
        {/* Monograma ou Foto */}
        <div className="relative mb-4 flex items-center justify-center">
          <div className="absolute inset-0 bg-[#E2C17C]/30 rounded-full blur-xl scale-125" />
          <div className="relative w-24 h-24 rounded-full overflow-hidden border-2 border-[#E2C17C] shadow-[0_10px_25px_rgba(226,193,124,0.4)] bg-[#3A2214] flex items-center justify-center">
            <img
              src="/dra-lorena-cutout.png"
              alt="Dra. Lorena Dourado"
              className="w-full h-full object-cover object-top scale-125 translate-y-1"
            />
          </div>
          <div className="absolute -bottom-1 -right-1 bg-gradient-to-r from-[#F6D38B] to-[#C99C48] text-[#24150D] p-1.5 rounded-full shadow-md">
            <ShieldCheck className="h-4 w-4" />
          </div>
        </div>

        {/* Badge Boas-Vindas */}
        <div className="inline-flex items-center gap-2 px-4 py-1 rounded-full bg-[#E2C17C]/15 border border-[#E2C17C]/30 text-[#E2C17C] text-xs font-bold uppercase tracking-wider mb-2">
          <Sparkles className="h-3.5 w-3.5" />
          Consultório Odontológico
        </div>

        {/* Saudação e Título */}
        <h1 className="text-3xl sm:text-4xl font-extrabold text-[#FAF5F0] tracking-tight mb-1">
          {saudacao}
        </h1>
        <p className="text-xs sm:text-sm font-semibold text-[#E2C17C] uppercase tracking-[0.2em] mb-3">
          Odontologia Preventiva e Reabilitadora
        </p>

        {/* Data formatada */}
        <div className="text-xs text-[#C4B2A2] mb-6 bg-white/5 px-4 py-1.5 rounded-full border border-white/10">
          🗓️ {dataFormatadaCapitalizada}
        </div>

        {/* Seção: Notificações do Dia (Substitui os 3 cartões estáticos) */}
        <div className="w-full mb-7 text-left">
          <div className="flex items-center justify-between mb-2.5 px-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E2C17C] tracking-wider uppercase">
              <Bell className="h-3.5 w-3.5 text-[#E2C17C]" />
              <span>Notificações do Dia</span>
            </div>
            <span className="text-[11px] text-[#A38F7A]">
              {consultasHoje.length + solicitacoesPendentes.length > 0 ? (
                <span className="text-[#E2C17C] font-semibold">
                  {consultasHoje.length + solicitacoesPendentes.length} pendência(s) ativa(s)
                </span>
              ) : (
                <span className="text-emerald-400 font-medium">Tudo atualizado</span>
              )}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 w-full">
            
            {/* Card 1: Agendamentos do Dia */}
            <div className="p-4 rounded-2xl bg-white/[0.04] border border-[#E2C17C]/25 hover:border-[#E2C17C]/40 transition-all flex flex-col justify-between shadow-inner">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-[#E2C17C]/15 text-[#E2C17C]">
                      <Calendar className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-[#FAF5F0] leading-tight">
                        Agendamentos do Dia
                      </h4>
                      <p className="text-[10px] text-[#A38F7A]">
                        Pacientes marcados hoje
                      </p>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    consultasHoje.length > 0 
                      ? 'bg-[#E2C17C]/20 text-[#E2C17C] border border-[#E2C17C]/30'
                      : 'bg-white/5 text-[#A38F7A] border border-white/10'
                  }`}>
                    {consultasHoje.length} {consultasHoje.length === 1 ? 'paciente' : 'pacientes'}
                  </span>
                </div>

                {/* Lista de Consultas de Hoje */}
                {loading ? (
                  <div className="mt-3 py-4 px-2 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-center gap-2 text-xs text-[#C4B2A2]">
                    <div className="w-3.5 h-3.5 rounded-full border-2 border-[#E2C17C] border-t-transparent animate-spin" />
                    <span>Carregando agendamentos...</span>
                  </div>
                ) : consultasHoje.length > 0 ? (
                  <div className="space-y-1.5 mt-3">
                    {consultasHoje.slice(0, 2).map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between text-xs bg-white/5 px-2.5 py-1.5 rounded-xl border border-white/5"
                      >
                        <div className="flex items-center gap-2 truncate">
                          <span className="font-mono font-bold text-[#E2C17C] text-[11px] bg-[#E2C17C]/15 px-1.5 py-0.5 rounded shrink-0">
                            {c.horario ? c.horario.substring(0, 5) : '--:--'}
                          </span>
                          <span className="text-[#FAF5F0] font-medium truncate text-xs">
                            {c.pacientes?.nome || c.nome_paciente_avulso || 'Paciente'}
                          </span>
                        </div>
                        <span className="text-[10px] text-[#C4B2A2] shrink-0 ml-1.5 truncate max-w-[85px]">
                          {c.procedimento || 'Consulta'}
                        </span>
                      </div>
                    ))}
                    {consultasHoje.length > 2 && (
                      <p className="text-[10px] text-[#E2C17C]/80 text-right pt-0.5 font-medium">
                        + {consultasHoje.length - 2} outro(s) paciente(s) hoje
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 py-3 px-2 rounded-xl bg-white/[0.02] border border-white/5 flex flex-col items-center justify-center text-center">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400/75 mb-1" />
                    <span className="text-xs font-medium text-[#FAF5F0]">Nenhum agendamento hoje</span>
                    <span className="text-[10px] text-[#A38F7A]">Agenda livre para novos atendimentos</span>
                  </div>
                )}
              </div>
            </div>

            {/* Card 2: Mensagens Não Lidas & Solicitações do Portal */}
            <div className="p-4 rounded-2xl bg-white/[0.04] border border-[#E2C17C]/25 hover:border-[#E2C17C]/40 transition-all flex flex-col justify-between shadow-inner">
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-purple-500/20 text-purple-300">
                      <MessageSquareText className="h-4 w-4" />
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-[#FAF5F0] leading-tight">
                        Mensagens & Solicitações
                      </h4>
                      <p className="text-[10px] text-[#A38F7A]">
                        Pedidos do Portal do Paciente
                      </p>
                    </div>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    solicitacoesPendentes.length > 0
                      ? 'bg-purple-500/25 text-purple-200 border border-purple-400/40 animate-pulse'
                      : 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                  }`}>
                    {solicitacoesPendentes.length > 0
                      ? `${solicitacoesPendentes.length} pendente${solicitacoesPendentes.length > 1 ? 's' : ''}`
                      : 'Em dia ✓'}
                  </span>
                </div>

                {/* Lista de Solicitações do Portal */}
                {loading ? (
                  <div className="mt-3 py-4 px-2 rounded-xl bg-white/[0.02] border border-white/5 flex items-center justify-center gap-2 text-xs text-[#C4B2A2]">
                    <div className="w-3.5 h-3.5 rounded-full border-2 border-purple-300 border-t-transparent animate-spin" />
                    <span>Verificando solicitações...</span>
                  </div>
                ) : solicitacoesPendentes.length > 0 ? (
                  <div className="space-y-1.5 mt-3">
                    {solicitacoesPendentes.slice(0, 2).map((sol) => (
                      <div
                        key={sol.id}
                        className="flex items-center justify-between text-xs bg-purple-500/10 px-2.5 py-1.5 rounded-xl border border-purple-400/20"
                      >
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="w-1.5 h-1.5 rounded-full bg-purple-400 shrink-0" />
                          <span className="text-purple-100 font-semibold truncate text-xs">
                            {sol.pacientes?.nome || 'Paciente do Portal'}
                          </span>
                        </div>
                        <span className="text-[10px] text-purple-300 shrink-0 font-mono ml-1.5">
                          {sol.data ? sol.data.split('-').reverse().slice(0, 2).join('/') : ''} às {sol.horario ? sol.horario.substring(0, 5) : ''}
                        </span>
                      </div>
                    ))}
                    {solicitacoesPendentes.length > 2 && (
                      <p className="text-[10px] text-purple-300/80 text-right pt-0.5 font-medium">
                        + {solicitacoesPendentes.length - 2} solicitação(ões) aguardando
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="mt-3 py-3 px-2 rounded-xl bg-white/[0.02] border border-white/5 flex flex-col items-center justify-center text-center">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400/75 mb-1" />
                    <span className="text-xs font-medium text-[#FAF5F0]">Nenhuma mensagem não lida</span>
                    <span className="text-[10px] text-[#A38F7A]">Todas as solicitações foram atendidas</span>
                  </div>
                )}
              </div>
            </div>

          </div>
        </div>

        {/* Botão para entrar - somente avança quando o usuário clicar */}
        <button
          onClick={onFinish}
          autoFocus
          className="w-full sm:w-auto px-10 py-4 rounded-2xl bg-gradient-to-r from-[#F6D38B] via-[#E2C17C] to-[#C99C48] text-[#24150D] font-extrabold text-base shadow-[0_10px_30px_rgba(226,193,124,0.4)] hover:shadow-[0_14px_35px_rgba(226,193,124,0.55)] hover:brightness-105 active:scale-[0.98] transition-all flex items-center justify-center gap-3 group cursor-pointer"
        >
          <span>Abrir Consultório Agora</span>
          <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1.5" />
        </button>

        <p className="text-xs text-[#A38F7A] mt-3">
          Pressione <kbd className="px-2 py-0.5 rounded bg-white/10 text-[#FAF5F0] font-mono text-[11px] border border-white/15">Enter</kbd> ou clique no botão para entrar
        </p>

      </div>
    </div>
  );
}
