'use strict';

// Migração 30 (D402, Etapa 15, subetapa 15.3): `item_operations.kind` passa a aceitar 'SEAL_SLAB' (selar no Sticker Slab, Revisão 39) e 'UNSEAL_SLAB' (reservado para um eventual "Retirar do slab", como o 'TRADE_UP').
// O SQLite não altera CHECK de tabela: reconstrói `item_operations` mantendo todas as colunas (inclusive `detail_json` e
// `ended_by_operation_id`, com a FK própria), o contador AUTOINCREMENT, o índice `idx_item_operations_ended_by` e as FKs de
// `item_operation_links` (CASCADE) e `item_components.operation_id` (RESTRICT), que apontam para ela pelo nome. Todos os ids e valores
// ficam exatamente como estão; confere contagens e somas dentro da transação (qualquer diferença lança erro e o banco continua na v029).
// O backup automático roda antes (`backupBeforeMigrating`). Migração publicada nunca é editada (D69).
const COLUMNS = [
  'id', 'kind', 'outcome', 'occurred_at', 'note', 'undone_at', 'created_at', 'detail_json', 'ended_by_operation_id',
].join(', ');

const SQL = `
CREATE TABLE item_operations_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('APPLY_COMPONENT','DETACH_COMPONENT','SCRAPE_OFF','OPEN_CASE','OPEN_TERMINAL','TRADE_UP','SOUVENIR_CONVERSION','SEAL_SLAB','UNSEAL_SLAB')),
  outcome TEXT NOT NULL CHECK (outcome IN ('TRANSFERRED','LOST')),
  occurred_at TEXT NOT NULL,
  note TEXT NULL,
  undone_at TEXT NULL,
  created_at TEXT NOT NULL,
  detail_json TEXT NULL,
  ended_by_operation_id INTEGER NULL REFERENCES item_operations(id)
) STRICT;
INSERT INTO item_operations_new (${COLUMNS}) SELECT ${COLUMNS} FROM item_operations;
DROP TABLE item_operations;
ALTER TABLE item_operations_new RENAME TO item_operations;
CREATE INDEX idx_item_operations_ended_by ON item_operations(ended_by_operation_id);
`;

// Contagens e somas que a reconstrução não pode mudar.
function snapshot(db) {
  const operations = db
    .prepare(
      `SELECT COUNT(*) AS n, COALESCE(SUM(id), 0) AS ids, COUNT(undone_at) AS undone, COUNT(ended_by_operation_id) AS ended,
              COALESCE(SUM(COALESCE(ended_by_operation_id, 0)), 0) AS endedIds, COUNT(detail_json) AS details,
              COALESCE(SUM(length(occurred_at)), 0) AS stamps FROM item_operations`
    )
    .get();
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const linkSums = db.prepare('SELECT COALESCE(SUM(operation_id), 0) AS ops, COALESCE(SUM(item_id), 0) AS items FROM item_operation_links').get();
  const componentOps = db.prepare('SELECT COUNT(operation_id) AS n, COALESCE(SUM(COALESCE(operation_id, 0)), 0) AS ids FROM item_components').get();
  return { operations, links: count('item_operation_links'), linkSums, components: count('item_components'), componentOps };
}

module.exports = {
  version: 30,
  name: 'seal_slab',
  disableForeignKeys: true,
  up(db) {
    const before = snapshot(db);
    const sequence = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get('item_operations');
    db.exec(SQL);
    // Preserva o contador AUTOINCREMENT: a reconstrução o reiniciaria em MAX(id), reutilizando ids de operações apagadas. Sem contador
    // antes (tabela nunca usada), o `INSERT ... SELECT` vazio cria um com seq 0: sai, para o banco ficar idêntico ao de antes.
    if (!sequence) {
      db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run('item_operations');
    } else {
      const current = db.prepare('SELECT seq FROM sqlite_sequence WHERE name = ?').get('item_operations');
      if (current) db.prepare('UPDATE sqlite_sequence SET seq = ? WHERE name = ?').run(Math.max(current.seq, sequence.seq), 'item_operations');
      else db.prepare('INSERT INTO sqlite_sequence (name, seq) VALUES (?, ?)').run('item_operations', sequence.seq);
    }
    const after = snapshot(db);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      throw new Error('A migração 30 alterou contagens ou somas dos dados (operações, vínculos ou componentes). Nada foi gravado.');
    }
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length > 0) throw new Error('A migração 30 deixou referências quebradas entre as tabelas. Nada foi gravado.');
  },
};
