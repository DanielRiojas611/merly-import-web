
import { getAdminSession } from "../../../lib/admin-auth";
import { adminJson,isJsonMutation } from "../../../lib/admin-request";
import { accounts,channels,categories,financeSql,financeToday,dateValue,moneyValue,stringValue,enumValue,uuidValue } from "../../../lib/finance";

export const dynamic="force-dynamic";
function failure(error: unknown) {
  const message=error instanceof Error?error.message:"";
  if(message.includes("FINANCE_NOT_CONFIGURED")) return adminJson({error:"Módulo financiero sin base de datos configurada."},503);
  if(/INVALID_|DOCUMENT_NOT_FOUND|IDEMPOTENCY_CONFLICT/.test(message)) return adminJson({error:"Datos inválidos, registro inexistente, duplicado incompatible o importe superior al saldo."},400);
  if(typeof error==="object" && error!==null && "code" in error && error.code==="23505") return adminJson({error:"Registro duplicado o saldo inicial ya registrado."},409);
  console.error("Finance request failed");
  return adminJson({error:"Servicio financiero no disponible. Verifique la configuración y vuelva a consultar."},503);
}
export async function GET(request: Request) {
  if(!(await getAdminSession())) return adminJson({error:"No autorizado"},401);
  try {
    const month=new URL(request.url).searchParams.get("month")??financeToday().slice(0,7);
    const start=dateValue(month+"-01"), year=start.slice(0,4)+"-01-01";
    const sql=financeSql();
    const [monthly,daily,expenses,documents,movements,balances,pending]=await sql.transaction([
      sql`WITH d AS (SELECT date_trunc('month',business_date)::date m, sum(amount) FILTER(WHERE kind='sale') sales,sum(cost) FILTER(WHERE kind='sale') cost,sum(amount) FILTER(WHERE kind='expense') expenses FROM merly_finance.documents WHERE business_date >= ${year}::date AND business_date < ${year}::date+interval '1 year' GROUP BY 1)
      SELECT to_char(g.m,'YYYY-MM') month,coalesce(d.sales,0) sales,coalesce(d.cost,0) cost,coalesce(d.expenses,0) expenses,coalesce(d.sales,0)-coalesce(d.cost,0)-coalesce(d.expenses,0) profit FROM generate_series(${year}::date,${year}::date+interval '11 months',interval '1 month') g(m) LEFT JOIN d ON d.m=g.m::date ORDER BY g.m`,
      sql`SELECT business_date::text day,coalesce(sum(amount) FILTER(WHERE kind='receipt'),0) receipts,coalesce(sum(amount) FILTER(WHERE kind='payment'),0) payments,coalesce(sum(amount) FILTER(WHERE kind='opening'),0) opening FROM merly_finance.movements WHERE business_date >= ${start}::date AND business_date < ${start}::date+interval '1 month' GROUP BY 1 ORDER BY 1`,
      sql`SELECT category,sum(amount) amount FROM merly_finance.documents WHERE kind='expense' AND business_date >= ${start}::date AND business_date < ${start}::date+interval '1 month' GROUP BY category ORDER BY amount DESC`,
      sql`SELECT id,kind,business_date::text,description,category,counterparty,channel,amount,cost,outstanding,due_date::text,reference FROM merly_finance.open_documents WHERE business_date >= ${start}::date AND business_date < ${start}::date+interval '1 month' ORDER BY business_date DESC,created_at DESC LIMIT 100`,
      sql`SELECT id,document_id,business_date::text,kind,amount,account,destination,reference FROM merly_finance.movements WHERE business_date >= ${start}::date AND business_date < ${start}::date+interval '1 month' ORDER BY business_date DESC,created_at DESC LIMIT 100`,
      sql`WITH entries AS (SELECT account,business_date,CASE WHEN kind IN ('payment','transfer') THEN -amount ELSE amount END delta FROM merly_finance.movements WHERE business_date < ${start}::date+interval '1 month' UNION ALL SELECT destination,business_date,amount FROM merly_finance.movements WHERE kind='transfer' AND business_date < ${start}::date+interval '1 month') SELECT account,coalesce(sum(delta) FILTER(WHERE business_date<${start}::date),0) initial,sum(delta) closing FROM entries GROUP BY account ORDER BY account`,
      sql`SELECT kind,sum(outstanding) amount FROM merly_finance.open_documents WHERE outstanding>0 GROUP BY kind`
    ],{isolationLevel:"RepeatableRead",readOnly:true});
    return adminJson({monthly,daily,expenses,documents,movements,balances,pending,month});
  }catch(error){return failure(error);}
}
export async function POST(request: Request) {
  const session=await getAdminSession();
  if(!session) return adminJson({error:"No autorizado"},401);
  if(!isJsonMutation(request,16000)) return adminJson({error:"Solicitud inválida"},400);
  try {
    const raw=await request.text();
    if(raw.length>16000) return adminJson({error:"Solicitud demasiado grande"},413);
    let b; try{b=JSON.parse(raw);}catch{return adminJson({error:"JSON inválido"},400);}
    if(!b || typeof b!=="object" || Array.isArray(b)) return adminJson({error:"Solicitud inválida"},400);
    const id=uuidValue(b.id),date=dateValue(b.date),amount=moneyValue(b.amount),ref=stringValue(b.reference,160),actor=session.username;
    if(date>financeToday()) throw new Error("INVALID_DATE");
    const sql=financeSql();
    if(b.action==="document"){
      const kind=enumValue(b.kind,["sale","expense"]),description=stringValue(b.description,250,true);
      const category=kind==="sale"?"Mercadería":enumValue(b.category,categories);
      const party=stringValue(b.counterparty,160),channel=kind==="sale"?enumValue(b.channel,channels):"";
      const cost=kind==="sale"?moneyValue(b.cost,true):"0";
      const due=b.dueDate?dateValue(b.dueDate):null;
      if(due && due<date) throw new Error("INVALID_DATE");
      const rows=await sql`INSERT INTO merly_finance.documents(id,kind,business_date,description,category,counterparty,channel,amount,cost,due_date,reference,created_by)
        VALUES(${id},${kind},${date},${description},${category},${party},${channel},${amount},${cost},${due},${ref},${actor})
        ON CONFLICT(id) DO UPDATE SET id=EXCLUDED.id WHERE
        (documents.kind,documents.business_date,documents.description,documents.category,documents.counterparty,documents.channel,documents.amount,documents.cost,documents.due_date,documents.reference,documents.created_by)
        IS NOT DISTINCT FROM (EXCLUDED.kind,EXCLUDED.business_date,EXCLUDED.description,EXCLUDED.category,EXCLUDED.counterparty,EXCLUDED.channel,EXCLUDED.amount,EXCLUDED.cost,EXCLUDED.due_date,EXCLUDED.reference,EXCLUDED.created_by) RETURNING id`;
      if(!rows.length) throw new Error("IDEMPOTENCY_CONFLICT");
    }else if(b.action==="settlement"){
      await sql`SELECT merly_finance.post_settlement(${id}::uuid,${uuidValue(b.documentId)}::uuid,${date}::date,${amount}::numeric,${enumValue(b.account,accounts)},${ref},${actor})`;
    }else if(b.action==="transfer" || b.action==="opening"){
      const kind=b.action,account=enumValue(b.account,accounts),destination=kind==="transfer"?enumValue(b.destination,accounts):null;
      if(destination===account) throw new Error("INVALID_OPTION");
      const rows=await sql`INSERT INTO merly_finance.movements(id,business_date,kind,amount,account,destination,reference,created_by)
      VALUES(${id},${date},${kind},${amount},${account},${destination},${ref},${actor})
      ON CONFLICT(id) DO UPDATE SET id=EXCLUDED.id WHERE
      (movements.business_date,movements.kind,movements.amount,movements.account,movements.destination,movements.reference,movements.created_by)
      IS NOT DISTINCT FROM (EXCLUDED.business_date,EXCLUDED.kind,EXCLUDED.amount,EXCLUDED.account,EXCLUDED.destination,EXCLUDED.reference,EXCLUDED.created_by) RETURNING id`;
      if(!rows.length) throw new Error("IDEMPOTENCY_CONFLICT");
    }else throw new Error("INVALID_ACTION");
    return adminJson({id},201);
  }catch(error){return failure(error);}
}
