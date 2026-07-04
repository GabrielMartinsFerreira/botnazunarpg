# CLAUDE.md — Guia do Projeto Nazuna Bot

> Documentação de arquitetura, decisões e histórico de mudanças para facilitar a
> compreensão do código por humanos e por agentes de IA.

---

## 1. Visão geral

Bot de WhatsApp em **Node.js (ESM)** baseado na biblioteca **Baileys**.
O coração do bot é o handler de mensagens `NazuninhaBotExec` em
`dados/src/index.js` (~33k linhas) — um grande `switch (command)` que trata
todos os comandos, além de middlewares de pré-processamento (antilink, antiflood,
contador de mensagens, leveling, etc.) executados no topo de cada mensagem.

### Estrutura de pastas relevante
```
nazuna/
├── index.js                      # bootstrap / entrypoint raiz
├── CLAUDE.md                     # este arquivo
└── dados/
    ├── database/
    │   ├── economy.json          # economia RPG (shop, usuários, premiumItems)
    │   └── grupos/<id>.json      # config POR GRUPO (antilink, welcome, prefix, contador…)
    └── src/
        ├── index.js              # handler principal (NazuninhaBotExec)
        ├── menus/                # geradores de texto dos menus (menuadm, menurpg…)
        ├── utils/
        │   ├── database.js       # SHOP_ITEMS, economy, leveling, rental, helpers de IO
        │   ├── helpers.js        # loadJsonFileSafe / saveJsonFileSafe / validações
        │   └── equipment.js      # recalcEquipmentBonuses (stats de jogador)
        └── tests/                # testes standalone (node tests/xxx.js)
```

---

## 2. Sistemas-chave

### 2.1 Persistência de dados (CRÍTICO)
Cada grupo tem um arquivo `dados/database/grupos/<id>.json` (`groupData`) com
**todas** as flags de configuração: `antilinkhard`, `antilinksoft`,
`antilinktotal`, `antilinkgp`, `antilinkcanal`, `bemvindo`, `welcome`,
`customPrefix`, `levelingEnabled`, `contador` (contador de mensagens por usuário),
`moderators`, `adminWhitelist`, etc.

**Helpers de IO:**
- `writeJsonFile(path, data)` / `writeJsonFileAsync(path, data)` — em `index.js`.
  Escrevem em arquivo temporário e renomeiam (atômico no nível de arquivo).
- `saveJsonFileSafe` / `loadJsonFileSafe` — em `helpers.js`. Usados por
  economy e leveling.
- `persistGroupData()` — closure no handler; salva `groupData` do grupo atual.
- `withFileLock(key, fn)` / `updateGroupDataSafe(mutator)` / `updateLevelingSafe(mutator)`
  — **mutação serializada por arquivo** (ver §4, correção de race condition).

⚠️ **Regra de ouro:** escritas de alta frequência (contador, leveling) DEVEM usar
os helpers serializados (`updateGroupDataSafe` / `updateLevelingSafe`) que
**releem o arquivo do disco antes de gravar** e tocam apenas o campo necessário.
Nunca gravar o snapshot inteiro de `groupData` (lido no topo do handler) em
caminhos por-mensagem — isso reverte configs alteradas por comandos concorrentes.

### 2.2 Economia / RPG
- `econ.shop` (economy.json): itens compráveis por `,comprar`/`,loja`.
  Formato: `{ attackBonus, defenseBonus, hpBonus, slot, price, type }`.
- `SHOP_ITEMS` (database.js): catálogo de referência de stats para pets.
  Formato: `{ stats: { attack, defense, speed, critBonus }, advantage }`.
- Um item precisa existir nos DOIS para ser comprável **e** ter stats calculados.
- `_calcPlayerStats(me, econ.shop)` — stats do jogador (base + equip + encantamento).
- `calcPetEquipStats(pet)` — stats do pet (lê SHOP_ITEMS).
- `me.weaponData[weaponId]` — instância de arma com `{ attack, enchant }`.

