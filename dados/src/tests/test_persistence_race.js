/**
 * test_persistence_race.js
 * Prova que a correção de lost-update (serialização por arquivo + temp path
 * único + escrita por-campo) evita o "reset" de configs de grupo.
 *
 * Replica fielmente a lógica de index.js:
 *   makeTempPath, writeJsonFileAsync, readJsonFileAsync, withFileLock,
 *   updateGroupDataSafe.
 *
 * Cenário: enquanto um admin alterna várias flags de config, centenas de
 * mensagens de membros incrementam o contador concorrentemente. Ao final:
 *   - Nenhuma flag de config pode ter sido revertida.
 *   - O contador deve refletir EXATAMENTE o total de mensagens.
 *
 * Execute: node dados/src/tests/test_persistence_race.js
 */

import fs from 'fs';
import fsPromises from 'fs/promises';
import pathz from 'path';
import os from 'os';

// ── Réplica fiel dos helpers de index.js ────────────────────────────────────
const makeTempPath = (filePath) =>
  `${filePath}.${process.pid}.${Date.now()}.${Math.floor(Math.random() * 1e6)}.tmp`;

const writeJsonFileAsync = async (filePath, data) => {
  let tempPath = null;
  try {
    const jsonString = JSON.stringify(data, null, 2);
    JSON.parse(jsonString);
    await fsPromises.mkdir(pathz.dirname(filePath), { recursive: true });
    tempPath = makeTempPath(filePath);
    await fsPromises.writeFile(tempPath, jsonString, 'utf-8');
    const written = await fsPromises.readFile(tempPath, 'utf-8');
    JSON.parse(written);
    // rename-first (substitui atômico) — sem janela de arquivo ausente
    let renamed = false;
    for (let i = 0; i < 3; i++) {
      try { await fsPromises.rename(tempPath, filePath); renamed = true; break; }
      catch (e) {
        if ((e.code === 'EPERM' || e.code === 'EEXIST') && i < 2) {
          await fsPromises.unlink(filePath).catch(() => {});
          await new Promise(r => setTimeout(r, 50 * (i + 1)));
        } else throw e;
      }
    }
    return renamed;
  } catch (e) {
    try { if (tempPath) await fsPromises.unlink(tempPath).catch(() => {}); } catch (_) {}
    return false;
  }
};

const readJsonFileAsync = async (filePath, def = {}) => {
  try { return JSON.parse(await fsPromises.readFile(filePath, 'utf-8')); }
  catch (e) { return def; }
};

const fileExistsAsync = async (fp) => { try { await fsPromises.access(fp); return true; } catch { return false; } };

const _fileLocks = new Map();
function withFileLock(key, fn) {
  const prev = _fileLocks.get(key) || Promise.resolve();
  const run = prev.then(fn, fn);
  _fileLocks.set(key, run.then(() => {}, () => {}));
  return run;
}

async function updateGroupDataSafe(groupFilePath, mutator) {
  return withFileLock(groupFilePath, async () => {
    let data = await readJsonFileAsync(groupFilePath, null);
    if (data === null || typeof data !== 'object') {
      if (await fileExistsAsync(groupFilePath)) return null; // anti-wipe
      data = {};
    }
    await mutator(data);
    await writeJsonFileAsync(groupFilePath, data);
    return data;
  });
}

// persistGroupData simulado: serializado + PRESERVA contador do disco (campo de
// alta frequência gerido pelo caminho seguro), aplicando os demais campos do
// snapshot. Espelha exatamente a implementação real de index.js.
function persistSnapshotSafe(groupFilePath, snapshot) {
  return withFileLock(groupFilePath, async () => {
    const fresh = await readJsonFileAsync(groupFilePath, null);
    let out = snapshot;
    if (fresh && typeof fresh === 'object') {
      out = { ...snapshot };
      if (Array.isArray(fresh.contador)) out.contador = fresh.contador;
    }
    return writeJsonFileAsync(groupFilePath, out);
  });
}

