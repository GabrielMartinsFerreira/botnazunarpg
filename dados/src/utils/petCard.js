/**
 * petCard.js — Gerador de card visual de Pets para WhatsApp Bot
 *
 * Requisitos: npm install canvas
 * Uso: import { generatePetCard } from './utils/petCard.js';
 *      const buffer = await generatePetCard(petData);
 *      await nazu.sendMessage(from, { image: buffer, caption: '...' }, { quoted: info });
 */

import { createCanvas, loadImage } from 'canvas';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = path.dirname(__filename);
const PET_ASSETS_DIR = path.join(__dirname, 'pet_assets');

// ── Utilitários ───────────────────────────────────────────────────────
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

function starField(ctx, W, H, seed) {
  let rng = seed;
  const rand = () => { rng = (rng * 1664525 + 1013904223) & 0xFFFFFFFF; return (rng >>> 0) / 0xFFFFFFFF; };
  for (let i = 0; i < 280; i++) {
    const sx = rand() * W;
    const sy = rand() * H;
    const br = rand() > 0.93 ? 220 + rand() * 35 : 80 + rand() * 100;
    const sz = rand() > 0.96 ? 1.5 : 0.8;
    ctx.beginPath();
    ctx.arc(sx, sy, sz, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(${Math.round(br)},${Math.round(br)},${Math.min(255, Math.round(br + 40))},${0.6 + rand() * 0.4})`;
    ctx.fill();
  }
}

function nebula(ctx, W, H) {
  const g1 = ctx.createRadialGradient(W * 0.25, H * 0.2, 0, W * 0.25, H * 0.2, 280);
  g1.addColorStop(0, 'rgba(70,20,140,0.30)');
  g1.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g1; ctx.fillRect(0, 0, W, H);

  const g2 = ctx.createRadialGradient(W * 0.8, H * 0.55, 0, W * 0.8, H * 0.55, 220);
  g2.addColorStop(0, 'rgba(20,50,130,0.25)');
  g2.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g2; ctx.fillRect(0, 0, W, H);
}

function progressBar(ctx, x, y, w, h, pct, colorA, colorB, label, valLabel) {
  roundRect(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(8,6,26,0.85)'; ctx.fill();
  ctx.strokeStyle = 'rgba(80,65,130,0.5)'; ctx.lineWidth = 0.5; ctx.stroke();

  const fw = Math.max(h, (w - 2) * clamp(pct, 0, 100) / 100);
  const bg = ctx.createLinearGradient(x, 0, x + fw, 0);
  bg.addColorStop(0, colorA); bg.addColorStop(1, colorB);
  roundRect(ctx, x + 1, y + 1, fw - 2, h - 2, (h - 2) / 2);
  ctx.fillStyle = bg; ctx.fill();

  ctx.font = '400 13px sans-serif';
  ctx.fillStyle = '#a0aed8'; ctx.textAlign = 'left';
  ctx.fillText(label, x, y - 5);
  ctx.fillStyle = '#e8d060'; ctx.textAlign = 'right';
  ctx.fillText(valLabel, x + w, y - 5);
}

function runicBorder(ctx, W, H) {
  ctx.save();
  ctx.shadowColor = '#c9a84c'; ctx.shadowBlur = 20;
  ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 2.5;
  roundRect(ctx, 8, 8, W - 16, H - 16, 14); ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.strokeStyle = '#6a5025'; ctx.lineWidth = 1;
  roundRect(ctx, 14, 14, W - 28, H - 28, 10); ctx.stroke();

  const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃᛇᛈᛉᛊᛏᛒᛖᛗᛚᛜᛞᛟ';
  ctx.font = '11px serif'; ctx.fillStyle = 'rgba(201,168,76,0.55)';
  ctx.textAlign = 'center';
  const sp = 15, rc = Math.floor((W - 56) / sp);
  for (let i = 0; i < rc; i++) {
    ctx.fillText(runes[i % runes.length], 28 + i * sp, 28);
    ctx.fillText(runes[(i + 10) % runes.length], 28 + i * sp, H - 14);
  }
  ctx.restore();
}

// ── Tipos de ícones de equipamentos ──────────────────────────────────
function getEquipType(name) {
  const l = name.toLowerCase();
  if (/espada|sword|arma|lança|arco|mata|draconico|dagger|adaga|blade|cajado|staff/.test(l)) return 'weapon';
  if (/armadura|armor|cota|manto|capa|robe/.test(l)) return 'armor';
  if (/escudo|shield/.test(l)) return 'shield';
  if (/elmo|capacete|helmet/.test(l)) return 'helmet';
  if (/botas|boots|sapatos/.test(l)) return 'boots';
  if (/anel|ring|amuleto|colar|bracelete|necklace/.test(l)) return 'ring';
  if (/poção|pocao|potion|elixir/.test(l)) return 'potion';
  if (/orbe|orb|cristal|runa/.test(l)) return 'orb';
  return 'box';
}

// Ícones desenhados no canvas (sem depender de emoji)
function drawEquipIconShape(ctx, type, cx, cy, s) {
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  switch (type) {
    case 'weapon': {
      // Espada diagonal
      ctx.strokeStyle = '#ff8040'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(cx - s * 0.4, cy + s * 0.4); ctx.lineTo(cx + s * 0.4, cy - s * 0.4); ctx.stroke();
      // Guarda
      ctx.beginPath(); ctx.moveTo(cx - s * 0.18, cy - s * 0.05); ctx.lineTo(cx + s * 0.18, cy + s * 0.05); ctx.stroke();
      // Punho
      ctx.strokeStyle = '#c06020'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(cx - s * 0.4, cy + s * 0.4); ctx.lineTo(cx - s * 0.28, cy + s * 0.28); ctx.stroke();
      break;
    }
    case 'armor': {
      // Armadura — retângulo arredondado
      ctx.fillStyle = '#3878d0';
      roundRect(ctx, cx - s * 0.38, cy - s * 0.42, s * 0.76, s * 0.84, s * 0.12);
      ctx.fill();
      // reflexo
      ctx.fillStyle = 'rgba(160,200,255,0.35)';
      roundRect(ctx, cx - s * 0.26, cy - s * 0.32, s * 0.24, s * 0.38, s * 0.08);
      ctx.fill();
      break;
    }
    case 'shield': {
      // Escudo clássico
      ctx.fillStyle = '#2860c8';
      ctx.beginPath();
      ctx.moveTo(cx, cy - s * 0.42);
      ctx.lineTo(cx + s * 0.40, cy - s * 0.18);
      ctx.lineTo(cx + s * 0.40, cy + s * 0.14);
      ctx.quadraticCurveTo(cx + s * 0.40, cy + s * 0.44, cx, cy + s * 0.44);
      ctx.quadraticCurveTo(cx - s * 0.40, cy + s * 0.44, cx - s * 0.40, cy + s * 0.14);
      ctx.lineTo(cx - s * 0.40, cy - s * 0.18);
      ctx.closePath(); ctx.fill();
      // divisória
      ctx.strokeStyle = 'rgba(120,180,255,0.5)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx, cy - s * 0.38); ctx.lineTo(cx, cy + s * 0.32); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - s * 0.35, cy); ctx.lineTo(cx + s * 0.35, cy); ctx.stroke();
      break;
    }
    case 'helmet': {
      // Capacete — semicírculo + aba
      ctx.fillStyle = '#5090d0';
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.06, s * 0.38, Math.PI, 0); ctx.fill();
      ctx.fillRect(cx - s * 0.44, cy - s * 0.06, s * 0.88, s * 0.16);
      // visor
      ctx.strokeStyle = 'rgba(180,220,255,0.6)'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(cx - s * 0.22, cy + s * 0.05); ctx.lineTo(cx + s * 0.22, cy + s * 0.05); ctx.stroke();
      break;
    }
    case 'boots': {
      // Bota estilizada
      ctx.fillStyle = '#8a5020';
      ctx.fillRect(cx - s * 0.22, cy - s * 0.42, s * 0.32, s * 0.68);
      ctx.fillRect(cx - s * 0.22, cy + s * 0.22, s * 0.52, s * 0.18);
      break;
    }
    case 'ring': {
      // Anel — círculo dourado com gema
      ctx.strokeStyle = '#e8c820'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(cx, cy, s * 0.32, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#60d8ff';
      ctx.beginPath(); ctx.arc(cx, cy - s * 0.32, s * 0.1, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'potion': {
      // Frasco
      ctx.fillStyle = '#9030c0';
      ctx.beginPath(); ctx.arc(cx, cy + s * 0.08, s * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#7020a0';
      ctx.fillRect(cx - s * 0.12, cy - s * 0.38, s * 0.24, s * 0.26);
      // brilho
      ctx.fillStyle = 'rgba(220,160,255,0.5)';
      ctx.beginPath(); ctx.arc(cx - s * 0.1, cy, s * 0.1, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'orb': {
      // Orbe mágico
      const og = ctx.createRadialGradient(cx - s * 0.1, cy - s * 0.1, 0, cx, cy, s * 0.38);
      og.addColorStop(0, '#c0e8ff'); og.addColorStop(0.5, '#4080e0'); og.addColorStop(1, '#1020a0');
      ctx.fillStyle = og;
      ctx.beginPath(); ctx.arc(cx, cy, s * 0.38, 0, Math.PI * 2); ctx.fill();
      break;
    }
    default: {
      // Caixinha
      ctx.fillStyle = '#b09020';
      roundRect(ctx, cx - s * 0.34, cy - s * 0.34, s * 0.68, s * 0.68, s * 0.1);
      ctx.fill();
      ctx.strokeStyle = '#e0c040'; ctx.lineWidth = 1;
      roundRect(ctx, cx - s * 0.34, cy - s * 0.34, s * 0.68, s * 0.68, s * 0.1);
      ctx.stroke();
      ctx.strokeStyle = '#e0c040'; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(cx, cy - s * 0.34); ctx.lineTo(cx, cy + s * 0.34); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - s * 0.34, cy); ctx.lineTo(cx + s * 0.34, cy); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawScroll(ctx, equips, x, y, w, h) {
  // Cap top
  const cap = ctx.createLinearGradient(x, y, x, y + 18);
  cap.addColorStop(0, '#8a6030'); cap.addColorStop(0.5, '#c89850'); cap.addColorStop(1, '#8a6030');
  roundRect(ctx, x - 4, y, w + 8, 18, 9);
  ctx.fillStyle = cap; ctx.fill();
  ctx.strokeStyle = 'rgba(90,60,20,0.5)'; ctx.lineWidth = 1; ctx.stroke();

  // Body
  const sg = ctx.createLinearGradient(x, y + 18, x, y + h - 18);
  sg.addColorStop(0, '#dfc898'); sg.addColorStop(0.5, '#ecd8a8'); sg.addColorStop(1, '#d4b878');
  ctx.fillStyle = sg;
  ctx.fillRect(x, y + 14, w, h - 28);
  ctx.strokeStyle = 'rgba(140,100,40,0.4)'; ctx.lineWidth = 0.5;
  ctx.strokeRect(x, y + 14, w, h - 28);

  // Aged texture lines
  ctx.strokeStyle = 'rgba(130,95,40,0.18)'; ctx.lineWidth = 0.5;
  for (let i = 0; i < 7; i++) {
    ctx.beginPath(); ctx.moveTo(x + 6, y + 36 + i * 20); ctx.lineTo(x + w - 6, y + 36 + i * 20); ctx.stroke();
  }

  // Cap bottom
  roundRect(ctx, x - 4, y + h - 18, w + 8, 18, 9);
  ctx.fillStyle = cap; ctx.fill();
  ctx.strokeStyle = 'rgba(90,60,20,0.5)'; ctx.lineWidth = 1; ctx.stroke();

  // Title
  ctx.font = 'bold 13px serif'; ctx.fillStyle = '#3a1e06';
  ctx.textAlign = 'center'; ctx.fillText('Equipamento:', x + w / 2, y + 32);

  // Items com ícones geométricos (sem dependência de emoji)
  ctx.textAlign = 'left';
  equips.slice(0, 6).forEach((eq, i) => {
    const type = getEquipType(eq);
    const iy = y + 52 + i * 22;
    drawEquipIconShape(ctx, type, x + 16, iy - 4, 14);
    ctx.font = '11px sans-serif'; ctx.fillStyle = '#3a2010';
    ctx.fillText(eq.length > 17 ? eq.substring(0, 17) + '…' : eq, x + 30, iy);
  });
}

// ── Prompts por tipo de pet (fantasy portrait realista) ──────────────
// Chave = pet.type (imutável), valor = prompt ou 'static' (arquivo em disco)
const PET_TYPE_PROMPTS = {
  // Assets permanentes em disco
  mascote_raro: 'static',
  astralion:    'static',
  astralion_divino_supremo: 'static',

  // Tipos base da loja
  lobo: [
    'majestic alpha wolf, fantasy RPG art',
    'silver white fur, bright ice blue glowing eyes',
    'magical blue and white aura, moonlight glow',
    'detailed fluffy fur, fierce expression',
    'colorful fantasy illustration, bright vivid colors',
    'dramatic lighting, high detail, trending on artstation',
    'simple gradient background, no text',
  ].join(', '),

  dragao: [
    'majestic fire dragon, fantasy RPG art',
    'bright red orange gold metallic scales, glowing amber eyes',
    'flames and sparks erupting, fire breath',
    'detailed scale texture, powerful stance',
    'colorful fantasy illustration, warm vivid colors',
    'dramatic fire lighting, high detail, trending on artstation',
    'simple gradient background, no text',
  ].join(', '),

  fenix: [
    'legendary phoenix bird, fantasy RPG art',
    'golden crimson orange blazing fire feathers',
    'radiant glowing eyes, ember trails, wings spread wide',
    'brilliant flames all around, magical fire aura',
    'colorful fantasy illustration, warm vivid vibrant colors',
    'radiant dramatic lighting, high detail, trending on artstation',
    'simple gradient background, no text',
  ].join(', '),

  tigre: [
    'majestic magical tiger, fantasy RPG art',
    'vivid orange black striped fur, glowing purple arcane rune markings',
    'fierce bright amber eyes, arcane energy crackling',
    'detailed fur texture, powerful battle pose',
    'colorful fantasy illustration, vivid vibrant colors',
    'dramatic golden arcane lighting, high detail, trending on artstation',
    'simple gradient background, no text',
  ].join(', '),

  aguia: [
    'majestic war eagle, fantasy RPG art',
    'brilliant white golden feathers, electric blue lightning aura',
    'piercing golden eyes, lightning crackling around wings',
    'detailed feather texture, wings spread heroically',
    'colorful fantasy illustration, bright vivid colors',
    'dramatic electric white lightning lighting, high detail, trending on artstation',
    'simple gradient background, no text',
  ].join(', '),
};

// ── Cache em memória ──────────────────────────────────────────────────
const petImageMemCache = new Map();

// ── Garante diretório de assets ───────────────────────────────────────
function ensureAssetsDir() {
  if (!existsSync(PET_ASSETS_DIR)) mkdirSync(PET_ASSETS_DIR, { recursive: true });
}

// ── Salva imagem carregada em disco para persistência ─────────────────
async function saveImageToDisk(img, filename) {
  try {
    ensureAssetsDir();
    const c = createCanvas(img.width, img.height);
    c.getContext('2d').drawImage(img, 0, 0);
    writeFileSync(path.join(PET_ASSETS_DIR, filename), c.toBuffer('image/png'));
  } catch { /* silencia erros de I/O */ }
}

// ── Carrega imagem do disco (cache persistente) ───────────────────────
async function loadImageFromDisk(filename) {
  try {
    const fpath = path.join(PET_ASSETS_DIR, filename);
    if (!existsSync(fpath)) return null;
    return await loadImage(readFileSync(fpath));
  } catch { return null; }
}

// ── Normaliza o tipo (remove acentos e minúsculas) ────────────────────
function normalizeType(str) {
  return (str || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '') // remove acentos
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/__+/g, '_')
    .replace(/^_|_$/g, '');
}

// ── Nome do arquivo de cache — baseado no TIPO (imutável), nunca no nome
function petCacheFilename(petType, petName) {
  const key = normalizeType(petType) || normalizeType(petName);
  return `${key}.png`; // fixo por tipo — não varia com seed/renomes
}

// ── Monta prompt realista para qualquer pet ───────────────────────────
// SEMPRE usa petType como base — se o jogador renomear o pet,
// o tipo não muda e a imagem permanece a mesma.
function buildPetPrompt(petType, petName) {
  const tNorm = normalizeType(petType);

  // 1. Prompt específico para o tipo base
  if (PET_TYPE_PROMPTS[tNorm] && PET_TYPE_PROMPTS[tNorm] !== 'static') {
    return PET_TYPE_PROMPTS[tNorm];
  }

  // 2. Fallback genérico — usa o tipo como descrição da criatura (não o nome renomeado)
  const creatureName = petType || petName;
  return [
    `majestic ${creatureName}`,
    'fantasy RPG creature portrait',
    'detailed fur or scales or feathers texture',
    'magical glowing eyes',
    'dark atmospheric background with particles and stars',
    'dramatic rim lighting',
    'painterly digital art, high quality fantasy art',
    'no text no watermark',
  ].join(', ');
}

// ── Assets estáticos permanentes por tipo ─────────────────────────────
// Arquivo em disco gerado 1× — nunca regenerado, não consulta API.
// Todos os tipos base + evoluções do mascote mapeiam para um arquivo único.
const STATIC_TYPE_FILES = {
  // Mascote premium — todas as evoluções usam a mesma arte do cervo mágico
  mascote_raro:       'mascote_raro.png',
  // Pet mítico — Astralion Soberano (evoluções 1-5 usam a mesma arte)
  astralion:          'astralion.png',
  // Astralion Divino Supremo (evolução 6, despertar Divindade Nv.350) — arte exclusiva
  astralion_divino_supremo: 'astralion_divino_supremo.png',
  // Tipos base da loja — art definitiva, imutável
  lobo:               'lobo.png',
  dragao:             'dragao.png',
  fenix:              'fenix.png',
  tigre:              'tigre.png',
  aguia:              'aguia.png',
};

// ── Busca e cacheia imagem em background (sem bloquear o card) ────────
async function _fetchAndCache(memKey, diskFile, url) {
  try {
    const img = await Promise.race([
      loadImage(url),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 22000)),
    ]);
    petImageMemCache.set(memKey, img);
    if (petImageMemCache.size > 50) petImageMemCache.delete(petImageMemCache.keys().next().value);
    saveImageToDisk(img, diskFile);
  } catch {
    // falhou silenciosamente — próxima chamada tenta de novo
  } finally {
    petImageMemCache.delete(memKey + '_fetching');
  }
}

// ── Busca imagem do pet (disco → memória → background fetch) ──────────
//
// SEGURANÇA: a chave de cache e o prompt são baseados em petType (imutável),
// nunca em petName (que o jogador pode renomear).
// Resultado: renomear "Lobo" para "Batatão" não muda a imagem do card.
//
// Fluxo:
//  • 1ª chamada (tipo novo) → retorna null (fallback emoji) + inicia fetch IA em bg
//  • 2ª chamada → imagem do cache (memória ou disco)
async function fetchPetImage(petName, petType, petEmoji, seed) {
  const tNorm    = normalizeType(petType) || normalizeType(petName);
  const memKey   = tNorm;                          // chave estável pelo tipo
  const diskFile = petCacheFilename(petType, petName); // arquivo por tipo

  // 1. Asset estático permanente (ex.: mascote_raro, astralion — arquivo pré-gerado)
  const staticFile = STATIC_TYPE_FILES[tNorm];
  if (staticFile) {
    const mem = petImageMemCache.get(staticFile);
    if (mem) return mem;
    const img = await loadImageFromDisk(staticFile);
    if (img) { petImageMemCache.set(staticFile, img); return img; }
    // Asset estático ausente do disco → NÃO gera via IA (evitaria arte errada).
    // Retorna null para o card usar o emoji como fallback até o arquivo ser provido.
    return null;
  }

  // 2. Cache em memória
  const memImg = petImageMemCache.get(memKey);
  if (memImg) return memImg;

  // 3. Cache em disco (persistente entre reinícios do bot)
  const diskImg = await loadImageFromDisk(diskFile);
  if (diskImg) {
    petImageMemCache.set(memKey, diskImg);
    return diskImg;
  }

  // 4. Não encontrado → dispara fetch em background, retorna null agora
  //    O card mostra o emoji como fallback; na próxima chamada usa a imagem IA
  if (!petImageMemCache.has(memKey + '_fetching')) {
    petImageMemCache.set(memKey + '_fetching', true);
    const prompt = buildPetPrompt(petType, petName);
    // Seed fixo por tipo para o mesmo tipo sempre gerar a mesma imagem
    const typeSeed = tNorm.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
    const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
      `?width=320&height=320&nologo=true&seed=${typeSeed}&model=turbo`;
    _fetchAndCache(memKey, diskFile, url); // sem await
  }

  return null;
}

// ── Pré-geração de imagens no startup do bot ──────────────────────────
// Chame esta função ao iniciar o bot para ter todas as imagens prontas.
export async function preloadPetImages() {
  const types = Object.keys(PET_TYPE_PROMPTS).filter(t => PET_TYPE_PROMPTS[t] !== 'static');
  for (const type of types) {
    const diskFile = `${type}.png`;
    const exists = existsSync(path.join(PET_ASSETS_DIR, diskFile));
    if (!exists) {
      const prompt = PET_TYPE_PROMPTS[type];
      const typeSeed = type.split('').reduce((a, c) => a + c.charCodeAt(0), 0);
      const url = `https://image.pollinations.ai/prompt/${encodeURIComponent(prompt)}` +
        `?width=320&height=320&nologo=true&seed=${typeSeed}&model=turbo`;
      _fetchAndCache(type, diskFile, url); // sem await — roda em background
    }
  }
}

