import sharp from 'sharp';
import fs from 'fs';

async function generateAppIcons() {
  console.log('Generating high-contrast 3D Gold App Icons...');

  const width = 882;
  const height = 1024;

  const monoWhiteBuffer = await sharp('public/logo-monograma-white.png').toBuffer();
  const monoWhiteBase64 = monoWhiteBuffer.toString('base64');

  // SVG that renders the monogram in brilliant chiseled 3D metallic gold
  const svgMonogram3DGold = `
  <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <!-- Mask from the exact letter shapes -->
      <mask id="letterMask">
        <image href="data:image/png;base64,${monoWhiteBase64}" width="${width}" height="${height}" />
      </mask>

      <!-- Radiant Polished Gold & Champagne Gradient -->
      <linearGradient id="solidGold" x1="15%" y1="0%" x2="85%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF"/>
        <stop offset="12%" stop-color="#FFF2CE"/>
        <stop offset="28%" stop-color="#F7D78E"/>
        <stop offset="48%" stop-color="#D4AF37"/>
        <stop offset="68%" stop-color="#B88A35"/>
        <stop offset="85%" stop-color="#FCEABF"/>
        <stop offset="100%" stop-color="#996E25"/>
      </linearGradient>

      <!-- Specular Bevel Beam -->
      <linearGradient id="specularBeam" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
        <stop offset="38%" stop-color="#FFFFFF" stop-opacity="0.1"/>
        <stop offset="48%" stop-color="#FFFFFF" stop-opacity="0.9"/>
        <stop offset="52%" stop-color="#FFFBEB" stop-opacity="0.95"/>
        <stop offset="62%" stop-color="#FFFFFF" stop-opacity="0.1"/>
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
      </linearGradient>

      <!-- 3D Bevel & Lighting Filter -->
      <filter id="chiseledGold3D" x="-30%" y="-30%" width="160%" height="160%">
        <!-- Deep drop shadow -->
        <feGaussianBlur in="SourceAlpha" stdDeviation="18" result="blurDeep"/>
        <feOffset in="blurDeep" dx="14" dy="26" result="offsetDeep"/>
        <feFlood flood-color="#100703" flood-opacity="0.8" result="colorDeep"/>
        <feComposite in="colorDeep" in2="offsetDeep" operator="in" result="shadowDeep"/>

        <!-- Contact 3D shadow -->
        <feGaussianBlur in="SourceAlpha" stdDeviation="6" result="blurContact"/>
        <feOffset in="blurContact" dx="4" dy="8" result="offsetContact"/>
        <feFlood flood-color="#241208" flood-opacity="0.95" result="colorContact"/>
        <feComposite in="colorContact" in2="offsetContact" operator="in" result="shadowContact"/>

        <!-- Height map -->
        <feGaussianBlur in="SourceAlpha" stdDeviation="5.5" result="heightMap"/>

        <!-- Specular Highlight (Rim / Chiseling) -->
        <feSpecularLighting in="heightMap" surfaceScale="11" specularConstant="2.8" specularExponent="36" lighting-color="#FFFFFF" result="specLight">
          <fePointLight x="-250" y="-450" z="850"/>
        </feSpecularLighting>
        <feComposite in="specLight" in2="SourceAlpha" operator="in" result="specCut"/>

        <!-- Warm Golden Secondary Rim -->
        <feSpecularLighting in="heightMap" surfaceScale="7" specularConstant="1.5" specularExponent="24" lighting-color="#FFE094" result="rimLight">
          <fePointLight x="1200" y="1500" z="550"/>
        </feSpecularLighting>
        <feComposite in="rimLight" in2="SourceAlpha" operator="in" result="rimCut"/>

        <feMerge>
          <feMergeNode in="shadowDeep"/>
          <feMergeNode in="shadowContact"/>
          <feMergeNode in="SourceGraphic"/>
          <feMergeNode in="specCut"/>
          <feMergeNode in="rimCut"/>
        </feMerge>
      </filter>
    </defs>

    <!-- Base Solid Gold Body with 3D Filter -->
    <g filter="url(#chiseledGold3D)">
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#solidGold)" mask="url(#letterMask)" />
    </g>

    <!-- Specular Light Beam across the gold surface -->
    <g mask="url(#letterMask)">
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#specularBeam)" style="mix-blend-mode: overlay;" />
    </g>

    <!-- Brilliant Diamonds / Star Glints -->
    <!-- Top-left tip -->
    <g transform="translate(195, 12)">
      <circle cx="50" cy="50" r="32" fill="#FFE59E" opacity="0.4" filter="blur(8px)"/>
      <path d="M 50 0 Q 50 50 100 50 Q 50 50 50 100 Q 50 50 0 50 Q 50 50 50 0 Z" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="9" fill="#FFF2B8" />
      <circle cx="50" cy="50" r="3.5" fill="#FFFFFF" />
    </g>

    <!-- Main crest of the D -->
    <g transform="translate(735, 230) scale(0.85)">
      <circle cx="50" cy="50" r="30" fill="#FFE59E" opacity="0.4" filter="blur(8px)"/>
      <path d="M 50 0 Q 50 50 100 50 Q 50 50 50 100 Q 50 50 0 50 Q 50 50 50 0 Z" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="8" fill="#FFF2B8" />
      <circle cx="50" cy="50" r="3" fill="#FFFFFF" />
    </g>

    <!-- Bottom flourish -->
    <g transform="translate(430, 685) scale(0.7)">
      <circle cx="50" cy="50" r="26" fill="#FFE59E" opacity="0.4" filter="blur(7px)"/>
      <path d="M 50 0 Q 50 50 100 50 Q 50 50 50 100 Q 50 50 0 50 Q 50 50 50 0 Z" fill="#FFFFFF" />
      <circle cx="50" cy="50" r="7" fill="#FFF2B8" />
      <circle cx="50" cy="50" r="2.5" fill="#FFFFFF" />
    </g>
  </svg>
  `;

  // Render transparent 3D gold monogram
  await sharp(Buffer.from(svgMonogram3DGold))
    .png()
    .toFile('public/logo-monograma-3d.png');
  console.log('Saved public/logo-monograma-3d.png');

  // Build 512x512 App Icon
  const iconSize = 512;
  const logoInIconSize = 370;

  const monoResized = await sharp('public/logo-monograma-3d.png')
    .resize(logoInIconSize, logoInIconSize, { fit: 'inside' })
    .toBuffer();

  const iconSvg = `
  <svg width="${iconSize}" height="${iconSize}" viewBox="0 0 ${iconSize} ${iconSize}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <!-- Deep Rich Chocolate Radial Gradient -->
      <radialGradient id="bgGlow" cx="50%" cy="40%" r="72%">
        <stop offset="0%" stop-color="#885E46"/>
        <stop offset="35%" stop-color="#644330"/>
        <stop offset="70%" stop-color="#462E20"/>
        <stop offset="100%" stop-color="#24150D"/>
      </radialGradient>

      <!-- 3D Gold Squircle Outer Rim -->
      <linearGradient id="rimGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#FFF5D6"/>
        <stop offset="25%" stop-color="#E5C178"/>
        <stop offset="50%" stop-color="#6E482F"/>
        <stop offset="75%" stop-color="#F2DBA5"/>
        <stop offset="100%" stop-color="#FFEFC2"/>
      </linearGradient>

      <!-- Gloss Dome -->
      <linearGradient id="topGlass" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.35"/>
        <stop offset="45%" stop-color="#FFFFFF" stop-opacity="0.08"/>
        <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
      </linearGradient>

      <clipPath id="squircle">
        <rect width="${iconSize}" height="${iconSize}" rx="112" ry="112"/>
      </clipPath>
    </defs>

    <g clip-path="url(#squircle)">
      <!-- Chocolate Background -->
      <rect width="${iconSize}" height="${iconSize}" fill="url(#bgGlow)"/>

      <!-- Warm Golden Backlight Glow behind the D -->
      <circle cx="256" cy="256" r="175" fill="#E8C782" opacity="0.25" filter="blur(35px)"/>

      <!-- Top Glass Gloss -->
      <path d="M -20 -20 L ${iconSize + 20} -20 L ${iconSize + 20} 200 Q 256 265 -20 200 Z" fill="url(#topGlass)"/>

      <!-- Outer 3D Gold Bevel Rim -->
      <rect x="4" y="4" width="${iconSize - 8}" height="${iconSize - 8}" rx="108" ry="108" fill="none" stroke="url(#rimGrad)" stroke-width="6" opacity="0.9"/>
      <rect x="9" y="9" width="${iconSize - 18}" height="${iconSize - 18}" rx="103" ry="103" fill="none" stroke="#FFFFFF" stroke-width="1.5" opacity="0.35"/>
    </g>
  </svg>
  `;

  // Composite 512x512
  await sharp(Buffer.from(iconSvg))
    .composite([
      { input: monoResized, gravity: 'center' }
    ])
    .png()
    .toFile('public/pwa-512x512.png');
  console.log('Saved public/pwa-512x512.png');

  // 192x192
  await sharp('public/pwa-512x512.png')
    .resize(192, 192)
    .png()
    .toFile('public/pwa-192x192.png');
  console.log('Saved public/pwa-192x192.png');

  // apple-touch-icon 180x180
  await sharp('public/pwa-512x512.png')
    .resize(180, 180)
    .png()
    .toFile('public/apple-touch-icon.png');
  console.log('Saved public/apple-touch-icon.png');

  // favicon.ico
  await sharp('public/pwa-512x512.png')
    .resize(32, 32)
    .png()
    .toFile('public/favicon.ico');
  console.log('Saved public/favicon.ico');

  // Also replace icon.svg with self-contained embedded base64 SVG so mobile browsers don't fail!
  const pwa512Buffer = await sharp('public/pwa-512x512.png').toBuffer();
  const pwa512Base64 = pwa512Buffer.toString('base64');
  const selfContainedSvg = `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
    <image href="data:image/png;base64,${pwa512Base64}" width="512" height="512" />
  </svg>
  `;
  fs.writeFileSync('public/icon.svg', selfContainedSvg.trim());
  console.log('Saved self-contained public/icon.svg');
}

generateAppIcons().catch(console.error);
