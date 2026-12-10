import sharp from 'sharp';
import fs from 'fs';

async function generate() {
  const bgColors = { r: 90, g: 62, b: 45, alpha: 1 }; // #5A3E2D (Marrom Chocolate Nobre)

  // 512x512
  const mono512 = await sharp('public/logo-monograma-white.png')
    .resize(340, 340, { fit: 'inside' })
    .toBuffer();

  await sharp({
    create: {
      width: 512,
      height: 512,
      channels: 4,
      background: bgColors
    }
  })
  .composite([{ input: mono512, gravity: 'center' }])
  .png()
  .toFile('public/pwa-512x512.png');

  // 192x192
  const mono192 = await sharp('public/logo-monograma-white.png')
    .resize(130, 130, { fit: 'inside' })
    .toBuffer();

  await sharp({
    create: {
      width: 192,
      height: 192,
      channels: 4,
      background: bgColors
    }
  })
  .composite([{ input: mono192, gravity: 'center' }])
  .png()
  .toFile('public/pwa-192x192.png');

  // 180x180 (Apple touch icon)
  await sharp({
    create: {
      width: 180,
      height: 180,
      channels: 4,
      background: bgColors
    }
  })
  .composite([{ input: await sharp('public/logo-monograma-white.png').resize(120, 120, { fit: 'inside' }).toBuffer(), gravity: 'center' }])
  .png()
  .toFile('public/apple-touch-icon.png');

  // 32x32 favicon
  await sharp({
    create: {
      width: 32,
      height: 32,
      channels: 4,
      background: bgColors
    }
  })
  .composite([{ input: await sharp('public/logo-monograma-white.png').resize(24, 24, { fit: 'inside' }).toBuffer(), gravity: 'center' }])
  .png()
  .toFile('public/favicon.ico');

  console.log('Ícones oficiais do app gerados com sucesso!');
}

generate();
