// Constantes compartilhadas entre config e services (T14). Arquivo sem dependências além de `path`.
const path = require('path');

// Limites de giro (D159): 1 <= rápido < agarrado <= 365. O mínimo do agarrado (2) é o mínimo do rápido + 1.
const DEFAULT_FAST_TURNOVER_DAYS = 7;
const MIN_FAST_TURNOVER_DAYS = 1;
const MAX_FAST_TURNOVER_DAYS = 364;
const MIN_SLOW_ITEM_DAYS = 2;
const MAX_SLOW_ITEM_DAYS = 365;
// Limites de texto (após trim).
const MAX_NAME_LENGTH = 200;
const MAX_ORIGIN_DETAIL_LENGTH = 200;
const MAX_INSPECT_LINK_LENGTH = 2048; // T30 (D114)
const MAX_ASSET_ID_LENGTH = 64;
const MAX_PHASE_LENGTH = 100;
const MAX_STORE_NAME_LENGTH = 50; // D145
// Casas decimais máximas das taxas percentuais de loja (0.025 = 2,5%); a tela usa % com até 4 casas.
const RATE_MAX_DECIMALS = 6;
// Retenção do saldo após a venda, em dias (D213): 0 = disponível na hora.
const MAX_SALE_HOLD_DAYS = 30;
const MAX_NOTE_LENGTH = 500; // note de deposits e withdrawals (Etapa 8); validada no depositService e no withdrawalService

// Catálogo de itens (D70, D80, D81).
// Adendo D80: o GitHub Pages antigo (bymykel.github.io) redireciona para um 404; a API hospedada vive no raw do GitHub.
const CATALOG_BASE_URL = 'https://raw.githubusercontent.com/ByMykel/CSGO-API/main/public/api/';
// Idioma do app -> pasta da CSGO-API (D369, 11.5). Verificado em 2026-11-25 (README e listagem do repositório): a API HOSPEDADA
// serve só `en` e `zh-CN` (completos: 100% dos ids de skins, stickers, crates, chaveiros, agentes e patches). `pt-BR`, `es-MX`, `ru`,
// `tr`, `fr`, `it`, `de`, `pl`, `uk`, `ja` e `ko` existem só como idiomas "disponíveis" para quem hospeda a própria cópia (404 hoje).
// Pasta ausente (404) é tolerada: o nome fica em inglês (ou o já gravado é preservado) e, quando a pasta passar a existir, o próximo
// refresh traz os nomes sem mudar o código. O espanhol usa `es-MX` (E-P3-Q7).
const CATALOG_LANGUAGE_FOLDERS = Object.freeze({
  de: 'de',
  en: 'en',
  es: 'es-MX',
  fr: 'fr',
  it: 'it',
  pl: 'pl',
  'pt-BR': 'pt-BR',
  tr: 'tr',
  ru: 'ru',
  uk: 'uk',
  ja: 'ja',
  'zh-CN': 'zh-CN',
  ko: 'ko',
});
const CATALOG_LANGUAGES = Object.freeze(Object.keys(CATALOG_LANGUAGE_FOLDERS));
const CATALOG_FILES = Object.freeze({
  SKINS: 'skins.json',
  STICKERS: 'stickers.json',
  CRATES: 'crates.json',
  KEYCHAINS: 'keychains.json',
  AGENTS: 'agents.json',
  PATCHES: 'patches.json',
  COLLECTIBLES: 'collectibles.json',
  HIGHLIGHTS: 'highlights.json',
});
const CATALOG_FETCH_TIMEOUT_MS = 120000;
// Teto por arquivo baixado (T36): os maiores têm poucos MB; 50 MB protege contra resposta descontrolada.
const CATALOG_MAX_FILE_BYTES = 50 * 1024 * 1024;
const CATALOG_SEARCH_DEFAULT_LIMIT = 20;
const CATALOG_SEARCH_MAX_LIMIT = 50;
const CATALOG_ID_MAX_LENGTH = 100;
// Validação do conteúdo baixado (T36): mínimos conservadores por fonte (snapshot real: 2246/11907/485/78/63).
const CATALOG_MIN_ROWS = Object.freeze({ SKINS: 1000, STICKERS: 1000, CRATES: 100, KEYCHAINS: 10, AGENTS: 10 });
const CATALOG_MAX_SKIPPED_RATIO = 0.1;
const CATALOG_SNAPSHOT_PATH = path.join(__dirname, '..', '..', 'data', 'seed', 'catalog.json');

