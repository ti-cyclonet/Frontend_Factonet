import { Injectable } from '@angular/core';
import { BehaviorSubject, forkJoin, map, of, switchMap } from 'rxjs';
import { AccStatus, AccVoucher, AccountingService, InboxDoc } from './accounting.service';

export type AccNoveltyType = 'POR_APROBAR' | 'CON_PROBLEMA' | 'BORRADOR' | 'MES_ABIERTO' | 'CUPO';

/** Algo de la contabilidad que pide que alguien haga algo. */
export interface AccNovelty {
  id: string;
  type: AccNoveltyType;
  /** Ya venció, está atrasado o detiene el trabajo. */
  urgent: boolean;
  title: string;
  who: string;
  detail: string;
  amount?: number;
  /** A qué se refiere: documento recibido, comprobante o mes (YYYY-MM). */
  doc?: InboxDoc;
  voucher?: AccVoucher;
  month?: string;
}

export interface NoveltySources {
  /** Hoy en Colombia (YYYY-MM-DD). */
  today: string;
  inbox: InboxDoc[];
  drafts: AccVoucher[];
  /** Comprobantes de los meses ya terminados. */
  past: Pick<AccVoucher, 'date'>[];
  periods: { month: string; status: string }[];
  plan?: AccStatus['plan'];
}

export const PROBLEM_STATUSES = ['AVISO', 'SIN_XML', 'ERROR'];
const TIPOS: Record<string, string> = { CI: 'Ingreso', CE: 'Egreso', NC: 'Nota contable', AUT: 'Automático' };
const DAY = 86_400_000;
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY);
const dias = (n: number) => `${n} ${n === 1 ? 'día' : 'días'}`;

export function monthName(month: string): string {
  const s = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('es-CO', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Último día de un mes YYYY-MM. */
function lastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Novedades de la contabilidad, lo urgente primero. */
export function accountingNovelties(s: NoveltySources): AccNovelty[] {
  const out: AccNovelty[] = [];

  for (const d of s.inbox) {
    const who = d.supplierName || d.fromAddress || 'Proveedor sin identificar';
    const title = d.number || d.subject || 'Documento recibido';
    if (d.status === 'PENDIENTE') {
      const left = d.dueDate ? daysBetween(s.today, d.dueDate) : null;
      const detail = left === null ? 'Factura por aprobar' : left < 0 ? `Por aprobar y venció hace ${dias(-left)}` : left === 0 ? 'Por aprobar y vence hoy' : `Por aprobar, vence en ${dias(left)}`;
      out.push({ id: `doc-${d.id}`, type: 'POR_APROBAR', urgent: left !== null && left < 0, title, who, detail: d.kind === 'CreditNote' ? 'Nota crédito por aprobar' : detail, amount: Number(d.payable) || 0, doc: d });
    } else if (PROBLEM_STATUSES.includes(d.status)) {
      const detail = d.status === 'SIN_XML' ? 'Llegó sin el XML de la factura' : d.status === 'ERROR' ? 'No se pudo leer el documento' : 'Aviso del buzón por revisar';
      out.push({ id: `doc-${d.id}`, type: 'CON_PROBLEMA', urgent: false, title, who, detail, doc: d });
    }
  }

  for (const v of s.drafts) {
    out.push({ id: `v-${v.id}`, type: 'BORRADOR', urgent: false, title: `${TIPOS[v.type]} ${v.number}`, who: v.description, detail: `Borrador del ${v.date} sin contabilizar`, amount: Number(v.total) || 0, voucher: v });
  }

  // Meses terminados con movimientos y sin cerrar. Con más de un mes de atraso, urgente.
  const closed = new Set(s.periods.filter((p) => p.status === 'CERRADO').map((p) => p.month));
  const current = s.today.slice(0, 7);
  const open = [...new Set(s.past.map((v) => v.date.slice(0, 7)))].filter((m) => m < current && !closed.has(m)).sort();
  for (const month of open) {
    const since = daysBetween(lastDay(month), s.today);
    out.push({ id: `m-${month}`, type: 'MES_ABIERTO', urgent: since > 31, title: monthName(month), who: 'Cierre de mes', detail: `Terminó hace ${dias(since)} y sigue abierto`, month });
  }

  for (const [key, name] of [['vouchers', 'Comprobantes'], ['received', 'Facturas recibidas']] as const) {
    const max = s.plan?.limits?.[key];
    const used = s.plan?.usage?.[key] || 0;
    if (max && used / max >= 0.8) out.push({ id: `cupo-${key}`, type: 'CUPO', urgent: used >= max, title: name, who: s.plan?.packageName || 'Tu plan', detail: `Usaste ${used} de ${max} este mes` });
  }

  return out.sort((a, b) => Number(b.urgent) - Number(a.urgent));
}

/** Novedades de la contabilidad de la sesión: las usan la pestaña y el punto del menú. */
@Injectable({ providedIn: 'root' })
export class AccountingNoveltiesService {
  /** null: aún no se han consultado, o no aplica (sin contabilidad configurada). */
  readonly novelties$ = new BehaviorSubject<AccNovelty[] | null>(null);
  readonly failed$ = new BehaviorSubject<boolean>(false);
  private last = 0;

  constructor(private api: AccountingService) {}

  refresh(): void {
    const call = ++this.last;
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
    const [y, m] = today.split('-').map(Number);
    const from = new Date(Date.UTC(y - 1, m - 1, 1)).toISOString().slice(0, 10);
    const to = new Date(Date.UTC(y, m - 1, 0)).toISOString().slice(0, 10);

    this.api.status().pipe(
      switchMap((st) => {
        const ready = st.enabled && !st.needsSetup && (st.isCyclonet !== false || !!st.plan?.active);
        if (!ready) return of(null);
        return forkJoin({
          inbox: this.api.inbox(['PENDIENTE', ...PROBLEM_STATUSES].join(',')),
          drafts: this.api.vouchers({ status: 'BORRADOR' }),
          past: this.api.vouchers({ from, to }),
          periods: this.api.periods(),
        }).pipe(map((d) => accountingNovelties({ ...d, today, plan: st.plan })));
      }),
    ).subscribe({
      // Una consulta vieja que llega tarde no pisa a la nueva
      next: (n) => { if (call === this.last) { this.failed$.next(false); this.novelties$.next(n); } },
      error: () => { if (call === this.last) { this.novelties$.next(null); this.failed$.next(true); } },
    });
  }
}