### 2.3 Leveling
Arquivo único compartilhado (`LEVELING_FILE`) com `{ users: {...}, patents }`.
Atualizado em TODA mensagem quando `groupData.levelingEnabled`. Helpers:
`loadLevelingSafe`, `saveLevelingSafe`, `getLevelingUser`, `checkLevelUp`.

### 2.4 Aluguel (rental)
Estado em arquivo separado (`ALUGUEIS_FILE`), NÃO no groupData.
`isRentalModeActive()`, `getGroupRentalStatus(from)`. A config do grupo
(antilink/welcome) fica no groupData — por isso o reset do groupData afeta
grupos alugados também.

---

## 3. AntiLink — arquitetura de middlewares

Ordem de execução (topo do handler, antes do switch de comandos):
```
1. AntiLink TOTAL  → ban silencioso de QUALQUER link (modo nuclear)
2. AntiLink GP     → links de outros grupos (chat.whatsapp.com)
3. AntiLink Canal  → links de canais (whatsapp.com/channel/)
4. AntiLink Hard   → ban + delete de qualquer link (com mensagem)
5. AntiLink Soft   → apenas deleta (sem ban); pula se hard/total ativo
```

- Flags independentes no groupData: `antilinktotal`, `antilinkhard`,
  `antilinksoft`, `antilinkgp`, `antilinkcanal`.
- Detecção multi-fonte: além do `body`, varre `extendedTextMessage.matchedText`,
  `contextInfo.externalAdReply.canonicalUrl/sourceUrl/title`, legendas de
  imagem/vídeo/documento.
- Regex agressiva cobre: http(s)/ftp, www., TikTok (vm./vt.), Telegram (t.me),
  encurtadores, youtu.be, instagr.am, IPs, e ~50 TLDs.
- Comandos: `,antilinktotal`, `,antilinkhard`, `,antilinksoft`, etc. (admin).
- Whitelist por anti: `,wladd @user | antilinktotal,antilinkhard,...`.
- Testes: `dados/src/tests/test_antilink_hard.js` e `test_antilink_total.js`.

---

## 4. Histórico de mudanças (sessões recentes)

### Sessão A — Itens da loja + bônus de equipamento
- Adicionados itens míticos (`astralion_soul`, `void_crystal`, `stellar_mantle`)
  ao `economy.json` (antes só existiam em SHOP_ITEMS → não apareciam na loja).
- `,pets` passou a exibir stats EFETIVOS (base + bônus de equipamento).
- `equippet` detecta slot via `econ.shop[id].slot` antes de inferir pelo nome.

### Sessão B — AntiLink Hard (refator + bugfix)
- **Bug TypeError em index.js:2652**: URL de TikTok com UUID
  (`share_link_id=4279434d-...`) tinha segmento hex de 8 chars. O check de
  código de ativação fazia `.test(body.toUpperCase())` (passava) e depois
  `body.match(...)` no body original minúsculo (retornava `null` → `null[0]`).
  **Fix:** guard `!body.includes('://')` + `body.toUpperCase().match(...)`.
- AntiLink Hard movido para ANTES do soft (soft fazia `return` antes do hard rodar).
- Detecção multi-fonte + log de auditoria `[ANTILINK-HARD]`.

### Sessão C — AntiLink Total
- Novo comando `,antilinktotal [on/off]`: ban silencioso de qualquer link.
- Posicionado no TOPO dos middlewares. Flag independente. Regex ultra-agressiva.
- Mensagem de ban adicionada (mesmo padrão do hard: remove + avisa).
- Menu (`menuadm.js`) + whitelist + secFlags atualizados.
- Teste: `test_antilink_total.js` (37/37 passa).

### Sessão D — Sistema duelrpg (4 frentes)
1. **Itens Mithril** (loja premium, 1M cada): `espada_mithril`, `escudo_mithril`,
   `peitoral_mithril`, `acessorio_supremo`. Comprados via `,comprarpremium`
   (vão para `me.inventory`, equipados com `,equipar`).
   - **Transferência de encantamento**: equipar `espada_mithril` com
     `espada_diamante` encantada ativa → copia encantamento, custa 50k.
     Trava: saldo < 50k cancela o equipamento.
