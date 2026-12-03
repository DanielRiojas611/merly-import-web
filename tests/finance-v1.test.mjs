
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const migration=readFileSync(new URL("../neon/migrations/0005_finance.sql",import.meta.url),"utf8");
const api=readFileSync(new URL("../app/api/admin/finanzas/route.ts",import.meta.url),"utf8");
const lib=readFileSync(new URL("../app/lib/finance.ts",import.meta.url),"utf8");
test("finance requires dedicated configuration",()=>{assert.match(lib,/FINANCE_DATABASE_URL/);assert.doesNotMatch(lib,/process\.env\.DATABASE_URL/);});
test("API checks session and uses no-store admin response",()=>{assert.match(api,/getAdminSession/);assert.match(api,/isJsonMutation/);assert.match(api,/adminJson/);});
test("settlements lock parent and check total; transfer is paired",()=>{assert.match(migration,/FOR UPDATE/);assert.match(migration,/p_amount\+settled>d.amount/);assert.match(migration,/destination<>account/);assert.match(api,/UNION ALL SELECT destination/);});
test("no destructive migration",()=>{assert.doesNotMatch(migration,/\b(DROP TABLE|TRUNCATE|DELETE FROM)\b/i);});
