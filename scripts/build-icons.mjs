// Renders build/icon.svg into the PNG/ICO assets electron-builder and the tray need.
import sharp from 'sharp'
import pngToIco from 'png-to-ico'
import { readFileSync, writeFileSync, copyFileSync } from 'node:fs'

const svg = readFileSync('build/icon.svg')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const pngs = await Promise.all(sizes.map((s) => sharp(svg, { density: 384 }).resize(s, s).png().toBuffer()))
writeFileSync('build/icon.ico', await pngToIco(pngs))
await sharp(svg, { density: 512 }).resize(512, 512).png().toFile('build/icon.png')
await sharp(svg, { density: 384 }).resize(256, 256).png().toFile('resources/icon.png')
copyFileSync('build/icon.svg', 'src/renderer/src/assets/icon.svg')
console.log('icons written')
