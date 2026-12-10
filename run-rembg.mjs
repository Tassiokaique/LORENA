import { removeBackground } from '@imgly/background-removal-node';
import fs from 'fs';

async function run() {
  console.log('Starting AI background removal for Dra. Lorena portrait...');
  const inputPath = 'public/dra-lorena.jpg';
  const outputPath = 'public/dra-lorena-cutout.png';

  const blob = await removeBackground(inputPath);
  const buffer = Buffer.from(await blob.arrayBuffer());
  fs.writeFileSync(outputPath, buffer);
  console.log('Background removed successfully! Saved to:', outputPath);
}

run().catch((err) => {
  console.error('Error during background removal:', err);
});