2. **Ginásio**: recompensa em moedas progressiva 10k→2M (campo `coinReward`).
3. **Abismo** (`,abismo`): PVE infinito. Bots escalam linearmente
   (HP=150+nv×40, ATK=20+nv×12, DEF=5+nv×4). Recompensa base 3k × (1+0.10×(nv−1)).
   Estado em `me.abismo = { level, record, cooldownUntil }`. Vitória avança +
   cooldown 10min; derrota reseta p/ nv1 + cooldown 30min.
4. **menurpg.js**: registrados `,abismo`, `,lojapremium`, itens Mithril.

### Sessão E — Correção de RESET de dados (race condition) ⭐
**Sintomas:** grupos alugados perdendo config (antilink/welcome desativando
sozinhos), leveling resetando, prefixo revertendo.

**Causa raiz:** lost-update race em arquivos JSON compartilhados:
- O **contador de mensagens** (index.js, todo grupo, TODA mensagem) gravava o
  `groupData` INTEIRO (snapshot lido no topo do handler) via `writeJsonFile`.
  Handlers async se intercalam → um comando de admin muda `antilinkhard=true`,
  mas a próxima mensagem de membro (cujo snapshot foi lido antes) grava o objeto
  inteiro com `antilinkhard` ausente → reverte a config. Em grupo movimentado,
  qualquer toggle de admin é revertido em segundos.
- **Leveling** tinha o mesmo padrão: carregava o arquivo inteiro, mexia em 1
  usuário, salvava o arquivo inteiro a cada mensagem → saves concorrentes se
  sobrescreviam (XP perdido/resetado).
- **Temp path compartilhado**: `writeJsonFile`/`writeJsonFileAsync`/
  `saveJsonFileSafe` usavam `filePath + '.tmp'` fixo. Duas escritas concorrentes
  colidiam no mesmo temp → corrupção + falha de rename. O `unlink` do arquivo
  real antes do rename criava janela onde o arquivo não existia → leitura
  retornava `{}` (default) → reset total.

**Correções aplicadas:**
1. **Temp path único** em todos os writers (`writeJsonFile`,
   `writeJsonFileAsync` em index.js; `saveJsonFileSafe` em helpers.js):
   `${filePath}.${pid}.${Date.now()}.${rand}.tmp`. Fim das colisões de temp.
2. **Rename-first** nos 3 writers: tenta `rename(temp→destino)` direto (substitui
   atomicamente em POSIX e Windows moderno) e só faz `unlink`+retry em
   EPERM/EEXIST. Elimina a JANELA em que o arquivo não existia (leituras
   concorrentes retornavam `{}` → WIPE total de config). Era a causa provável de
   "todas as funções desativaram sozinhas".
3. **`withFileLock(key, fn)`**: fila de promessas por chave de arquivo —
   serializa read-modify-write.
4. **`updateGroupDataSafe(groupFile, from, mutator)`**: relê o groupData do disco,
   aplica mutação pontual, grava, invalida cache; aborta se a leitura vier vazia
   mas o arquivo existir (anti-wipe). Usado por contador, AFK, mute, anti-flood
   (messageLimit) e antifig (warnings).
5. **`updateLevelingSafe(mutator)`**: idem para o arquivo de leveling. Usado pelo
   leveling por-mensagem e por addxp/delxp/missões.
6. **`persistGroupData()`**: serializa via `withFileLock`, relê o disco e PRESERVA
   o campo `contador` do disco (gerido só pelo caminho seguro) — não reverte
   contagens. Os toggles de config (antilinkhard/total/soft/gp/canal, bemvindo,
   prefixo, leveling, x9, antibtn, antifig, captcha, etc.) passaram a usá-lo.
7. **`persistGroupDataFull()`**: variante serializada que grava o `contador` do
   handler — usada SÓ por resetrank/limparrank (que zeram/filtram o contador de
   propósito).
8. **Eliminadas as "declarações-sombra"** `let groupData = fs.existsSync(...)?...:{}`
   nos toggles de antilink (que com fallback `{}` podiam zerar tudo) — passam a
   usar o `groupData` externo (lido fresco no topo) + escrita serializada.
