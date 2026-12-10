import React from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  HeartHandshake,
  CheckCircle2,
  FileText,
  ArrowRight,
  X,
  Sparkles,
  Clock,
  Pill
} from 'lucide-react';
import Logo3D from './Logo3D';

export default function ModalRevisaoAnamnese({
  isOpen,
  onClose,
  paciente,
  anamnesePrevia,
  onProsseguirSemAlteracao,
  onRefazerOuAlterar
}) {
  if (!isOpen) return null;

  const primeiroNome = paciente?.nome?.split(' ')[0] || 'Paciente';
  const jaPreencheu = Boolean(
    anamnesePrevia?.respostas && Object.keys(anamnesePrevia.respostas).length > 0
  );

  const dataUltimaAtualizacao = anamnesePrevia?.dataAtualizacao || anamnesePrevia?.dataCriacao;
  const dataFormatada = dataUltimaAtualizacao
    ? new Date(dataUltimaAtualizacao).toLocaleDateString('pt-BR')
    : null;

  // Verifica se o paciente possui algum alerta prévio (alergia, remédios, etc.)
  const alertaPrevia = anamnesePrevia?.alertaClinico || '';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-md animate-backdrop-smooth">
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-[#EADBCE] overflow-hidden animate-modal-smooth text-stone-800 flex flex-col max-h-[92vh]">
        
        {/* Topo Nobre Chocolate & Dourado */}
        <div className="bg-gradient-to-b from-[#5A3E2D] to-[#3D281C] p-5 sm:p-6 text-white text-center relative overflow-hidden shrink-0">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(226,193,124,0.18),transparent_70%)] pointer-events-none" />

          <button
            onClick={onClose}
            className="absolute top-4 right-4 p-1.5 rounded-full text-[#D8C4B2] hover:text-white hover:bg-white/10 transition-colors"
            title="Fechar"
          >
            <X className="h-5 w-5" />
          </button>

          <div className="flex justify-center mb-2.5">
            <Logo3D size="sm" withBadge={true} interactive={false} />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-full bg-white/10 border border-white/20 text-[#FFE7AF] text-[10px] font-bold tracking-widest uppercase mb-1">
            <HeartHandshake className="h-3 w-3 text-[#E2C17C]" />
            Segurança Clínica Pré-Consulta
          </div>

          <h3 className="text-base sm:text-lg font-extrabold text-[#FAF5F0] tracking-tight">
            {jaPreencheu ? 'Revisão de Saúde & Anamnese' : 'Ficha de Saúde Odontológica'}
          </h3>
          <p className="text-[11px] sm:text-xs text-[#D8C4B2] mt-0.5">
            {jaPreencheu
              ? 'Confirmação importante antes de agendar seu horário'
              : 'Informações essenciais para seu primeiro atendimento'}
          </p>
        </div>

        {/* Corpo do Modal com Scroll se necessário */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
          {jaPreencheu ? (
            <>
              {/* Pergunta Principal em Destaque */}
              <div className="p-4 rounded-2xl bg-[#FAF5F0] border border-[#EADBCE] text-center space-y-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#8C5C4A] block">
                  Pergunta Obrigatória
                </span>
                <h4 className="text-sm sm:text-base font-bold text-[#5A3E2D] leading-snug">
                  Olá, <span className="underline decoration-[#E2C17C]">{primeiroNome}</span>! Desde a sua última consulta,{' '}
                  <span className="text-[#8C5C4A]">houve alguma alteração na sua saúde?</span>
                </h4>
                <p className="text-[11px] sm:text-xs text-stone-600 leading-relaxed pt-1">
                  Por exemplo: começou algum remédio novo, descobriu alergias, fez cirurgias, está gestante, teve alteração de pressão ou novos sintomas?
                </p>
              </div>

              {/* Informações da Ficha Atual */}
              <div className="p-3 bg-stone-50 rounded-xl border border-stone-200 text-xs text-stone-600 space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-stone-700 flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-stone-400" />
                    Último preenchimento da ficha:
                  </span>
                  <span className="font-bold text-[#5A3E2D]">
                    {dataFormatada || 'Cadastrada no sistema'}
                  </span>
                </div>
                {alertaPrevia && (
                  <div className="pt-1 text-[11px] text-amber-800 font-medium">
                    {alertaPrevia}
                  </div>
                )}
              </div>

              {/* Opções de Resposta */}
              <div className="space-y-2.5 pt-1">
                {/* Opção 1: Tudo continua igual (Prosseguir) */}
                <button
                  type="button"
                  onClick={onProsseguirSemAlteracao}
                  className="w-full p-4 rounded-2xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white font-bold text-xs sm:text-sm shadow-md transition-all active:scale-[0.99] flex items-center justify-between group cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                      <CheckCircle2 className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <span className="block font-extrabold text-sm text-white">
                        Não, tudo continua igual
                      </span>
                      <span className="block text-[11px] text-emerald-100 font-normal">
                        Manter ficha atual e escolher dia/horário
                      </span>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-emerald-200 group-hover:translate-x-1 transition-transform shrink-0" />
                </button>

                {/* Opção 2: Tive alterações (Refazer / Alterar) */}
                <button
                  type="button"
                  onClick={onRefazerOuAlterar}
                  className="w-full p-4 rounded-2xl bg-white hover:bg-[#FAF5F0] border-2 border-[#5A3E2D] text-[#5A3E2D] font-bold text-xs sm:text-sm shadow-xs transition-all active:scale-[0.99] flex items-center justify-between group cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-[#5A3E2D]/10 flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5 text-[#5A3E2D]" />
                    </div>
                    <div>
                      <span className="block font-extrabold text-sm text-[#5A3E2D]">
                        Sim, tive alterações
                      </span>
                      <span className="block text-[11px] text-stone-500 font-normal">
                        Refazer / atualizar respostas da minha anamnese
                      </span>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#8C5C4A] group-hover:translate-x-1 transition-transform shrink-0" />
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Caso o paciente ainda não tenha preenchido a primeira anamnese */}
              <div className="text-center space-y-3 py-1">
                <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-600 shadow-inner">
                  <FileText className="w-7 h-7" />
                </div>

                <div className="space-y-1">
                  <h4 className="text-sm sm:text-base font-bold text-[#5A3E2D]">
                    Preencha sua Ficha de Anamnese
                  </h4>
                  <p className="text-xs text-stone-600 leading-relaxed max-w-sm mx-auto">
                    Olá, <strong className="text-[#5A3E2D]">{primeiroNome}</strong>! Para planejarmos o seu atendimento odontológico com máxima precisão, conforto e segurança, é fundamental responder este breve questionário.
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-2">
                <button
                  type="button"
                  onClick={onRefazerOuAlterar}
                  className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-[#5A3E2D] via-[#704838] to-[#8C5C4A] hover:brightness-110 text-white font-bold text-xs sm:text-sm shadow-md transition-all active:scale-[0.99] flex items-center justify-center gap-2 cursor-pointer"
                >
                  <FileText className="w-4 h-4 text-[#FFE7AF]" />
                  Preencher Minha Anamnese Agora
                </button>

                <button
                  type="button"
                  onClick={onProsseguirSemAlteracao}
                  className="w-full py-2.5 px-3 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs font-semibold transition-colors text-center cursor-pointer"
                >
                  Prosseguir para o agendamento e preencher depois
                </button>
              </div>
            </>
          )}

          {/* Rodapé de Confidencialidade */}
          <div className="pt-2 border-t border-[#EADBCE]/60 flex items-center justify-center gap-1.5 text-[10px] text-stone-400">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <span>Dados protegidos por sigilo médico & odontológico (LGPD)</span>
          </div>
        </div>

      </div>
    </div>
  );
}
