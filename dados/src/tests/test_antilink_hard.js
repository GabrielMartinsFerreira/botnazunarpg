/**
 * test_antilink_hard.js
 * Teste de estresse para a regex do AntiLink Hard.
 * Execute com: node dados/src/tests/test_antilink_hard.js
 */

// ═══════════════════════════════════════════════════════════════
// REGEX (cópia fiel do index.js — mantenha sincronizado)
// ═══════════════════════════════════════════════════════════════
const HARD_LINK_REGEX = new RegExp(
  '(?:https?:\\/\\/|www\\.)[^\\s<>"\']{4,}'             +
  '|(?:vm\\.|vt\\.)?tiktok\\.com[^\\s]*'                +
  '|t\\.me\\/[^\\s]+'                                    +
  '|(?:bit|ow|tinyurl|goo|rb|is|clck|buff|cutt|surl)\\.(?:ly|gl|do|co|it)\\/[^\\s]+' +
  '|youtu\\.be\\/[^\\s]+'                                +
  '|(?:[a-zA-Z0-9][a-zA-Z0-9\\-]{0,61}[a-zA-Z0-9]?\\.)+' +
    '(?:com|net|org|gov|edu|br|io|gg|dev|xyz|app|co|me' +
    '|ly|be|cc|link|live|news|online|site|top|info|vip'  +
    '|store|shop|club|pro|plus|tv|fm|us|uk|eu|ru)(?:\\/[^\\s]*)?',
  'gi'
);

function hasLink(text) {
  HARD_LINK_REGEX.lastIndex = 0; // reset global flag
  const m = text.match(HARD_LINK_REGEX);
  return { detected: !!(m?.length), matches: m || [] };
}

// ═══════════════════════════════════════════════════════════════
// CASOS DE TESTE
// ═══════════════════════════════════════════════════════════════
const tests = [
  // ── TikTok ──────────────────────────────────────────────────
  {
    label: 'TikTok longo com query string',
    input: 'https://www.tiktok.com/@usuario/video/7339287649732943147?_t=8pq2hCdxCMO&_r=1',
    expect: true
  },
  {
    label: 'TikTok curto (vm.)',
    input: 'vm.tiktok.com/ZMFvPf4vN/',
    expect: true
  },
  {
    label: 'TikTok curto (vt.)',
    input: 'vt.tiktok.com/ZS8AbcXyZ/',
    expect: true
  },
  {
    label: 'TikTok sem subdomínio direto',
    input: 'tiktok.com/@user/video/123456789',
    expect: true
  },
  {
    label: 'TikTok com https completo',
    input: 'https://vm.tiktok.com/ZMFvPf4vN/',
    expect: true
  },
  {
    label: 'TikTok maiúsculas (testar flag i)',
    input: 'HTTPS://WWW.TIKTOK.COM/@USER/VIDEO/1234',
    expect: true
  },
  {
    label: 'TikTok em textão longo',
    input: 'Oi gente, tudo bem com vocês? Espero que sim! Segue o link do vídeo que falei: https://www.tiktok.com/@usuario/video/7339287649732943147?_t=8pq2hCdxCMO&_r=1 Aproveitem e curtam muito! Beijos ❤️',
    expect: true
  },

  // ── Encurtadores ─────────────────────────────────────────────
  {
    label: 'bit.ly',
    input: 'Olha isso: bit.ly/3xYzAbc',
    expect: true
  },
  {
    label: 'youtu.be',
    input: 'https://youtu.be/dQw4w9WgXcQ',
    expect: true
  },
  {
    label: 't.me (Telegram)',
    input: 'Entre no grupo: t.me/meugrupo',
    expect: true
  },

  // ── Outros domínios ──────────────────────────────────────────
  {
    label: 'Instagram',
    input: 'https://www.instagram.com/p/AbCdEfGhIj/',
    expect: true
  },
  {
    label: 'YouTube longo',
    input: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=120s',
    expect: true
  },
  {
    label: 'www. sem protocolo',
    input: 'Acesse www.google.com para mais informações',
    expect: true
  },
  {
    label: 'Domínio .br sem protocolo',
    input: 'Site: globo.com.br/esportes/futebol/',
    expect: true
  },
  {
    label: 'URL com caracteres especiais',
    input: 'https://example.com/page?utm_source=test&utm_medium=bot&ref=abc123_xyz',
    expect: true
  },

  // ── Falsos positivos (NÃO devem detectar) ────────────────────
  {
    label: 'Mensagem limpa (sem link)',
    input: 'Bom dia a todos! Como estão?',
    expect: false
  },
  {
    label: 'Palavra com ponto no final de frase',
    input: 'Isso é um teste. Sem links aqui.',
    expect: false
  },
  {
    label: 'Abreviação simples',
    input: 'Sig. Sr. Dr. etc.',
    expect: false
  },
  {
    label: 'Números com ponto decimal',
    input: 'O preço é 3.50 reais.',
    expect: false
  },
  {
    label: 'Emoticons e texto normal',
    input: '😊 Olá! Tudo bem? Feliz domingo 🎉',
    expect: false
  },
];

// ═══════════════════════════════════════════════════════════════
// RUNNER
// ═══════════════════════════════════════════════════════════════
let passed = 0;
let failed = 0;

console.log('\n╔══════════════════════════════════════════════════╗');
console.log('║        TESTE DE ESTRESSE — ANTILINK HARD         ║');
console.log('╚══════════════════════════════════════════════════╝\n');

for (const test of tests) {
  const result = hasLink(test.input);
  const ok = result.detected === test.expect;
  if (ok) {
    passed++;
    console.log(`✅ PASS  ${test.label}`);
    if (result.matches.length) {
      console.log(`        └─ Capturou: "${result.matches[0].substring(0, 80)}"`);
    }
  } else {
    failed++;
    const symbol = test.expect ? '🔴 MISS (deveria detectar, não detectou)' : '🟡 FALSE POSITIVE (detectou sem querer)';
    console.log(`❌ FAIL  ${test.label}`);
    console.log(`        └─ ${symbol}`);
    if (result.matches.length) {
      console.log(`        └─ Match indevido: "${result.matches[0]}"`);
    }
  }
}

console.log(`\n══════════════════════════════════════`);
console.log(`Resultado: ${passed}/${tests.length} passaram | ${failed} falharam`);
if (failed === 0) {
  console.log('🎉 Todos os testes passaram!');
} else {
  console.log('⚠️  Alguns testes falharam — revise a regex.');
  process.exit(1);
}