// Preferências pessoais (D83). 'SYSTEM' (padrão da migração v2) significa "sem preferência" (D112):
// a interface só oferece LIGHT/DARK e usa o tema do sistema operacional como valor inicial.
// Continua aceito por compatibilidade com bancos que já o têm salvo; nenhuma migração é necessária.
const THEMES = Object.freeze(['SYSTEM', 'LIGHT', 'DARK']);
// Idiomas aceitos (D369, 11.1): o inglês é o idioma base. O banco só confere o formato (v023); a lista fica aqui, e acrescentar
// um idioma é uma entrada nesta lista (mais o registro do frontend e o desktop), sem migração.
// Ordem de exibição (11.11): alfabética pelo nome nativo (latinas, cirílico, CJK); a mesma no registro do frontend e no desktop. O idioma
// base (en) não é o primeiro e nada deve depender de `LANGUAGES[0]`.
const LANGUAGES = Object.freeze(['de', 'en', 'es', 'fr', 'it', 'pl', 'pt-BR', 'tr', 'ru', 'uk', 'ja', 'zh-CN', 'ko']);
// Visão do inventário (D276): padrão 'GROUPED' (coluna NOT NULL com DEFAULT no banco).
const INVENTORY_VIEWS = Object.freeze(['INDIVIDUAL', 'GROUPED']);
// Densidade da tabela do inventário (D370, 12.5a, v027): padrão 'COMPACT'.
const INVENTORY_DENSITIES = Object.freeze(['COMPACT', 'COMFORTABLE']);

// PTAX do Banco Central (D147).
const PTAX_BASE_URL = 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarDia(dataCotacao=@dataCotacao)';
const PTAX_CALL_TIMEOUT_MS = 25000;
const PTAX_TOTAL_TIMEOUT_MS = 50000;
const PTAX_MAX_LOOKBACK_DAYS = 7;

// Fontes da cotação USD→BRL (D162): limites comuns, AwesomeAPI e valores aceitos nas colunas.
const FX_MIN_RATE = 1;
const FX_MAX_RATE = 50;
const FX_MAX_RESPONSE_BYTES = 64 * 1024;
const AWESOMEAPI_URL = 'https://economia.awesomeapi.com.br/json/last/USD-BRL';
const AWESOMEAPI_LAST_URL_PREFIX = 'https://economia.awesomeapi.com.br/json/last/USD-'; // + código da moeda (11.2)
const AWESOMEAPI_TIMEOUT_MS = 25000;
const FX_REFRESH_SOURCES = Object.freeze(['AWESOMEAPI', 'PTAX']); // fx_refresh_source
const FX_RATE_SOURCES = Object.freeze(['MANUAL', 'PTAX', 'AWESOMEAPI']); // usd_brl_rate_source

// Moedas (D369, Adendo 1, 11.2). Lista única das 42 moedas de conversão e de loja (17 da D369 mais 25 da 11.11). A moeda base é sempre USD.
// Ordem fixa (pedido do usuário, 11.11): USD primeiro (é a base) e as outras 41 em ordem alfabética pelo código ISO; o seletor mostra nesta ordem.
const CURRENCIES = Object.freeze(['USD',
  'AED', 'ARS', 'AUD', 'BRL', 'CAD', 'CHF', 'CLP', 'CNY', 'COP', 'CRC', 'CZK', 'DKK', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'JPY', 'KRW', 'KZT', 'MXN', 'MYR', 'NOK', 'NZD', 'PEN', 'PHP', 'PLN', 'QAR', 'RUB', 'SAR', 'SEK', 'SGD', 'THB', 'TRY', 'TWD', 'UAH', 'UYU', 'VND', 'ZAR']);
