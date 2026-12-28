// 検証用の使い捨てユーザーを消す SQL が、消してよいものだけを消すことを、本物のマイグレーションの表で確かめる (`just test`)。
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { isStaging, PURGE_SQL } from './purge-staging-users.ts';

const MIGRATIONS = path.resolve(import.meta.dirname, '../../migrations');

function openMigratedDb(): DatabaseSync {
	const db = new DatabaseSync(':memory:');
	for (const file of readdirSync(MIGRATIONS).sort()) {
		db.exec(readFileSync(path.join(MIGRATIONS, file), 'utf8'));
	}
	return db;
}

function addUser(
	db: DatabaseSync,
	username: string,
	{ role = 'user', origin = 'admin' as string | null } = {}
): number {
	const { lastInsertRowid } = db
		.prepare(
			`INSERT INTO users (username, password_hash, role, email_verified, deletion_origin, deletion_scheduled_at)
			 VALUES (?, 'x', ?, 1, ?, ?)`
		)
		.run(username, role, origin, origin && '2099-01-01T00:00:00.000Z');
	return Number(lastInsertRowid);
}

test('削除の予約が済んだ使い捨てユーザーだけを、記録ごと消す', () => {
	const db = openMigratedDb();
	const purged = addUser(db, 'e2e-user-1798389874117-q2bhqt');
	addUser(db, 'e2e-added-1798389874117-a1');
	addUser(db, `e2e-long1798389874117q2bhqt${'a'.repeat(80)}@example.com`);
	const kept = [
		['admin', { role: 'admin', origin: null }],
		['e2e-user-1798389874117-admin1', { role: 'admin' }],
		['e2e-user-1798389874117-kept01', { origin: null }],
		['e2e-user-1798389874117-byuser', { origin: 'user' }],
		['e2e-user-1798389874117-idle01', { origin: 'inactive' }],
		['e2e-user-hanako', {}],
		['hanako@example.com', {}],
		['x-e2e-user-1798389874117-q2bhqt', {}]
	] as const;
	const keptIds = kept.map(([username, options]) => addUser(db, username, options));
	const linked = addUser(db, 'e2e-user-1798389874117-linked');
	db.prepare(
		`INSERT INTO oauth_identities (user_id, provider, subject, email) VALUES (?, 'google', 'x', 'x@example.com')`
	).run(linked);
	const addRecord = db.prepare(
		`INSERT INTO bp_records (user_id, measured_at, systolic, diastolic) VALUES (?, '2026-12-27T00:00:00.000Z', 120, 80)`
	);
	addRecord.run(purged);
	addRecord.run(keptIds[2]);

	// 検証用で使う sqlite3 のコマンドは外部キーが既定で無効なので、同じ状態から実行する (node:sqlite は既定で有効)。
	db.exec('PRAGMA foreign_keys = OFF');
	db.exec(PURGE_SQL);

	const ids = (sql: string) =>
		db
			.prepare(sql)
			.all()
			.map((row) => row.id);
	assert.deepEqual(ids('SELECT id FROM users ORDER BY id'), [...keptIds, linked]);
	assert.deepEqual(ids('SELECT user_id AS id FROM bp_records'), [keptIds[2]]);
});

test('検証用の app だけを検証用と見る', () => {
	assert.equal(isStaging('https://bp-carnet-staging.fly.dev'), true);
	assert.equal(isStaging('https://bp.amiiby.com'), false);
	assert.equal(isStaging('https://bp-carnet.fly.dev'), false);
	assert.equal(isStaging('http://127.0.0.1:3010'), false);
});
