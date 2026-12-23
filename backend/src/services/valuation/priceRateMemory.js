'use strict';

// Último limite de consultas visto e instante da última chamada de preço, só em memória do processo (D439 item 8). Gravado pela rodada de
// abertura e pela busca do craft; as chamadas da importação não atualizam esta memória.
const EMPTY = Object.freeze({ remaining: null, resetAt: null, lastCallAt: null });
let memory = { ...EMPTY };

const get = () => ({ ...memory });

// `at`: instante (ms) em que a chamada terminou.
function markCall(at) {
  memory.lastCallAt = at;
}

function recordLimit({ remaining = null, resetAt = null } = {}) {
  memory.remaining = remaining;
  memory.resetAt = resetAt;
}

// O limite é da chave: trocar ou apagar a chave o esquece (o intervalo entre chamadas continua).
function clearLimit() {
  recordLimit();
}

function resetForTests() {
  memory = { ...EMPTY };
}

module.exports = { get, markCall, recordLimit, clearLimit, resetForTests };