// Moedas sem casas decimais (Intl.NumberFormat(...).resolvedOptions().maximumFractionDigits = 0), fixadas aqui. O valor continua
// em "centavos" (1/100 da unidade); nelas a unidade mínima é 100 centavos. IDR, VND, COP, CRC, HUF e TWD (11.11) entram porque a Steam e o
// uso comum as mostram sem centavos, mesmo quando o ICU de alguma versão do Node/Electron ainda lhes dá 2 casas (TWD e CRC aqui): a lista fixa
// o comportamento do app, e a formatação força 0 casas nelas.
const ZERO_DECIMAL_CURRENCIES = Object.freeze(['CLP', 'COP', 'CRC', 'HUF', 'IDR', 'JPY', 'KRW', 'TWD', 'VND']);
// Moeda de conversão padrão de uma instalação nova (A2). Os bancos existentes recebem BRL na migração v024.
const DEFAULT_DISPLAY_CURRENCY = 'USD';
// Pares USD-XXX da AwesomeAPI (economia.awesomeapi.com.br). VERIFICADO em 2026-11-25 com GET /json/available e GET /json/last/USD-XXX:
// as 16 moedas não-USD existem e responderam com code USD, codein igual à moeda, `ask`, `bid` e `timestamp`. Observações: UAH e KZT
// têm spread grande entre `bid` e `ask` (a venda, `ask`, é a usada, como no BRL); CNY pode ter a data do dia anterior. Moeda fora desta
// lista não tem atualização automática (FX_SOURCE_NOT_SUPPORTED) e fica só manual (E-P3-Q16). 11.11 (2026-11-26): as 25 moedas novas também
// têm par confirmado (cotações de referência e faixas na D369, registro 11.11); as faixas seguem o mesmo critério (0,2x a 5x; manual 0,1x a 10x).
const AWESOMEAPI_PAIRS = Object.freeze([
  'AED', 'ARS', 'AUD', 'BRL', 'CAD', 'CHF', 'CLP', 'CNY', 'COP', 'CRC', 'CZK', 'DKK', 'EUR', 'GBP', 'HKD', 'HUF', 'IDR', 'ILS', 'INR', 'JPY', 'KRW', 'KZT', 'MXN', 'MYR', 'NOK', 'NZD', 'PEN', 'PHP', 'PLN', 'QAR', 'RUB', 'SAR', 'SEK', 'SGD', 'THB', 'TRY', 'TWD', 'UAH', 'UYU', 'VND', 'ZAR']);
// Faixa de sanidade da cotação ("unidades da moeda por 1 US$") por moeda. O BRL mantém [1, 50] (FX_MIN_RATE/FX_MAX_RATE).
const FX_RATE_BOUNDS = Object.freeze({
  BRL: Object.freeze({ min: 1, max: 50 }),
  EUR: Object.freeze({ min: 0.2, max: 5 }),
  RUB: Object.freeze({ min: 10, max: 1000 }),
  TRY: Object.freeze({ min: 1, max: 500 }),
  CNY: Object.freeze({ min: 1, max: 30 }),
  PLN: Object.freeze({ min: 0.5, max: 30 }),
  UAH: Object.freeze({ min: 5, max: 500 }),
  JPY: Object.freeze({ min: 20, max: 2000 }),
  KRW: Object.freeze({ min: 200, max: 20000 }),
  GBP: Object.freeze({ min: 0.2, max: 5 }),
  KZT: Object.freeze({ min: 50, max: 5000 }),
  CAD: Object.freeze({ min: 0.5, max: 10 }),
  AUD: Object.freeze({ min: 0.5, max: 10 }),
  MXN: Object.freeze({ min: 3, max: 200 }),
  ARS: Object.freeze({ min: 10, max: 100000 }),
  CLP: Object.freeze({ min: 100, max: 10000 }),
  INR: Object.freeze({ min: 20, max: 500 }),
  IDR: Object.freeze({ min: 4000, max: 100000 }),
  PHP: Object.freeze({ min: 13, max: 320 }),
  THB: Object.freeze({ min: 7, max: 170 }),
  VND: Object.freeze({ min: 5000, max: 130000 }),
  MYR: Object.freeze({ min: 1, max: 20 }),
  SGD: Object.freeze({ min: 0.3, max: 6.5 }),
  CHF: Object.freeze({ min: 0.2, max: 4 }),
  NOK: Object.freeze({ min: 2, max: 50 }),
  SEK: Object.freeze({ min: 2, max: 50 }),
  DKK: Object.freeze({ min: 1.5, max: 35 }),
  CZK: Object.freeze({ min: 4.5, max: 110 }),
  HUF: Object.freeze({ min: 70, max: 1700 }),
  COP: Object.freeze({ min: 700, max: 18000 }),
  PEN: Object.freeze({ min: 0.7, max: 18 }),
  UYU: Object.freeze({ min: 8, max: 210 }),
  CRC: Object.freeze({ min: 90, max: 2300 }),
  HKD: Object.freeze({ min: 1.5, max: 40 }),
  TWD: Object.freeze({ min: 6.5, max: 165 }),
  NZD: Object.freeze({ min: 0.4, max: 9 }),
  ZAR: Object.freeze({ min: 3.5, max: 90 }),
  ILS: Object.freeze({ min: 0.7, max: 17 }),
  SAR: Object.freeze({ min: 0.8, max: 19 }),
  AED: Object.freeze({ min: 0.75, max: 18 }),
  QAR: Object.freeze({ min: 0.75, max: 19 }),
});

