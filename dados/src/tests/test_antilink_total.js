/**
 * test_antilink_total.js
 * Bateria de testes para a regex do AntiLink Total.
 *
 * Objetivos:
 *   1. Verificar que links reais são SEMPRE detectados (sem falsos negativos)
 *   2. Verificar que comandos RPG e mensagens comuns NÃO disparam (sem falsos positivos)
 *
 * Execute com: node dados/src/tests/test_antilink_total.js
 */

// ═══════════════════════════════════════════════════════════════
// REGEX (cópia fiel do bloco TOTAL em index.js — mantenha sincronizado)
// ═══════════════════════════════════════════════════════════════
const TOTAL_LINK_REGEX = new RegExp(
  '(?:https?|ftp):\\/\\/[^\\s<>"\']{4,}'                       +
  '|www\\.[^\\s<>"\']{4,}'                                       +
  '|(?:vm\\.|vt\\.)?tiktok\\.com[^\\s]*'                        +
  '|t\\.me\\/[^\\s]+'                                            +
  '|(?:bit|ow|tinyurl|goo|rb|is|clck|buff|cutt|surl|short|bl|v|tr)\\.(?:ly|gl|do|co|it|cc|me|link|io|to)\\/[^\\s]+' +
  '|youtu\\.be\\/[^\\s]+'                                        +
  '|instagr\\.am\\/[^\\s]+'                                      +
  '|\\b(?:(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)\\.){3}(?:25[0-5]|2[0-4]\\d|[01]?\\d\\d?)(?::\\d{1,5})?(?:\\/[^\\s]*)?\\b' +
  '|(?:[a-zA-Z0-9][a-zA-Z0-9\\-]{0,61}[a-zA-Z0-9]?\\.)+' +
    '(?:com|net|org|gov|edu|br|io|gg|dev|xyz|app|co|me'    +
    '|ly|be|cc|link|live|news|online|site|top|info|vip'     +
    '|store|shop|club|pro|plus|tv|fm|us|uk|eu|ru|de|fr'     +
    '|jp|cn|ar|mx|pt|es|it|ca|au|nz|in|id|ph|vn|my|ng'     +
    '|tech|games|media|social|chat|group|page|video|photos'  +
    '|stream|play|click|to|do|at|is|re|land|world|fun|zone' +
    '|win|bet|casino|poker|money|cash|pay|bank|ads|ad)(?:\\/[^\\s]*)?',
  'gi'
);

function hasLink(text) {
  TOTAL_LINK_REGEX.lastIndex = 0;
  const m = text.match(TOTAL_LINK_REGEX);
  return { detected: !!(m?.length), matches: m || [] };
}

