// Trava de segurança (incidente de 2026-12-22): dentro do Jest, `openDatabase` recusa qualquer banco fora da pasta temporária,
// mesmo que o tests/setup.js não tenha rodado (ex.: `npx jest --rootDir backend` a partir da raiz abriu o banco real).
const fs = require('fs');
const os = require('os');
const path = require('path');
const { openDatabase } = require('../../src/config/database');

describe('trava do banco nos testes', () => {
  test('recusa o banco real em %APPDATA%\\SkinsManager sem criar a pasta nem o arquivo', () => {
    const fakeAppData = path.join(os.homedir(), 'skins-manager-guard-check-' + process.pid);
    const realLike = path.join(fakeAppData, 'SkinsManager', 'inventory.sqlite');
    expect(() => openDatabase(realLike)).toThrow(/fora da pasta temporária/);
    expect(fs.existsSync(fakeAppData)).toBe(false);
  });

  test('recusa caminho relativo (resolve para a pasta do projeto)', () => {
    expect(() => openDatabase('inventory.sqlite')).toThrow(/fora da pasta temporária/);
  });

  test('recusa a própria pasta temporária e caminhos que escapam dela com ..', () => {
    expect(() => openDatabase(os.tmpdir())).toThrow(/fora da pasta temporária/);
    expect(() => openDatabase(path.join(os.tmpdir(), '..', 'escape.sqlite'))).toThrow(/fora da pasta temporária/);
  });

  test('aceita :memory: e arquivo dentro da pasta temporária', () => {
    openDatabase(':memory:').close();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sm-guard-'));
    const db = openDatabase(path.join(dir, 'ok.sqlite'));
    db.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
