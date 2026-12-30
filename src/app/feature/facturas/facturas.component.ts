import { isClientRole } from '../../shared/utils/roles';
import { ChangeDetectorRef, Component, OnInit, OnDestroy, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { EsLabelPipe, esLabel } from '../../shared/pipes/es-label.pipe';
import { CommonModule, CurrencyPipe, UpperCasePipe } from '@angular/common';
import { FactonetService } from '../../shared/services/factonet/factonet.service';
import { InvoiceRefreshService } from '../../shared/services/invoice-refresh.service';
import jsPDF from 'jspdf';
import Swal from 'sweetalert2';
import { escapeHtml } from '../../shared/utils/escape-html';
import { mensajeError } from '../../shared/utils/mensaje-error';
import { amountMatches, readPaymentProof } from '../../shared/utils/payment-proof-ocr';
import { firstValueFrom } from 'rxjs';
import { FacturasPendientesComponent } from './facturas-pendientes.component';
import { hoyLocal } from './facturas-resumen';
import { NumberingSnapshot } from '../../shared/services/factonet/invoice-numbering.service';
import { DATOS_PAGO_CYCLONET, generarEstadoCuenta, nombreArchivoEstadoCuenta } from './estado-cuenta-pdf';

interface Factura {
  id: number;
  numero: string;
  cliente: string;
  fechaEmision: string;
  fechaVencimiento: string;
  fechaPago?: string;
  total: number;
  estado: 'Unconfirmed' | 'Issued' | 'In arrears' | 'Notification1' | 'Notification2' | 'Suspended' | 'Payment Reported' | 'Paid';
  operationTypes?: Record<string, string>;
  percentages?: Record<string, number>;
  paymentVoucherUrl?: string;
  rejectionReason?: string;
  // Datos del cliente
  clienteNit?: string;
  clienteTipoPersona?: string;
  clienteEmail?: string;
  clienteContacto?: string;
  clienteTelefono?: string;
  clienteEmailContacto?: string;
  clienteTipoDocumento?: string;
  clienteDireccion?: string;
  clienteCiudad?: string;
  clienteRegimen?: string;
  // Datos del contrato
  contratoCode?: string;
  contratoModo?: string;
  contratoPrefijo?: string;
  // Periodo de servicio
  periodoInicio?: string;
  periodoFin?: string;
  /** Qué se cobra cuando no es el plan (ej. "Destacado en CycloNet Market · 7 días"). */
  concepto?: string | null;
  paquete?: string | null;
  /** IVA del plan: 'GRAVADO', 'EXCLUIDO' (con su fundamento en notaIva) o null si no se definió. */
  tratamientoIva?: 'GRAVADO' | 'EXCLUIDO' | null;
  notaIva?: string | null;
  /** Numeración con la que salió (FactoNet → Configuración). Sin resolución DIAN = cuenta de cobro. */
  numeracion?: NumberingSnapshot | null;
  [key: string]: any;
}

interface NotificationItem {
  title: string;
  type: 'success' | 'warning' | 'danger' | 'primary';
  alertType: 'A' | 'B';
  container: 0 | 1;
  visible: boolean;
}

/** Lo que se cobra, para el detalle del PDF: el concepto (o el servicio) y el plan contratado. */
export function descripcionFactura(f: Pick<Factura, 'concepto' | 'paquete'>): string {
  const plan = f.paquete?.trim();
  if (f.concepto?.trim()) return f.concepto.trim() + (plan ? ` - ${plan}` : '');
  return 'Servicios de software' + (plan ? ` - Paquete ${plan}` : '');
}

@Component({
  selector: 'app-facturas',
  standalone: true,
  imports: [CommonModule, CurrencyPipe, UpperCasePipe, EsLabelPipe, FacturasPendientesComponent],
  templateUrl: './facturas.component.html',
  styleUrls: ['./facturas.component.css']
})
export class FacturasComponent implements OnInit, OnDestroy {
  facturas: Factura[] = [];
  filteredFacturas: Factura[] = [];
  paginatedFacturas: Factura[] = [];
  notifications: NotificationItem[] = [];
  selectedFactura: Factura | null = null;
  modalFactura: Factura | null = null;
  isModalOpen = false;
  dynamicColumns: string[] = [];
  Math = Math;

  isNumber(value: any): boolean {
    return typeof value === 'number' && !isNaN(value);
  }

  // Control de visibilidad de filtros
  showFilters = false;
  userRol: string | null = null;

  // Filtros
  filters = {
    status: '',
    number: '',
    contract: '',
    client: '',
    dateFrom: '',
    dateTo: ''
  };
  dynamicFilters: { [key: string]: string } = {};

  // Paginación
  currentPage = 1;
  itemsPerPage = 8;
  totalPages = 0; // Columnas dinámicas de parámetros

  // Estados permitidos para facturas
  invoiceStatuses = ['Unconfirmed', 'Issued', 'In arrears', 'Notification1', 'Notification2', 'Suspended', 'Payment Reported', 'Paid'];
  
  // Control del dropdown de estados
  statusDropdownOpen = signal<string | null>(null);
  statusDropdownPosition = signal<{top: number, left: number}>({top: 0, left: 0});

  // Loading state
  loading = false;

  /**
   * Pago en línea (Wompi). Mientras el backend diga pasarelaActiva=false (no
   * hay cuenta empresarial todavía) se muestra, desactivado, como "Próximamente".
   */
  pasarelaActiva = false;

  /** TOTAL de una factura para las tarjetas de arriba (el mismo de la tabla y del PDF). */
  readonly totalFactura = (f: Factura) => this.calculateFinalTotal(f);

  constructor(
    private cdr: ChangeDetectorRef,
    private factonetService: FactonetService,
    private invoiceRefreshService: InvoiceRefreshService,
    private route: ActivatedRoute,
    private router: Router,
  ) {}

  // Misma referencia para agregar y quitar el listener: antes se quitaba otra
  // función y el listener quedaba vivo al salir de la pantalla.
  private readonly onDocumentClick = () => this.closeStatusDropdown();

  /** Cliente de CycloNet (adminInvoices o empresa con FactoNet). */
  get isClient(): boolean { return isClientRole(this.userRol); }

  ngOnInit(): void {
    this.userRol = sessionStorage.getItem('user_rol');
    // Desde la bandeja de Contratos: /invoices?contrato=DC00001
    const contrato = this.route.snapshot.queryParamMap.get('contrato');
    if (contrato) {
      this.filters.contract = contrato;
      this.showFilters = true;
    }
    this.loadFacturas();
    if (isClientRole(this.userRol)) {
      this.cargarConfiguracionPagos();
      this.revisarRegresoDeWompi();
    }

    // Listener para cerrar dropdown al hacer click fuera
    document.addEventListener('click', this.onDocumentClick);
  }

  ngOnDestroy(): void {
    document.removeEventListener('click', this.onDocumentClick);
  }

  loadFacturas(): void {
    this.loading = true;
    this.factonetService.getInvoices().subscribe({
      next: (facturas) => {
        console.log('Facturas recibidas:', facturas);
        this.facturas = (facturas || []).map(factura => ({
          ...factura,
          estado: factura.estado || factura.status || 'Unconfirmed'
        }));
        
        // Ordenar facturas por fecha de emisión (más reciente primero)
        this.facturas.sort((a, b) => {
          const dateA = new Date(a.fechaEmision);
          const dateB = new Date(b.fechaEmision);
          return dateB.getTime() - dateA.getTime();
        });
        this.detectDynamicColumns();
        this.applyFilters();
        this.loading = false;

        // Check for rejected invoices and notify the client
        if (isClientRole(this.userRol)) {
          this.checkRejectedPayments();
        }
      },
      error: (error) => {
        console.error('Error cargando facturas:', error);
        this.facturas = [];
        this.dynamicColumns = [];
        this.loading = false;
        this.showToast(mensajeError(error, 'No se pudieron cargar las facturas'), 'danger', 'A', 0);
      }
    });
  }

  private detectDynamicColumns(): void {
    this.dynamicColumns = [];
    
    if (this.facturas.length > 0) {
      // Buscar todas las propiedades que no son campos base en TODAS las facturas
      const baseFields = ['id', 'numero', 'cliente', 'fechaEmision', 'fechaVencimiento', 'fechaPago', 'total', 'estado', 'operationTypes', 'percentages', 'paymentVoucherUrl', 'rejectionReason',
        'clienteNit', 'clienteTipoPersona', 'clienteEmail', 'clienteContacto', 'clienteTelefono', 'clienteEmailContacto',
        'clienteTipoDocumento', 'clienteDireccion', 'clienteCiudad', 'clienteRegimen',
        'contratoCode', 'contratoModo', 'contratoPrefijo', 'periodoInicio', 'periodoFin', 'concepto', 'paquete'];
      
      // Datos de la factura que no son parámetros (no son columnas de valores)
      const noParametros = ['numeracion', 'tratamientoIva', 'notaIva'];

      this.facturas.forEach(factura => {
        Object.keys(factura).forEach(key => {
          const valor = factura[key];
          // Un parámetro es un número (o null en facturas viejas); un texto u
          // objeto es otro dato de la factura y no debe salir como columna.
          if (!baseFields.includes(key) && !noParametros.includes(key) &&
              (valor === null || valor === undefined || typeof valor === 'number') &&
              !this.dynamicColumns.includes(key)) {
            // Agregar la columna incluso si el valor es null/undefined para mantener el histórico
            this.dynamicColumns.push(key);
          }
        });
      });
    }
  }

  getColumnLabel(column: string, factura?: Factura): string {
    const baseLabels: { [key: string]: string } = {
      'iva': 'IVA',
      'profit_margin': 'Margen',
      'financing_interest': 'Interés de financiación',
      'global_discount': 'Descuento',
      'late_fee_penalty': 'Interés de mora',
      'BLACK_FRIDAY_DISCOUNT': 'Descuento Black Friday',
      'RTE_FUENTE': 'Retención en la fuente',
      'currency': 'Moneda'
    };
    
    return baseLabels[column] || column;
  }

  hasUnconfirmedInvoices(): boolean {
    return this.facturas.some(f => f.estado === 'Unconfirmed');
  }

  sweepInvoices(): void {
    if (this.loading) return; // Prevent double-click
    this.loading = true;

    this.factonetService.sweepInvoices().subscribe({
      next: (result) => {
        this.showToast(`Listo: se generaron ${result.generated} factura(s)`, 'success', 'A', 0);
        this.loadFacturas(); // Recargar la lista
        this.invoiceRefreshService.triggerRefresh(); // Notificar a header y footer
        this.loading = false;
      },
      error: (error) => {
        this.loading = false;
        this.showToast(mensajeError(error, 'No se pudieron generar las facturas pendientes'), 'danger', 'A', 0);
      }
    });
  }

  setSelectedFactura(factura: Factura) {
    if (this.selectedFactura === factura) {
      this.selectedFactura = null;
    } else {
      this.selectedFactura = factura;
    }
  }

  editFactura(factura: Factura) {
    this.showToast(`Editando la factura ${factura.numero}`, 'warning', 'A', 0);
  }

  confirmDeleteFactura(factura: Factura) {
    this.facturas = this.facturas.filter(f => f.id !== factura.id);
    this.showToast(`Factura ${factura.numero} eliminada.`, 'danger', 'A', 0);
    this.selectedFactura = null;
    this.cdr.detectChanges();
  }

  calculateFinalTotal(factura: Factura): number {
    let finalTotal = factura.total;
    
    if (factura['operationTypes']) {
      this.dynamicColumns.forEach(column => {
        const value = factura[column];
        const operationType = factura['operationTypes']?.[column];
        
        if (value && operationType) {
          if (operationType === 'subtract') {
            finalTotal -= value;
          } else {
            finalTotal += value;
          }
        }
      });
    }
    
    return finalTotal;
  }

  private initializeDynamicFilters(): void {
    this.dynamicFilters = {};
    this.dynamicColumns.forEach(column => {
      this.dynamicFilters[column] = '';
    });
  }

  applyFilters(): void {
    this.filteredFacturas = this.facturas.filter(factura => {
      // Filtro por estado
      if (this.filters.status && factura.estado !== this.filters.status) {
        return false;
      }

      // Filtro por número
      if (this.filters.number && !factura.numero.toLowerCase().includes(this.filters.number.toLowerCase())) {
        return false;
      }

      // Filtro por contrato
      if (this.filters.contract && !(factura.contratoCode || '').toLowerCase().includes(this.filters.contract.toLowerCase())) {
        return false;
      }

      // Filtro por cliente
      if (this.filters.client && !factura.cliente.toLowerCase().includes(this.filters.client.toLowerCase())) {
        return false;
      }

      // Filtro por fecha desde
      if (this.filters.dateFrom && factura.fechaEmision < this.filters.dateFrom) {
        return false;
      }

      // Filtro por fecha hasta
      if (this.filters.dateTo && factura.fechaEmision > this.filters.dateTo) {
        return false;
      }

      return true;
    });
    
    this.currentPage = 1;
    this.updatePagination();
  }

  updatePagination(): void {
    this.totalPages = Math.ceil(this.filteredFacturas.length / this.itemsPerPage);
    const startIndex = (this.currentPage - 1) * this.itemsPerPage;
    const endIndex = startIndex + this.itemsPerPage;
    this.paginatedFacturas = this.filteredFacturas.slice(startIndex, endIndex);
  }

  goToPage(page: number): void {
    if (page >= 1 && page <= this.totalPages) {
      this.currentPage = page;
      this.updatePagination();
    }
  }

  previousPage(): void {
    this.goToPage(this.currentPage - 1);
  }

  nextPage(): void {
    this.goToPage(this.currentPage + 1);
  }

  getPageNumbers(): number[] {
    const pages: number[] = [];
    for (let i = 1; i <= this.totalPages; i++) {
      pages.push(i);
    }
    return pages;
  }

  clearFilters(): void {
    this.filters = {
      status: '',
      number: '',
      contract: '',
      client: '',
      dateFrom: '',
      dateTo: ''
    };
    this.filteredFacturas = [...this.facturas];
    this.currentPage = 1;
    this.updatePagination();
  }

  // ------------------ NOTIFICACIONES ------------------
  removeNotification(index: number) {
    this.notifications.splice(index, 1);
    this.cdr.detectChanges();
  }

  trackById(index: number, factura: Factura): number {
    return factura.id;
  }

  /**
   * Convierte un número a su representación en letras (español colombiano).
   */
  private numberToWords(num: number): string {
    const units = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
    const teens = ['diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve'];
    const tens = ['', '', 'veinte', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
    const hundreds = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

    if (num === 0) return 'cero';
    if (num === 100) return 'cien';
    if (num === 1000000) return 'un millón';

    let result = '';

    // Millones
    if (num >= 1000000) {
      const millions = Math.floor(num / 1000000);
      if (millions === 1) {
        result += 'un millón ';
      } else {
        result += this.convertHundreds(millions) + ' millones ';
      }
      num %= 1000000;
    }

    // Miles
    if (num >= 1000) {
      const thousands = Math.floor(num / 1000);
      if (thousands === 1) {
        result += 'mil ';
      } else {
        result += this.convertHundreds(thousands) + ' mil ';
      }
      num %= 1000;
    }

    // Centenas, decenas y unidades
    if (num > 0) {
      result += this.convertHundreds(num);
    }

    return result.trim();
  }

  private convertHundreds(num: number): string {
    const units = ['', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve'];
    const teens = ['diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve'];
    const tens = ['', '', 'veinte', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
    const hundreds = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];

    let result = '';

    if (num >= 100) {
      if (num === 100) {
        result += 'cien';
      } else {
        result += hundreds[Math.floor(num / 100)] + ' ';
      }
      num %= 100;
    }

    if (num >= 20) {
      result += tens[Math.floor(num / 10)];
      if (num % 10 > 0) {
        result += ' y ' + units[num % 10];
      }
    } else if (num >= 10) {
      result += teens[num - 10];
    } else if (num > 0) {
      result += units[num];
    }

    return result;
  }

  generateInvoicePDF(factura: Factura): void {
    const pdf = new jsPDF();
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 15;
    const rightCol = pageW - margin;

    const logoImg = new Image();
    logoImg.onload = () => {
      const logoWidth = 50;
      const logoHeight = (logoImg.height * logoWidth) / logoImg.width;
      pdf.addImage(logoImg, 'PNG', margin, 10, logoWidth, logoHeight);
      this.buildInvoicePDF(pdf, factura, margin, rightCol, pageW, pageH, Math.max(logoHeight + 12, 40));
    };
    logoImg.onerror = () => {
      this.buildInvoicePDF(pdf, factura, margin, rightCol, pageW, pageH, 10);
    };
    logoImg.src = 'assets/img/Cyclonet_nit.png';
  }

  private buildInvoicePDF(pdf: jsPDF, factura: Factura, margin: number, rightCol: number, pageW: number, pageH: number, startY: number): void {
    let y = startY;
    const col2X = pageW / 2 + 10;
    // Cada factura sabe con qué numeración salió: una cuenta de cobro sigue
    // siéndolo aunque después se active una resolución DIAN.
    const resolucion = factura.numeracion?.kind === 'DIAN' ? factura.numeracion : null;
    const esFactura = !!resolucion;
    // Recorta un texto con "…" para que no se monte sobre la columna vecina.
    const ajustar = (texto: string, ancho: number): string => {
      if (pdf.getTextWidth(texto) <= ancho) return texto;
      let t = texto;
      while (t.length > 1 && pdf.getTextWidth(t + '…') > ancho) t = t.slice(0, -1);
      return t + '…';
    };

    // ===== ENCABEZADO EMISOR =====
    pdf.setFontSize(13);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Cyclonet S. A. S.', col2X, 18);
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'normal');
    pdf.text('NIT: 901.515.884-3', col2X, 24);
    pdf.text('Responsable de IVA', col2X, 29);
    pdf.text('Bonanza, Mz 23 Lt 30 - Turbaco, Bolívar', col2X, 34);
    pdf.text('Tel: 314 414 4986 - 321 898 5475', col2X, 39);
    pdf.text('ti.cyclonet@hotmail.com', col2X, 44);

    // ===== BARRA TÍTULO =====
    y = Math.max(y, 50);
    pdf.setDrawColor(60, 60, 150);
    pdf.setFillColor(60, 60, 150);
    pdf.rect(margin, y, pageW - margin * 2, 10, 'F');
    pdf.setFontSize(12);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(255, 255, 255);
    pdf.text(esFactura ? 'FACTURA DE VENTA' : 'CUENTA DE COBRO', margin + 5, y + 7);
    pdf.text('No. ' + factura.numero, rightCol - 5, y + 7, { align: 'right' });
    pdf.setTextColor(0, 0, 0);

    // ===== DATOS DE LA FACTURA =====
    // Dos columnas de etiqueta/valor; el valor arranca después de la etiqueta
    // más ancha de su columna, así nada se monta sobre la columna vecina.
    y += 16;
    pdf.setFontSize(8);
    const modoLabel: Record<string, string> = { 'MONTHLY': 'Mensual', 'BIMONTHLY': 'Bimestral', 'QUARTERLY': 'Trimestral', 'SEMIANNUAL': 'Semestral', 'ANNUAL': 'Anual', 'PLAN': 'Plan de pagos' };
    const diasCobrados = this.calculateDaysBetween(factura.periodoInicio, factura.periodoFin);
    const izquierda: [string, string][] = [
      ['Fecha de expedición:', this.formatDate(factura.fechaEmision)],
      ['Forma de pago:', modoLabel[factura.contratoModo || ''] || 'Crédito'],
      ['Periodo de servicio:', this.formatDateShort(factura.periodoInicio) + ' a ' + this.formatDateShort(factura.periodoFin)],
    ];
    const derecha: [string, string][] = [
      ['Fecha de vencimiento:', this.formatDate(factura.fechaVencimiento)],
      ['Contrato:', factura.contratoCode || 'N/A'],
      // Mismas etiquetas que la pantalla (antes faltaba 'Payment Reported' y salía en inglés)
      ['Estado:', esLabel(factura.estado)],
    ];
    pdf.setFont('helvetica', 'bold');
    const valIzq = margin + Math.max(...izquierda.map(([l]) => pdf.getTextWidth(l))) + 3;
    const valDer = col2X + Math.max(...derecha.map(([l]) => pdf.getTextWidth(l))) + 3;
    izquierda.forEach(([label, valor], i) => {
      const [, valorDer] = derecha[i];
      const fila = y + i * 6;
      pdf.setFont('helvetica', 'bold');
      pdf.text(label, margin, fila);
      pdf.text(derecha[i][0], col2X, fila);
      pdf.setFont('helvetica', 'normal');
      pdf.text(ajustar(valor, col2X - valIzq - 4), valIzq, fila);
      pdf.text(ajustar(valorDer, rightCol - valDer), valDer, fila);
    });
    y += 12 + 4.5;
    pdf.setFont('helvetica', 'italic');
    pdf.setFontSize(7);
    pdf.text(`(${diasCobrados} días ${esFactura ? 'facturados' : 'cobrados'})`, valIzq, y);
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'normal');

    // ===== DATOS DEL CLIENTE =====
    y += 12;
    pdf.setDrawColor(200, 200, 200);
    pdf.setFillColor(240, 240, 250);
    pdf.rect(margin, y, pageW - margin * 2, 36, 'FD');
    y += 6;
    pdf.setFontSize(9);
    pdf.setFont('helvetica', 'bold');
    pdf.text('ADQUIRENTE / CLIENTE', margin + 3, y);
    y += 6;
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Razón social:', margin + 3, y);
    pdf.setFont('helvetica', 'normal');
    pdf.text(ajustar(factura.cliente || 'N/A', col2X - (margin + 25) - 4), margin + 25, y);
    pdf.setFont('helvetica', 'bold');
    const docLabel = (factura.clienteTipoDocumento || (factura.clienteTipoPersona === 'J' ? 'NIT' : 'CC')) + ':';
    pdf.text(docLabel, col2X, y);
    // "Pasaporte:" es más ancho que "NIT:": el valor arranca después de la etiqueta
    const docX = col2X + Math.max(10, pdf.getTextWidth(docLabel) + 2);
    pdf.setFont('helvetica', 'normal');
    pdf.text(ajustar(factura.clienteNit || 'N/A', rightCol - docX - 3), docX, y);
    y += 6;
    // Dirección y régimen de IVA (Configuración › Datos de facturación en InOut)
    const direccion = [factura.clienteDireccion, factura.clienteCiudad].filter((x) => !!x && x.trim()).join(', ');
    pdf.setFont('helvetica', 'bold');
    pdf.text('Dirección:', margin + 3, y);
    pdf.text('IVA:', col2X, y);
    pdf.setFont('helvetica', 'normal');
    pdf.text(pdf.splitTextToSize(direccion || 'N/A', col2X - (margin + 25) - 4)[0], margin + 25, y);
    pdf.text(pdf.splitTextToSize(factura.clienteRegimen || 'N/A', rightCol - (col2X + 10) - 3)[0], col2X + 10, y);
    y += 6;
    pdf.setFont('helvetica', 'bold');
    pdf.text('Contacto:', margin + 3, y);
    pdf.setFont('helvetica', 'normal');
    pdf.text(ajustar(factura.clienteContacto || 'N/A', col2X - (margin + 25) - 4), margin + 25, y);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Tel:', col2X, y);
    pdf.setFont('helvetica', 'normal');
    pdf.text(ajustar(factura.clienteTelefono || 'N/A', rightCol - (col2X + 10) - 3), col2X + 10, y);
    y += 6;
    pdf.setFont('helvetica', 'bold');
    pdf.text('Email:', margin + 3, y);
    pdf.setFont('helvetica', 'normal');
    pdf.text(ajustar(factura.clienteEmailContacto || factura.clienteEmail || 'N/A', rightCol - (margin + 25) - 3), margin + 25, y);

    // ===== TABLA DE DETALLE =====
    y += 12;
    pdf.setFillColor(60, 60, 150);
    pdf.rect(margin, y, pageW - margin * 2, 8, 'F');
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'bold');
    pdf.setTextColor(255, 255, 255);
    pdf.text('CANT.', margin + 3, y + 6);
    pdf.text('DESCRIPCIÓN', margin + 20, y + 6);
    pdf.text('VR. UNITARIO', rightCol - 55, y + 6, { align: 'right' });
    pdf.text('VR. TOTAL', rightCol - 3, y + 6, { align: 'right' });
    pdf.setTextColor(0, 0, 0);

    y += 8;
    pdf.setFillColor(255, 255, 255);
    pdf.rect(margin, y, pageW - margin * 2, 8, 'D');
    pdf.setFont('helvetica', 'normal');
    pdf.text('1', margin + 6, y + 6);
    // Antes decía "Cyclon Plus" en todas las facturas
    pdf.text(ajustar(descripcionFactura(factura), rightCol - 80 - (margin + 20)), margin + 20, y + 6);
    const formattedTotal = '$' + factura.total.toLocaleString('es-CO', { minimumFractionDigits: 2 });
    pdf.text(formattedTotal, rightCol - 55, y + 6, { align: 'right' });
    pdf.text(formattedTotal, rightCol - 3, y + 6, { align: 'right' });

    // ===== RESUMEN DE TOTALES =====
    y += 16;
    const summaryX = pageW / 2 + 20;
    const valX = rightCol - 3;
    pdf.setFont('helvetica', 'normal');
    pdf.text('Subtotal:', summaryX, y);
    pdf.text(formattedTotal, valX, y, { align: 'right' });
    // Plan excluido de IVA: se dice en el resumen (el fundamento va en Observaciones)
    if (factura.tratamientoIva === 'EXCLUIDO') {
      y += 7;
      pdf.text('IVA (excluido):', summaryX, y);
      pdf.text('$0,00', valX, y, { align: 'right' });
    }

    this.dynamicColumns.forEach(column => {
      const value = factura[column];
      const operationType = factura['operationTypes']?.[column];
      const percentage = factura['percentages']?.[column];
      if (value !== undefined && value !== null && operationType) {
        y += 7;
        const label = this.getColumnLabel(column, factura);
        const sign = operationType === 'subtract' ? '(-) ' : '(+) ';
        const pctLabel = percentage ? ' (' + percentage + '%)' : '';
        pdf.text(sign + label + pctLabel + ':', summaryX, y);
        pdf.text('$' + Math.abs(value).toLocaleString('es-CO', { minimumFractionDigits: 2 }), valX, y, { align: 'right' });
      }
    });

    y += 5;
    pdf.setDrawColor(60, 60, 150);
    pdf.setLineWidth(0.5);
    pdf.line(summaryX, y, rightCol, y);

    y += 8;
    const totalFinal = this.calculateFinalTotal(factura);
    pdf.setFontSize(10);
    pdf.setFont('helvetica', 'bold');
    pdf.text('TOTAL A PAGAR:', summaryX, y);
    pdf.text('$' + totalFinal.toLocaleString('es-CO', { minimumFractionDigits: 2 }), valX, y, { align: 'right' });

    y += 8;
    pdf.setFontSize(7);
    pdf.setFont('helvetica', 'italic');
    pdf.text('SON: ' + this.numberToWords(Math.floor(totalFinal)).toUpperCase() + ' PESOS M/CTE', margin, y);

    // ===== OBSERVACIONES =====
    y += 12;
    pdf.setDrawColor(200, 200, 200);
    pdf.line(margin, y, rightCol, y);
    y += 6;
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'bold');
    pdf.text('OBSERVACIONES', margin, y);
    y += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    pdf.text('Actividad económica: 6201 - Actividades de desarrollo de sistemas informáticos.', margin, y);
    y += 5;
    pdf.text('Responsabilidad fiscal: Responsable de IVA - Agente de retención en la fuente.', margin, y);
    if (factura.tratamientoIva === 'EXCLUIDO') {
      y += 5;
      const notaIva: string[] = pdf.splitTextToSize('IVA: ' + (factura.notaIva || 'Servicio excluido de IVA.'), rightCol - margin);
      pdf.text(notaIva, margin, y);
      y += 3.5 * (notaIva.length - 1);
    }
    y += 5;
    if (resolucion) {
      const r = resolucion;
      pdf.text(`Resolución de facturación DIAN No. ${r.resolutionNumber} del ${r.resolutionDate}. Rango autorizado: ${r.prefix}${r.rangeFrom} a ${r.prefix}${r.rangeTo}. Vigencia: ${r.validFrom} a ${r.validTo}.`, margin, y);
    } else {
      const nota: string[] = pdf.splitTextToSize(
        'Este documento no es una factura electrónica de venta. Cyclonet S. A. S. está en trámite de autorización de su numeración de ' +
        'facturación ante la DIAN; la factura electrónica correspondiente se expedirá cuando la numeración sea autorizada.',
        rightCol - margin);
      pdf.text(nota, margin, y);
      y += 3.5 * (nota.length - 1);
    }

    // ===== INFORMACIÓN DE PAGO =====
    y += 12;
    pdf.setFillColor(240, 240, 250);
    pdf.setDrawColor(200, 200, 200);
    pdf.rect(margin, y, pageW - margin * 2, 18, 'FD');
    y += 6;
    pdf.setFontSize(8);
    pdf.setFont('helvetica', 'bold');
    pdf.text('INFORMACIÓN DE PAGO', margin + 3, y);
    y += 6;
    pdf.setFont('helvetica', 'normal');
    pdf.text(DATOS_PAGO_CYCLONET[0], margin + 3, y);
    y += 5;
    pdf.text(DATOS_PAGO_CYCLONET[1], margin + 3, y);

    // ===== TÉRMINOS Y CONDICIONES =====
    y += 12;
    pdf.setFontSize(7);
    pdf.setFont('helvetica', 'bold');
    pdf.text('TÉRMINOS Y CONDICIONES', margin, y);
    y += 5;
    pdf.setFont('helvetica', 'normal');
    // El artículo 774 (título valor) solo aplica a la factura, no a la cuenta de cobro.
    const doc = esFactura ? 'esta factura' : 'este documento';
    const terminos = [
      ...(esFactura ? ['Esta factura se asimila en todos sus efectos a una letra de cambio (Art. 774 del Código de Comercio).'] : []),
      'El pago debe realizarse antes de la fecha de vencimiento. Pagos tardíos generan intereses de mora conforme a la ley.',
      `La prestación del servicio podrá suspenderse si ${doc} no es ${esFactura ? 'cancelada' : 'cancelado'} dentro de los 30 días siguientes al vencimiento.`,
      `Para reclamaciones dispone de 3 días hábiles a partir de la recepción de ${doc}.`,
    ];
    terminos.forEach((t, i) => {
      if (i > 0) y += 4;
      pdf.text(`${i + 1}. ${t}`, margin, y);
    });

    // ===== PIE DE PÁGINA =====
    const footerY = pageH - 15;
    pdf.setDrawColor(60, 60, 150);
    pdf.setLineWidth(0.3);
    pdf.line(margin, footerY - 5, rightCol, footerY - 5);
    pdf.setFontSize(7);
    pdf.setFont('helvetica', 'normal');
    pdf.setTextColor(100, 100, 100);
    pdf.text('Cyclonet S. A. S. | NIT: 901.515.884-3 | www.cyclonet.com.co | ti.cyclonet@hotmail.com', pageW / 2, footerY, { align: 'center' });
    pdf.text('Documento generado el ' + new Date().toLocaleDateString('es-CO') + (resolucion ? ` - Factura de venta, resolución DIAN No. ${resolucion.resolutionNumber}.` : ' - Cuenta de cobro: no constituye factura electrónica de venta.'), pageW / 2, footerY + 4, { align: 'center' });
    pdf.setTextColor(0, 0, 0);

    pdf.save((esFactura ? 'Factura_' : 'CuentaCobro_') + factura.numero + '.pdf');
    this.showToast('PDF de la factura ' + factura.numero + ' generado', 'success', 'A', 0);
  }

  private formatDate(dateStr: string): string {
    if (!dateStr) return 'N/A';
    const d = new Date(dateStr + 'T12:00:00');
    return d.toLocaleDateString('es-CO', { year: 'numeric', month: 'long', day: 'numeric' });
  }

  /** "8 nov. 2026": el periodo completo cabe en una línea. */
  private formatDateShort(dateStr?: string): string {
    if (!dateStr) return 'N/A';
    return new Date(dateStr + 'T12:00:00').toLocaleDateString('es-CO', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  private calculateDaysBetween(startDate?: string, endDate?: string): number {
    if (!startDate || !endDate) return 0;
    const start = new Date(startDate + 'T12:00:00');
    const end = new Date(endDate + 'T12:00:00');
    return Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  }

  private generatePDFWithoutLogo(pdf: jsPDF, factura: Factura): void {
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    this.buildInvoicePDF(pdf, factura, 15, pageW - 15, pageW, pageH, 10);
  }

  /**
   * Abre el dropdown de estados en la posición del elemento clickeado
   */
  openStatusDropdown(event: MouseEvent, invoiceId: number) {
    event.stopPropagation();
    const rect = (event.target as HTMLElement).getBoundingClientRect();
    this.statusDropdownPosition.set({
      top: rect.top + window.scrollY - 200, // Posicionar por encima
      left: rect.left + window.scrollX
    });
    this.statusDropdownOpen.set(invoiceId.toString());
  }

  /**
   * Cierra el dropdown de estados
   */
  closeStatusDropdown() {
    this.statusDropdownOpen.set(null);
  }

  /**
   * Cambia el estado de la factura
   */
  changeInvoiceStatus(invoiceId: number, newStatus: string) {
    this.factonetService.updateInvoiceStatus(invoiceId, newStatus).subscribe({
      next: () => {
        // Actualizar la factura en la lista local
        this.facturas = this.facturas.map(factura => 
          factura.id === invoiceId 
            ? { ...factura, estado: newStatus as any }
            : factura
        );
        
        this.filteredFacturas = this.filteredFacturas.map(factura => 
          factura.id === invoiceId 
            ? { ...factura, estado: newStatus as any }
            : factura
        );
        
        this.updatePagination();
        this.showToast(`Estado actualizado: ${esLabel(newStatus)}`, 'success', 'A', 0);
        this.closeStatusDropdown();
      },
      error: (error) => {
        this.showToast(mensajeError(error, 'No se pudo actualizar el estado de la factura'), 'danger', 'A', 0);
        this.closeStatusDropdown();
      }
    });
  }

  /** PDF con lo que el cliente debe, lo que está en verificación y sus últimos pagos. */
  descargarEstadoCuenta(): void {
    const guardar = (logo: HTMLImageElement | null) => {
      const pdf = generarEstadoCuenta(this.facturas, this.totalFactura, { logo });
      pdf.save(nombreArchivoEstadoCuenta(this.facturas.find(f => f.cliente)?.cliente));
      this.showToast('Estado de cuenta descargado', 'success', 'A', 0);
    };
    const logo = new Image();
    logo.onload = () => guardar(logo);
    logo.onerror = () => guardar(null);
    logo.src = 'assets/img/Cyclonet_nit.png';
  }

  private cargarConfiguracionPagos(): void {
    this.factonetService.getConfiguracionPagos().subscribe({
      next: (c) => (this.pasarelaActiva = !!c?.pasarelaActiva),
      error: () => (this.pasarelaActiva = false), // sin configuración, queda el flujo de siempre
    });
  }

  /**
   * Botón de pago del cliente: elegir entre pagar en línea o reportar una
   * transferencia ya hecha. Con la pasarela apagada, "Pagar en línea" se ve
   * desactivado con la leyenda "Próximamente".
   */
  pagarFactura(factura: Factura): void {
    const activa = this.pasarelaActiva;
    Swal.fire({
      title: `Pagar la factura ${escapeHtml(factura.numero)}`,
      html: `<p style="margin:0 0 4px">Total: <strong>$${Number(this.calculateFinalTotal(factura)).toLocaleString('es-CO')}</strong></p>
             <p style="margin:0;color:#64748b;font-size:13px">${activa
               ? 'Paga con PSE, tarjeta, Nequi o botón Bancolombia, o reporta una transferencia que ya hiciste.'
               : 'Muy pronto podrás pagar en línea con PSE, tarjeta, Nequi o botón Bancolombia. Por ahora, paga por transferencia y reporta el pago con el comprobante.'}</p>`,
      showDenyButton: true,
      showCancelButton: true,
      confirmButtonText: activa ? 'Pagar en línea' : 'Pagar en línea · Próximamente',
      denyButtonText: 'Ya pagué: reportar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: activa ? '#1877e4' : '#94a3b8',
      denyButtonColor: activa ? '#64748b' : '#2e7d32',
      didOpen: () => {
        if (activa) return;
        const boton = Swal.getConfirmButton();
        if (boton) {
          boton.disabled = true;
          boton.title = 'Próximamente';
          boton.style.cursor = 'not-allowed';
        }
      },
    }).then((r) => {
      if (r.isConfirmed && this.pasarelaActiva) this.irAPagarEnLinea(factura);
      else if (r.isDenied) this.payInvoice(factura);
    });
  }

  private irAPagarEnLinea(factura: Factura): void {
    this.loading = true;
    this.factonetService.crearCheckout(factura.id).subscribe({
      next: ({ url }) => {
        // El monto va firmado por el servidor: Wompi rechaza cualquier cambio
        window.location.href = url;
      },
      error: (error) => {
        this.loading = false;
        Swal.fire({ icon: 'error', title: 'No se pudo iniciar el pago', text: mensajeError(error, 'Intenta de nuevo en un momento.'), confirmButtonColor: '#0d6efd' });
      },
    });
  }

  /** Wompi devuelve al cliente a /invoices?pago=wompi&id=<transacción>: se confirma el resultado con el servidor. */
  private revisarRegresoDeWompi(): void {
    const q = this.route.snapshot.queryParamMap;
    const transaccion = q.get('id');
    if (q.get('pago') !== 'wompi' || !transaccion) return;

    // Quita los parámetros para que recargar la página no repita la verificación
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
    Swal.fire({ title: 'Confirmando tu pago…', allowOutsideClick: false, didOpen: () => Swal.showLoading() });

    this.factonetService.verificarTransaccion(transaccion).subscribe({
      next: (r) => {
        const mensajes: Record<string, { icon: 'success' | 'info' | 'warning'; title: string; text: string }> = {
          'pagada': { icon: 'success', title: '¡Pago recibido!', text: 'Tu factura quedó pagada. Gracias.' },
          'por-verificar': { icon: 'info', title: 'Recibimos tu pago', text: 'El administrador lo revisará y te avisaremos cuando quede confirmado.' },
          'pendiente': { icon: 'info', title: 'Tu pago está en proceso', text: 'Algunos medios, como PSE, tardan unos minutos. Te avisaremos cuando se confirme.' },
          'rechazada': { icon: 'warning', title: 'El pago no fue aprobado', text: 'No se hizo ningún cobro. Puedes intentarlo de nuevo con otro medio.' },
        };
        const m = mensajes[r.estado] || mensajes['pendiente'];
        Swal.fire({ ...m, confirmButtonColor: '#1a237e' });
        this.loadFacturas();
        this.invoiceRefreshService.triggerRefresh();
      },
      error: (error) => {
        Swal.fire({ icon: 'error', title: 'No pudimos confirmar el pago', text: mensajeError(error, 'Si el banco te cobró, el pago se aplicará en unos minutos.'), confirmButtonColor: '#0d6efd' });
      },
    });
  }

  payInvoice(factura: Factura) {
    // El total sugerido es el mismo TOTAL de la tabla y del PDF (valor más los
    // conceptos de la factura: IVA, mora, descuentos). Antes era valor + mora,
    // y el cliente podía reportar menos de lo que debía.
    const lateFee = factura['late_fee_penalty'] || 0;
    const suggestedTotal = this.calculateFinalTotal(factura);

    Swal.fire({
      title: '',
      html: `
        <style>
          @media (max-width: 480px) {
            .swal-payment-grid { grid-template-columns: 1fr !important; }
            .swal-payment-header { padding: 18px 16px 14px 16px !important; }
            .swal-payment-summary { padding: 12px !important; }
            .swal-payment-upload { padding: 12px !important; }
          }
          .swal-payment-popup { padding-top: 0 !important; overflow: hidden; }
          .swal-payment-popup .swal2-html-container { padding: 0 !important; margin: 0 !important; }
          .swal-payment-popup .swal2-actions { margin-top: 0 !important; padding-bottom: 1.2em; }
        </style>
        <div style="text-align: left; font-size: 14px;">
          <!-- Gradient header -->
          <div class="swal-payment-header" style="background: linear-gradient(135deg, #0d1b4a 0%, #152057 50%, #1a2970 100%); color: white; padding: 28px 24px 20px 24px; margin-bottom: 0; border-radius: 5px 5px 0 0;">
            <div style="display: flex; align-items: center; gap: 12px;">
              <div style="background: rgba(255,255,255,0.15); border-radius: 50%; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
                <svg width="22" height="22" fill="white" viewBox="0 0 16 16">
                  <path d="M0 4a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v1H0zm0 3v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7zm3 2h1a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1"/>
                </svg>
              </div>
              <div>
                <h3 style="margin: 0; font-size: 18px; font-weight: 700;">Reportar pago</h3>
                <p style="margin: 0; font-size: 12px; opacity: 0.85;">Adjunta el comprobante de pago para verificarlo</p>
              </div>
            </div>
          </div>

          <!-- Content with padding -->
          <div style="padding: 20px 24px 4px 24px;">
          <!-- Invoice summary -->
          <div class="swal-payment-summary" style="background: linear-gradient(135deg, #e3f2fd 0%, #f3e5f5 100%); border-radius: 10px; padding: 16px; margin-bottom: 18px; border: 1px solid #bbdefb;">
            <div style="display: flex; justify-content: space-between; margin-bottom: 8px; align-items: center;">
              <span style="color: #5c6bc0; font-weight: 500;">📄 Factura</span>
              <strong style="color: #1a237e; font-size: 15px;">${escapeHtml(factura.numero)}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 8px; align-items: center;">
              <span style="color: #5c6bc0; font-weight: 500;">🏢 Cliente</span>
              <strong style="color: #1a237e;">${escapeHtml(factura.cliente)}</strong>
            </div>
            <div style="display: flex; justify-content: space-between; margin-bottom: 6px; align-items: center;">
              <span style="color: #5c6bc0; font-weight: 500;">💰 Valor base</span>
              <span style="color: #1a237e; font-weight: 600;">$${Number(factura.total || 0).toLocaleString('es-CO')}</span>
            </div>
            ${lateFee > 0 ? `
            <div style="display: flex; justify-content: space-between; align-items: center; background: #fff3e0; padding: 6px 10px; border-radius: 6px; margin: 6px 0;">
              <span style="color: #e65100; font-weight: 500;">⚠️ Interés de mora</span>
              <span style="color: #e65100; font-weight: 700;">$${Number(lateFee).toLocaleString('es-CO')}</span>
            </div>` : ''}
            <div style="border-top: 2px dashed #90caf9; margin: 10px 0; padding-top: 10px; display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 6px;">
              <span style="color: #0d1b4a; font-weight: 700; font-size: 15px;">Total sugerido</span>
              <span style="color: #0d1b4a; font-weight: 800; font-size: 18px; background: linear-gradient(135deg, #e8eaf6, #c5cae9); padding: 5px 14px; border-radius: 6px; border: 1px solid #7986cb;">$${Number(suggestedTotal).toLocaleString('es-CO')}</span>
            </div>
          </div>

          <!-- Form fields -->
          <div class="swal-payment-grid" style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 16px;">
            <div>
              <label style="display: block; margin-bottom: 6px; font-weight: 600; color: #37474f; font-size: 13px;">📅 Fecha de pago <span style="color: #e53935;">*</span></label>
              <input type="date" id="swal-payment-date" value="${hoyLocal()}" style="width: 100%; padding: 10px 12px; border: 2px solid #e0e0e0; border-radius: 8px; font-size: 14px; transition: border-color 0.2s; outline: none; box-sizing: border-box;" onfocus="this.style.borderColor='#5c6bc0'" onblur="this.style.borderColor='#e0e0e0'">
            </div>
            <div>
              <label style="display: block; margin-bottom: 6px; font-weight: 600; color: #37474f; font-size: 13px;">💵 Valor pagado</label>
              <input type="number" id="swal-paid-amount" value="${suggestedTotal}" readonly title="El pago es por el total de la factura" style="width: 100%; padding: 10px 12px; border: 2px solid #e0e0e0; border-radius: 8px; font-size: 14px; outline: none; box-sizing: border-box; background: #f1f5f9; color: #334155;">
            </div>
          </div>

          <!-- Voucher upload -->
          <div class="swal-payment-upload" style="background: linear-gradient(135deg, #e8f5e9 0%, #f1f8e9 100%); border: 2px dashed #66bb6a; border-radius: 10px; padding: 16px; text-align: center; transition: background 0.2s;">
            <div style="margin-bottom: 8px;">
              <svg width="32" height="32" fill="#43a047" viewBox="0 0 16 16">
                <path d="M.5 9.9a.5.5 0 0 1 .5.5v2.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-2.5a.5.5 0 0 1 1 0v2.5a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2v-2.5a.5.5 0 0 1 .5-.5"/>
                <path d="M7.646 1.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1-.708.708L8.5 2.707V11.5a.5.5 0 0 1-1 0V2.707L5.354 4.854a.5.5 0 1 1-.708-.708z"/>
              </svg>
            </div>
            <label style="display: block; margin-bottom: 8px; font-weight: 600; color: #2e7d32; font-size: 13px;">Comprobante de pago <span style="color: #e53935;">*</span></label>
            <input type="file" id="swal-voucher-file" accept=".pdf,.jpg,.jpeg,.png,.webp" style="width: 100%; padding: 8px; border: none; background: white; border-radius: 6px; font-size: 13px; cursor: pointer;">
            <small style="color: #558b2f; display: block; margin-top: 6px; font-size: 11px;">PDF, JPG, PNG, WEBP — Máx. 5 MB • <strong style="color: #c62828;">Obligatorio</strong></small>
          </div>

          <!-- Referencia del soporte: la lee el OCR de la foto; un mismo soporte no sirve para dos facturas -->
          <div style="margin: 14px 0 4px 0;">
            <label for="swal-payment-reference" style="display: block; margin-bottom: 6px; font-weight: 600; color: #37474f; font-size: 13px;">🔖 Número de referencia del comprobante <span style="color: #e53935;">*</span></label>
            <input type="text" id="swal-payment-reference" maxlength="100" autocomplete="off" placeholder="Ej.: M87214093" style="width: 100%; padding: 10px 12px; border: 2px solid #e0e0e0; border-radius: 8px; font-size: 14px; outline: none; box-sizing: border-box; text-transform: uppercase;">
            <small id="swal-payment-reference-note" style="display: block; margin-top: 6px; font-size: 12px; color: #475569;">Sube una foto del comprobante y la leemos por ti, o escríbela tal como aparece.</small>
          </div>
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: '✓ Reportar pago',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#2e7d32',
      cancelButtonColor: '#78909c',
      width: '520px',
      customClass: {
        popup: 'swal-payment-popup'
      },
      didOpen: () => this.prepararLecturaComprobante(factura, suggestedTotal),
      preConfirm: async () => {
        const paymentDate = (document.getElementById('swal-payment-date') as HTMLInputElement).value;
        const paymentReference = (document.getElementById('swal-payment-reference') as HTMLInputElement).value.trim();
        // El comprobante debe ser por el total de la factura (no se aceptan pagos divididos ni parciales)
        const paidAmount = Number(suggestedTotal);
        const fileInput = document.getElementById('swal-voucher-file') as HTMLInputElement;
        const voucherFile = fileInput.files?.[0] || null;

        if (!paymentDate) {
          Swal.showValidationMessage('La fecha de pago es obligatoria');
          return false;
        }
        if (!paidAmount || paidAmount <= 0) {
          Swal.showValidationMessage('El valor pagado debe ser mayor a 0');
          return false;
        }
        if (!voucherFile) {
          Swal.showValidationMessage('El comprobante de pago es obligatorio');
          return false;
        }
        if (voucherFile.size > 5 * 1024 * 1024) {
          Swal.showValidationMessage('El archivo no puede superar 5 MB');
          return false;
        }
        if (this.lecturaComprobante?.file === voucherFile && this.lecturaComprobante.leyendo) {
          Swal.showValidationMessage('Espera un momento: estamos leyendo el comprobante');
          return false;
        }
        if (this.lecturaComprobante?.file === voucherFile && !amountMatches(this.lecturaComprobante.amounts, paidAmount)) {
          Swal.showValidationMessage(
            `El comprobante dice $${Math.max(...this.lecturaComprobante.amounts).toLocaleString('es-CO')} y la factura es de $${paidAmount.toLocaleString('es-CO')}. ` +
            'El pago debe ser por el valor total de la factura; si el valor sí es el correcto, sube una foto más clara del comprobante.');
          return false;
        }
        if (paymentReference.replace(/[^A-Za-z0-9]/g, '').length < 4) {
          Swal.showValidationMessage('Escribe el número de referencia del comprobante');
          return false;
        }
        // Un mismo soporte no sirve para pagar dos facturas (el servidor también lo valida)
        const uso = await firstValueFrom(this.factonetService.checkPaymentReference(factura.id, paymentReference)).catch(() => null);
        if (uso?.used) {
          Swal.showValidationMessage(uso.message || 'Este soporte de pago ya se usó en otra factura.');
          return false;
        }

        return { paymentDate, paidAmount, voucherFile, paymentReference };
      }
    }).then((result) => {
      if (result.isConfirmed && result.value) {
        const { paymentDate, paidAmount, voucherFile, paymentReference } = result.value;

        this.factonetService.registerPayment(factura.id, paymentDate, paidAmount, voucherFile, paymentReference).subscribe({
          next: () => {
            Swal.fire({
              icon: 'success',
              title: 'Pago reportado',
              html: `
                <div style="font-size: 14px; text-align: center;">
                  <div style="background: linear-gradient(135deg, #e8f5e9, #c8e6c9); border-radius: 10px; padding: 16px; margin-bottom: 12px;">
                    <p style="margin: 0 0 6px 0; color: #2e7d32; font-weight: 600;">Factura <strong>${escapeHtml(factura.numero)}</strong></p>
                    <p style="margin: 0 0 6px 0; color: #1b5e20;">Valor: <strong>$${paidAmount.toLocaleString('es-CO')}</strong></p>
                    <p style="margin: 0; color: #1b5e20;">Fecha: <strong>${escapeHtml(paymentDate)}</strong></p>
                  </div>
                  <div style="background: #e3f2fd; padding: 10px 16px; border-radius: 8px; border-left: 4px solid #1976d2;">
                    <p style="margin: 0; color: #1565c0; font-size: 12px;">⏳ <em>Pendiente de verificación por el administrador.</em></p>
                  </div>
                </div>
              `,
              confirmButtonColor: '#1a237e',
              timer: 5000,
              showConfirmButton: true,
            });
            this.loadFacturas();
            this.invoiceRefreshService.triggerRefresh();
          },
          error: (error) => {
            Swal.fire({
              icon: error?.status === 409 ? 'warning' : 'error',
              title: error?.status === 409 ? 'Soporte de pago ya usado' : 'No se pudo reportar el pago',
              text: mensajeError(error, 'No se pudo registrar el pago'),
              confirmButtonColor: '#0d6efd',
            });
          }
        });
      }
    });
  }

  /**
   * En el formulario de reporte: al elegir la foto del comprobante se lee la
   * referencia (OCR en el navegador; la imagen no sale del equipo) y se avisa
   * si ese soporte ya se usó en otra factura. Los PDF no se leen.
   */
  /** Lo que leyó el OCR de la foto elegida en "Reportar pago" (valores en pesos). */
  private lecturaComprobante: { file: File; leyendo: boolean; amounts: number[] } | null = null;

  private prepararLecturaComprobante(factura: Factura, total: number): void {
    this.lecturaComprobante = null;
    const archivo = document.getElementById('swal-voucher-file') as HTMLInputElement | null;
    const referencia = document.getElementById('swal-payment-reference') as HTMLInputElement | null;
    const nota = document.getElementById('swal-payment-reference-note') as HTMLElement | null;
    if (!archivo || !referencia || !nota) return;

    const avisar = (texto: string, color = '#475569') => { nota.textContent = texto; nota.style.color = color; };
    const revisar = async () => {
      const ref = referencia.value.trim();
      referencia.style.borderColor = '#e0e0e0';
      if (ref.replace(/[^A-Za-z0-9]/g, '').length < 4) return;
      const uso = await firstValueFrom(this.factonetService.checkPaymentReference(factura.id, ref)).catch(() => null);
      if (referencia.value.trim() !== ref) return;
      if (uso?.used) {
        referencia.style.borderColor = '#c62828';
        avisar(`⚠ ${uso.message || 'Este soporte de pago ya se usó en otra factura.'}`, '#b91c1c');
      }
    };
    referencia.addEventListener('blur', revisar);

    archivo.addEventListener('change', async () => {
      const file = archivo.files?.[0];
      this.lecturaComprobante = null;
      if (!file) return;
      if (!file.type.startsWith('image/')) {
        avisar('Escribe la referencia tal como aparece en el comprobante.');
        return;
      }
      avisar('Leyendo el comprobante…');
      const lectura = { file, leyendo: true, amounts: [] as number[] };
      this.lecturaComprobante = lectura;
      try {
        const { reference, amounts } = await readPaymentProof(file);
        lectura.amounts = amounts;
        if (archivo.files?.[0] !== file) return; // cambiaron la foto mientras se leía
        let texto: string;
        if (reference && !referencia.value.trim()) {
          referencia.value = reference;
          texto = 'Leímos la referencia del comprobante: revisa que esté bien.';
        } else if (reference) {
          texto = `El comprobante dice ${reference}: revisa que coincida con la que escribiste.`;
        } else {
          texto = 'No pudimos leer la referencia: escríbela tal como aparece en el comprobante.';
        }
        if (!amountMatches(amounts, total)) {
          avisar(`${texto} ⚠ El comprobante dice $${Math.max(...amounts).toLocaleString('es-CO')} y la factura es de $${Number(total).toLocaleString('es-CO')}: el pago debe ser por el total.`, '#b91c1c');
        } else {
          avisar(texto);
        }
        await revisar();
      } catch {
        avisar('Escribe la referencia tal como aparece en el comprobante.');
      } finally {
        lectura.leyendo = false;
      }
    });
  }

  /**
   * View or download the payment voucher for a paid/reported invoice.
   * Admin (adminFactonet) sees approve/reject buttons for Payment Reported invoices.
   */
  viewPaymentVoucher(factura: Factura) {
    this.factonetService.getPaymentVoucher(factura.id).subscribe({
      next: (data) => {
        if (!data.voucherUrl) {
          Swal.fire({
            icon: 'info',
            title: 'Sin comprobante',
            text: `La factura ${factura.numero} no tiene comprobante de pago adjunto.`,
            confirmButtonColor: '#0d6efd',
          });
          return;
        }

        const voucherUrl = data.voucherUrl;
        const isPdf = voucherUrl.toLowerCase().includes('.pdf') || voucherUrl.toLowerCase().includes('/raw/');
        const isAdmin = this.userRol === 'adminFactonet';
        const isPendingVerification = factura.estado === 'Payment Reported';

        // Build download URL - for Cloudinary raw files, direct URL works
        const downloadUrl = voucherUrl;
        
        Swal.fire({
          title: 'Comprobante de pago',
          html: `
            <div style="text-align: left; font-size: 14px;">
              <div style="margin-bottom: 12px; padding: 12px; background: linear-gradient(135deg, #e3f2fd 0%, #ede7f6 100%); border-radius: 8px; border: 1px solid #bbdefb;">
                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                  <span style="color: #5c6bc0;">Factura:</span>
                  <strong style="color: #1a237e;">${escapeHtml(factura.numero)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                  <span style="color: #5c6bc0;">Cliente:</span>
                  <strong style="color: #1a237e;">${escapeHtml(factura.cliente)}</strong>
                </div>
                <div style="display: flex; justify-content: space-between; margin-bottom: 6px;">
                  <span style="color: #5c6bc0;">Valor pagado:</span>
                  <strong style="color: #1b5e20;">$${Number(data.paidAmount || 0).toLocaleString('es-CO')}</strong>
                </div>
                <div style="display: flex; justify-content: space-between;">
                  <span style="color: #5c6bc0;">Fecha de pago:</span>
                  <strong style="color: #1a237e;">${data.paymentDate ? new Date(data.paymentDate + 'T12:00:00').toLocaleDateString('es-CO', { year: 'numeric', month: 'short', day: 'numeric' }) : 'N/A'}</strong>
                </div>
                ${isPendingVerification ? `
                <div style="margin-top: 10px; padding: 8px 12px; background: linear-gradient(135deg, #fff8e1, #fff3e0); border-radius: 6px; color: #e65100; font-weight: 600; text-align: center; border: 1px solid #ffcc80;">
                  ⏳ Pendiente de verificación
                </div>` : ''}
              </div>
              ${!isPdf ? `
                <div style="text-align: center; margin: 16px 0;">
                  <img src="${escapeHtml(voucherUrl)}" alt="Comprobante de pago" style="max-width: 100%; max-height: 400px; border-radius: 8px; border: 1px solid #dee2e6; box-shadow: 0 2px 8px rgba(0,0,0,0.1);">
                </div>
              ` : `
                <div style="text-align: center; margin: 16px 0; padding: 24px; background: linear-gradient(135deg, #e8f5e9, #c8e6c9); border-radius: 10px;">
                  <svg width="48" height="48" fill="#2e7d32" viewBox="0 0 16 16">
                    <path d="M14 14V4.5L9.5 0H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2M9.5 3A1.5 1.5 0 0 0 11 4.5h2V14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1h5.5z"/>
                  </svg>
                  <p style="margin-top: 8px; color: #2e7d32; font-weight: 600;">Documento PDF adjunto</p>
                </div>
              `}
              <div style="display: flex; gap: 8px; justify-content: center; margin-top: 12px;">
                <a href="${escapeHtml(voucherUrl)}" target="_blank" rel="noopener" style="padding: 8px 18px; text-decoration: none; border-radius: 6px; background: #e3f2fd; color: #1565c0; font-size: 13px; font-weight: 500;">
                  🔍 Ver en pantalla completa
                </a>
                <a href="${escapeHtml(downloadUrl)}" target="_blank" rel="noopener" style="padding: 8px 18px; text-decoration: none; border-radius: 6px; background: #e8f5e9; color: #2e7d32; font-size: 13px; font-weight: 500;">
                  ⬇️ Descargar
                </a>
              </div>
            </div>
          `,
          width: '550px',
          showConfirmButton: isAdmin && isPendingVerification,
          confirmButtonText: '✓ Aprobar pago',
          confirmButtonColor: '#2e7d32',
          showDenyButton: isAdmin && isPendingVerification,
          denyButtonText: '✗ Rechazar pago',
          denyButtonColor: '#c62828',
          showCancelButton: true,
          cancelButtonText: 'Cerrar',
        }).then((result) => {
          if (result.isConfirmed) {
            this.confirmPayment(factura);
          } else if (result.isDenied) {
            this.rejectPayment(factura);
          }
        });
      },
      error: (error) => {
        Swal.fire({
          icon: 'error',
          title: 'Error',
          text: mensajeError(error, 'No se pudo obtener el comprobante de pago.'),
          confirmButtonColor: '#0d6efd',
        });
      }
    });
  }

  /**
   * Admin approves the payment after verifying the voucher
   */
  private confirmPayment(factura: Factura) {
    Swal.fire({
      title: '¿Confirmar el pago?',
      html: `<p>¿Aprobar el pago de la factura <strong>${escapeHtml(factura.numero)}</strong>?</p><p>La factura quedará <strong>Pagada</strong>.</p>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, aprobar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#2e7d32',
    }).then((result) => {
      if (result.isConfirmed) {
        this.factonetService.confirmPayment(factura.id).subscribe({
          next: () => {
            Swal.fire({
              icon: 'success',
              title: 'Pago aprobado',
              text: `La factura ${factura.numero} quedó pagada.`,
              confirmButtonColor: '#1a237e',
              timer: 3000,
            });
            this.loadFacturas();
            this.invoiceRefreshService.triggerRefresh();
          },
          error: (error) => {
            Swal.fire({
              icon: 'error',
              title: 'Error',
              text: mensajeError(error, 'No se pudo confirmar el pago.'),
              confirmButtonColor: '#0d6efd',
            });
          }
        });
      }
    });
  }

  /**
   * Admin rejects the payment — prompts for a reason
   */
  private rejectPayment(factura: Factura) {
    Swal.fire({
      title: 'Rechazar pago',
      html: `<p>¿Rechazar el pago de la factura <strong>${escapeHtml(factura.numero)}</strong>?</p><p>La factura vuelve a <strong>Emitida</strong> y el cliente podrá intentarlo de nuevo.</p>`,
      input: 'textarea',
      inputLabel: 'Motivo del rechazo (opcional)',
      inputPlaceholder: 'Ej.: el comprobante no coincide, el valor es incorrecto…',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Rechazar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#c62828',
    }).then((result) => {
      if (result.isConfirmed) {
        const reason = result.value || '';
        this.factonetService.rejectPayment(factura.id, reason).subscribe({
          next: () => {
            Swal.fire({
              icon: 'info',
              title: 'Pago rechazado',
              text: `Se rechazó el pago de la factura ${factura.numero}.`,
              confirmButtonColor: '#1a237e',
              timer: 3000,
            });
            this.loadFacturas();
            this.invoiceRefreshService.triggerRefresh();
          },
          error: (error) => {
            Swal.fire({
              icon: 'error',
              title: 'Error',
              text: mensajeError(error, 'No se pudo rechazar el pago.'),
              confirmButtonColor: '#0d6efd',
            });
          }
        });
      }
    });
  }

  /**
   * Checks if any invoice has a rejection reason and shows notification to the client
   */
  private checkRejectedPayments() {
    const rejectedInvoices = this.facturas.filter(f => f.rejectionReason);
    if (rejectedInvoices.length > 0) {
      const invoiceList = rejectedInvoices.map(f => 
        `<div style="background: #fff3e0; border-left: 4px solid #e65100; padding: 10px 14px; border-radius: 6px; margin-bottom: 8px; text-align: left;">
          <strong style="color: #e65100;">${escapeHtml(f.numero)}</strong>
          <p style="margin: 4px 0 0 0; color: #bf360c; font-size: 13px;">${escapeHtml(f.rejectionReason)}</p>
        </div>`
      ).join('');

      Swal.fire({
        icon: 'warning',
        title: 'Pago rechazado',
        html: `
          <div style="font-size: 14px;">
            <p style="color: #333; margin-bottom: 12px;">Se rechazó el pago de las siguientes facturas. Reporta de nuevo el pago con un comprobante válido.</p>
            ${invoiceList}
          </div>
        `,
        confirmButtonText: 'Entendido',
        confirmButtonColor: '#1a237e',
        width: '500px',
      });
    }
  }

  showToast(message: string, type: 'success' | 'warning' | 'danger' | 'primary', alertType: 'A' | 'B', container: 0 | 1) {
    const notification: NotificationItem = { title: message, type, alertType, container, visible: true };
    this.notifications.push(notification);
    this.cdr.detectChanges();

    if (alertType === 'A') {
      setTimeout(() => {
        const index = this.notifications.indexOf(notification);
        if (index > -1) this.notifications[index].visible = false;
        this.cdr.detectChanges();
      }, 4000);
    }
  }
}