// Faixa larga da cotação DIGITADA à mão (11.3), por moeda: só barra erro absurdo de digitação (vírgula no lugar errado, zero a mais).
// Bem mais larga que FX_RATE_BOUNDS (a das fontes automáticas) e com margem ampla (cerca de 10x para cada lado) em torno do valor de
// hoje. Vale só na escrita: cotações já gravadas fora da faixa continuam sendo lidas normalmente.
const FX_MANUAL_RATE_BOUNDS = Object.freeze({
  BRL: Object.freeze({ min: 0.5, max: 100 }),
  EUR: Object.freeze({ min: 0.1, max: 10 }),
  RUB: Object.freeze({ min: 5, max: 1500 }),
  TRY: Object.freeze({ min: 0.5, max: 1000 }),
  CNY: Object.freeze({ min: 0.5, max: 70 }),
  PLN: Object.freeze({ min: 0.25, max: 40 }),
  UAH: Object.freeze({ min: 2, max: 1000 }),
  JPY: Object.freeze({ min: 10, max: 3000 }),
  KRW: Object.freeze({ min: 100, max: 30000 }),
  GBP: Object.freeze({ min: 0.1, max: 10 }),
  KZT: Object.freeze({ min: 25, max: 10000 }),
  CAD: Object.freeze({ min: 0.15, max: 15 }),
  AUD: Object.freeze({ min: 0.15, max: 15 }),
  MXN: Object.freeze({ min: 1.5, max: 300 }),
  ARS: Object.freeze({ min: 5, max: 500000 }),
  CLP: Object.freeze({ min: 50, max: 20000 }),
  INR: Object.freeze({ min: 10, max: 1000 }),
  IDR: Object.freeze({ min: 1500, max: 200000 }),
  PHP: Object.freeze({ min: 6, max: 640 }),
  THB: Object.freeze({ min: 3, max: 350 }),
  VND: Object.freeze({ min: 2500, max: 260000 }),
  MYR: Object.freeze({ min: 0.4, max: 40 }),
  SGD: Object.freeze({ min: 0.1, max: 13 }),
  CHF: Object.freeze({ min: 0.1, max: 8 }),
  NOK: Object.freeze({ min: 1, max: 100 }),
  SEK: Object.freeze({ min: 1, max: 100 }),
  DKK: Object.freeze({ min: 0.7, max: 70 }),
  CZK: Object.freeze({ min: 2, max: 220 }),
  HUF: Object.freeze({ min: 35, max: 3400 }),
  COP: Object.freeze({ min: 350, max: 36000 }),
  PEN: Object.freeze({ min: 0.35, max: 36 }),
  UYU: Object.freeze({ min: 4, max: 420 }),
  CRC: Object.freeze({ min: 45, max: 4600 }),
  HKD: Object.freeze({ min: 0.8, max: 80 }),
  TWD: Object.freeze({ min: 3, max: 330 }),
  NZD: Object.freeze({ min: 0.2, max: 18 }),
  ZAR: Object.freeze({ min: 2, max: 175 }),
  ILS: Object.freeze({ min: 0.3, max: 33 }),
  SAR: Object.freeze({ min: 0.4, max: 39 }),
  AED: Object.freeze({ min: 0.4, max: 37 }),
  QAR: Object.freeze({ min: 0.4, max: 38 }),
});

