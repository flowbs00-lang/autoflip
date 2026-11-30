import { DatabaseSync } from 'node:sqlite';
import { gzipSync, gunzipSync } from 'node:zlib';

const databasePath = process.argv[2];
const nickname = process.argv[3];
if (!databasePath || !nickname) throw new Error('Usage: node repair-gpt-test-sale.mjs <database> <nickname>');

const db = new DatabaseSync(databasePath);
db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');

const row = db.prepare(`
  SELECT g.user_id, g.revision, g.data_json
  FROM game_saves g
  JOIN users u ON u.id = g.user_id
  WHERE u.nickname = ? COLLATE NOCASE
`).get(nickname);
if (!row) throw new Error('Test account save not found');

const compressed = row.data_json.startsWith('gz:');
const decodedJson = compressed
  ? gunzipSync(Buffer.from(row.data_json.slice(3), 'base64')).toString('utf8')
  : row.data_json;
const state = JSON.parse(decodedJson);
const history = Array.isArray(state.businessHistory) ? state.businessHistory : [];
const sale = history.find((entry) => entry && entry.car === 'Авто со свалки · проект' && Number(entry.buy) === 32400 && Number(entry.sale) === 46000 && Number(entry.profit) === 11600);
if (!sale || Number(state.money) !== 113267 || Number(state.deals) !== 2) {
  throw new Error('Save no longer matches the known QA transaction; refusing to modify it');
}

const oldDeltaEntry = (state.repHistory || []).find((entry) => entry && Number(entry.delta) === 14 && String(entry.reason || '').includes('Авто со свалки'));
if (!oldDeltaEntry) throw new Error('Known reputation entry not found');

const backupPath = `${databasePath}.before-gpt-accounting-${Date.now()}`;
db.exec(`VACUUM INTO '${backupPath.replaceAll("'", "''")}'`);

sale.repair = 2000;
sale.diagnostic = 15333;
sale.documents = 0;
sale.other = 0;
sale.profit = -3733;
sale.rep = -6;
state.rep = Math.max(0, Number(state.rep || 0) - Number(oldDeltaEntry.delta || 0) - 6);
oldDeltaEntry.delta = -6;
oldDeltaEntry.reason = 'Убыточная продажа Авто со свалки · проект';

const logIndex = (state.logs || []).findIndex((entry) => String(entry || '').includes('Продан Авто со свалки') && String(entry).includes('Прибыль 11'));
if (logIndex < 0) throw new Error('Known journal entry not found');
state.logs[logIndex] = 'Продан Авто со свалки · проект за 46 000 ₽. Убыток 3 733 ₽.';

const operation = (state.operationLog || []).find((entry) => entry && entry.type === 'sale' && Number(entry.amount) === 46000 && Number(entry.result) === 11600);
if (operation) operation.result = -3733;

const now = Date.now();
db.exec('BEGIN IMMEDIATE');
try {
  db.prepare(`
    INSERT OR IGNORE INTO game_save_backups (user_id, revision, data_json, created_at)
    VALUES (?, ?, ?, ?)
  `).run(row.user_id, row.revision, row.data_json, now);
  const updatedJson = JSON.stringify(state);
  const storedJson = compressed ? `gz:${gzipSync(updatedJson).toString('base64')}` : updatedJson;
  const result = db.prepare(`
    UPDATE game_saves
    SET data_json = ?, revision = revision + 1, updated_at = ?
    WHERE user_id = ? AND revision = ?
  `).run(storedJson, now, row.user_id, row.revision);
  if (Number(result.changes) !== 1) throw new Error('Concurrent save update detected');
  db.exec('COMMIT');
} catch (error) {
  db.exec('ROLLBACK');
  throw error;
}

const verified = db.prepare('SELECT revision, data_json FROM game_saves WHERE user_id = ?').get(row.user_id);
const finalJson = verified.data_json.startsWith('gz:')
  ? gunzipSync(Buffer.from(verified.data_json.slice(3), 'base64')).toString('utf8')
  : verified.data_json;
const finalState = JSON.parse(finalJson);
console.log(JSON.stringify({ ok: true, nickname, revision: Number(verified.revision), money: finalState.money, rep: finalState.rep, deals: finalState.deals, profit: finalState.businessHistory[0].profit, backupPath }));
db.close();
