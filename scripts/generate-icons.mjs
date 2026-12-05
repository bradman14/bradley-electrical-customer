import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

const svg = await readFile('public/favicon.svg')

for (const size of [64, 192, 512]) {
  const name = size === 64 ? 'favicon.png' : `pwa-${size}.png`
  await sharp(svg, { density: 512 }).resize(size, size).png().toFile(`public/${name}`)
  console.log(`generated public/${name}`)
}
