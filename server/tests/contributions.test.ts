import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import worker from '../src/index.ts';

test('contribution totals include over 500 rows and cursors cover tied timestamps exactly once', async () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    const migrations = new URL('../migrations/', import.meta.url);
    for (const name of readdirSync(migrations).sort()) sqlite.exec(readFileSync(new URL(name, migrations), 'utf8'));
    // Exercise the actual handler SQL using SQLite, with a small D1 method adapter.
    const DB = {
      async batch() { throw new Error('unexpected batch in read test'); },
      async exec() { throw new Error('unexpected exec in read test'); },
      withSession() { throw new Error('unexpected session in read test'); },
      async dump() { throw new Error('unexpected dump in read test'); },
      prepare(sql: string) {
        const statement = sqlite.prepare(sql);
        let values: (string | number | null)[] = [];
        const prepared = {
          bind(...args: (string | number | null)[]) { values=args; return prepared; },
          async first() { return statement.get(...values) || null; },
          async raw() { throw new Error('unexpected raw in read test'); },
          async all() { return { success:true, results:statement.all(...values), meta:{duration:0,size_after:0,rows_read:0,rows_written:0,last_row_id:0,changed_db:false,changes:0} }; },
          async run() { const result=statement.run(...values);return { success:true, results:[], meta:{duration:0,size_after:0,rows_read:0,rows_written:0,last_row_id:Number(result.lastInsertRowid),changed_db:true,changes:Number(result.changes)} }; },
        };
        return prepared;
      },
    } as D1Database;
    const clientId = '123e4567-e89b-12d3-a456-426614174000';
    const salt = 'local-contribution-test';
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:contributor:${clientId}`));
    const owner = [...new Uint8Array(bytes)].map((byte)=>byte.toString(16).padStart(2,'0')).join('');
    const insert = sqlite.prepare(`INSERT INTO segments (id,video_id,video_hash,start_ms,end_ms,category,status,upvotes,downvotes,submitter_hash,created_at,updated_at)
      VALUES (?, '7669344658548047311', 'hash', 1000, 11000, 'sponsor', ?, 2, 1, ?, '2026-10-02T00:00:00.000Z', '2026-10-02T00:00:00.000Z')`);
    for (let i=0;i<505;i++) insert.run(`segment_${String(i).padStart(4,'0')}`, i===0?'disputed':'trusted',owner);
    insert.run('withdrawn', 'rejected', owner);
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const url = new URL('https://example.test/v1/me/segments?limit=50');
      if (cursor) url.searchParams.set('cursor',cursor);
      const response = await worker.fetch(new Request(url,{headers:{'X-Client-ID':clientId}}), {DB,CLIENT_HASH_SALT:salt});
      assert.equal(response.status,200);
      const payload = await response.json() as {segments:{id:string}[];nextCursor:string|null;stats:Record<string,number>};
      assert.equal(payload.stats.submittedCount,505);
      assert.equal(payload.stats.contributedSeconds,5050);
      assert.equal(payload.stats.receivedUpvotes,1010);
      assert.equal(payload.stats.disputedCount,1);
      assert.ok(payload.segments.length<=50);
      for (const segment of payload.segments) { assert.ok(!seen.has(segment.id)); seen.add(segment.id); }
      cursor=payload.nextCursor;
    } while(cursor);
    assert.equal(seen.size,505);
    const invalid = await worker.fetch(new Request('https://example.test/v1/me/segments?cursor=bad',{headers:{'X-Client-ID':clientId}}),{DB,CLIENT_HASH_SALT:salt});
    assert.equal(invalid.status,400);
  } finally { sqlite.close(); }
});
