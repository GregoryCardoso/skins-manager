'use strict';

// Migração 31 (D412, Etapa 16, subetapa 16.1): coleções e caixas das skins do catálogo, base do contrato de troca (Revisão 40).
// - Cria `catalog_item_collections (catalog_id, kind, group_id, group_name)`, uma linha por skin e grupo: `COLLECTION` (coleção da skin,
//   contrato comum) ou `CRATE` (caixa de onde a skin, faca ou luva sai, contrato de Secretos). Uma skin pode estar em mais de um grupo.
//   O nome do grupo fica em inglês (nome do jogo). Só linhas da fonte `SKINS`.
// - Só CREATE: nenhuma linha existente muda. A tabela nasce vazia e é preenchida pelo catálogo embutido (formato 3) ou pelo
//   "Atualizar catálogo". O backup automático roda antes (`backupBeforeMigrating`). Migração publicada nunca é editada (D69).
const SQL = `
CREATE TABLE catalog_item_collections (
  catalog_id TEXT NOT NULL REFERENCES catalog_items(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('COLLECTION','CRATE')),
  group_id TEXT NOT NULL CHECK (length(group_id) BETWEEN 1 AND 100),
  group_name TEXT NOT NULL CHECK (length(trim(group_name, ' ' || char(9, 10, 11, 12, 13))) > 0),
  PRIMARY KEY (catalog_id, kind, group_id)
) STRICT;
CREATE INDEX idx_catalog_item_collections_group ON catalog_item_collections(kind, group_id);
`;

module.exports = {
  version: 31,
  name: 'catalog_collections',
  up(db) {
    db.exec(SQL);
  },
};