// ── Desenha fallback quando imagem não carrega ────────────────────────
function drawPetFallback(ctx, piX, piY, piW, piH, petEmoji, petName) {
  // Fundo degradê suave
  const fg = ctx.createRadialGradient(
    piX + piW / 2, piY + piH / 2, 10,
    piX + piW / 2, piY + piH / 2, piW * 0.7,
  );
  fg.addColorStop(0, 'rgba(60,30,120,0.70)');
  fg.addColorStop(1, 'rgba(10,6,28,0.90)');
  roundRect(ctx, piX, piY, piW, piH, 10);
  ctx.fillStyle = fg; ctx.fill();

  // Emoji grande centralizado
  ctx.font = '64px sans-serif'; ctx.textAlign = 'center';
  ctx.shadowColor = '#a060ff'; ctx.shadowBlur = 20;
  ctx.fillText(petEmoji, piX + piW / 2, piY + piH / 2 + 8);
  ctx.shadowBlur = 0;

  // Nome embaixo
  ctx.font = 'italic 11px sans-serif';
  ctx.fillStyle = 'rgba(180,160,220,0.55)';
  ctx.fillText(petName, piX + piW / 2, piY + piH - 10);
}

// ── Função principal ──────────────────────────────────────────────────
export async function generatePetCard(data) {
  const {
    trainerName = 'Treinador',
    trainerInitials = 'TR',
    totalPets = 1,
    maxPets = 6,
    petSlot = 1,
    petEmoji = '🐾',
    petName = 'Pet',
    petType = '',
    level = 1,
    hp = 100, maxHp = 100,
    attack = 10, defense = 5, speed = 10,
    exp = 0,
    evolutions = 0,
    wins = 0, losses = 0,
    hunger = 100, mood = 100,
    status = '',
    equipment = [],
    isTraining = false,
    trainingMinLeft = 0,
    xpRetido = 0,
  } = data;

  const W = 540, H = 920;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // ── Busca imagem do pet em paralelo com o desenho do fundo ─────────
  // Astralion Divino Supremo (evolução 6) usa arte exclusiva — troca o tipo de
  // imagem mantendo o tipo real do pet ('astralion') intacto no resto do sistema.
  const imageType = (normalizeType(petType) === 'astralion' && (evolutions || 0) >= 6)
    ? 'astralion_divino_supremo'
    : petType;
  const petImgPromise = fetchPetImage(petName, imageType, petEmoji, level * 997 + wins * 31 + petSlot);

  // ── Background ────────────────────────────────────────────────────
  ctx.fillStyle = '#080618'; ctx.fillRect(0, 0, W, H);
  starField(ctx, W, H, level * 997 + wins * 31);
  nebula(ctx, W, H);

  // ── Title bar ─────────────────────────────────────────────────────
  const tg = ctx.createLinearGradient(0, 36, 0, 82);
  tg.addColorStop(0, 'rgba(30,18,65,0.95)');
  tg.addColorStop(1, 'rgba(12,8,30,0.95)');
  ctx.fillStyle = tg; ctx.fillRect(20, 36, W - 40, 48);
  ctx.strokeStyle = 'rgba(201,168,76,0.3)'; ctx.lineWidth = 0.5;
  ctx.strokeRect(20, 36, W - 40, 48);

  ctx.font = 'bold 18px serif'; ctx.fillStyle = '#e8d070';
  ctx.textAlign = 'center'; ctx.shadowColor = '#c9a84c'; ctx.shadowBlur = 10;
  ctx.fillText('MEUS PETS — PAINEL DE CONTROLE', W / 2, 67);
  ctx.shadowBlur = 0;

  // ── Trainer block ─────────────────────────────────────────────────
  ctx.fillStyle = 'rgba(18,14,48,0.88)';
  roundRect(ctx, 24, 92, W - 48, 58, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(90,78,150,0.45)'; ctx.lineWidth = 0.8; ctx.stroke();

  ctx.fillStyle = '#221a60';
  ctx.beginPath(); ctx.arc(58, 121, 20, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#c9a84c'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.font = 'bold 12px serif'; ctx.fillStyle = '#e8d070'; ctx.textAlign = 'center';
  ctx.fillText(trainerInitials.substring(0, 2).toUpperCase(), 58, 126);

  ctx.textAlign = 'left';
  ctx.font = 'bold 12px sans-serif'; ctx.fillStyle = '#d0b8ff';
  ctx.fillText('🐾 MEUS PETS', 86, 111);
  ctx.font = '12px sans-serif'; ctx.fillStyle = '#8898cc';
  ctx.fillText('Treinador: ' + trainerName, 86, 128);
  ctx.fillText('Total de Pets: ' + totalPets + '/' + maxPets, 86, 144);

  ctx.strokeStyle = 'rgba(201,168,76,0.35)'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(24, 156); ctx.lineTo(W - 24, 156); ctx.stroke();

  // ── Pet name row ──────────────────────────────────────────────────
  const evStars = '⭐'.repeat(evolutions);
  const hungerTag = hunger < 20 ? ' 🍖 Fome crítica' : hunger < 40 ? ' 🍖 Com fome' : '';
  const statusFinal = status || (isTraining ? '🏋️ Treinando' : hp / maxHp < 0.3 ? '🩸 HP Crítico' : hunger < 20 ? '🍖 Com fome' : '✅ Saudável');

  ctx.font = 'bold 15px sans-serif'; ctx.fillStyle = '#ddd0ff'; ctx.textAlign = 'left';
  ctx.shadowColor = '#8050ff'; ctx.shadowBlur = 8;
  ctx.fillText(`${petSlot}. ${petEmoji} ${petName}${evStars ? ' ' + evStars : ''}${hungerTag}`, 28, 178);
  ctx.shadowBlur = 0;

  ctx.strokeStyle = 'rgba(120,100,180,0.25)'; ctx.lineWidth = 0.5;
  ctx.beginPath(); ctx.moveTo(24, 185); ctx.lineTo(W - 24, 185); ctx.stroke();

  // ── Stats (left column) ───────────────────────────────────────────
  const sx = 28, sy = 200, lh = 22;
  const maxExp = level * 100;

  ctx.font = '13px sans-serif'; ctx.textAlign = 'left';
  ctx.fillStyle = '#60a8e8';
  ctx.fillText('📊 Level ' + level + ' | ', sx, sy);
  const lvW = ctx.measureText('📊 Level ' + level + ' | ').width;
  ctx.fillStyle = '#f0e050';
  ctx.fillText('💫 ' + exp + '/' + maxExp + ' EXP', sx + lvW, sy);

  ctx.fillStyle = '#e04060'; ctx.fillText('❤️ HP: ', sx, sy + lh);
  const hpLW = ctx.measureText('❤️ HP: ').width;
  ctx.fillStyle = '#ffc8d0'; ctx.fillText(hp + '/' + maxHp, sx + hpLW, sy + lh);

  ctx.fillStyle = '#e08020'; ctx.fillText('⚔️ ATK: ', sx, sy + lh * 2);
  const atkW = ctx.measureText('⚔️ ATK: ').width;
  ctx.fillStyle = '#ffe0b0'; ctx.fillText(String(attack), sx + atkW, sy + lh * 2);
  ctx.fillStyle = '#3090e0'; ctx.fillText('  🛡️ DEF: ', sx + atkW + 22, sy + lh * 2);
  const defW = ctx.measureText('  🛡️ DEF: ').width;
  ctx.fillStyle = '#b0e4ff'; ctx.fillText(String(defense), sx + atkW + 22 + defW, sy + lh * 2);

  ctx.fillStyle = '#80e030'; ctx.fillText('⚡ SPD: ', sx, sy + lh * 3);
  const spdW = ctx.measureText('⚡ SPD: ').width;
  ctx.fillStyle = '#d8ffb0'; ctx.fillText(String(speed), sx + spdW, sy + lh * 3);

  ctx.fillStyle = '#e0c030';
  ctx.fillText(`🏆 ${wins}V | 💀 ${losses}D`, sx, sy + lh * 4);

  ctx.fillStyle = '#a080e0';
  ctx.fillText(statusFinal, sx, sy + lh * 5);

  let equipStartY = sy + lh * 6 + 4;
  if (isTraining) {
    const tH = Math.floor(trainingMinLeft / 60), tM = trainingMinLeft % 60;
    ctx.fillStyle = '#60d8ff';
    ctx.fillText(`⏳ Treino: ${tH > 0 ? tH + 'h ' : ''}${tM}min restantes`, sx, sy + lh * 6);
    if (xpRetido > 0) {
      ctx.fillStyle = '#90ffb0';
      ctx.fillText(`📦 XP retido: ${xpRetido.toLocaleString()}`, sx, sy + lh * 7);
      equipStartY = sy + lh * 8 + 4;
    } else {
      equipStartY = sy + lh * 7 + 4;
    }
  }

  // Equipment list (left column)
  if (equipment.length > 0) {
    ctx.fillStyle = '#8890b8'; ctx.font = '12px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('[ Equipado ]', sx, equipStartY);
    equipment.slice(0, 5).forEach((eq, i) => {
      const type = getEquipType(eq);
      const ey = equipStartY + 20 + i * 18;
      drawEquipIconShape(ctx, type, sx + 10, ey - 4, 12);
      ctx.font = '11px sans-serif'; ctx.fillStyle = '#6878a8';
      ctx.fillText(eq.length > 24 ? eq.substring(0, 24) + '…' : eq, sx + 24, ey);
    });
  }

  // ── Pet image (direita) — aguarda a imagem IA ─────────────────────
  const piX = W - 205, piY = 188, piW = 175, piH = 165;

  // Borda brilhante da caixa
  ctx.save();
  ctx.shadowColor = '#7040c0'; ctx.shadowBlur = 18;
  ctx.strokeStyle = 'rgba(150,100,220,0.65)'; ctx.lineWidth = 1.5;
  roundRect(ctx, piX, piY, piW, piH, 10); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.restore();

  // Clip region para a imagem ficar dentro dos cantos arredondados
  ctx.save();
  roundRect(ctx, piX, piY, piW, piH, 10);
  ctx.clip();

  const petImg = await petImgPromise;

  if (petImg) {
    // Fundo claro — evita que áreas transparentes da imagem virem escuras
    ctx.fillStyle = '#f0eaff';
    ctx.fillRect(piX, piY, piW, piH);

    // Calcula proporção para cobrir a caixa (cover)
    const scale = Math.max(piW / petImg.width, piH / petImg.height);
    const drawW = petImg.width * scale;
    const drawH = petImg.height * scale;
    const drawX = piX + (piW - drawW) / 2;
    const drawY = piY + (piH - drawH) / 2;

    ctx.drawImage(petImg, drawX, drawY, drawW, drawH);

    // Vinheta radial nas bordas — funde o fundo claro com o card escuro
    const cx = piX + piW / 2, cy = piY + piH / 2;
    const vignette = ctx.createRadialGradient(cx, cy, piW * 0.28, cx, cy, piW * 0.72);
    vignette.addColorStop(0,   'rgba(8,6,24,0.00)');
    vignette.addColorStop(0.7, 'rgba(8,6,24,0.10)');
    vignette.addColorStop(1,   'rgba(8,6,24,0.72)');
    ctx.fillStyle = vignette;
    ctx.fillRect(piX, piY, piW, piH);
  } else {
    // Fallback — emoji grande
    drawPetFallback(ctx, piX, piY, piW, piH, petEmoji, petName);
  }

  ctx.restore();

  // ── Scroll (equipamentos — direita, abaixo da imagem) ─────────────
  const scrollX = W - 200, scrollY = piY + piH + 12;
  const scrollH = Math.min(178, equipment.length > 0 ? 52 + equipment.slice(0, 6).length * 22 : 72);
  if (equipment.length > 0) {
    drawScroll(ctx, equipment, scrollX, scrollY, 165, scrollH);
  }

  // ── Divider antes das barras ───────────────────────────────────────
  const barAreaY = Math.max(
    equipStartY + (equipment.length > 0 ? equipment.length * 18 + 24 : 30),
    scrollY + scrollH + 12,
    500,
  );
  ctx.strokeStyle = 'rgba(110,90,160,0.3)'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(24, barAreaY); ctx.lineTo(W - 24, barAreaY); ctx.stroke();

  // ── Progress bars ─────────────────────────────────────────────────
  const bx = 30, bw = W - 60, bh = 17, barY1 = barAreaY + 20;
  progressBar(ctx, bx, barY1, bw, bh, hunger, '#cc1a1a', '#ff7820', '🍖 Fome', Math.round(hunger) + '%');
  progressBar(ctx, bx, barY1 + 44, bw, bh, mood, '#1aaa35', '#75ee40', '😊 Humor', Math.round(mood) + '%');

  // ── Footer ────────────────────────────────────────────────────────
  const footerY = barY1 + 100;
  ctx.strokeStyle = 'rgba(201,168,76,0.35)'; ctx.lineWidth = 0.8;
  ctx.beginPath(); ctx.moveTo(24, footerY); ctx.lineTo(W - 24, footerY); ctx.stroke();

  ctx.fillStyle = 'rgba(12,10,34,0.88)';
  roundRect(ctx, 20, footerY + 6, W - 40, H - footerY - 20, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(80,70,130,0.3)'; ctx.lineWidth = 0.5;
  roundRect(ctx, 20, footerY + 6, W - 40, H - footerY - 20, 8); ctx.stroke();

  ctx.font = 'bold 13px sans-serif'; ctx.fillStyle = '#e8d060'; ctx.textAlign = 'left';
  ctx.shadowColor = '#c9a84c'; ctx.shadowBlur = 6;
  ctx.fillText('🎮  COMANDOS DISPONÍVEIS:', 32, footerY + 26);
  ctx.shadowBlur = 0;

  const cmds = [',alimentar <número>', ',treinar <número>', ',evoluir <número>', ',renomear <número> <nome>', ',batalha <número> @user'];
  ctx.font = '11px sans-serif'; ctx.fillStyle = '#7888b8';
  cmds.forEach((c, i) => ctx.fillText('• ' + c, 36, footerY + 44 + i * 17));

  ctx.font = 'italic 11px sans-serif'; ctx.fillStyle = '#c9a84c';
  ctx.fillText('💡 Dica: Pets perdem fome e humor com o tempo!', 32, footerY + 44 + cmds.length * 17 + 10);

  // ── Indicador de página ───────────────────────────────────────────
  ctx.font = '10px sans-serif'; ctx.fillStyle = 'rgba(120,110,180,0.7)'; ctx.textAlign = 'right';
  ctx.fillText(`Pet ${petSlot}/${totalPets}`, W - 28, H - 20);

  // ── Borda rúnica (por cima de tudo) ──────────────────────────────
  runicBorder(ctx, W, H);

  return canvas.toBuffer('image/png');
}
