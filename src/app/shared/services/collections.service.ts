import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { BehaviorSubject, Observable, map, of, switchMap } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface ColCustomer {
  id: string; idType: string; idNumber: string; name: string; email: string | null; phone: string | null;
  termDays: number | null; active: boolean; balance: number; overdue: number; open: number;
}
export interface ColReceivable {
  id: string; customerId: string; customerName: string; number: number; concept: string; reference: string | null;
  issueDate: string; dueDate: string; amount: number; paidAmount: number; balance: number;
  status: 'PENDIENTE' | 'PARCIAL' | 'PAGADA' | 'ANULADA'; voidReason: string | null;
  /** Mora a hoy y total que debe (capital + mora). */
  interest: number; totalDue: number;
  /** Días para vencer (negativo: vencido); null si ya no está abierto. */
  daysToDue: number | null;
}
export interface ColPayment {
  id: string; amount: number; interestPortion: number; capitalPortion: number; method: string; reference: string | null;
  paymentDate: string; notes: string | null; createdBy: string; voidedAt: string | null; voidReason: string | null;
}
export interface ColDetail extends ColReceivable { payments: ColPayment[]; createdBy: string }
export interface ColSettings { termDays: number; lateInterestRate: number; graceDays: number }
export interface ColSummary {
  total: number; overdue: number; interest: number; collectedThisMonth: number; openCount: number; overdueCount: number;
  aging: { current: number; d30: number; d60: number; d90: number; more: number };
}
export interface ColStatus {
  enabled: boolean; message?: string; canEdit?: boolean; needsSetup?: boolean; company?: { name: string; nit: string | null };
  plan?: { active: boolean; packageName: string | null; limits: { customers: number | null; charges: number | null }; usage?: { customers: number; charges: number } };
}

export type ColNoveltyType = 'VENCIDO' | 'VENCE_PRONTO' | 'CUPO';
export interface ColNovelty {
  id: string; type: ColNoveltyType; urgent: boolean; title: string; who: string; detail: string; amount?: number; receivable?: ColReceivable;
}

/** Días de aviso antes del vencimiento. */
const SOON = 3;
const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

/** Novedades de la cobranza: lo vencido primero (el más atrasado arriba), luego lo que vence pronto y el cupo. */
export function collectionNovelties(open: ColReceivable[], plan?: ColStatus['plan']): ColNovelty[] {
  const out: ColNovelty[] = [];
  for (const r of open) {
    const d = r.daysToDue;
    if (d === null || d > SOON) continue;
    const late = d < 0;
    const mora = r.interest > 0 ? ', con mora' : '';
    out.push({
      id: r.id, type: late ? 'VENCIDO' : 'VENCE_PRONTO', urgent: late, title: `Cobro ${r.number}`, who: r.customerName, amount: r.totalDue, receivable: r,
      detail: late ? `Venció hace ${dias(-d)}${mora}` : d === 0 ? 'Vence hoy' : `Vence en ${dias(d)}`,
    });
  }
  for (const [key, name, when] of [['customers', 'Clientes', ''], ['charges', 'Cobros', ' este mes']] as const) {
    const max = plan?.limits?.[key];
    const used = plan?.usage?.[key] || 0;
    if (max && used / max >= 0.8) out.push({ id: `cupo-${key}`, type: 'CUPO', urgent: used >= max, title: name, who: plan?.packageName || 'Tu plan', detail: `Usaste ${used} de ${max}${when}` });
  }
  const rank = (n: ColNovelty) => (n.type === 'VENCIDO' ? 0 : n.urgent ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b) || (a.receivable?.daysToDue ?? 99) - (b.receivable?.daysToDue ?? 99));
}

/** Cobranza de la empresa que contrató FactoNet: sus clientes, cobros y pagos recibidos. */
@Injectable({ providedIn: 'root' })
export class CollectionsService {
  private readonly base = `${environment.BASE_URL_FACTONET}/collections`;
  /** null: aún no se han consultado, o no aplica. Las usan la pestaña y el punto del menú. */
  readonly novelties$ = new BehaviorSubject<ColNovelty[] | null>(null);
  readonly failed$ = new BehaviorSubject<boolean>(false);
  private last = 0;

  constructor(private http: HttpClient) {}

  private get headers(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${sessionStorage.getItem('authToken') || sessionStorage.getItem('token') || localStorage.getItem('authToken')}` });
  }
  private get<T>(path: string, params: Record<string, string> = {}): Observable<T> {
    const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v));
    return this.http.get<T>(`${this.base}${path}`, { headers: this.headers, params: clean });
  }
  private post<T>(path: string, body: unknown = {}): Observable<T> { return this.http.post<T>(`${this.base}${path}`, body, { headers: this.headers }); }
  private put<T>(path: string, body: unknown): Observable<T> { return this.http.put<T>(`${this.base}${path}`, body, { headers: this.headers }); }

  status() { return this.get<ColStatus>('/status'); }
  summary() { return this.get<ColSummary>('/summary'); }
  settings() { return this.get<ColSettings>('/settings'); }
  saveSettings(b: ColSettings) { return this.put<ColSettings>('/settings', b); }

  customers() { return this.get<ColCustomer[]>('/customers'); }
  saveCustomer(b: Partial<ColCustomer>) { return b.id ? this.put<ColCustomer>(`/customers/${b.id}`, b) : this.post<ColCustomer>('/customers', b); }
  setCustomerActive(id: string, active: boolean) { return this.post<ColCustomer>(`/customers/${id}/${active ? 'restore' : 'archive'}`); }

  receivables(f: { status?: string; customerId?: string; q?: string } = {}) { return this.get<ColReceivable[]>('/receivables', f as any); }
  receivable(id: string) { return this.get<ColDetail>(`/receivables/${id}`); }
  createReceivable(b: { customerId: string; concept: string; amount: number; issueDate: string; dueDate?: string; reference?: string }) { return this.post<ColReceivable>('/receivables', b); }
  voidReceivable(id: string, reason: string) { return this.post(`/receivables/${id}/void`, { reason }); }
  pay(id: string, b: { amount: number; method: string; paymentDate: string; reference?: string; notes?: string }) { return this.post<ColDetail>(`/receivables/${id}/payments`, b); }
  voidPayment(id: string, paymentId: string, reason: string) { return this.post<ColDetail>(`/receivables/${id}/payments/${paymentId}/void`, { reason }); }

  refresh(): void {
    const call = ++this.last;
    this.status().pipe(
      switchMap((s) => (s.enabled && !s.needsSetup && s.plan?.active ? this.receivables().pipe(map((r) => collectionNovelties(r, s.plan))) : of(null))),
    ).subscribe({
      // Una consulta vieja que llega tarde no pisa a la nueva
      next: (n) => { if (call === this.last) { this.failed$.next(false); this.novelties$.next(n); } },
      error: () => { if (call === this.last) { this.novelties$.next(null); this.failed$.next(true); } },
    });
  }
}
