import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { batches, fieldForHeader, normalizeRecord, normalizeRecords, parseCsv, recordsFromCsv } from './records.ts';

const sample = readFileSync(new URL('../records-sync/sample.csv', import.meta.url), 'utf8');

test('CSV: quotes, doubled quotes, commas and line breaks inside quotes, CRLF and a BOM', () => {
  const rows = parseCsv('﻿a,b,c\r\n"x, y","say ""hi""","two\nlines"\r\n\r\nlast,,\n');
  assert.deepEqual(rows, [
    ['a', 'b', 'c'],
    ['x, y', 'say "hi"', 'two\nlines'],
    ['last', '', ''],
  ]);
});

test('common header spellings map to the contract', () => {
  assert.equal(fieldForHeader('Matric No'), 'matric_no');
  assert.equal(fieldForHeader('SURNAME'), 'last_name');
  assert.equal(fieldForHeader('Other Names'), 'other_names');
  assert.equal(fieldForHeader('Dept.'), 'department');
  assert.equal(fieldForHeader('School Email'), 'email');
  assert.equal(fieldForHeader('matric_no'), 'matric_no');
  assert.equal(fieldForHeader('Photo'), null);
});

test('the sample export: good rows tidied, the bad one reported with its line number', () => {
  const { records, errors } = recordsFromCsv(sample);
  assert.equal(records.length, 5);
  const tobi = records[0];
  assert.deepEqual(tobi, {
    row: 2,
    matric_no: 'RSU/2023/CSC/0142',
    first_name: 'Tobi',
    last_name: 'Adeyemi',
    other_names: 'Oluwaseun',
    level: '300L',
    programme: 'undergraduate',
    faculty: 'Faculty of Science',
    department: 'Computer Science',
    status: 'active',
    email: 'tobi.adeyemi@student.rsu.edu.ng',
  });
  assert.equal(records[1].status, 'active', '"Registered" means active');
  assert.equal(records[2].other_names, 'Ibim, Jnr');
  assert.equal(records[2].programme, 'postgraduate');
  assert.equal(records[3].status, 'graduated');
  assert.equal(records[4].status, 'active', 'an empty status means active');
  assert.deepEqual(errors, [{ row: 7, matric_no: 'RSU/2022/LAW/0045', error: 'programme must be undergraduate or postgraduate (got "diploma")' }]);
});

test('a file without the required columns is refused as a whole', () => {
  const { records, errors } = recordsFromCsv('Matric No,Name\nRSU/1,Someone\n');
  assert.equal(records.length, 0);
  assert.match(errors[0].error, /missing columns: first_name, last_name, level, programme, faculty, department/);
});

test('an empty file is refused', () => {
  assert.deepEqual(recordsFromCsv('\n\n').errors, [{ row: 1, error: 'the file is empty' }]);
});

test('rows are checked field by field', () => {
  const base = { matric_no: 'rsu/1 ', first_name: 'A', last_name: 'B', level: '100l', programme: 'pg', faculty: 'F', department: 'D' };
  const ok = normalizeRecord(base, 3);
  assert.ok(ok.ok && ok.record.matric_no === 'RSU/1' && ok.record.level === '100L' && ok.record.programme === 'postgraduate');
  const bad = (patch: Record<string, unknown>) => {
    const r = normalizeRecord({ ...base, ...patch }, 3);
    return r.ok ? '' : r.error.error;
  };
  assert.equal(bad({ matric_no: '' }), 'matric_no is required');
  assert.equal(bad({ last_name: '  ' }), 'first_name and last_name are required');
  assert.equal(bad({ level: '' }), 'level is required');
  assert.equal(bad({ department: '' }), 'faculty and department are required');
  assert.match(bad({ status: 'on holiday' }), /^status must be/);
  assert.match(bad({ email: 'not-an-email' }), /is not an email address/);
});

test('a duplicate matric number keeps the later row and reports the earlier one', () => {
  const row = { first_name: 'A', last_name: 'B', level: '100L', programme: 'UG', faculty: 'F', department: 'D' };
  const { records, errors } = normalizeRecords([
    { ...row, matric_no: 'X/1', level: '100L' },
    { ...row, matric_no: 'x/1', level: '200L' },
  ]);
  assert.equal(records.length, 1);
  assert.equal(records[0].level, '200L');
  assert.deepEqual(errors, [{ row: 1, matric_no: 'X/1', error: 'duplicate matric number; row 2 is used instead' }]);
});

test('batches split a list evenly', () => {
  assert.deepEqual(batches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(batches([], 2), []);
});