// Teto de valor por moeda (11.11, complemento): o mesmo valor em dólar para todas as moedas, em vez de 1e10 centavos (100 milhões de unidades)
// em qualquer uma. Fórmula: USD = 1e10 centavos (US$ 100 milhões). Demais moedas = o MAIOR entre 1e10 e o primeiro número redondo (1, 2 ou 5
// vezes uma potência de 10) que não fica abaixo de 1,1e9 x a cotação de referência da moeda, onde a cotação de referência é a média geométrica
// da faixa manual (FX_MANUAL_RATE_BOUNDS; a faixa é cerca de 10x para cada lado do valor de hoje). 1,1e9 = US$ 11 milhões em centavos: o teto
// equivale a pelo menos US$ 11 milhões na cotação de referência (US$ 10 milhões com folga de 10% na cotação). As moedas fortes (EUR, GBP, CHF,
// etc.) ficam em 1e10, nunca abaixo do teto antigo. A tabela é calculada uma vez ao carregar e é fixa (o teste confere os valores literais e a
// paridade com o frontend). Mais altos: VND 5e13 (5e11 dong, cerca de US$ 19 milhões) e IDR 2e13. Análise numérica: docs/decisoes.md (11.11).
const MAX_AMOUNT_USD_EQUIVALENT_CENTS = 1e10;
const MAX_AMOUNT_USD_MARGIN_CENTS = 1.1e9;
function niceCeil(value) {
  const exponent = Math.floor(Math.log10(value));
  const mantissa = Math.round((value / 10 ** exponent) * 1e9) / 1e9;
  return [1, 2, 5, 10].find((step) => step >= mantissa) * 10 ** exponent;
}
const MAX_AMOUNT_CENTS_BY_CURRENCY = Object.freeze(Object.fromEntries(CURRENCIES.map((code) => {
  if (code === 'USD') return [code, MAX_AMOUNT_USD_EQUIVALENT_CENTS];
  const { min, max } = FX_MANUAL_RATE_BOUNDS[code];
  return [code, Math.max(MAX_AMOUNT_USD_EQUIVALENT_CENTS, niceCeil(MAX_AMOUNT_USD_MARGIN_CENTS * Math.sqrt(min * max)))];
})));
// Maior teto da tabela: usado só na forma (validadores sem a moeda à mão) e para moeda desconhecida; o service aplica o teto da moeda.
const MAX_ANY_AMOUNT_CENTS = Math.max(...Object.values(MAX_AMOUNT_CENTS_BY_CURRENCY));
// Teto, em centavos, de qualquer valor recebido pela API na moeda dada (moeda desconhecida: o maior teto, a validação da moeda vem à parte).
const maxAmountCents = (currency) => (Object.prototype.hasOwnProperty.call(MAX_AMOUNT_CENTS_BY_CURRENCY, currency) ? MAX_AMOUNT_CENTS_BY_CURRENCY[currency] : MAX_ANY_AMOUNT_CENTS);

// Preço de exemplo para a prévia da taxa de uma loja (12.8): cerca de US$ 10 na moeda, pela mesma cotação de referência do teto de valor
// (média geométrica da faixa manual), arredondado para cima num número redondo e alinhado à unidade mínima da moeda. USD = US$ 10.
function examplePriceCents(currency) {
  if (currency === 'USD' || !Object.prototype.hasOwnProperty.call(FX_MANUAL_RATE_BOUNDS, currency)) return 1000;
  const { min, max } = FX_MANUAL_RATE_BOUNDS[currency];
  const unit = ZERO_DECIMAL_CURRENCIES.includes(currency) ? 100 : 1;
  return Math.max(unit, Math.ceil(niceCeil(1000 * Math.sqrt(min * max)) / unit) * unit);
}

// Backup (D150, D151).
const BACKUP_MAX_BYTES = 100 * 1024 * 1024;
const { AUTO_BACKUP_KEEP } = require('./backupRetention'); // retenção dos backups automáticos (D151)
const SQLITE_APPLICATION_ID = 1397444935; // 'SKMG' (v4, D143)