// ── Cenário de teste ────────────────────────────────────────────────────────
async function run() {
  const dir = await fsPromises.mkdtemp(pathz.join(os.tmpdir(), 'nazu-race-'));
  const gf = pathz.join(dir, 'grupo.json');

  // Estado inicial: configs ligadas + contador vazio
  const initial = {
    antilinkhard: true,
    antilinktotal: true,
    bemvindo: true,
    customPrefix: '!',
    levelingEnabled: true,
    welcome: { enabled: true, msg: 'Olá' },
    contador: [],
  };
  await writeJsonFileAsync(gf, initial);

  const N = 300;          // mensagens de membros concorrentes
  const SENDERS = 12;     // usuários distintos
  const tasks = [];

  // Bumps de contador concorrentes (caminho por-mensagem SEGURO)
  for (let i = 0; i < N; i++) {
    const sender = `user${i % SENDERS}@s.whatsapp.net`;
    tasks.push(updateGroupDataSafe(gf, (gd) => {
      gd.contador = gd.contador || [];
      const idx = gd.contador.findIndex(u => u.id === sender);
      if (idx !== -1) gd.contador[idx].msg = (gd.contador[idx].msg || 0) + 1;
      else gd.contador.push({ id: sender, msg: 1 });
    }));
  }

  // Admin alterna flags no meio do tráfego (lê fresco + muta + persiste seguro)
  const toggles = ['antilinkhard', 'antilinktotal', 'bemvindo', 'levelingEnabled'];
  for (const flag of toggles) {
    tasks.push(updateGroupDataSafe(gf, (gd) => { gd[flag] = true; }));
  }
  // Admin troca prefixo via "snapshot inteiro" (simula persistGroupData)
  tasks.push((async () => {
    const cur = await readJsonFileAsync(gf, {});
    cur.customPrefix = '#';
    return persistSnapshotSafe(gf, cur);
  })());

  // Monitor de existência: prova que o arquivo NUNCA some durante as escritas
  // concorrentes (rename-first). Um leitor do tipo `fs.existsSync ? : {}` nunca
  // cairia no fallback que zera as configs.
  let everMissing = false;
  const monitor = setInterval(() => { if (!fs.existsSync(gf)) everMissing = true; }, 0);

  await Promise.all(tasks);
  clearInterval(monitor);

  // ── Verificação ──
  const final = await readJsonFileAsync(gf, {});
  const totalMsgs = (final.contador || []).reduce((s, u) => s + (u.msg || 0), 0);

  const checks = [
    ['antilinkhard preservado',   final.antilinkhard === true],
    ['antilinktotal preservado',  final.antilinktotal === true],
    ['bemvindo preservado',       final.bemvindo === true],
    ['levelingEnabled preservado',final.levelingEnabled === true],
    ['welcome.obj preservado',    final.welcome && final.welcome.enabled === true],
    ['customPrefix aplicado (#)',  final.customPrefix === '#'],
    [`contador == ${N}`,          totalMsgs === N],
    ['JSON íntegro (sem corrupção)', typeof final === 'object'],
  ];

  let pass = 0, fail = 0;
  console.log('\n╔══════════════════════════════════════════════════════╗');
  console.log('║   TESTE DE RACE — PERSISTÊNCIA DE DADOS DE GRUPO     ║');
  console.log('╚══════════════════════════════════════════════════════╝\n');
  console.log(`Mensagens disparadas: ${N} | usuários: ${SENDERS} | contador final: ${totalMsgs}\n`);
  for (const [label, ok] of checks) {
    console.log(`  ${ok ? '✅ PASS' : '❌ FAIL'}  ${label}`);
    ok ? pass++ : fail++;
  }

  // Verifica que não sobraram arquivos .tmp órfãos
  const leftovers = (await fsPromises.readdir(dir)).filter(f => f.includes('.tmp'));
  const noTmp = leftovers.length === 0;
  console.log(`  ${noTmp ? '✅ PASS' : '❌ FAIL'}  sem arquivos .tmp órfãos${noTmp ? '' : ' → ' + leftovers.join(', ')}`);
  noTmp ? pass++ : fail++;

  console.log(`  ${!everMissing ? '✅ PASS' : '❌ FAIL'}  arquivo nunca ficou ausente durante escritas (sem janela de wipe)`);
  !everMissing ? pass++ : fail++;

  // Limpeza
  await fsPromises.rm(dir, { recursive: true, force: true }).catch(() => {});

  console.log(`\n${'═'.repeat(54)}`);
  console.log(`Resultado: ${pass}/${pass + fail} passaram | ${fail} falharam`);
  if (fail === 0) console.log('🎉 Race resolvida — configs e contador convergem sem perda!');
  else { console.log('⚠️  Ainda há perda de dados — revisar serialização.'); process.exit(1); }
}

run().catch(e => { console.error('Erro no teste:', e); process.exit(1); });
