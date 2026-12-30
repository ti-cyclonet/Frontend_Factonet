import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { Contract, ContractNoveltyType } from '../../shared/model/contract.model';
import {
  AccionContrato, FiltroNovedad, TipoAccion, accionesDe, clienteDe, filtrosDeNovedad, nivelNovedad, novedadesPrimero, textoNovedad,
} from './contrato-novedades';

/** Cuántas tarjetas se ven antes de «Ver todas». */
const VISIBLES = 8;

/**
 * Bandeja del administrador en Contratos, igual que «Pagos por verificar» en
 * Facturas: una tarjeta por contrato con novedades y el botón que la resuelve.
 */
@Component({
  selector: 'app-contratos-novedades',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './contratos-novedades.component.html',
  // Mismas tarjetas que la bandeja de Facturas
  styleUrls: ['../facturas/facturas-pendientes.component.css', './contratos-novedades.component.css'],
})
export class ContratosNovedadesComponent implements OnChanges {
  @Input() contratos: Contract[] = [];
  /** Novedad elegida en los botones ('' = todas); también filtra la tabla. */
  @Input() filtro: '' | ContractNoveltyType = '';
  /** Si el usuario puede contrafirmar por CycloNet. */
  @Input() puedeFirmar = false;
  /** Mientras se genera un PDF no se puede pedir otro. */
  @Input() ocupado = false;

  @Output() filtroChange = new EventEmitter<'' | ContractNoveltyType>();
  @Output() accion = new EventEmitter<{ tipo: TipoAccion; contrato: Contract }>();

  total = 0;
  opciones: FiltroNovedad[] = [];
  tarjetas: { contrato: Contract; cliente: string; grave: boolean; acciones: AccionContrato[] }[] = [];
  verTodas = false;
  readonly visibles = VISIBLES;
  readonly textoNovedad = textoNovedad;

  ngOnChanges(): void {
    const con = novedadesPrimero(this.contratos || []).filter((c) => c.novelties?.length);
    this.total = con.length;
    this.opciones = filtrosDeNovedad(con);
    this.tarjetas = con
      .filter((c) => !this.filtro || c.novelties!.some((n) => n.type === this.filtro))
      .map((contrato) => ({
        contrato, cliente: clienteDe(contrato), grave: nivelNovedad(contrato) === 0, acciones: accionesDe(contrato, this.puedeFirmar),
      }));
  }

  elegir(tipo: '' | ContractNoveltyType): void {
    this.filtroChange.emit(this.filtro === tipo ? '' : tipo);
  }

  trackById(_: number, t: { contrato: Contract }): string { return t.contrato.id; }
}
