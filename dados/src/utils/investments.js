// ==================== utils/investments.js ====================
import fs from 'fs';
import path from 'path';

// ─── Taxa de venda centralizada (0.5%) ───────────────────────
// Importe esta constante em qualquer módulo que calcule venda de ativos.
// Exemplo: import { SALES_TAX } from './utils/investments.js';
export const SALES_TAX = 0.5;

const INVESTMENTS_FILE = './dados/database/investments.json';

// ─── Intervalo de atualização (45 minutos) ───────────────────
const UPDATE_INTERVAL_MS = 45 * 60 * 1000; // 2 700 000 ms

// ─── Valores âncora / referência ─────────────────────────────
// Usados para calcular o desvio e aplicar força de retorno ao centro.
const DEFAULT_INVESTMENTS = {
  bitcoin:  { name: 'Bitcoin',           symbol: 'BTC',   price: 520000, change24h: 1.2  },
  dolar:    { name: 'Dólar',             symbol: 'USD',   price: 5.65,   change24h: 0.4  },
  acoes:    { name: 'Índice B3',         symbol: 'B3',    price: 128000, change24h: -0.6 },
  petroleo: { name: 'Petróleo Brent',    symbol: 'BRENT', price: 480,    change24h: 0.8  },
  agro:     { name: 'Agro Commodities',  symbol: 'AGRO',  price: 1850,   change24h: -0.3 }
};

// ─── Configurações por ativo ─────────────────────────────────
// volatility : amplitude máxima de variação por ciclo (%)
// bias       : viés direcional por ciclo (%) — positivo = tende a subir
// meanRevert : força de retorno ao preço âncora (0 = nenhuma, 1 = total)
// min / max  : limites absolutos de preço
const ASSET_CONFIG = {
  bitcoin:  { volatility: 4.5, bias: 0.35, meanRevert: 0.08, min: 380000, max: 750000 },
  // 🔥 Nova dinâmica do dólar: alta volatilidade, baixa reversão → permite R$6,00~6,20
  dolar:    { volatility: 3.5, bias: 0.15, meanRevert: 0.03, min: 5.20,   max: 6.60   },
  acoes:    { volatility: 3.0, bias: 0.25, meanRevert: 0.10, min: 92000,  max: 170000 },
  petroleo: { volatility: 3.5, bias: 0.20, meanRevert: 0.10, min: 360,    max: 640    },
  agro:     { volatility: 2.5, bias: 0.15, meanRevert: 0.12, min: 1400,   max: 2550   }
};

// ─── Estado em memória ───────────────────────────────────────
// Todas as leituras de preço pelo bot devem usar este objeto diretamente —
// nunca releia o arquivo JSON do disco por consulta.
let investments = { ...DEFAULT_INVESTMENTS };
let lastUpdateTime = Date.now();
let _updaterStarted = false; // 🔒 Garante que o updater só inicia UMA vez

// ─── Histórico diário (High / Low) ───────────────────────────
// Estrutura: { bitcoin: { high, low, date }, ... }
// "date" guarda o dia (YYYY-MM-DD) para reset automático à meia-noite.
let dailyHistory = {};

/**
 * Retorna a data atual no formato "YYYY-MM-DD" (timezone local).
 */
function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Inicializa (ou reseta se for novo dia) o registro High/Low de um ativo.
 * @param {string} key  - chave do ativo (ex: 'dolar')
 * @param {number} price - preço atual para seed inicial
 */
function ensureDailyHistory(key, price) {
  const today = todayStr();
  if (!dailyHistory[key] || dailyHistory[key].date !== today) {
    dailyHistory[key] = { high: price, low: price, date: today };
  }
}

/**
 * Atualiza High/Low do dia para o ativo informado.
 * @param {string} key
 * @param {number} price
 */
function updateDailyHistory(key, price) {
  ensureDailyHistory(key, price);
  if (price > dailyHistory[key].high) dailyHistory[key].high = price;
  if (price < dailyHistory[key].low)  dailyHistory[key].low  = price;
}