// ═══════════════════════════════════════════════════════════════
// CASOS DE TESTE
// ═══════════════════════════════════════════════════════════════
const tests = [

  // ── DEVE DETECTAR: links reais ───────────────────────────────
  {
    label: 'https com path e query string',
    input: 'https://sub.domain.com/path?query=string&ref=abc',
    expect: true
  },
  {
    label: 'http simples',
    input: 'http://example.com',
    expect: true
  },
  {
    label: 'ftp (protocolo alternativo)',
    input: 'ftp://files.example.com/download.zip',
    expect: true
  },
  {
    label: 'www. sem protocolo',
    input: 'Acesse www.google.com para mais info',
    expect: true
  },
  {
    label: 'TikTok longo com UUID',
    input: 'https://www.tiktok.com/@leonjp_/video/7639852039773670657?_r=1&share_link_id=4279434d-3c02-4865-b8b5-2799006d1487',
    expect: true
  },
  {
    label: 'TikTok curto vm.',
    input: 'vm.tiktok.com/ZMFvPf4vN/',
    expect: true
  },
  {
    label: 'TikTok sem subdomínio',
    input: 'tiktok.com/@user/video/123456789',
    expect: true
  },
  {
    label: 'Telegram t.me',
    input: 'Entre aqui: t.me/meugrupo',
    expect: true
  },
  {
    label: 'bit.ly encurtador',
    input: 'bit.ly/3xYzAbc',
    expect: true
  },
  {
    label: 'youtu.be encurtador',
    input: 'https://youtu.be/dQw4w9WgXcQ',
    expect: true
  },
  {
    label: 'instagr.am encurtador',
    input: 'instagr.am/p/CXyZ123',
    expect: true
  },
  {
    label: 'Endereço IP puro',
    input: 'Acesse 192.168.1.100 para entrar',
    expect: true
  },
  {
    label: 'IP com porta e path',
    input: 'http://10.0.0.1:8080/admin',
    expect: true
  },
  {
    label: 'Domínio .br',
    input: 'globo.com.br/esportes',
    expect: true
  },
  {
    label: 'Instagram completo',
    input: 'https://www.instagram.com/p/AbCdEfGhIj/',
    expect: true
  },
  {
    label: 'YouTube longo',
    input: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=120s',
    expect: true
  },
  {
    label: 'Link em meio a texto longo',
    input: 'Oi gente! Segue o link: https://www.tiktok.com/@usuario/video/7339287649732943147?_t=8pqhCdx beijos ❤️',
    expect: true
  },
  {
    label: 'Domínio .io (dev)',
    input: 'veja em app.coolproject.io/dashboard',
    expect: true
  },
  {
    label: 'Link com maiúsculas',
    input: 'HTTPS://WWW.TIKTOK.COM/@USER/VIDEO/1234',
    expect: true
  },
  {
    label: 'Domínio .tech',
    input: 'visite meu.startup.tech agora!',
    expect: true
  },

  // ── NÃO DEVE DETECTAR: comandos RPG e mensagens normais ──────
  {
    label: 'Comando ,castelo',
    input: ',castelo 1 5',
    expect: false
  },
  {
    label: 'Comando ,ginasio',
    input: ',ginasio',
    expect: false
  },
  {
    label: 'Comando ,pets',
    input: ',pets',
    expect: false
  },
  {
    label: 'Comando ,batalha',
    input: ',batalha @usuario',
    expect: false
  },
  {
    label: 'Comando ,comprar com item',
    input: ',comprar astralion_soul',
    expect: false
  },
  {
    label: 'Comando ,loja',
    input: ',loja pets',
    expect: false
  },
  {
    label: 'Slash com números e barras (RPG)',
    input: ',castelo 3/5',
    expect: false
  },
  {
    label: 'Mensagem normal com ponto final',
    input: 'Bom dia a todos. Tudo bem?',
    expect: false
  },
  {
    label: 'Abreviação com ponto (Sr. Dr.)',
    input: 'Sig. Sr. Dr. etc.',
    expect: false
  },
  {
    label: 'Número decimal (preço)',
    input: 'O preço é 3.50 reais.',
    expect: false
  },
  {
    label: 'Horário com dois pontos',
    input: 'Reunião às 18:30 hoje.',
    expect: false
  },
  {
    label: 'Mensagem com emoji e texto normal',
    input: '😊 Olá! Tudo bem? Feliz domingo 🎉',
    expect: false
  },
  {
    label: 'RPG: status com barras (HP)',
    input: 'HP: 100/200 | ATK: 50',
    expect: false
  },
  {
    label: 'Coordenada lat/lon',
    input: 'Localização: -23.550,520 / -46.633,308',
    expect: false
  },
  {
    label: 'Palavras com ponto sem TLD',
    input: 'A versão 2.0 beta foi lançada.',
    expect: false
  },
  {
    label: 'Código de ativação hex (sem URL)',
    input: 'Código: 4A3B2C1D',
    expect: false
  },
  {
    label: 'Fração matemática',
    input: 'Taxa de vitória: 3/4 partidas',
    expect: false
  },
];

// ═══════════════════════════════════════════════════════════════
// RUNNER
// ═══════════════════════════════════════════════════════════════
let passed = 0;
let failed = 0;

console.log('\n╔══════════════════════════════════════════════════════╗');
console.log('║     TESTE DE ESTRESSE — ANTILINK TOTAL (nuclear)     ║');
console.log('╚══════════════════════════════════════════════════════╝\n');

const GROUPS = [
  { label: '✅ DEVE DETECTAR (links reais)',            expect: true  },
  { label: '🛡️  NÃO DEVE DETECTAR (falsos positivos)', expect: false },
];

for (const group of GROUPS) {
  const groupTests = tests.filter(t => t.expect === group.expect);
  console.log(`\n── ${group.label} (${groupTests.length} casos) ${'─'.repeat(20)}`);

  for (const test of groupTests) {
    const result = hasLink(test.input);
    const ok     = result.detected === test.expect;
    if (ok) {
      passed++;
      console.log(`  ✅ PASS  ${test.label}`);
      if (result.matches.length && test.expect) {
        console.log(`          └─ Capturou: "${result.matches[0].substring(0, 90)}"`);
      }
    } else {
      failed++;
      const symbol = test.expect
        ? '🔴 MISS — deveria detectar, não detectou'
        : '🟡 FALSE POSITIVE — detectou sem querer';
      console.log(`  ❌ FAIL  ${test.label}`);
      console.log(`          └─ ${symbol}`);
      if (result.matches.length) {
        console.log(`          └─ Match indevido: "${result.matches[0]}"`);
      }
    }
  }
}

console.log(`\n${'═'.repeat(54)}`);
console.log(`Resultado: ${passed}/${tests.length} passaram | ${failed} falharam`);
if (failed === 0) {
  console.log('🎉 Todos os testes passaram! Regex segura para produção.');
} else {
  console.log('⚠️  Alguns testes falharam — revise a regex antes de subir.');
  process.exit(1);
}