// Integração CSFloat (D288, D289, D316).
const CSFLOAT_API_BASE_URL = 'https://csfloat.com/api/v1';
const CSFLOAT_CALL_TIMEOUT_MS = 30000;
const CSFLOAT_TEST_TOTAL_TIMEOUT_MS = 40000;
const CSFLOAT_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const CSFLOAT_RATE_LIMIT_MAX_WAIT_MS = 30000;
const API_KEY_MIN_LENGTH = 8;
const API_KEY_MAX_LENGTH = 512;
const CSFLOAT_HELP_URL = 'https://csfloat.com/profile';
// Importação (D318, 9.2).
const CSFLOAT_IMPORT_TOTAL_TIMEOUT_MS = 240000;
const CSFLOAT_PAGE_LIMIT = 50;
const CSFLOAT_MAX_PAGES = 200;
const CSFLOAT_PAGE_DELAY_MS = 250;
const IMPORT_RECHECK_WINDOW_MS = 2 * 86400000;
const IMPORT_OPEN_GRACE_MS = 2 * 86400000;
const IMPORT_DEFAULT_TRADE_LOCK_DAYS = 7;
const IMPORT_BATCHES_PAGE_SIZE = 20;
// Retirar do slab (D428, D429): trade lock padrão do sticker que volta, em dias a partir da retirada. Separado do padrão da importação.
const UNSEAL_TRADE_LOCK_DAYS = 7;
// Valor de mercado (D364, 10.5): cache de preços do CSFloat, atualizado só pelo botão ou ao abrir o app.
const MARKET_PRICE_STALE_HOURS = 24;
const VALUATION_CALL_DELAY_MS = 1000;
const VALUATION_FALLBACK_MAX_KEYS = 50; // teto de segurança quando a fonte não manda os headers de limite
const VALUATION_TOTAL_TIMEOUT_MS = 240000;
const VALUATION_RATE_LIMIT_RESERVE = 3;
// Intervalo mínimo entre rodadas de atualização de preços (o instante fica no banco: vale entre reinícios).
const VALUATION_COOLDOWN_MS = 15 * 60000;
// Craft (Etapa 17, D436, D439): entradas, preços de resultado e a busca de preços sob demanda em blocos.
const CRAFT_MAX_INPUTS = 10;
const CRAFT_MAX_NAME_LENGTH = 100;
const CRAFT_MAX_OUTCOME_PRICES = 300;
const CRAFT_PRICE_BLOCK_KEYS = 10;
const CRAFT_PRICE_BLOCK_TIMEOUT_MS = 60000;
// Reserva do limite de consultas, maior que a da abertura: deixa consultas para a importação.
const CRAFT_RATE_LIMIT_RESERVE = 20;
// Float previsto a menos disto de uma fronteira de exterior é sinalizado (D438).
const CRAFT_BOUNDARY_MARGIN = 0.0005;
// Sugestões (D440, D443): teto de simulações por pedido (a API é síncrona) e os tamanhos das listas. Num grupo grande demais para testar
// todas as combinações: a fração para as sementes, quantas sementes sorteadas de 3 ou mais coleções, o limite de cada partida da busca
// local e até quantas unidades toda troca é tentada.
const CRAFT_SUGGESTION_MAX_SIMULATIONS = 3000;
const CRAFT_SUGGESTION_SEED_SHARE = 0.3;
const CRAFT_SUGGESTION_RANDOM_SEEDS = 200;
const CRAFT_SUGGESTION_MAX_COLLECTIONS = 12;
const CRAFT_SUGGESTION_REFINE_SIMULATIONS = 250;
const CRAFT_SUGGESTION_ALL_SWAPS_UNITS = 30;
const CRAFT_SUGGESTION_MAX_RESULTS = 10;
const CRAFT_SUGGESTION_MAX_PENDING = 10;
const CRAFT_SUGGESTION_QUEUE_CANDIDATES = 30;
const CRAFT_SUGGESTION_NEAR_MISSING = 3;
// Colunas com segredo (D290): zeradas em todo arquivo de backup que sai do banco (exportação e backups automáticos).
const SECRET_COLUMNS = Object.freeze([Object.freeze({ table: 'integrations', column: 'api_key' })]);

