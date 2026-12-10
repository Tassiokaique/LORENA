import React, { useState } from 'react';

/**
 * Componente de Logo 3D Oficial com Acabamento Brilhoso e Efeito de Luz
 * 
 * @param {string} size - 'sm' (header), 'md' (cartão), 'lg' (apresentação), 'xl' (login)
 * @param {boolean} interactive - Permite tilt 3D com o mouse
 * @param {string} className - Classes adicionais
 * @param {boolean} withBadge - Exibe dentro do selo medalhão 3D nobre
 */
export default function Logo3D({
  size = 'md',
  interactive = true,
  withBadge = true,
  className = ''
}) {
  const [rotate, setRotate] = useState({ x: 0, y: 0 });
  const [isHovered, setIsHovered] = useState(false);

  function handleMouseMove(e) {
    if (!interactive) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    // Rotação suave limitada a 12 graus
    setRotate({
      x: -(y / (rect.height / 2)) * 10,
      y: (x / (rect.width / 2)) * 10
    });
  }

  function handleMouseLeave() {
    setRotate({ x: 0, y: 0 });
    setIsHovered(false);
  }

  // Mapeamento de tamanhos
  const sizeClasses = {
    sm: 'w-10 h-10',
    md: 'w-16 h-16',
    lg: 'w-24 h-24',
    xl: 'w-28 h-28 sm:w-32 sm:h-32'
  };

  const imgPadding = {
    sm: 'p-1.5',
    md: 'p-2.5',
    lg: 'p-3',
    xl: 'p-4'
  };

  return (
    <div
      onMouseMove={handleMouseMove}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={handleMouseLeave}
      className={`relative inline-block select-none group perspective-[800px] ${className}`}
      style={{ perspective: '800px' }}
    >
      <div
        className={`relative ${sizeClasses[size]} transition-transform duration-200 ease-out`}
        style={{
          transform: `rotateX(${rotate.x}deg) rotateY(${rotate.y}deg) scale(${isHovered ? 1.04 : 1})`,
          transformStyle: 'preserve-3d'
        }}
      >
        {withBadge ? (
          /* Medalhão 3D Luxo: Gradiente Chocolate + Bordas Douradas Chanfradas */
          <div className="relative w-full h-full rounded-2xl sm:rounded-3xl p-[2px] bg-gradient-to-br from-[#FFE7AF] via-[#A38F7A] to-[#3D281C] shadow-[0_12px_28px_-6px_rgba(45,26,16,0.45),0_4px_12px_rgba(0,0,0,0.2)]">
            <div className="relative w-full h-full rounded-[14px] sm:rounded-[22px] bg-gradient-to-b from-[#7B5640] via-[#5A3E2D] to-[#26170E] overflow-hidden flex items-center justify-center">
              
              {/* Brilho Radial Dourado no Centro (Backlight 3D) */}
              <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(232,199,130,0.28),transparent_70%)] pointer-events-none" />

              {/* Reflexo de Vidro Superior (Glass Gloss) */}
              <div className="absolute -top-1/2 left-0 right-0 h-full bg-gradient-to-b from-white/25 via-white/5 to-transparent rounded-b-full pointer-events-none" />

              {/* Monograma 3D */}
              <img
                src="/logo-monograma-3d.png"
                alt="Dra. Lorena Dourado - LD 3D"
                className={`relative z-10 w-full h-full object-contain ${imgPadding[size]} filter drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)]`}
              />

              {/* Faixa de Brilho Dinâmico (Shine Sweep) que passa a cada 4 segundos */}
              <div className="absolute inset-0 pointer-events-none overflow-hidden rounded-[14px] sm:rounded-[22px]">
                <div className="absolute -inset-full w-[200%] h-[200%] bg-gradient-to-r from-transparent via-white/35 to-transparent -rotate-45 translate-x-[-120%] animate-logo-shine" />
              </div>

              {/* Brilho Estelar no Canto Superior Esquerdo */}
              <div className="absolute top-1.5 left-1.5 w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_8px_2px_rgba(255,255,255,0.9)] animate-pulse pointer-events-none" />
            </div>
          </div>
        ) : (
          /* Versão Clean Sem Fundo: Apenas o Monograma 3D com Brilho e Sombra */
          <div className="relative w-full h-full flex items-center justify-center">
            <img
              src="/logo-monograma-3d.png"
              alt="Dra. Lorena Dourado - LD 3D"
              className="w-full h-full object-contain filter drop-shadow-[0_8px_16px_rgba(90,62,45,0.35)]"
            />
            {/* Brilho sutil */}
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              <div className="absolute -inset-full w-[200%] h-[200%] bg-gradient-to-r from-transparent via-white/30 to-transparent -rotate-45 translate-x-[-120%] animate-logo-shine" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
