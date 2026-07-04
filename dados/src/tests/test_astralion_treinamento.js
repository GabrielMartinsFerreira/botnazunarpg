/**
 * test_astralion_treinamento.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Valida o novo conteúdo:
 *   1. Trava de nível do Astralion (petAtLevelCap) + evolução ×10 (Divino Supremo)
 *   2. Fórmulas do Portal do Treinamento (XP, custo, nível do bot)
 *   3. Balanceamento via Monte Carlo do combate de treino (mesma matemática do Abismo)
 *
 * Uso: node dados/src/tests/test_astralion_treinamento.js
 * ─────────────────────────────────────────────────────────────────────────────
 */

let pass = 0, fail = 0;
const ok = (cond, label) => { console.log(`  ${cond ? '✅ PASS' : '❌ FAIL'}  ${label}`); cond ? pass++ : fail++; };

// ── 1. Trava de nível + evolução ×10 ────────────────────────────────────────
const ASTRALION_LEVEL_CAP = 350;
const petAtLevelCap = (pet) => !!pet && pet.type === 'astralion' && (pet.level || 1) >= ASTRALION_LEVEL_CAP;

console.log('\n── 1. Trava de nível do Astralion ──');
ok(petAtLevelCap({ type: 'astralion', level: 350 }) === true,  'Astralion Nv.350 está travado');
ok(petAtLevelCap({ type: 'astralion', level: 349 }) === false, 'Astralion Nv.349 NÃO está travado');
ok(petAtLevelCap({ type: 'astralion', level: 500 }) === false ? false : true, 'Astralion Nv.500 travado (>=350)');
ok(petAtLevelCap({ type: 'dragao', level: 999 }) === false,    'Outros pets NÃO são travados');

// Simula o gate de level-up (como nos 5 sites do index.js)
function simulateLevelUp(pet, expGain) {
  pet.exp = (pet.exp || 0) + expGain;
  while (pet.exp >= pet.level * 100 && !petAtLevelCap(pet)) {
    pet.exp -= pet.level * 100;
    pet.level += 1;
  }
  if (petAtLevelCap(pet) && pet.exp > pet.level * 100) pet.exp = pet.level * 100;
  return pet;
}
const cappedPet = simulateLevelUp({ type: 'astralion', level: 350, exp: 0 }, 999999999);
ok(cappedPet.level === 350, 'XP massivo NÃO passa o Astralion de 350');
ok(cappedPet.exp <= cappedPet.level * 100, 'XP fica retido (clamp) no nível 350');

const growingPet = simulateLevelUp({ type: 'astralion', level: 348, exp: 0 }, 348 * 100 + 349 * 100);
ok(growingPet.level === 350, 'Astralion sobe 348→350 e PARA exatamente em 350');

// Evolução ×10 (Divino Supremo)
console.log('\n── 2. Evolução Divino Supremo (×10) ──');
const evo = { multiplier: 10.0 };
const before = { attack: 12235, defense: 7925, maxHp: 47225, speed: 3125 };
const after = {
  attack:  Math.floor(before.attack  * evo.multiplier),
  defense: Math.floor(before.defense * evo.multiplier),
  maxHp:   Math.floor(before.maxHp   * evo.multiplier),
  speed:   Math.floor(before.speed   * evo.multiplier),
};
ok(after.attack === 122350,  `ATK 12235 ×10 = ${after.attack}`);
ok(after.defense === 79250,  `DEF 7925 ×10 = ${after.defense}`);
ok(after.maxHp === 472250,   `HP 47225 ×10 = ${after.maxHp}`);
ok(after.speed === 31250,    `SPD 3125 ×10 = ${after.speed}`);

// ── 3. Fórmulas do Portal do Treinamento ────────────────────────────────────
console.log('\n── 3. Fórmulas do Portal do Treinamento ──');
const MAX_TL     = 12;
const tlReward   = (n) => n * 100000000;
const tlCost     = (n) => n * 200000;
const tlBotLevel = (n) => Math.round(28 + (n - 1) * (40 - 28) / (MAX_TL - 1));
ok(tlReward(1) === 100000000,   'XP nível 1 = 100M');
ok(tlReward(12) === 1200000000, 'XP nível 12 = 1.2B');
ok(tlCost(1) === 200000,        'Entrada nível 1 = 200k');
ok(tlCost(12) === 2400000,      'Entrada nível 12 = 2.4M');
ok(tlBotLevel(1) === 28,        'Bot nível 1 = Nv.28');
ok(tlBotLevel(12) === 40,       'Bot nível 12 = Nv.40');

