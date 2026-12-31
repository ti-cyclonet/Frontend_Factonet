import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Observable, Subscription } from 'rxjs';
import Swal from 'sweetalert2';
import { ColCustomer, ColDetail, ColNovelty, ColPayment, ColReceivable, ColSettings, ColStatus, ColSummary, CollectionsService } from '../../shared/services/collections.service';
import { CobranzaNovedadesComponent } from './cobranza-novedades.component';

type Tab = 'cobros' | 'clientes' | 'configuracion';
const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date());
const sumarDias = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Cobranza de la empresa: qué le deben, sus clientes y los pagos que recibe. */
@Component({
  selector: 'app-cobranza',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, CobranzaNovedadesComponent],
  templateUrl: './cobranza.component.html',
  // Mismo marco, tablas y formularios que Contabilidad
  styleUrls: ['../contabilidad/contabilidad.component.css', './cobranza.component.css'],
})
export class CobranzaComponent implements OnInit, OnDestroy {
  readonly metodos: Record<string, string> = { TRANSFERENCIA: 'Transferencia', EFECTIVO: 'Efectivo', NEQUI: 'Nequi', TARJETA: 'Tarjeta', OTRO: 'Otro' };
  readonly documentos: Record<string, string> = { '13': 'Cédula', '31': 'NIT', '22': 'Cédula de extranjería', '41': 'Pasaporte' };
  readonly estados: Record<string, string> = { ABIERTOS: 'Por cobrar', VENCIDOS: 'Vencidos', PAGADA: 'Pagados', ANULADA: 'Anulados' };
  readonly keys = Object.keys;

  loading = true;
  busy = false;
  status: ColStatus | null = null;
  error = '';
  tab: Tab = 'cobros';

  novedades: ColNovelty[] | null = null;
  novedadesFallo = false;
  summary: ColSummary | null = null;
  settings: ColSettings = { termDays: 30, lateInterestRate: 0, graceDays: 0 };
  settingsForm: ColSettings = { ...this.settings };

  customers: ColCustomer[] = [];
  customerQ = '';
  customerForm: Partial<ColCustomer> | null = null;

  filters = { status: 'ABIERTOS', customerId: '', q: '' };
  rows: ColReceivable[] = [];
  rowsLoading = false;
  detail: ColDetail | null = null;
  form: { customerId: string; concept: string; amount: number | null; issueDate: string; dueDate: string; reference: string } | null = null;
  payForm: { amount: number | null; method: string; paymentDate: string; reference: string; notes: string } | null = null;

  @ViewChild('cuerpo') private cuerpo?: ElementRef<HTMLElement>;
  private subs = new Subscription();
  private listCall = 0;

  constructor(private api: CollectionsService) {}

  ngOnInit(): void {
    this.subs.add(this.api.novelties$.subscribe((n) => (this.novedades = n)));
    this.subs.add(this.api.failed$.subscribe((f) => (this.novedadesFallo = f)));
    this.api.status().subscribe({
      next: (s) => {
        this.status = s;
        this.loading = false;
        if (!this.ready) return;
        this.api.settings().subscribe({ next: (x) => this.setSettings(x), error: (e) => this.fail(e) });
        this.reload();
      },
      error: (e) => { this.loading = false; this.error = e?.error?.message || 'No se pudo consultar la cobranza.'; },
    });
  }

  ngOnDestroy(): void { this.subs.unsubscribe(); }

  get ready(): boolean { return !!this.status?.enabled && !this.status.needsSetup && !!this.status.plan?.active; }
  get canEdit(): boolean { return !!this.status?.canEdit; }
  get today(): string { return hoy(); }
  get activeCustomers(): ColCustomer[] { return this.customers.filter((c) => c.active); }
  get shownCustomers(): ColCustomer[] {
    const q = this.customerQ.trim().toLowerCase();
    return q ? this.customers.filter((c) => `${c.name} ${c.idNumber} ${c.email || ''}`.toLowerCase().includes(q)) : this.customers;
  }
  /** Solo se puede anular el último pago vigente. */
  get lastPayment(): ColPayment | undefined { return this.detail?.payments.find((p) => !p.voidedAt); }

