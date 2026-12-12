import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PartnerClient, PartnerPortalService, PartnerStatement } from '../../shared/services/partner-portal.service';

const CLIENT_STATUS: Record<string, string> = {
  PENDING: 'Esperando que firme y active su plan', ACTIVE: 'Comisión en curso', COMPLETED: 'Comisión completa',
  CANCELLED: 'Cancelada', NOT_ELIGIBLE: 'No aplica',
};
const QUOTA_STATUS: Record<string, string> = {
  SCHEDULED: 'Programada', HELD: 'Retenida (cliente suspendido)', ACCRUED: 'Causada', LIQUIDATED: 'En liquidación',
  PAID: 'Pagada', CANCELLED: 'Cancelada',
};

/**
 * Portal del socio comercial: los clientes que trajo con su código, la
 * comisión de cada uno (cuota por cuota) y sus liquidaciones y pagos.
 */
@Component({
  selector: 'app-mis-comisiones',
  standalone: true,
  imports: [CommonModule],
  template: `
  <div class="mc">
    <header class="mc-head">
      <div>
        <h4 class="mb-1">Mis comisiones</h4>
        <p class="mc-muted mb-0" *ngIf="data">{{ data.partner.name }} · tu código <code class="mc-code">{{ data.partner.code }}</code></p>
      </div>
      <button type="button" class="btn btn-outline-secondary btn-sm" (click)="cargar()" [disabled]="loading">Actualizar</button>
    </header>

    <p class="mc-muted" *ngIf="loading && !data">Cargando…</p>
    <div class="alert alert-warning" *ngIf="error">{{ error }}</div>

    <ng-container *ngIf="data">
      <section class="mc-cards">
        <div class="mc-card"><span>Comisión de tus clientes</span><b>{{ money(data.totals.commission) }}</b></div>
        <div class="mc-card"><span>Por causar</span><b>{{ money(data.totals.scheduled) }}</b><small>se causa mes a mes o con el primer pago del cliente</small></div>
        <div class="mc-card"><span>Causado, por pagar</span><b>{{ money(data.totals.accrued) }}</b><small>antes de retención</small></div>
        <div class="mc-card mc-ok"><span>Te hemos pagado</span><b>{{ money(data.totals.paidNet) }}</b><small>neto, después de retención</small></div>
      </section>

      <section class="mc-box">
        <h5>Tus clientes</h5>
        <p class="mc-muted" *ngIf="!data.clients.length">Aún no hay clientes registrados con tu código. Compártelo: el cliente lo escribe al registrarse en un plan pago.</p>
        <div class="table-responsive" *ngIf="data.clients.length">
          <table class="table table-sm mc-table">
            <thead><tr><th>Cliente</th><th>Plan</th><th>Estado</th><th>Forma</th><th class="r">Comisión</th><th class="r">Cobrado</th><th></th></tr></thead>
            <tbody>
              <ng-container *ngFor="let c of data.clients; let i = index">
                <tr>
                  <td><b>{{ c.client }}</b><div class="mc-muted sm">desde {{ c.since | date:'mediumDate' }}</div></td>
                  <td>{{ c.plan || '—' }}</td>
                  <td>
                    <span class="mc-st" [ngClass]="'st-' + c.status">{{ clientStatus(c.status) }}</span>
                    <div class="mc-muted sm" *ngIf="c.statusReason">{{ c.statusReason }}</div>
                  </td>
                  <td>{{ c.payoutMode === 'UPFRONT' ? 'Pago único' : c.payoutMode === 'MONTHLY' ? 'Mensual' : '—' }}<div class="mc-muted sm" *ngIf="c.endsOn">hasta {{ c.endsOn | date:'mediumDate' }}</div></td>
                  <td class="r">{{ c.commissionTotal != null ? money(c.commissionTotal) : '—' }}</td>
                  <td class="r">{{ money(earned(c)) }}</td>
                  <td class="r"><button type="button" class="btn btn-link btn-sm p-0" *ngIf="c.installments.length" (click)="toggle(i)">{{ open === i ? 'Ocultar' : 'Cuotas' }}</button></td>
                </tr>
                <tr *ngIf="open === i">
                  <td colspan="7" class="mc-sub">
                    <table class="table table-sm mb-0">
                      <thead><tr><th>Cuota</th><th>Mes</th><th class="r">Valor</th><th>Estado</th></tr></thead>
                      <tbody>
                        <tr *ngFor="let q of c.installments">
                          <td>{{ q.number }}</td>
                          <td>{{ q.period }}<span class="mc-muted sm" *ngIf="q.requiresFirstPayment"> · al primer pago del cliente</span></td>
                          <td class="r">{{ money(q.amount) }}</td>
                          <td>{{ quotaStatus(q.status) }}</td>
                        </tr>
                      </tbody>
                    </table>
                  </td>
                </tr>
              </ng-container>
            </tbody>
          </table>
        </div>
      </section>

      <section class="mc-box">
        <h5>Liquidaciones y pagos</h5>
        <p class="mc-muted sm">El día 1 de cada mes liquidamos lo causado el mes anterior y te lo pagamos con la retención en la fuente que corresponde.</p>
        <p class="mc-muted" *ngIf="!data.liquidations.length">Todavía no hay liquidaciones.</p>
        <div class="table-responsive" *ngIf="data.liquidations.length">
          <table class="table table-sm mc-table">
            <thead><tr><th>Mes</th><th class="r">Comisión</th><th class="r">Retención</th><th class="r">A recibir</th><th>Estado</th></tr></thead>
            <tbody>
              <tr *ngFor="let l of data.liquidations">
                <td>{{ l.period }}</td>
                <td class="r">{{ money(l.grossAmount) }}</td>
                <td class="r">{{ money(l.retentionAmount) }} <span class="mc-muted sm">({{ l.retentionPercent }} %)</span></td>
                <td class="r"><b>{{ money(l.netAmount) }}</b></td>
                <td>
                  <span class="mc-st" [ngClass]="l.status === 'PAID' ? 'st-COMPLETED' : 'st-PENDING'">{{ l.status === 'PAID' ? 'Pagada' : 'Por pagar' }}</span>
                  <div class="mc-muted sm" *ngIf="l.paidAt">{{ l.paidAt | date:'mediumDate' }} · {{ l.paymentReference }}</div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </ng-container>
  </div>
  `,
  styles: [`
    .mc { padding: 1rem; max-width: 1100px; }
    .mc-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 1rem; margin-bottom: 1rem; }
    .mc-muted { color: #6b7280; }
    .sm { font-size: .8rem; }
    .mc-code { font-size: .95rem; background: #eef2ff; color: #3730a3; padding: 1px 6px; border-radius: 4px; }
    .mc-cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: .75rem; margin-bottom: 1rem; }
    .mc-card { border: 1px solid #e5e7eb; border-radius: 8px; padding: .75rem 1rem; display: flex; flex-direction: column; gap: 2px; background: #fff; }
    .mc-card span { font-size: .8rem; color: #6b7280; }
    .mc-card b { font-size: 1.25rem; }
    .mc-card small { font-size: .72rem; color: #9ca3af; }
    .mc-ok b { color: #047857; }
    .mc-box { border: 1px solid #e5e7eb; border-radius: 8px; padding: 1rem; margin-bottom: 1rem; background: #fff; }
    .mc-box h5 { font-size: 1rem; margin-bottom: .5rem; }
    .mc-table td, .mc-table th { vertical-align: middle; }
    .r { text-align: right; }
    .mc-sub { background: #f9fafb; }
    .mc-st { font-size: .75rem; padding: 2px 8px; border-radius: 10px; background: #f3f4f6; color: #374151; white-space: nowrap; }
    .st-ACTIVE { background: #dbeafe; color: #1e40af; }
    .st-COMPLETED { background: #d1fae5; color: #065f46; }
    .st-PENDING { background: #fef3c7; color: #92400e; }
    .st-CANCELLED, .st-NOT_ELIGIBLE { background: #fee2e2; color: #991b1b; }
  `],
})
export class MisComisionesComponent implements OnInit {
  data: PartnerStatement | null = null;
  loading = false;
  error = '';
  open: number | null = null;

  constructor(private service: PartnerPortalService) {}

  ngOnInit(): void { this.cargar(); }

  cargar(): void {
    this.loading = true;
    this.error = '';
    this.service.statement().subscribe({
      next: (d) => { this.data = d; this.loading = false; },
      error: (e) => {
        this.loading = false;
        this.error = e?.error?.message || 'No pudimos cargar tus comisiones. Intenta de nuevo en unos minutos.';
      },
    });
  }

  toggle(i: number): void { this.open = this.open === i ? null : i; }

  /** Lo causado y pagado de ese cliente (antes de retención). */
  earned(c: PartnerClient): number {
    return c.installments.filter((q) => ['ACCRUED', 'LIQUIDATED', 'PAID'].includes(q.status)).reduce((s, q) => s + q.amount, 0);
  }

  clientStatus(s: string): string { return CLIENT_STATUS[s] || s; }
  quotaStatus(s: string): string { return QUOTA_STATUS[s] || s; }

  money(v: number | null | undefined): string {
    return new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(Number(v || 0));
  }
}
