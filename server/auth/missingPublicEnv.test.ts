import assert from 'node:assert/strict';
import { test } from 'node:test';

process.env.VITE_SUPABASE_URL = '';
process.env.VITE_SUPABASE_ANON_KEY = '';

test('senza URL o chiave anonima il modulo rifiuta l’avvio', async () => {
  assert.equal((process.env.VITE_SUPABASE_URL ?? '').length, 0);
  assert.equal((process.env.VITE_SUPABASE_ANON_KEY ?? '').length, 0);
  await assert.rejects(import('../supabaseAdmin'), (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    assert.match(message, /VITE_SUPABASE_URL/);
    assert.match(message, /VITE_SUPABASE_ANON_KEY/);
    assert.equal(message.includes('eyJ'), false);
    return true;
  });
});
