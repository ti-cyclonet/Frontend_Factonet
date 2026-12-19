import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../../environments/environment';

@Injectable({
  providedIn: 'root'
})
export class FactonetService {
  private apiUrl = environment.BASE_URL_FACTONET;
  private authorizaUrl = environment.BASE_URL_AUTHORIZA;

  constructor(private http: HttpClient) {}

  private getHeaders(): HttpHeaders {
    const token = localStorage.getItem('authToken');
    return new HttpHeaders({
      'Authorization': `Bearer ${token}`
    });
  }

  getInvoices(): Observable<any[]> {
    // Asegurar que solo obtenemos facturas, no contratos
    return this.http.get<any[]>(`${this.apiUrl}/invoices`, { headers: this.getHeaders() });
  }
  /** Resumen del Dashboard (admin: todo el ecosistema; cliente: lo suyo). */
  getDashboardOverview(): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/dashboard/overview`);
  }


  getContracts(): Observable<any[]> {
    // Contratos vienen de FactoNet
    return this.http.get<any[]>(`${this.apiUrl}/contracts`, { headers: this.getHeaders() });
  }

  sweepInvoices(): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/invoices/sweep`, {}, { headers: this.getHeaders() });
  }

  updateContractStatus(contractId: string, status: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/contracts/${contractId}/status`, 
      { status }, 
      { headers: this.getHeaders() }
    );
  }

  signContract(contractId: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/contracts/${contractId}/sign`, 
      {}, 
      { headers: this.getHeaders() }
    );
  }

  signAsClient(contractId: string, signedBy: string): Observable<any> {
    return this.http.post<any>(`${this.authorizaUrl}/contracts/${contractId}/sign-client`,
      { signedBy },
      { headers: this.getHeaders() }
    );
  }

  signAsAdmin(contractId: string, signedBy: string): Observable<any> {
    return this.http.post<any>(`${this.authorizaUrl}/contracts/${contractId}/sign-admin`,
      { signedBy },
      { headers: this.getHeaders() }
    );
  }

  getSignatures(contractId: string): Observable<any> {
    return this.http.get<any>(`${this.authorizaUrl}/contracts/${contractId}/signatures`,
      { headers: this.getHeaders() }
    );
  }

  getContractPdfUrl(contractId: string): string {
    return `${this.authorizaUrl}/contracts/${contractId}/pdf/download`;
  }

  /** PDF del contrato con la sesión (Authoriza ya no lo entrega sin ella). */
  getContractPdf(contractId: string): Observable<Blob> {
    return this.http.get(this.getContractPdfUrl(contractId), { headers: this.getHeaders(), responseType: 'blob' });
  }

  issueContract(contractId: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/contracts/${contractId}/issue`, 
      {}, 
      { headers: this.getHeaders() }
    );
  }

  updateInvoiceStatus(invoiceId: number, status: string): Observable<any> {
    return this.http.patch<any>(`${this.apiUrl}/invoices/${invoiceId}/status`, 
      { status }, 
      { headers: this.getHeaders() }
    );
  }

  registerPayment(invoiceId: number, paymentDate: string, paidAmount: number, voucherFile?: File, paymentReference?: string): Observable<any> {
    const formData = new FormData();
    formData.append('paymentDate', paymentDate);
    formData.append('paidAmount', paidAmount.toString());
    if (paymentReference) {
      formData.append('paymentReference', paymentReference);
    }
    if (voucherFile) {
      formData.append('voucher', voucherFile);
    }

    const token = localStorage.getItem('authToken');
    const headers = new HttpHeaders({
      'Authorization': `Bearer ${token}`
    });

    return this.http.post<any>(`${this.apiUrl}/invoices/${invoiceId}/register-payment`,
      formData,
      { headers }
    );
  }

  /** ¿La referencia del soporte ya se usó en el pago de otra factura? */
  checkPaymentReference(invoiceId: number, ref: string): Observable<{ used: boolean; message: string | null }> {
    return this.http.get<any>(`${this.apiUrl}/invoices/${invoiceId}/payment-reference/check`, {
      headers: this.getHeaders(),
      params: { ref },
    });
  }

  getPaymentVoucher(invoiceId: number): Observable<any> {
    return this.http.get<any>(`${this.apiUrl}/invoices/${invoiceId}/voucher`, { headers: this.getHeaders() });
  }

  confirmPayment(invoiceId: number): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/invoices/${invoiceId}/confirm-payment`, {}, { headers: this.getHeaders() });
  }

  rejectPayment(invoiceId: number, reason?: string): Observable<any> {
    return this.http.post<any>(`${this.apiUrl}/invoices/${invoiceId}/reject-payment`, { reason }, { headers: this.getHeaders() });
  }

  // Pago en línea (Wompi). Apagado mientras el backend diga pasarelaActiva=false.
  getConfiguracionPagos(): Observable<{ pasarelaActiva: boolean; proveedor: string | null }> {
    return this.http.get<any>(`${this.apiUrl}/pagos/configuracion`, { headers: this.getHeaders() });
  }

  crearCheckout(invoiceId: number): Observable<{ url: string; referencia: string; montoEnCentavos: number; total: number }> {
    return this.http.post<any>(`${this.apiUrl}/pagos/facturas/${invoiceId}/checkout`, {}, { headers: this.getHeaders() });
  }

  verificarTransaccion(transaccionId: string): Observable<{ estado: string; facturaId?: number; motivo?: string; estadoWompi?: string }> {
    return this.http.get<any>(`${this.apiUrl}/pagos/wompi/transacciones/${encodeURIComponent(transaccionId)}`, { headers: this.getHeaders() });
  }

  // Métodos de Reportes
  getManagementIndicators(filters?: any): Observable<any> {
    let params = new HttpParams();
    if (filters?.startDate) params = params.set('startDate', filters.startDate);
    if (filters?.endDate) params = params.set('endDate', filters.endDate);
    if (filters?.contractId) params = params.set('contractId', filters.contractId);
    if (filters?.customerId) params = params.set('customerId', filters.customerId);
    
    return this.http.get<any>(`${this.apiUrl}/reports/management-indicators`, 
      { headers: this.getHeaders(), params }
    );
  }

  getClientsReport(filters?: any): Observable<any> {
    let params = new HttpParams();
    if (filters?.startDate) params = params.set('startDate', filters.startDate);
    if (filters?.endDate) params = params.set('endDate', filters.endDate);
    
    return this.http.get<any>(`${this.apiUrl}/reports/clients`, 
      { headers: this.getHeaders(), params }
    );
  }

  getContractsReport(filters?: any): Observable<any> {
    let params = new HttpParams();
    if (filters?.status) params = params.set('status', filters.status);
    if (filters?.customerId) params = params.set('customerId', filters.customerId);
    
    return this.http.get<any>(`${this.apiUrl}/reports/contracts`, 
      { headers: this.getHeaders(), params }
    );
  }

  getInvoicesReport(filters?: any): Observable<any> {
    let params = new HttpParams();
    if (filters?.startDate) params = params.set('startDate', filters.startDate);
    if (filters?.endDate) params = params.set('endDate', filters.endDate);
    if (filters?.contractId) params = params.set('contractId', filters.contractId);
    if (filters?.status) params = params.set('status', filters.status);
    
    return this.http.get<any>(`${this.apiUrl}/reports/invoices`, 
      { headers: this.getHeaders(), params }
    );
  }

  getProfitsReport(filters?: any): Observable<any> {
    let params = new HttpParams();
    if (filters?.startDate) params = params.set('startDate', filters.startDate);
    if (filters?.endDate) params = params.set('endDate', filters.endDate);
    if (filters?.contractId) params = params.set('contractId', filters.contractId);
    
    return this.http.get<any>(`${this.apiUrl}/reports/profits`, 
      { headers: this.getHeaders(), params }
    );
  }

  getTaxesReport(filters?: any): Observable<any> {
    let params = new HttpParams();
    if (filters?.startDate) params = params.set('startDate', filters.startDate);
    if (filters?.endDate) params = params.set('endDate', filters.endDate);
    
    return this.http.get<any>(`${this.apiUrl}/reports/taxes`, 
      { headers: this.getHeaders(), params }
    );
  }

  getGlobalParametersReport(filters?: any): Observable<any> {
    let params = new HttpParams();
    if (filters?.startDate) params = params.set('startDate', filters.startDate);
    if (filters?.endDate) params = params.set('endDate', filters.endDate);
    
    return this.http.get<any>(`${this.apiUrl}/reports/global-parameters`, 
      { headers: this.getHeaders(), params }
    );
  }
}