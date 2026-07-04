/**
 * migrate_divino_multiplier.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Migração: corrige pets Astralion Divino (evolutions === 5) cujos stats foram
 * aplicados com o multiplier ERRADO de 2.0 em vez do correto 5.0.
 *
 * Correção = multiplicar ATK, DEF, maxHp, speed e hp atual por (5.0 / 2.0) = 2.5
 *
 * Uso:
 *   node dados/src/tests/migrate_divino_multiplier.js
 *   node dados/src/tests/migrate_divino_multiplier.js --dry-run   (só mostra, não salva)
 * ─────────────────────────────────────────────────────────────────────────────
 */

import fs   from 'fs';
import path from 'path';

const DRY_RUN     = process.argv.includes('--dry-run');
const ECON_PATH   = path.resolve('dados/database/economy.json');
const RATIO       = 5.0 / 2.0; // 2.5 — de ×2 errado para ×5 certo

function loadJson(p) {
  if (!fs.existsSync(p)) return null;
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; }
}

function saveJson(p, data) {
  const tmp = `${p}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, p);
  } catch {
    fs.unlinkSync(p);
    fs.renameSync(tmp, p);
  }
}

// ── Migra economy.json ────────────────────────────────────────────────────────
function isDivino(pet) {
  return (pet.type === 'astralion' || (pet.name || '').toLowerCase().includes('astralion'))
    && pet.evolutions === 5
    && !pet._multiplierFixed; // evita re-aplicar se já migrado
}

function fixPet(pet, label) {
  const before = { attack: pet.attack, defense: pet.defense, maxHp: pet.maxHp, hp: pet.hp, speed: pet.speed };
  const hpRatio = (pet.maxHp > 0) ? pet.hp / pet.maxHp : 1;
  pet.attack  = Math.floor((pet.attack  || 0) * RATIO);
  pet.defense = Math.floor((pet.defense || 0) * RATIO);
  pet.maxHp   = Math.floor((pet.maxHp   || 0) * RATIO);
  pet.speed   = Math.floor((pet.speed   || 0) * RATIO);
  pet.hp      = Math.floor(pet.maxHp * hpRatio);
  pet._multiplierFixed = true; // marca para não re-aplicar
  console.log(`✅ ${label} — Astralion Divino corrigido:`);
  console.log(`   ATK  ${before.attack}  →  ${pet.attack}`);
  console.log(`   DEF  ${before.defense}  →  ${pet.defense}`);
  console.log(`   HP   ${before.hp}/${before.maxHp}  →  ${pet.hp}/${pet.maxHp}`);
  console.log(`   SPD  ${before.speed}  →  ${pet.speed}`);
}

function migrateEconomy() {
  const data = loadJson(ECON_PATH);
  if (!data || !data.users) {
    console.log('economy.json não encontrado ou sem users — nada a migrar.');
    return;
  }

  let fixed = 0;
  for (const [userId, user] of Object.entries(data.users)) {
    // Pets são armazenados em array user.pets
    if (Array.isArray(user.pets)) {
      for (const pet of user.pets) {
        if (!isDivino(pet)) continue;
        if (!DRY_RUN) fixPet(pet, `userId ${userId}`);
        else console.log(`[DRY-RUN] userId ${userId} — seria corrigido (ATK ${pet.attack}, DEF ${pet.defense})`);
        fixed++;
      }
    }
    // Compatibilidade: campo singular user.pet (estrutura legada)
    if (user.pet && isDivino(user.pet)) {
      if (!DRY_RUN) fixPet(user.pet, `userId ${userId} (pet singular)`);
      else console.log(`[DRY-RUN] userId ${userId} (pet singular) — seria corrigido`);
      fixed++;
    }
  }

  if (fixed === 0) {
    console.log('Nenhum pet Astralion Divino encontrado em economy.json.');
    return;
  }

  if (!DRY_RUN) {
    saveJson(ECON_PATH, data);
    console.log(`\n💾 economy.json salvo. ${fixed} pet(s) corrigido(s).`);
  } else {
    console.log(`\n[DRY-RUN] ${fixed} pet(s) seriam corrigidos (nenhuma escrita feita).`);
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────
console.log(`\n🔧 Migração: Astralion Divino — multiplier 2× → 5× (fator de ajuste: ×2.5)`);
console.log(DRY_RUN ? '⚠️  MODO DRY-RUN — nenhum arquivo será modificado\n' : '');

migrateEconomy();

console.log('\n✔ Migração concluída.');
