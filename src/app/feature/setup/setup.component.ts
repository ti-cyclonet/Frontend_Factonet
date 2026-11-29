import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { InvoiceNumbering, InvoiceNumberingService, NewInvoiceNumbering } from '../../shared/services/factonet/invoice-numbering.service';

/**
 * Configuración de FactoNet (solo adminFactonet). Por ahora: la numeración
 * de las facturas que emite CycloNet. Pensado para crecer con más secciones.
 */
@Component({
  selector: 'app-setup',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './setup.component.html',
  styleUrl: './setup.component.css',
})
export class SetupComponent implements OnInit {
  private api = inject(InvoiceNumberingService);

  tab: 'numeracion' = 'numeracion';
  items: InvoiceNumbering[] = [];
  loading = true;
  busy = false;
  error = '';
  ok = '';
  showForm = false;
  form: NewInvoiceNumbering = this.blank();

  ngOnInit(): void {
    this.load();
  }

  get active(): InvoiceNumbering | undefined {
    return this.items.find((n) => n.active);
  }

  load(): void {
    this.loading = true;
    this.api.list().subscribe({
      next: (r) => { this.items = r; this.loading = false; },
      error: (e) => { this.loading = false; this.fail(e, 'No se pudo cargar la numeración.'); },
    });
  }

  blank(kind: 'INTERNA' | 'DIAN' = 'INTERNA'): NewInvoiceNumbering {
    return kind === 'DIAN'
      ? { kind, prefix: '', rangeFrom: 1, rangeTo: 5000, digitLength: 0, activate: true }
      : { kind, prefix: 'CC', rangeFrom: 1, rangeTo: 99999, digitLength: 5, activate: true };
  }

  setKind(kind: 'INTERNA' | 'DIAN'): void {
    this.form = { ...this.blank(kind), notes: this.form.notes };
  }

  /** Así se verá el primer número con lo que hay en el formulario. */
  get preview(): string {
    const n = this.form.nextNumber || this.form.rangeFrom || 1;
    return (this.form.prefix || '').toUpperCase() + String(n).padStart(Math.max(0, this.form.digitLength || 0), '0');
  }

  save(): void {
    this.busy = true;
    this.error = '';
    const body: NewInvoiceNumbering = { ...this.form, prefix: (this.form.prefix || '').toUpperCase().trim() };
    if (!body.nextNumber) delete body.nextNumber;
    if (body.kind === 'INTERNA') {
      delete body.resolutionNumber; delete body.resolutionDate; delete body.validFrom; delete body.validTo;
    }
    if (!body.notes?.trim()) delete body.notes;
    this.api.create(body).subscribe({
      next: () => {
        this.busy = false; this.showForm = false; this.form = this.blank();
        this.flash(body.activate ? 'Numeración creada y activada. Las próximas facturas la usan.' : 'Numeración creada.');
        this.load();
      },
      error: (e) => this.fail(e, 'No se pudo crear la numeración.'),
    });
  }

  activate(n: InvoiceNumbering): void {
    const actual = this.active;
    const aviso = actual ? `Se dejará de usar ${this.label(actual)}. ` : '';
    if (!confirm(`${aviso}¿Activar ${this.label(n)}? Las próximas facturas saldrán con ${n.nextCode}.`)) return;
    this.run(this.api.activate(n.id), 'Numeración activada.');
  }

  deactivate(n: InvoiceNumbering): void {
    if (!confirm(`¿Desactivar ${this.label(n)}? Las facturas volverán a salir con el consecutivo DF, como cuenta de cobro.`)) return;
    this.run(this.api.deactivate(n.id), 'Numeración desactivada.');
  }

  remove(n: InvoiceNumbering): void {
    if (!confirm(`¿Borrar ${this.label(n)}? Nunca se usó, así que no afecta ninguna factura.`)) return;
    this.run(this.api.remove(n.id), 'Numeración borrada.');
  }

  label(n: Pick<InvoiceNumbering, 'kind' | 'prefix' | 'resolutionNumber'>): string {
    return n.kind === 'DIAN' ? `la resolución DIAN ${n.resolutionNumber}` : `la numeración interna ${n.prefix || '(sin prefijo)'}`;
  }

  /** Días que le quedan a la resolución (null si no aplica). */
  daysLeft(n: InvoiceNumbering): number | null {
    if (!n.validTo) return null;
    const hoy = new Date(new Date().getTime() - 5 * 3600_000).toISOString().slice(0, 10);
    return Math.round((Date.parse(n.validTo) - Date.parse(hoy)) / 86_400_000);
  }

  private run(obs: import('rxjs').Observable<unknown>, msg: string): void {
    this.busy = true;
    this.error = '';
    obs.subscribe({
      next: () => { this.busy = false; this.flash(msg); this.load(); },
      error: (e) => this.fail(e, 'No se pudo completar la acción.'),
    });
  }

  private flash(msg: string): void {
    this.ok = msg;
    setTimeout(() => (this.ok === msg ? (this.ok = '') : null), 4000);
  }

  private fail(e: any, fallback: string): void {
    this.busy = false;
    const m = e?.error?.message;
    this.error = Array.isArray(m) ? m.join('. ') : m || fallback;
  }
}
