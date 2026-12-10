import sharp from 'sharp';
import fs from 'fs';

async function create3DLogo() {
  console.log('Generating refined 3D Glossy Monogram & App Icons...');

  const width = 882;
  const height = 1024;

  const monoWhiteBuffer = await sharp('public/logo-monograma-white.png').toBuffer();
  const monoColorBuffer = await sharp('public/logo-monograma.png').toBuffer();

  const monoBase64 = monoColorBuffer.toString('base64');
  const monoWhiteBase64 = monoWhiteBuffer.toString('base64');

  const svg3dFilter = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <!-- Mask matching the exact letters -->
      <mask id="logoMask">
        <image href="data:image/png;base64,${monoWhiteBase64}" width="${width}" height="${height}" />
      </mask>

      <!-- Rich Polished Gold & Champagne Gradients -->
      <linearGradient id="goldRelief" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFF8E7"/>
        <stop offset="20%" stop-color="#F6D38B"/>
        <stop offset="45%" stop-color="#D4AF37"/>
        <stop offset="70%" stop-color="#AA7C28"/>
        <stop offset="88%" stop-color="#F9E2AF"/>
        <stop offset="100%" stop-color="#805615"/>
      </linearGradient>

      <!-- Glossy Diagonal Light Beam -->
      <linearGradient id="glossBeam" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
        <stop offset="35%" stop-color="#FFFFFF" stop-opacity="0.1"/>
        <stop offset="48%" stop-color="#FFFFFF" stop-opacity="0.95"/>
        <stop offset="52%" stop-color="#FFFBEB" stop-opacity="0.95"/>
        <stop offset="65%" stop-color="#FFFFFF" stop-opacity="0.1"/>
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
      </linearGradient>

      <linearGradient id="glossBeam2" x1="100%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FFEBB3" stop-opacity="0"/>
        <stop offset="46%" stop-color="#FFEBB3" stop-opacity="0.6"/>
        <stop offset="50%" stop-color="#FFFFFF" stop-opacity="0.8"/>
        <stop offset="54%" stop-color="#FFEBB3" stop-opacity="0.6"/>
        <stop offset="100%" stop-color="#FFEBB3" stop-opacity="0"/>
      </linearGradient>

      <!-- 3D Bevel & Specular Lighting Filter -->
      <filter id="metallic3D" x="-30%" y="-30%" width="160%" height="160%">
        <!-- Deep Ambient Drop Shadow -->
        <feGaussianBlur in="SourceAlpha" stdDeviation="16" result="dropBlur"/>
        <feOffset in="dropBlur" dx="12" dy="24" result="dropOffset"/>
        <feFlood flood-color="#140905" flood-opacity="0.75" result="dropColor"/>
        <feComposite in="dropColor" in2="dropOffset" operator="in" result="shadow1"/>

        <!-- Crisp Contact Shadow for 3D extrusion -->
        <feGaussianBlur in="SourceAlpha" stdDeviation="5" result="contactBlur"/>
        <feOffset in="contactBlur" dx="4" dy="8" result="contactOffset"/>
        <feFlood flood-color="#241208" flood-opacity="0.9" result="contactColor"/>
        <feComposite in="contactColor" in2="contactOffset" operator="in" result="shadow2"/>

        <!-- Height map for 3D bevel -->
        <feGaussianBlur in="SourceAlpha" stdDeviation="5" result="heightMap"/>

        <!-- 3D Diffuse shading with warm gold tint -->
        <feDiffuseLighting in="heightMap" surfaceScale="10" diffuseConstant="1.3" lighting-color="#FFF2D6" result="diffuseLight">
          <fePointLight x="-200" y="-400" z="800"/>
        </feDiffuseLighting>
        <feComposite in="diffuseLight" in2="SourceAlpha" operator="in" result="diffuseCut"/>

        <!-- Specular Highlights (Chiseled metallic edge) -->
        <feSpecularLighting in="heightMap" surfaceScale="9" specularConstant="2.4" specularExponent="35" lighting-color="#FFFFFF" result="specularLight">
          <fePointLight x="-250" y="-500" z="900"/>
        </feSpecularLighting>
        <feComposite in="specularLight" in2="SourceAlpha" operator="in" result="specularCut"/>

        <!-- Warm golden rim reflection from bottom-right -->
        <feSpecularLighting in="heightMap" surfaceScale="6" specularConstant="1.3" specularExponent="22" lighting-color="#E5C178" result="rimLight">
          <fePointLight x="1300" y="1600" z="600"/>
        </feSpecularLighting>
        <feComposite in="rimLight" in2="SourceAlpha" operator="in" result="rimCut"/>

        <!-- Combine all lighting passes -->
        <feMerge>
          <feMergeNode in="shadow1"/>
          <feMergeNode in="shadow2"/>
          <feMergeNode in="SourceGraphic"/>
          <feMergeNode in="diffuseCut"/>
          <feMergeNode in="specularCut"/>
          <feMergeNode in="rimCut"/>
        </feMerge>
      </filter>
    </defs>

    <!-- Logo with 3D Filter Applied -->
    <g filter="url(#metallic3D)">
      <image href="data:image/png;base64,${monoBase64}" width="${width}" height="${height}" />
    </g>

    <!-- Glossy diagonal light reflections strictly clipped to the logo shape -->
    <g mask="url(#logoMask)">
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#glossBeam)" style="mix-blend-mode: overlay;" />
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#glossBeam2)" opacity="0.4" style="mix-blend-mode: screen;" />
    </g>

    <!-- 3D Diamond Sparkles with soft glow -->
    <!-- Sparkle 1: Top of L -->
    <g transform="translate(195, 12)">
      <circle cx="50" cy="50" r="30" fill="#FFEDB3" opacity="0.35" filter="blur(8px)"/>
      <path d="M 50 0 Q 50 50 100 50 Q 50 50 50 100 Q 50 50 0 50 Q 50 50 50 0 Z" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="8" fill="#FFE58F" />
      <circle cx="50" cy="50" r="3" fill="#FFFFFF" />
    </g>

    <!-- Sparkle 2: Crest of D -->
    <g transform="translate(735, 230) scale(0.75)">
      <circle cx="50" cy="50" r="25" fill="#FFEDB3" opacity="0.35" filter="blur(6px)"/>
      <path d="M 50 0 Q 50 50 100 50 Q 50 50 50 100 Q 50 50 0 50 Q 50 50 50 0 Z" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="7" fill="#FFE58F" />
      <circle cx="50" cy="50" r="2.5" fill="#FFFFFF" />
    </g>

    <!-- Sparkle 3: Bottom junction loop -->
    <g transform="translate(430, 685) scale(0.6)">
      <circle cx="50" cy="50" r="25" fill="#FFEDB3" opacity="0.35" filter="blur(6px)"/>
      <path d="M 50 0 Q 50 50 100 50 Q 50 50 50 100 Q 50 50 0 50 Q 50 50 50 0 Z" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="6" fill="#FFE58F" />
      <circle cx="50" cy="50" r="2" fill="#FFFFFF" />
    </g>
  </svg>
  `;

  await sharp(Buffer.from(svg3dFilter))
    .png()
    .toFile('public/logo-monograma-3d.png');
  console.log('Created public/logo-monograma-3d.png');

  // Generate 512x512 app icon
  const iconSize = 512;
  const logoInIconSize = 360;

  const iconResized = await sharp('public/logo-monograma-3d.png')
    .resize(logoInIconSize, logoInIconSize, { fit: 'inside' })
    .toBuffer();

  const iconBaseSvg = `
  <svg width="${iconSize}" height="${iconSize}" viewBox="0 0 ${iconSize} ${iconSize}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <!-- Deep Chocolate Background with Warm Radial Sunburst -->
      <radialGradient id="bgGlow" cx="50%" cy="42%" r="68%">
        <stop offset="0%" stop-color="#825B43"/>
        <stop offset="35%" stop-color="#644431"/>
        <stop offset="70%" stop-color="#4A3123"/>
        <stop offset="100%" stop-color="#26170E"/>
      </radialGradient>

      <!-- 3D Metallic Gold Outer Rim -->
      <linearGradient id="rimGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFF2CE"/>
        <stop offset="30%" stop-color="#D1AF6B"/>
        <stop offset="50%" stop-color="#6E4A31"/>
        <stop offset="75%" stop-color="#EED59B"/>
        <stop offset="100%" stop-color="#FFE7AF"/>
      </linearGradient>

      <!-- Glossy Curved Glass Reflection on Top -->
      <linearGradient id="topGlass" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.35"/>
        <stop offset="40%" stop-color="#FFFFFF" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
      </linearGradient>

      <clipPath id="squircleClip">
        <rect width="${iconSize}" height="${iconSize}" rx="115" ry="115"/>
      </clipPath>
    </defs>

    <!-- Base Squircle -->
    <g clip-path="url(#squircleClip)">
      <rect width="${iconSize}" height="${iconSize}" fill="url(#bgGlow)"/>

      <!-- Warm Golden Core Glow behind the logo -->
      <circle cx="256" cy="256" r="170" fill="#E8C782" opacity="0.22" filter="blur(35px)"/>

      <!-- Top Gloss Dome -->
      <path d="M -20 -20 L ${iconSize + 20} -20 L ${iconSize + 20} 190 Q 256 250 -20 190 Z" fill="url(#topGlass)"/>

      <!-- Inner Edge Specular Bevel Line -->
      <rect x="4" y="4" width="${iconSize - 8}" height="${iconSize - 8}" rx="112" ry="112" fill="none" stroke="url(#rimGrad)" stroke-width="5" opacity="0.85"/>
      <rect x="9" y="9" width="${iconSize - 18}" height="${iconSize - 18}" rx="106" ry="106" fill="none" stroke="#FFFFFF" stroke-width="1.5" opacity="0.3"/>
    </g>
  </svg>
  `;

  await sharp(Buffer.from(iconBaseSvg))
    .composite([
      { input: iconResized, gravity: 'center' }
    ])
    .png()
    .toFile('public/pwa-512x512.png');

  await sharp('public/pwa-512x512.png')
    .resize(192, 192)
    .toFile('public/pwa-192x192.png');

  await sharp('public/pwa-512x512.png')
    .resize(180, 180)
    .toFile('public/apple-touch-icon.png');

  await sharp('public/pwa-512x512.png')
    .resize(32, 32)
    .toFile('public/favicon.ico');

  console.log('Regenerated refined 3D assets!');
}

create3DLogo().catch(console.error);
