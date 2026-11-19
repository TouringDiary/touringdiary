import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildExportFilename } from './exportGenerators';

test('nomi vuoti, spazi e caratteri non validi ricadono su un nome file Windows valido', () => {
  assert.equal(buildExportFilename('pdf', '   ', ['  ', '\t']), 'TD-Viaggio.pdf');
  assert.equal(buildExportFilename('docx', '***', []), 'TD-Viaggio.docx');
  assert.equal(buildExportFilename('txt', 'Ciao\u0000Mondo', []), 'TD-Viaggio-CiaoMondo.txt');
  assert.equal(buildExportFilename('pdf', 'Viaggio', ['Roma...']), 'TD-Viaggio-Roma.pdf');
  assert.equal(
    buildExportFilename('pdf', 'ignorato', ['A   B', '  Napoli ']),
    'TD-Viaggio-A_B_Napoli.pdf',
  );
  assert.equal(buildExportFilename('txt', 'Il mio viaggio.', []), 'TD-Viaggio-Il_mio_viaggio.txt');
  assert.equal(buildExportFilename('docx', null, []), 'TD-Viaggio.docx');
});
