
import { redirect } from "next/navigation";
import { isAdminAuthenticated } from "../../lib/admin-auth";
import { financeToday } from "../../lib/finance";
import FinancePanel from "./FinancePanel";
import "./finance.css";
export const dynamic="force-dynamic";
export default async function FinancePage(){
 if(!(await isAdminAuthenticated())) redirect("/admin/login");
 return <main className="admin-page"><header className="admin-header"><div><p className="admin-eyebrow">Merly Import</p><h1>Control financiero</h1><span>Ventas, gastos, caja y resultados</span></div><nav className="admin-module-links"><a href="/admin">Productos</a><a href="/admin/leads">Leads</a><a href="/admin/precios">Precios</a></nav></header><FinancePanel today={financeToday()}/></main>;
}