// ── 4. Balanceamento via Monte Carlo ────────────────────────────────────────
// Reproduz a simulação de combate do comando ,treinamento.
function simulateTraining(player, tl, runs = 6000) {
  const botHP   = 1200 + tl * 480;
  const botATK  = 110  + tl * 20;
  const botDEF  = 45   + tl * 14;
  const botCrit = Math.min(0.05 + tl * 0.01, 0.18);
  let wins = 0;
  for (let r = 0; r < runs; r++) {
    let pHP = player.hp, bHP = botHP, turn = 0;
    while (bHP > 0 && pHP > 0 && turn < 25) {
      turn++;
      const pDmg = Math.max(3, Math.floor(player.atk * 0.38 + Math.random() * 18 - botDEF * 0.15));
      bHP -= pDmg;
      if (bHP <= 0) break;
      let bDmg = Math.max(2, Math.floor(botATK * 0.38 + Math.random() * 15 - player.def * 0.18));
      if (Math.random() < botCrit) bDmg = Math.floor(bDmg * 1.5);
      pHP -= bDmg;
    }
    if (bHP <= 0) wins++;
  }
  return (wins / runs) * 100;
}

// Perfis de player (atk/def/hp já calculados pela fórmula do _calcPlayerStats+abismo)
function playerProfile(level, atkBonus, defBonus, hpBonus) {
  const basePower = 100 + level * 15;
  const power = basePower + atkBonus;
  return {
    atk: power + atkBonus + level * 4,
    def: defBonus + level * 2,
    hp:  300 + level * 10 + (100 + hpBonus),
  };
}

const novato   = playerProfile(28, 40,  30,  50);   // ~lvl28, gear básico
const medio    = playerProfile(40, 150, 150, 338);  // ~lvl40, mithril
const forte    = playerProfile(50, 200, 200, 400);  // ~lvl50, mithril+

console.log('\n── 4. Win-rate Monte Carlo (6000 lutas) ──');
for (const [nm, p] of [['Novato Nv.28', novato], ['Médio  Nv.40', medio], ['Forte  Nv.50', forte]]) {
  console.log(`  ${nm}:  ` + [1, 2, 4, 6, 8, 10, 12].map(tl => `t${tl}=${String(Math.round(simulateTraining(p, tl))).padStart(3)}%`).join(' '));
}

const novatoTl1  = simulateTraining(novato, 1);
const novatoTl12 = simulateTraining(novato, 12);
const medioTl8   = simulateTraining(medio, 8);
const medioTl12  = simulateTraining(medio, 12);
const forteTl12  = simulateTraining(forte, 12);
console.log('\n── Asserções de balanceamento ──');
ok(novatoTl1 > 80,   `Novato vence tl1 com folga (${novatoTl1.toFixed(0)}% > 80%)`);
ok(novatoTl12 < 20,  `Novato não passa do tl12 (${novatoTl12.toFixed(0)}% < 20%)`);
ok(medioTl8 > 70,    `Médio (Nv.40) domina até tl8 (${medioTl8.toFixed(0)}% > 70%)`);
ok(medioTl12 < 40,   `Médio (Nv.40) ainda não vence tl12 (${medioTl12.toFixed(0)}% < 40%)`);
ok(forteTl12 > 70,   `Forte (Nv.50) conquista tl12 (${forteTl12.toFixed(0)}% > 70%)`);

console.log(`\n══════════════════════════════════════════════════════`);
console.log(`Resultado: ${pass}/${pass + fail} passaram | ${fail} falharam`);
console.log(fail === 0 ? '🎉 Conteúdo validado!' : '⚠️ Há falhas — revisar.');
process.exit(fail === 0 ? 0 : 1);
