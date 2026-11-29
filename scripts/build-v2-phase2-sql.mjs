// 인생관리 2.0 2단계 SQL 생성기 — 문장 데이터(supabase/seed_quotes.json)를 안전하게(달러 인용) SQL로 넣는다.
// 실행: node scripts/build-v2-phase2-sql.mjs  → supabase/create_v2_phase2.sql
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const q = JSON.parse(readFileSync(root + 'supabase/seed_quotes.json', 'utf8'));
const lit = (s) => { if (s == null) return 'NULL'; const t = String(s); if (t.includes('$q$')) throw new Error('문장에 $q$ 포함'); return `$q$${t}$q$`; };
const rows = [];
q.book.forEach(([body, ch], i) => rows.push(`('book', ${i + 1}, ${lit(body)}, ${lit(`박재현 · ${ch}`)}, NULL)`));
q.saying.forEach(([body, src], i) => rows.push(`('saying', ${i + 1}, ${lit(body)}, ${lit(src)}, NULL)`));
q.bible.forEach(([body, src, topic], i) => rows.push(`('bible', ${i + 1}, ${lit(body)}, ${lit(src)}, ${lit(topic)})`));

const head = readFileSync(root + 'supabase/v2_phase2.template.sql', 'utf8');
const sql = head.replace('-- @@QUOTES@@', `INSERT INTO public.quotes (set_id, sort, body, source, topic) VALUES\n  ${rows.join(',\n  ')}\nON CONFLICT (set_id, sort) DO NOTHING;`);
writeFileSync(root + 'supabase/create_v2_phase2.sql', sql);
console.log(`문장 ${rows.length}개 → supabase/create_v2_phase2.sql`);