9. **22 escritas sync** `fs.writeFileSync(groupFilePath, JSON.stringify(groupData))`
   → `writeJsonFile(...)` (atômico c/ temp+verify+rename-first).
   **23 escritas** `fs.writeFileSync(groupFile, JSON.stringify(groupData))` →
   `persistGroupData()`/`persistGroupDataFull()`.

**Teste:** `dados/src/tests/test_persistence_race.js` — 300 contagens
concorrentes + toggles de admin; valida que nenhuma config é revertida, o
contador converge e o arquivo NUNCA fica ausente (10/10).

**Princípio:** caminhos por-mensagem nunca gravam o snapshot inteiro; releem e
tocam só o campo deles. Escritas são atômicas (rename-first) e serializadas por
arquivo. Configs de admin deixam de ser revertidas/zeradas.

### Sessão F — Expansão de conteúdo RPG + Mithril completo

#### F.1 Evoluções Supremas do Astralion (Nv.100 e Nv.130)
- Adicionados estágios 4 e 5 no array `evolutionData['astralion']` com campo `multiplier`
  (ao invés de `atkBonus`/`defBonus` aditivos, usa multiplicação direta dos stats).
- **Evo 4** — *Astralion Supremo* 🌟🔥: reqLevel 100, multiplier 2.5×, 1× pedra_suprema.
- **Evo 5** — *Astralion Divino* 🌟⚡: reqLevel 130, multiplier 5.0×, 2× pedra_supremas
  (2 pedras × 2.5 cada = 5×; aplicado sobre o Supremo → 12.5× total em relação ao Soberano Nv.80).
  **Correção:** multiplier corrigido de 2.0 para 5.0 — script de migração em
  `dados/src/tests/migrate_divino_multiplier.js` corrige pets já evoluídos (×2.5 nos stats).
- **Pedra Suprema da Evolução** (`pedra_suprema`): novo item na loja premium (5M),
  vai para `me.inventory`, usada no comando `,evoluir`.
- Lógica de evolução atualizada: detecta `nextEvolution.stone` para escolher a pedra
  certa; consome múltiplas pedras quando `stoneCount > 1`; aplica `multiplier` em vez
  de bônus aditivos; exibe `×N` em vez de `+N` na mensagem de resultado.
- Mensagem "próxima evolução" agora mostra quantidade e tipo da pedra necessária.

#### F.2 Elmo e Botas de Mithril (slots faltando)
- `elmo_mithril`: slot helmet, DEF +52, HP +91, preço 1M, durabilidade 300.
- `botas_mithril`: slot boots, DEF +39, ATK +20, HP +52, preço 1M, durabilidade 300.
- Ambos adicionados em `economy.json` (shop), `lojapremium` display, e `comprarpremium`
  handler (como `equipItem: true`, vão para `me.inventory`).

#### F.3 Buff +30% em todos os itens Mithril
| Item | Antes | Depois |
|------|-------|--------|
| espada_mithril ATK | 70 | 91 |
| escudo_mithril DEF | 55 | 72 |
| peitoral_mithril DEF | 45 | 59 |
| peitoral_mithril HP | 100 | 130 |
| acessorio_supremo ATK | 25 | 33 |
| acessorio_supremo DEF | 25 | 33 |
| acessorio_supremo HP | 50 | 65 |