// ─── Helpers de I/O Assíncrono ───────────────────────────────

async function ensureDirectoryExistsAsync(dir) {
  await fs.promises.mkdir(dir, { recursive: true });
}

/**
 * Carrega os investimentos do disco de forma NÃO-BLOQUEANTE.
 * Após esta chamada, o objeto `investments` em memória está atualizado.
 */
async function loadInvestments() {
  try {
    const dir = path.dirname(INVESTMENTS_FILE);
    await ensureDirectoryExistsAsync(dir);

    let raw;
    try {
      raw = await fs.promises.readFile(INVESTMENTS_FILE, 'utf-8');
    } catch (readErr) {
      if (readErr.code === 'ENOENT') {
        // Arquivo não existe ainda → salva com defaults e segue
        await saveInvestments();
        console.log('✅ [Investimentos] Criado com valores iniciais.');
        return;
      }
      throw readErr;
    }

    const data = JSON.parse(raw);

    // Mescla: dados salvos sobrepõem defaults (preserva preços históricos)
    investments = { ...DEFAULT_INVESTMENTS };
    for (const key of Object.keys(DEFAULT_INVESTMENTS)) {
      if (data[key]) {
        investments[key] = { ...DEFAULT_INVESTMENTS[key], ...data[key] };
      }
    }

    // Restaura histórico diário se estiver salvo e ainda for o mesmo dia
    if (data._dailyHistory) {
      const today = todayStr();
      for (const key of Object.keys(DEFAULT_INVESTMENTS)) {
        if (data._dailyHistory[key]?.date === today) {
          dailyHistory[key] = data._dailyHistory[key];
        }
      }
    }

    console.log('✅ [Investimentos] Carregado com sucesso.');
  } catch (e) {
    console.error('❌ Erro ao carregar investimentos:', e);
    investments = { ...DEFAULT_INVESTMENTS };
  }
}

/**
 * Persiste o estado atual em disco de forma NÃO-BLOQUEANTE.
 * O histórico diário (High/Low) é salvo junto no mesmo arquivo.
 */
async function saveInvestments() {
  try {
    const dir = path.dirname(INVESTMENTS_FILE);
    await ensureDirectoryExistsAsync(dir);

    const payload = { ...investments, _dailyHistory: dailyHistory };
    await fs.promises.writeFile(INVESTMENTS_FILE, JSON.stringify(payload, null, 2), 'utf-8');
  } catch (e) {
    console.error('❌ Erro ao salvar investimentos:', e);
  }
}

// ─── Algoritmo de atualização de preços ──────────────────────
//
// Modelo: Movimento Browniano com reversão à média (Ornstein-Uhlenbeck simplificado)
//
//   novoPreço = preçoAtual
//             + ruído_bruto              ← picos e quedas agressivas (sem suavização)
//             + viés_positivo            ← incentiva investimento de longo prazo
//             + força_de_reversão        ← puxa de volta ao centro quando muito distante
//
// O noise agora usa Math.random() puro (distribuição uniforme [-1, +1]),
// sem média de dois sorteios — isso preserva os extremos e gera movimentos
// bruscos realistas, especialmente para o dólar com alta volatility.