module.exports = Object.freeze({
  MARKET_PRICE_STALE_HOURS,
  VALUATION_CALL_DELAY_MS,
  VALUATION_FALLBACK_MAX_KEYS,
  VALUATION_TOTAL_TIMEOUT_MS,
  VALUATION_RATE_LIMIT_RESERVE,
  VALUATION_COOLDOWN_MS,
  CRAFT_MAX_INPUTS,
  CRAFT_MAX_NAME_LENGTH,
  CRAFT_MAX_OUTCOME_PRICES,
  CRAFT_PRICE_BLOCK_KEYS,
  CRAFT_PRICE_BLOCK_TIMEOUT_MS,
  CRAFT_RATE_LIMIT_RESERVE,
  CRAFT_BOUNDARY_MARGIN,
  CRAFT_SUGGESTION_MAX_SIMULATIONS,
  CRAFT_SUGGESTION_SEED_SHARE,
  CRAFT_SUGGESTION_RANDOM_SEEDS,
  CRAFT_SUGGESTION_MAX_COLLECTIONS,
  CRAFT_SUGGESTION_REFINE_SIMULATIONS,
  CRAFT_SUGGESTION_ALL_SWAPS_UNITS,
  CRAFT_SUGGESTION_MAX_RESULTS,
  CRAFT_SUGGESTION_MAX_PENDING,
  CRAFT_SUGGESTION_QUEUE_CANDIDATES,
  CRAFT_SUGGESTION_NEAR_MISSING,
  CSFLOAT_IMPORT_TOTAL_TIMEOUT_MS,
  CSFLOAT_PAGE_LIMIT,
  CSFLOAT_MAX_PAGES,
  CSFLOAT_PAGE_DELAY_MS,
  IMPORT_RECHECK_WINDOW_MS,
  IMPORT_OPEN_GRACE_MS,
  IMPORT_DEFAULT_TRADE_LOCK_DAYS,
  IMPORT_BATCHES_PAGE_SIZE,
  UNSEAL_TRADE_LOCK_DAYS,
  CSFLOAT_API_BASE_URL,
  CSFLOAT_CALL_TIMEOUT_MS,
  CSFLOAT_TEST_TOTAL_TIMEOUT_MS,
  CSFLOAT_MAX_RESPONSE_BYTES,
  CSFLOAT_RATE_LIMIT_MAX_WAIT_MS,
  API_KEY_MIN_LENGTH,
  API_KEY_MAX_LENGTH,
  CSFLOAT_HELP_URL,
  SECRET_COLUMNS,
  BACKUP_MAX_BYTES,
  AUTO_BACKUP_KEEP,
  SQLITE_APPLICATION_ID,
  DEFAULT_FAST_TURNOVER_DAYS,
  MIN_FAST_TURNOVER_DAYS,
  MAX_FAST_TURNOVER_DAYS,
  MIN_SLOW_ITEM_DAYS,
  MAX_SLOW_ITEM_DAYS,
  PTAX_BASE_URL,
  PTAX_CALL_TIMEOUT_MS,
  PTAX_TOTAL_TIMEOUT_MS,
  PTAX_MAX_LOOKBACK_DAYS,
  FX_MIN_RATE,
  FX_MAX_RATE,
  FX_MAX_RESPONSE_BYTES,
  AWESOMEAPI_URL,
  AWESOMEAPI_LAST_URL_PREFIX,
  AWESOMEAPI_TIMEOUT_MS,
  CURRENCIES,
  ZERO_DECIMAL_CURRENCIES,
  DEFAULT_DISPLAY_CURRENCY,
  AWESOMEAPI_PAIRS,
  FX_RATE_BOUNDS,
  FX_MANUAL_RATE_BOUNDS,
  FX_REFRESH_SOURCES,
  FX_RATE_SOURCES,
  MAX_AMOUNT_CENTS_BY_CURRENCY,
  MAX_ANY_AMOUNT_CENTS,
  maxAmountCents,
  examplePriceCents,
  MAX_NAME_LENGTH,
  MAX_ORIGIN_DETAIL_LENGTH,
  MAX_INSPECT_LINK_LENGTH,
  MAX_ASSET_ID_LENGTH,
  MAX_PHASE_LENGTH,
  MAX_NOTE_LENGTH,
  MAX_STORE_NAME_LENGTH,
  MAX_SALE_HOLD_DAYS,
  RATE_MAX_DECIMALS,
  CATALOG_BASE_URL,
  CATALOG_LANGUAGES,
  CATALOG_LANGUAGE_FOLDERS,
  CATALOG_FILES,
  CATALOG_FETCH_TIMEOUT_MS,
  CATALOG_MAX_FILE_BYTES,
  CATALOG_SEARCH_DEFAULT_LIMIT,
  CATALOG_SEARCH_MAX_LIMIT,
  CATALOG_ID_MAX_LENGTH,
  CATALOG_MIN_ROWS,
  CATALOG_MAX_SKIPPED_RATIO,
  CATALOG_SNAPSHOT_PATH,
  THEMES,
  LANGUAGES,
  INVENTORY_VIEWS,
  INVENTORY_DENSITIES,
  // Campos de aquisição que o item obtido numa abertura nunca aceita: ele herda tudo da operação (D363 item 4). Fonte única (S2).
  GENERATED_FORBIDDEN_FIELDS: Object.freeze(['acquisitionType', 'purchaseStoreId', 'purchasePriceCents', 'fxRateAtPurchase', 'acquiredAt']),
});