#### F.4 Coliseu expandido (1-10 arenas)
- Antes: arenas 1-5. Agora: arenas 1-10.
- Validação alterada de `> 5` para `> 10`.
- Arenas 6-10 balanceadas via simulação Monte Carlo (30k rodadas por combinação).
  Fórmula de combate: `dano = max(1, atk - floor(defAdv/2)) ± rand(5)`, crit 10% (×1.8).
  Tier-alvo de cada arena:
  | # | Nome do Boss | HP | ATK | DEF | Moedas | XP | Tier |
  |---|---|---|---|---|---|---|---|
  | 6 | Titã das Chamas | 4 500 | 520 | 1 200 | 400k | 18k | Soberano Nv.80+ |
  | 7 | Senhor das Sombras | 9 000 | 1 350 | 3 400 | 700k | 40k | Supremo Nv.100+ |
  | 8 | Dragão Primordial | 12 000 | 1 150 | 3 500 | 1.2M | 90k | Supremo Nv.110+ |
  | 9 | Ceifador Eterno | 24 000 | 2 400 | 7 200 | 2M | 220k | Divino Nv.130+ |
  | 10 | Deus Supremo do Abismo | 24 000 | 2 500 | 7 200 | 3.5M | 550k | Divino Nv.140+ |
  
  **Win-rates simuladas (Astralion Divino, equipamento completo):**
  - Arena 9: Nv.130 → 91% | Nv.140 → 97% | Nv.150 → 99.8%
  - Arena 10: Nv.130 → 38% | **Nv.140 → 68%** | **Nv.150 → 83%**
  - Nota: Nv.140 e Nv.150 diferem apenas ~30 ATK / ~15 DEF (ganhos por level-up).
    A diferença de win-rate (68% vs 83%) é real e sentida no jogo, embora não seja
    "fácil vs difícil" mas sim "perigoso vs confortável".

#### F.5 Abismo — recompensas melhoradas
- `coinBase` 3000 → **6000** (+100%)
- `xpBase` 400 → **1600** (+300%)
- Fórmula permanece: `base × (1 + 0.1 × (floor-1))` (linear, anti-inflação).
- Painel de status atualizado para exibir os novos valores.

#### F.6 menurpg.js atualizado
- Coliseu: `arena 1-5` → `arena 1-10` com descrição de prêmios.
- Seção Premium expandida com Elmo, Botas, e Pedra Suprema.
- Seção Evolução atualizada com detalhes das evoluções Nv.100 e Nv.130.

### Sessão G — Bug "comando ativa mas diz desativado" (cache desatualizado) ⭐

**Sintoma:** `,modobn` (e outros toggles) respondia "ativado", mas ao usar um
comando dependente logo em seguida, o bot dizia que estava desativado.

**Causa raiz:** o `groupData` é carregado no topo do handler via
`optimizer.getGroupDataCached(from, …, 5000)` — cache com **TTL de 5 s**. Para
grupos com config > 1 KB (praticamente todos), o cache **comprime** os dados
(`optimizedCache.js`, gzip quando >1KB) e, ao ler, retorna uma **cópia
desserializada** (não a mesma referência). Vários comandos gravavam a config no
disco com `writeJsonFile`/`fs.writeFileSync` mas **não invalidavam o cache** →
por até 5 s o próximo comando lia o estado ANTIGO → "está desativado".

Os toggles já migrados na Sessão E (antilinkhard/total/soft/gp/canal, bemvindo,
antiloc) usavam `persistGroupData()` (que invalida o cache) ou
`writeJsonFile + optimizer.invalidateGroup(from)` (padrão do `antiloc`). Os
demais foram **esquecidos** na migração.

**Correções aplicadas (index.js):**
1. **Toggles/config no `groupData` externo** → `persistGroupData()` (serializa,
   invalida cache, preserva contador): `modobn`, `soadm`, `modolite`, `saida`,
   `configsaida`, `legendabv`, `mention`.
2. **Comandos que releem um `groupData` local (shadow) do disco** → mantida a
   escrita + adicionado `try { optimizer.invalidateGroup(from); } catch {}`
   (aditivo, não altera o que é gravado): `removerfotobv`, `removerfotosaiu`,
   `addblacklist`, `delblacklist`, `adv` (2 escritas), `removeradv`, `antiporn`,
   `autosticker`, `autorepo`, `assistente` (2 escritas), `antigore`, `mute`,
   `desmute`, `mute2`, `desmute2`, `blockcmd`, `unblockcmd`.
   - ⚠️ NÃO usar `persistGroupData()` nesses: ele grava o `groupData` EXTERNO,
     não o objeto shadow que contém a mutação → a alteração se perderia.

**Verificação:** varredura confirma 0 escritas de `groupData`
(`writeJsonFile(groupFile/groupFilePath, groupData)` ou
`fs.writeFileSync(...groupData...)`) sem `invalidateGroup(from)` próximo.
Sintaxe validada (`node --input-type=module --check`).

