import pg from 'pg';
import { getConnectionString } from '@netlify/database';
import { initial } from '../../server/model.mjs';
import { api } from '../../server/api.mjs';

let pool;
async function store(write, operate) {
  const connectionString = getConnectionString();
  pool ??= new pg.Pool({ connectionString, max: 2, connectionTimeoutMillis: 5000 });
  const client = await pool.connect();
  try {
    if (write) await client.query('BEGIN');
    const { rows: [row] } = await client.query('SELECT data FROM progress_state WHERE id = 1' +
      (write ? ' FOR UPDATE' : ''));
    if (!row) throw new Error('Apply db/schema.sql.');
    const state = row.data.people ? row.data : initial();
    const result = operate(state);
    if (write) {
      await client.query('UPDATE progress_state SET data = $1, version = version + 1 WHERE id = 1', [state]);
      await client.query('COMMIT');
    }
    return result;
  } catch (error) {
    if (write) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
export default api(store);

