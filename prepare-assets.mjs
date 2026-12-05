import { cp, mkdir } from 'node:fs/promises';

const destination = new URL('./public/pdfjs/', import.meta.url);
await mkdir(destination, { recursive: true });

for (const directory of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
  try {
    await cp(
      new URL(`./node_modules/pdfjs-dist/${directory}`, import.meta.url),
      new URL(directory, destination),
      { recursive: true },
    );
  } catch (error) {
    if (error.code !== 'ENOENT' || directory !== 'iccs') throw error;
  }
}