**Princípio:** toda escrita de config de grupo DEVE invalidar o cache do
`optimizer` — via `persistGroupData()` (groupData externo) ou
`optimizer.invalidateGroup(from)` logo após a escrita (groupData shadow).

### Sessão H — Bug mute/mute2 (race condition: mutedUsers apagado pelo contador)

**Sintoma:** usuário mutado continuava podendo enviar mensagens (não era removido
nem tinha as mensagens apagadas). `,mute2` também não apagava mensagens.

**Causa raiz:** os comandos `mute`/`desmute`/`mute2`/`desmute2` usavam o padrão
**shadow `groupData`** — reliam o arquivo do disco, modificavam localmente e
chamavam `writeJsonFile(groupFilePath, shadowGroupData)` **fora do `withFileLock`**.

O `updateGroupDataSafe` do contador (executado para TODA mensagem) usa
`withFileLock` e **relê o disco DENTRO do lock** antes de gravar. Se entre o
seu `read` e o seu `write` o `mute` tivesse escrito o arquivo (com `mutedUsers`),
o `updateGroupDataSafe` sobrescreveria o arquivo sem os `mutedUsers` → race
condition clássica:

```
T=0  updateGroupDataSafe (contador): lê arquivo (sem mutedUsers), adquire lock
T=1  mute @user: lê arquivo (sem mutedUsers), escreve com mutedUsers (SEM lock)
T=2  updateGroupDataSafe finaliza: escreve arquivo SEM mutedUsers → APAGA o mute
T=3  próxima mensagem do usuário mutado: isMuted=false → middleware não dispara
```

Em grupos movimentados (várias mensagens por segundo), o mute era apagado em
milissegundos após ser configurado.

**Correção:** os 4 comandos foram migrados para `updateGroupDataSafe`, que é
serializado via `withFileLock` e relê o disco antes de gravar. Resultado: o
write do mute faz fila junto com os writes do contador — nunca se sobrescrevem:

- `mute`/`mutar`: `updateGroupDataSafe` → `gd.mutedUsers[targetId] = true`
- `desmute`/`unmute`: `updateGroupDataSafe` → `removeUserFromMap(gd.mutedUsers, ...)`
  variável `muteRemoved` captura o resultado para exibir mensagem correta.
- `mute2`/`mutar2`: `updateGroupDataSafe` → `gd.mutedUsers2[targetId] = true`
- `desmute2`/`unmute2`: `updateGroupDataSafe` → `removeUserFromMap(gd.mutedUsers2, ...)`
  variável `mute2Removed` captura o resultado.

`updateGroupDataSafe` já chama `optimizer.invalidateGroup` internamente —
nenhuma chamada extra necessária. Shadow `groupData` e `writeJsonFile` direto
removidos completamente desses 4 comandos.

**Princípio reforçado:** qualquer escrita em `groupData` que precise persistir
entre handler-invocations deve usar `updateGroupDataSafe` (não `writeJsonFile`
direto), pois o `withFileLock` serializa com as escritas concorrentes do contador.

### Sessão I — Otimização de performance (,ping lento/ruim) ⭐

**Sintoma:** `,ping` reportava latência alta ("Médio"/"Ruim"), piorando quanto
mais tempo o bot ficava online. O `,ping` mede `Date.now() - messageTimestamp`,
ou seja, a latência total do pipeline de mensagem — um valor alto e crescente
aponta para **event loop saturado** (operações síncronas/bloqueantes e timers
vazando no caminho por-mensagem).

**Causa raiz #1 (crítica) — vazamento de intervals (auto-aceitar):**
O Map `activeIntervals` era declarado DENTRO do handler (`const activeIntervals =
new Map()` por-mensagem) e `startAutoAcceptSystem` era chamado em TODA mensagem.
Como o Map nascia vazio a cada invocação, o guard `if (activeIntervals.has(from))
return;` NUNCA pegava → **cada mensagem criava um `setInterval` permanente** que,
a cada 5s, lia o arquivo do grupo e fazia chamadas de rede (`groupRequest…`). Com
o tempo, milhares de timers órfãos inundavam o event loop — degradação
progressiva (o bot ficava mais lento quanto mais mensagens processava).
- **Fix:** `autoAcceptIntervals` movido para escopo de **módulo** (dedupe real,
  1 interval por grupo no máximo); `startAutoAcceptSystem` movido para módulo; o
  interval **se auto-encerra** quando `autoAcceptRequests` é desligado; e a
  chamada passou a ser **gated** (`if (isGroup && groupData.autoAcceptRequests)`)
  após o groupData carregar — só cria timer para grupos que usam a função.