async function updateInvestmentsPrices() {
  try {
    console.log('🔄 [Investimentos] Atualizando preços (ciclo 45min)...');

    for (const key in investments) {
      // Ignora a chave interna de histórico que pode estar no objeto
      if (key === '_dailyHistory') continue;

      const cfg = ASSET_CONFIG[key];
      if (!cfg) continue; // ativo sem configuração → pula

      const current = investments[key].price;
      const anchor  = DEFAULT_INVESTMENTS[key].price;

      // 1. 🔥 Ruído bruto — distribuição uniforme pura [-1, +1]
      //    Sem média triangular: preserva picos e quedas extremas e realistas.
      const noise = Math.random() * 2 - 1; // [-1, +1]
      const randomChange = noise * cfg.volatility;

      // 2. Viés positivo fixo por ciclo
      const biasChange = cfg.bias;

      // 3. Força de reversão à média
      //    desvioRel > 0 → preço acima do âncora → força negativa (puxa pra baixo)
      //    desvioRel < 0 → preço abaixo do âncora → força positiva (puxa pra cima)
      const desvioRel    = (current - anchor) / anchor;
      const revertChange = -desvioRel * cfg.meanRevert * 100; // em %

      // 4. Variação total (%)
      const changePercent = randomChange + biasChange + revertChange;

      // 5. Aplica a variação
      let newPrice = current * (1 + changePercent / 100);

      // 6. Garante limites absolutos
      newPrice = Math.max(cfg.min, Math.min(cfg.max, newPrice));

      // 7. Arredondamento adequado por ativo
      if (key === 'dolar') {
        newPrice = Math.round(newPrice * 1000) / 1000; // 3 casas decimais
      } else if (key === 'petroleo' || key === 'agro') {
        newPrice = Math.round(newPrice * 10) / 10;     // 1 casa decimal
      } else {
        newPrice = Math.round(newPrice);               // inteiro (bitcoin, acoes)
      }

      // 8. Calcula variação real (após arredondamento)
      const realChange = current > 0
        ? ((newPrice - current) / current) * 100
        : changePercent;

      investments[key].price     = newPrice;
      investments[key].change24h = Math.round(realChange * 100) / 100;

      // 9. Atualiza High/Low do dia
      updateDailyHistory(key, newPrice);
    }

    lastUpdateTime = Date.now();

    // Salva de forma assíncrona — não bloqueia o event loop
    await saveInvestments();

    // Log resumido dos novos preços
    const resumo = Object.entries(investments)
      .filter(([k]) => k !== '_dailyHistory')
      .map(([k, v]) => {
        const hist = dailyHistory[k];
        const histStr = hist
          ? ` [Min:${v.symbol === 'USD' ? v.price.toFixed(3) : hist.low.toLocaleString('pt-BR')} Max:${v.symbol === 'USD' ? hist.high.toFixed(3) : hist.high.toLocaleString('pt-BR')}]`
          : '';
        return `${v.symbol}: R$${v.price.toLocaleString('pt-BR')} (${v.change24h >= 0 ? '+' : ''}${v.change24h}%)${histStr}`;
      })
      .join(' | ');
    console.log(`✅ [Investimentos] ${resumo}`);

  } catch (e) {
    console.error('❌ Erro na atualização de preços:', e);
  }
}

// ─── API pública: leitura de High/Low ────────────────────────

/**
 * Retorna o histórico High/Low do dia para um ativo.
 * Útil para exibir: "Dólar: R$5,95 (Mínima: R$5,60 | Máxima: R$6,12)"
 *
 * @param {string} key - ex: 'dolar', 'bitcoin'
 * @returns {{ high: number, low: number, date: string } | null}
 */
export function getDailyHistory(key) {
  return dailyHistory[key] ?? null;
}

// ─── Inicializador ───────────────────────────────────────────
async function startInvestmentUpdater() {
  // 🔒 Impede múltiplas instâncias — só roda UMA vez por processo
  if (_updaterStarted) {
    console.log('⚠️ [Investimentos] Updater já está rodando, ignorando chamada duplicada.');
    return;
  }
  _updaterStarted = true;

  // Carrega do disco de forma assíncrona antes de qualquer coisa
  await loadInvestments();

  // Inicializa High/Low para todos os ativos com o preço carregado
  for (const key of Object.keys(DEFAULT_INVESTMENTS)) {
    ensureDailyHistory(key, investments[key].price);
  }

  // Primeira atualização imediata ao iniciar
  await updateInvestmentsPrices();

  // Atualiza a cada 45 minutos — intervalo rigoroso mantido
  setInterval(async () => {
    await updateInvestmentsPrices();
  }, UPDATE_INTERVAL_MS);

  console.log(`⏰ [Investimentos] Sistema automático iniciado (a cada ${UPDATE_INTERVAL_MS / 60000} minutos)`);
}

export { investments, startInvestmentUpdater, lastUpdateTime };
