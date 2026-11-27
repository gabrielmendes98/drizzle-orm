import Database from 'better-sqlite3';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, expect, test, vi } from 'vitest';

const prompt = vi.hoisted(() => ({
	answer: { status: 'aborted', data: undefined as { index: number } | undefined },
}));

const render = vi.hoisted(() =>
	vi.fn(async (view: unknown) => {
		if (typeof view === 'string') return undefined;
		return prompt.answer;
	})
);

vi.mock('hanji', async () => {
	const actual = await vi.importActual<typeof import('hanji')>('hanji');
	return { ...actual, render };
});

import { sqlitePush } from '../../src/cli/commands/push';

const exit = vi.spyOn(process, 'exit').mockImplementation((code) => {
	throw new Error(`exit:${code}`);
});

let dir: string;

afterEach(() => {
	prompt.answer = { status: 'aborted', data: undefined };
	exit.mockClear();
	render.mockClear();
	if (dir) rmSync(dir, { recursive: true, force: true });
});

test('escape at the data-loss confirmation does not drop a table with rows', async () => {
	prompt.answer = { status: 'aborted', data: undefined };
	dir = mkdtempSync(join(fileURLToPath(new URL('.', import.meta.url)), '.tmp-push-abort-'));
	const dbPath = join(dir, 'dev.db');
	const schemaPath = join(dir, 'schema.ts');
	const db = new Database(dbPath);
	db.exec('create table users (id integer primary key, name text)');
	db.exec('create table inventory (id integer primary key, item text)');
	db.exec("insert into inventory (id, item) values (1, 'kept')");
	db.close();

	writeFileSync(
		schemaPath,
		`import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const users = sqliteTable('users', {
	id: integer('id').primaryKey(),
	name: text('name'),
});
`,
	);

	await expect(
		sqlitePush(schemaPath, false, false, { url: dbPath }, [], false, undefined),
	).rejects.toThrow('exit:0');

	const check = new Database(dbPath);
	const rows = check.prepare('select item from inventory').all();
	check.close();
	expect(rows).toEqual([{ item: 'kept' }]);
	expect(exit).toHaveBeenCalledWith(0);
});

test('choosing "No, abort" does not drop a table with rows', async () => {
	prompt.answer = { status: 'submitted', data: { index: 0 } };
	dir = mkdtempSync(join(fileURLToPath(new URL('.', import.meta.url)), '.tmp-push-abort-'));
	const dbPath = join(dir, 'dev.db');
	const schemaPath = join(dir, 'schema.ts');
	const db = new Database(dbPath);
	db.exec('create table users (id integer primary key, name text)');
	db.exec('create table inventory (id integer primary key, item text)');
	db.exec("insert into inventory (id, item) values (1, 'kept')");
	db.close();

	writeFileSync(
		schemaPath,
		`import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const users = sqliteTable('users', {
	id: integer('id').primaryKey(),
	name: text('name'),
});
`,
	);

	await expect(
		sqlitePush(schemaPath, false, false, { url: dbPath }, [], false, undefined),
	).rejects.toThrow('exit:0');

	const check = new Database(dbPath);
	expect(check.prepare('select item from inventory').all()).toEqual([{ item: 'kept' }]);
	check.close();
});

test('choosing yes still drops a table with rows', async () => {
	prompt.answer = { status: 'submitted', data: { index: 1 } };
	dir = mkdtempSync(join(fileURLToPath(new URL('.', import.meta.url)), '.tmp-push-abort-'));
	const dbPath = join(dir, 'dev.db');
	const schemaPath = join(dir, 'schema.ts');
	const db = new Database(dbPath);
	db.exec('create table users (id integer primary key, name text)');
	db.exec('create table inventory (id integer primary key, item text)');
	db.exec("insert into inventory (id, item) values (1, 'kept')");
	db.close();

	writeFileSync(
		schemaPath,
		`import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
export const users = sqliteTable('users', {
	id: integer('id').primaryKey(),
	name: text('name'),
});
`,
	);

	await sqlitePush(schemaPath, false, false, { url: dbPath }, [], false, undefined);

	const check = new Database(dbPath);
	const tables = check.prepare("select name from sqlite_master where type = 'table' and name = 'inventory'").all();
	check.close();
	expect(tables).toEqual([]);
	expect(exit).not.toHaveBeenCalled();
});