  retry(): void { this.api.refresh(); }

  /** Todo lo que cambia con un cobro, un pago o un cliente. */
  private reload(): void {
    this.api.refresh();
    this.loadRows();
    this.api.customers().subscribe({ next: (c) => (this.customers = c), error: (e) => this.fail(e) });
    this.api.summary().subscribe({ next: (s) => (this.summary = s), error: () => (this.summary = null) });
    this.api.status().subscribe({ next: (s) => (this.status = s), error: () => {} });
  }

  loadRows(): void {
    const call = ++this.listCall;
    this.rowsLoading = true;
    this.api.receivables(this.filters).subscribe({
      next: (r) => { if (call === this.listCall) { this.rows = r; this.rowsLoading = false; } },
      error: (e) => { if (call === this.listCall) { this.rowsLoading = false; this.fail(e); } },
    });
  }

  setTab(t: Tab): void {
    this.tab = t;
    this.form = this.customerForm = this.payForm = this.detail = null;
    this.settingsForm = { ...this.settings };
  }

  setStatus(s: string): void { this.filters.status = s; this.detail = this.payForm = null; this.loadRows(); }

  atender(n: ColNovelty): void {
    if (!n.receivable) this.setTab('configuracion');
    else { this.setTab('cobros'); this.open(n.receivable, this.canEdit); }
    setTimeout(() => this.cuerpo?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  // ═══ Cobros

  newReceivable(customerId = ''): void {
    if (!this.activeCustomers.length) {
      this.setTab('clientes');
      this.newCustomer();
      Swal.fire({ icon: 'info', title: 'Primero registra un cliente', text: 'Un cobro siempre va a nombre de un cliente.' });
      return;
    }
    this.setTab('cobros');
    this.form = { customerId, concept: '', amount: null, issueDate: hoy(), dueDate: '', reference: '' };
    this.suggestDue();
  }

  /** Vencimiento según el plazo del cliente o el de la configuración. */
  suggestDue(): void {
    if (!this.form?.issueDate) return;
    const c = this.customers.find((x) => x.id === this.form!.customerId);
    this.form.dueDate = sumarDias(this.form.issueDate, c?.termDays ?? this.settings.termDays);
  }

  saveReceivable(): void {
    const f = this.form!;
    this.run(this.api.createReceivable({ ...f, amount: Number(f.amount) }), (r) => {
      this.form = null;
      this.filters = { status: 'ABIERTOS', customerId: '', q: '' };
      this.toast(`Cobro ${r.number} registrado`);
      this.reload();
    });
  }

  open(r: ColReceivable, pay = false): void {
    if (this.detail?.id === r.id && !pay) { this.detail = this.payForm = null; return; }
    this.form = null;
    this.run(this.api.receivable(r.id), (d) => { this.detail = d; this.payForm = null; if (pay) this.startPay(); });
  }

  startPay(): void {
    this.payForm = { amount: this.detail!.totalDue, method: 'TRANSFERENCIA', paymentDate: hoy(), reference: '', notes: '' };
  }

  savePayment(): void {
    const f = this.payForm!;
    this.run(this.api.pay(this.detail!.id, { ...f, amount: Number(f.amount) }), (d) => {
      this.detail = d;
      this.payForm = null;
      this.toast(d.status === 'PAGADA' ? `Cobro ${d.number} pagado` : `Pago registrado. Quedan ${this.money(d.totalDue)}`);
      this.reload();
    });
  }

  async voidPayment(p: ColPayment): Promise<void> {
    const reason = await this.askReason(`¿Anular el pago de ${this.money(p.amount)}?`, 'El cobro vuelve a quedar como estaba antes de este pago.');
    if (reason) this.run(this.api.voidPayment(this.detail!.id, p.id, reason), (d) => { this.detail = d; this.toast('Pago anulado'); this.reload(); });
  }

  async voidReceivable(): Promise<void> {
    const d = this.detail!;
    const reason = await this.askReason(`¿Anular el cobro ${d.number}?`, 'Deja de contar como deuda del cliente. No se puede deshacer.');
    if (reason) this.run(this.api.voidReceivable(d.id, reason), () => { this.detail = null; this.toast('Cobro anulado'); this.reload(); });
  }

  // ═══ Clientes

  newCustomer(): void { this.customerForm = { idType: '13', idNumber: '', name: '', email: '', phone: '', termDays: null }; }
  editCustomer(c: ColCustomer): void {
    this.customerForm = { id: c.id, idType: c.idType, idNumber: c.idNumber, name: c.name, email: c.email, phone: c.phone, termDays: c.termDays };
  }

  saveCustomer(): void {
    this.run(this.api.saveCustomer(this.customerForm!), (c) => { this.customerForm = null; this.toast(`${c.name} guardado`); this.reload(); });
  }

  setActive(c: ColCustomer, active: boolean): void {
    this.run(this.api.setCustomerActive(c.id, active), () => { this.toast(active ? 'Cliente reactivado' : 'Cliente archivado'); this.reload(); });
  }

  seeReceivables(c: ColCustomer): void {
    this.setTab('cobros');
    this.filters = { status: 'ABIERTOS', customerId: c.id, q: '' };
    this.loadRows();
  }

  // ═══ Configuración

  private setSettings(s: ColSettings): void {
    this.settings = { termDays: s.termDays, lateInterestRate: s.lateInterestRate, graceDays: s.graceDays };
    this.settingsForm = { ...this.settings };
  }

  saveSettings(): void {
    this.run(this.api.saveSettings(this.settingsForm), (s) => { this.setSettings(s); this.toast('Configuración guardada'); this.reload(); });
  }

  // ═══ Utilidades

  money(v: number): string { return '$' + Math.round(Number(v) || 0).toLocaleString('es-CO'); }
  late(r: ColReceivable): boolean { return r.daysToDue !== null && r.daysToDue < 0; }
  vence(r: ColReceivable): string {
    const d = r.daysToDue;
    if (d === null) return '';
    const n = Math.abs(d);
    return d === 0 ? 'Vence hoy' : d < 0 ? `Hace ${n} ${n === 1 ? 'día' : 'días'}` : `En ${n} ${n === 1 ? 'día' : 'días'}`;
  }
  pct(used = 0, max: number | null): number { return max ? Math.min(100, (used / max) * 100) : 0; }
  trackId(_: number, x: { id: string }): string { return x.id; }

  private run<T>(call: Observable<T>, done: (r: T) => void): void {
    this.busy = true;
    call.subscribe({ next: (r) => { this.busy = false; done(r); }, error: (e) => { this.busy = false; this.fail(e); } });
  }

  private fail(e: any): void {
    const m = e?.error?.message;
    Swal.fire({ icon: 'warning', title: 'No se pudo completar', text: (Array.isArray(m) ? m[0] : m) || 'Intenta de nuevo.' });
  }

  private toast(title: string): void { Swal.fire({ icon: 'success', title, timer: 1800, showConfirmButton: false }); }

  private async askReason(title: string, text: string): Promise<string> {
    const r = await Swal.fire({
      icon: 'warning', title, text, input: 'text', inputLabel: 'Motivo', inputAttributes: { maxlength: '300' }, showCancelButton: true,
      confirmButtonText: 'Anular', cancelButtonText: 'Volver', confirmButtonColor: '#dc2626',
      inputValidator: (v) => (v.trim() ? null : 'Escribe el motivo.'),
    });
    return r.isConfirmed ? String(r.value).trim() : '';
  }
}
