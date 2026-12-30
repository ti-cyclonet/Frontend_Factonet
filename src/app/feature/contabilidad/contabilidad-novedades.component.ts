import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { AccNovelty, AccNoveltyType } from '../../shared/services/accounting-novelties.service';

const VISIBLES = 8;

/** Filtro, botón e ícono de cada novedad, en el orden en que salen los filtros. */
const TIPOS: Record<AccNoveltyType, { label: string; boton: string; icono: string }> = {
  POR_APROBAR: { label: 'Facturas por aprobar', boton: 'Revisar y aprobar', icono: 'file-earmark-check' },
  CON_PROBLEMA: { label: 'Documentos con problemas', boton: 'Revisar documento', icono: 'exclamation-triangle' },
  BORRADOR: { label: 'Borradores', boton: 'Revisar borrador', icono: 'pencil' },
  MES_ABIERTO: { label: 'Meses sin cerrar', boton: 'Cerrar mes', icono: 'lock' },
  CUPO: { label: 'Cupo del plan', boton: 'Ver consumo', icono: 'eye' },
};

/** Bandeja de Contabilidad, igual que las de Contratos y Facturas: qué atender y el botón para hacerlo. */
@Component({
  selector: 'app-contabilidad-novedades',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './contabilidad-novedades.component.html',
  // Mismas tarjetas y filtros que las otras bandejas
  styleUrls: ['../facturas/facturas-pendientes.component.css', '../contratos/contratos-novedades.component.css'],
})
export class ContabilidadNovedadesComponent implements OnChanges {
  @Input() novedades: AccNovelty[] = [];
  @Input() fallo = false;
  @Output() atender = new EventEmitter<AccNovelty>();
  @Output() reintentar = new EventEmitter<void>();

  readonly tipos = TIPOS;
  readonly visibles = VISIBLES;
  filtro: '' | AccNoveltyType = '';
  opciones: { type: AccNoveltyType; label: string; count: number; urgent: boolean }[] = [];
  tarjetas: AccNovelty[] = [];
  verTodas = false;

  ngOnChanges(): void {
    this.opciones = (Object.keys(TIPOS) as AccNoveltyType[]).map((type) => {
      const de = this.novedades.filter((n) => n.type === type);
      return { type, label: TIPOS[type].label, count: de.length, urgent: de.some((n) => n.urgent) };
    }).filter((o) => o.count);
    // Al resolver la última de un tipo, ese filtro desaparece
    if (!this.opciones.some((o) => o.type === this.filtro)) this.filtro = '';
    this.filtrar();
  }

  elegir(t: '' | AccNoveltyType): void {
    this.filtro = this.filtro === t ? '' : t;
    this.filtrar();
  }

  private filtrar(): void {
    this.tarjetas = this.novedades.filter((n) => !this.filtro || n.type === this.filtro);
  }

  dinero(v: number): string { return '$' + Math.round(v).toLocaleString('es-CO'); }
  trackById(_: number, n: AccNovelty): string { return n.id; }
}
