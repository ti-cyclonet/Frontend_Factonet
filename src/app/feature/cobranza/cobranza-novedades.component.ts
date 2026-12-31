import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { ColNovelty, ColNoveltyType } from '../../shared/services/collections.service';

const TIPOS: Record<ColNoveltyType, string> = { VENCIDO: 'Vencidos', VENCE_PRONTO: 'Por vencer', CUPO: 'Cupo del plan' };

/** Bandeja de Cobranza, igual que las de Contratos, Facturas y Contabilidad. */
@Component({
  selector: 'app-cobranza-novedades',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './cobranza-novedades.component.html',
  styleUrls: ['../facturas/facturas-pendientes.component.css', '../contratos/contratos-novedades.component.css'],
})
export class CobranzaNovedadesComponent implements OnChanges {
  @Input() novedades: ColNovelty[] = [];
  @Input() fallo = false;
  @Input() canEdit = false;
  @Output() atender = new EventEmitter<ColNovelty>();
  @Output() reintentar = new EventEmitter<void>();

  readonly visibles = 8;
  filtro: '' | ColNoveltyType = '';
  opciones: { type: ColNoveltyType; label: string; count: number; urgent: boolean }[] = [];
  tarjetas: ColNovelty[] = [];
  verTodas = false;

  ngOnChanges(): void {
    this.opciones = (Object.keys(TIPOS) as ColNoveltyType[]).map((type) => {
      const de = this.novedades.filter((n) => n.type === type);
      return { type, label: TIPOS[type], count: de.length, urgent: de.some((n) => n.urgent) };
    }).filter((o) => o.count);
    if (!this.opciones.some((o) => o.type === this.filtro)) this.filtro = '';
    this.filtrar();
  }

  elegir(t: '' | ColNoveltyType): void {
    this.filtro = this.filtro === t ? '' : t;
    this.filtrar();
  }

  private filtrar(): void { this.tarjetas = this.novedades.filter((n) => !this.filtro || n.type === this.filtro); }

  boton(n: ColNovelty): string { return n.type === 'CUPO' ? 'Ver consumo' : this.canEdit ? 'Registrar pago' : 'Ver cobro'; }
  dinero(v: number): string { return '$' + Math.round(v).toLocaleString('es-CO'); }
  trackById(_: number, n: ColNovelty): string { return n.id; }
}