**Causa raiz #2 — leitura síncrona do config por-mensagem:**
`loadJsonFile(CONFIG_FILE)` (readFileSync + JSON.parse SÍNCRONO) rodava em TODA
mensagem. Sob concorrência (até 20 msgs paralelas), as leituras sync serializavam
o event loop.
- **Fix:** `loadConfigCached()` (cache em memória, TTL 5s) + `invalidateConfigCache()`
  chamado nos 6 comandos que gravam config (prefix, numerodono, verificardono/lid,
  apikey, nomebot e o self-heal de `$`). Mudanças de config refletem na hora; o
  custo por-mensagem some.

**Causa raiz #3 — `JSON.stringify(info.message)` por-mensagem:**
`isStatusMention` serializava a mensagem inteira em TODA mensagem só para um
`.includes()`. Como só é usado em grupos (via antistatus), passou a ser
**gated por `isGroup`** — elimina o custo para todas as mensagens privadas.

**Causa raiz #4 — backup síncrono do arquivo inteiro a cada save (RPG):**
`createBackup` (helpers.js) fazia `fs.copyFileSync` do arquivo INTEIRO +
`readdirSync` a CADA `saveJsonFileSafe` (economy/leveling salvam a cada ação de
RPG). Para um `economy.json` grande, isso bloqueava o event loop compartilhado —
sob carga de RPG, o `,ping` de todos degradava.
- **Fix:** **throttle de backup por arquivo** (`BACKUP_MIN_INTERVAL_MS = 60000`):
  no máximo 1 backup/min por arquivo. A escrita em si **continua atômica**
  (temp+verify+rename), então a integridade não muda — o backup é só
  disaster-recovery e 1/min é ponto de recuperação suficiente. Param `force=true`
  preserva o backup imediato no caminho de recuperação de corrupção
  (`loadJsonFileSafe`). Validado por teste: throttle ativo + dados íntegros.

**Workers periódicos (verificados OK):** `startGpScheduleWorker`,
`startAutoHorariosWorker`, `startRemindersWorker`, `startAutoMensagensWorker` já
são protegidos por flags `global.*Started` (rodam 1×, não por-mensagem).
`getGroupDataCached`, `getCachedGroupMetadata` e os `getCachedFile` do hot path já
são cacheados. `getPerformanceOptimizer()` é singleton barato.

**Verificação:** sintaxe OK (index/helpers/connect); suíte 10/10 + 20/20 + 37/37;
teste do throttle de backup PASS.

**Princípio:** o caminho por-mensagem NUNCA deve criar timers, fazer I/O síncrono
nem serializar objetos grandes. Timers/workers ficam em escopo de módulo com
dedupe/flag; leituras quentes são cacheadas; backups pesados são throttled.

### Sessão J — Despertar Divindade do Astralion + Portal do Treinamento

#### J.1 Astralion Divino Supremo (6ª evolução, Nv.350, ×10)
- Novo 6º estágio em `evolutionData['astralion']` (no comando `evolve`, ~index.js):
  `{ name: 'Astralion Divino Supremo', emoji: '🌟💥', reqLevel: 350, multiplier: 10.0,
     stone: 'pedra_divina', stoneCount: 1 }`.
- A lógica de pedra do `evolve` ficou **dinâmica**: `stoneId = nextEvolution.stone`
  (antes era hardcoded `pedra_suprema`). Mapa `STONE_NAMES` para exibição
  (pedra_suprema / pedra_divina / evolution_stone). A msg "próxima evolução"
  também usa `next.stone` dinâmico.
- Total de poder vs Soberano: 12.5× (Divino) × 10 = **125×**.

