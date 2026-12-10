import sharp from 'sharp';
import fs from 'fs';

async function removeBackground() {
  const { data, info } = await sharp('public/dra-lorena.jpg').raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;

  // Mask array: 1 = background (to be removed), 0 = foreground (Dra. Lorena)
  const isBg = new Uint8Array(width * height);
  const visited = new Uint8Array(width * height);

  // Background color model: sampled from borders
  // Let's compute average border color
  let bgR = 0, bgG = 0, bgB = 0, count = 0;
  for (let x = 0; x < width; x++) {
    for (let y of [0, 1, 2, 3, 4]) {
      const idx = (y * width + x) * channels;
      bgR += data[idx];
      bgG += data[idx + 1];
      bgB += data[idx + 2];
      count++;
    }
  }
  bgR /= count;
  bgG /= count;
  bgB /= count;
  console.log('Average border BG color:', bgR, bgG, bgB);

  // Queue for flood fill BFS
  const queue = [];

  function isSimilarToBg(r, g, b, x, y) {
    // Hair is very dark
    if (r < 100 && g < 100 && b < 100) return false;
    // White blazer has high brightness
    const brightness = (r + g + b) / 3;
    if (brightness > 218) return false;
    // Skin has high red and yellow
    if (r > 160 && (r - b) > 35) return false;

    // Check distance to estimated background color at (x, y)
    // Note that background has slight vertical gradient: around y=0 it is ~190, y=height it is ~205
    const localBgBrightness = 185 + (y / height) * 20;
    const diff = Math.abs(brightness - localBgBrightness);
    const colorSaturation = Math.max(r, g, b) - Math.min(r, g, b);

    // Background is low saturation (gray/taupe) and close to localBgBrightness
    return diff < 28 && colorSaturation < 32;
  }

  // Push border pixels
  for (let x = 0; x < width; x++) {
    queue.push(x, 0);
    visited[x] = 1;
    queue.push(x, 1);
    visited[width + x] = 1;
  }
  for (let y = 0; y < height; y++) {
    queue.push(0, y);
    visited[y * width] = 1;
    queue.push(width - 1, y);
    visited[y * width + (width - 1)] = 1;
  }

  let head = 0;
  while (head < queue.length) {
    const x = queue[head++];
    const y = queue[head++];
    const pIdx = y * width + x;
    const dIdx = pIdx * channels;
    const r = data[dIdx], g = data[dIdx + 1], b = data[dIdx + 2];

    if (isSimilarToBg(r, g, b, x, y)) {
      isBg[pIdx] = 1;

      // Check 4 neighbors
      const neighbors = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1]
      ];

      for (const [nx, ny] of neighbors) {
        if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
          const nIdx = ny * width + nx;
          if (!visited[nIdx]) {
            visited[nIdx] = 1;
            queue.push(nx, ny);
          }
        }
      }
    }
  }

  // Create RGBA image
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const src = i * channels;
    const dst = i * 4;
    rgba[dst] = data[src];
    rgba[dst + 1] = data[src + 1];
    rgba[dst + 2] = data[src + 2];
    // Alpha: 0 if background, 255 if foreground
    rgba[dst + 3] = isBg[i] ? 0 : 255;
  }

  // Save raw cutout
  await sharp(rgba, { raw: { width, height, channels: 4 } })
    .png()
    .toFile('public/dra-lorena-cutout-raw.png');

  // Let's smooth the alpha channel using a slight blur on the alpha mask
  const alphaMask = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) {
    alphaMask[i] = isBg[i] ? 0 : 255;
  }

  const blurredAlpha = await sharp(alphaMask, { raw: { width, height, channels: 1 } })
    .blur(1.5)
    .raw()
    .toBuffer();

  for (let i = 0; i < width * height; i++) {
    rgba[i * 4 + 3] = blurredAlpha[i];
  }

  await sharp(rgba, { raw: { width, height, channels: 4 } })
    .png()
    .toFile('public/dra-lorena-cutout.png');

  console.log('Successfully saved public/dra-lorena-cutout.png');
}

removeBackground().catch(console.error);