#### J.2 Pedra Divina (loja premium, 100M)
- `pedra_divina` (100.000.000, `consumeItem`) em `lojapremium` (display) e
  `comprarpremium` (handler) → vai para `me.inventory`, usada em `,evolve`.
- **Bug pré-existente corrigido:** a msg de compra de consumível dizia
  "Use com: `,evoluir`" — mas `,evoluir` é o **prestige do player**; a evolução
  de PET é `,evolve`/`,evoluirpet`. Corrigido para `,evolve`. O mesmo erro estava
  no `menurpg.js` (linhas de evolução usavam `,evoluir`) — corrigido p/ `,evolve`.

#### J.3 Trava de nível 350 (despertar obrigatório)
- Helper módulo-global `petAtLevelCap(pet)` = astralion && level≥350 (`ASTRALION_LEVEL_CAP=350`).
- Gate `&& !petAtLevelCap(pet)` aplicado nos **5 sites de level-up de pet**:
  `applyPetDegradation`, `,treinar` (pet), batalha (myPet), coliseu (coPet),
  castelo (csPet). Ao atingir 350 o XP fica retido (clamp) até evoluir.
- `,treinar` (pet) mostra aviso "Nível máximo — use a Pedra Divina + `,evolve`".

#### J.4 Imagem exclusiva do Divino Supremo (petCard.js)
- `STATIC_TYPE_FILES['astralion_divino_supremo'] = 'astralion_divino_supremo.png'`
  + entrada `'static'` em `PET_TYPE_PROMPTS`.
- `generatePetCard` escolhe a arte por `evolutions`: astralion com `evolutions>=6`
  → tipo de imagem `astralion_divino_supremo` (o `pet.type` real continua `astralion`).
- **Melhoria:** assets estáticos ausentes do disco agora retornam `null` (fallback
  emoji) em vez de gerar arte aleatória via IA (pollinations).
- ⚠️ **Passo manual:** salvar a arte em
  `dados/src/utils/pet_assets/astralion_divino_supremo.png`.

#### J.5 Portal do Treinamento + `,treinamento` (XP do PLAYER)
- Item premium `portal_treinamento` (50M) → seta `me.portalTreinamento = true`
  (auto-ativa na compra; estorna se já possui).
- Novo comando `,treinamento` / `,portaltreino` (após o `abismo` no switch):
  - Requer `me.portalTreinamento`.
  - 12 níveis: XP = `n×100M` (100M→1.2B), entrada = `n×200k` (200k→2.4M), bots
    Nv.28→40 (`tlBotLevel`). Entrada **sempre cobrada** (vença ou perca).
  - Combate usa stats do PLAYER (`_calcPlayerStats`, mesma matemática do Abismo).
    Level-up do player com a curva `100×1.5^(lvl-1)`, cap 100.
  - Bots calibrados por Monte Carlo: `HP=1200+tl×480`, `ATK=110+tl×20`,
    `DEF=45+tl×14`, crit `min(0.05+tl×0.01, 0.18)`. Cada tier é um portão de
    poder: ~Lv.28→t1-2, ~Lv.40→até t8, ~Lv.50→t12 (com dificuldade).
- `,treinar` (pet) **não** foi alterado de nome — decisão do dono (evita quebrar UX).

**Teste:** `dados/src/tests/test_astralion_treinamento.js` — trava de nível,
evolução ×10, fórmulas do treino e win-rate Monte Carlo (22/22).

---

## 5. Convenções e dicas para alterações

- **ESM**: usar `import`/`export`. Checar sintaxe com
  `node --input-type=module --check < arquivo.js`.
- Arquivo `index.js` é gigante; localizar pontos com `grep -n` antes de editar.
- Comandos ficam no `switch (command)`; aliases via múltiplos `case`.
- Toda escrita de groupData de alta frequência → `updateGroupDataSafe`.
- Mensagens ao usuário em PT-BR, com molduras `╭━━━⊱ ... ⊱━━━╮`.
- Testes standalone rodam com `node dados/src/tests/<arquivo>.js`.
- Windows: `renameSync` sobre arquivo existente pode dar EPERM — por isso os
  writers fazem unlink+retry. Sempre usar temp path ÚNICO.
