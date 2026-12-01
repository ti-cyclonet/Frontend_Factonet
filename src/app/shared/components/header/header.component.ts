import { Component, Input, OnInit, OnDestroy, HostListener } from '@angular/core';
import { EsLabelPipe } from '../../pipes/es-label.pipe';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';
import { OptionMenu } from '../../model/option_menu';
import { AuthService } from '../../services/auth/auth.service';
import { UserDataService, UserData } from '../../services/user/user-data.service';
import { DashboardService, DashboardMetrics } from '../../services/dashboard/dashboard.service';
import { FactonetService } from '../../services/factonet/factonet.service';
import { NavbarComponent } from '../navbar/navbar.component';
import { InvoiceRefreshService } from '../../services/invoice-refresh.service';
import { ChangePasswordComponent } from '../change-password/change-password.component';
import { HttpClient } from '@angular/common/http';
import { environment } from '../../../../environments/environment';
import { Subscription } from 'rxjs'; 

@Component({
  selector: 'app-header',
  standalone: true,
  imports: [EsLabelPipe, 
    CommonModule,
    RouterModule,
    NavbarComponent,
    ChangePasswordComponent
  ],
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.css']
})
export class HeaderComponent implements OnInit, OnDestroy {
  isMobile: boolean = false;
  dropdownOpen: boolean = false;
  userDropdownOpen: boolean = false;
  private resizeListener: any;
  private refreshSubscription: Subscription = new Subscription();
  window = window;

  @Input() optionsMenu: OptionMenu[] = []; 
  
  // PROPIEDADES 
  nombreApp: string = 'FactoNET'; 
  userImage: string | undefined = undefined;
  userRolDescription: string = '';
  userEmail: string = '';
  forcedPasswordChange: boolean = false;
  notifications: Array<{
    title: string;
    type: 'success' | 'warning' | 'danger' | 'primary';
    container: 0 | 1;
    visible: boolean;
  }> = []; 
    
  // Propiedades originales
  userName: string = ''; 
  userRole: string = ''; 
  selectedClientName: string = '';
  packageName: string = '';

  // Controla la visibilidad de la caja de herramientas deslizable
  showToolbox: boolean = false;
  
  // Facturas pendientes para móvil
  pendingInvoices: number = 0; 
  uploadingAvatar: boolean = false;

  constructor(
    private router: Router,
    private authService: AuthService,
    private userDataService: UserDataService,
    private dashboardService: DashboardService,
    private factonetService: FactonetService,
    private invoiceRefreshService: InvoiceRefreshService,
    private http: HttpClient
  ) { }

  triggerAvatarInput(): void {
    document.getElementById('avatarFileInput')?.click();
  }

  /**
   * Sube la foto de perfil al endpoint CENTRAL de Authoriza (avatar compartido
   * por todas las apps). El interceptor agrega el Bearer. Base normalizada
   * (quita '/auth' final de prod) para construir '.../api/users/me/avatar'.
   */
  onAvatarSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    const base = environment.BASE_URL_AUTHORIZA.replace(/\/auth\/?$/, '');
    const form = new FormData();
    form.append('file', file);
    this.uploadingAvatar = true;
    this.http.post<{ url: string }>(`${base}/users/me/avatar`, form).subscribe({
      next: (res) => {
        this.uploadingAvatar = false;
        if (res?.url) {
          this.userImage = res.url;
          sessionStorage.setItem('user_image', res.url);
          // Refrescar el header vía el stream reactivo.
          const current = this.userDataService.getCurrentUser();
          if (current) this.userDataService.updateUserData({ ...current, image: res.url });
        }
      },
      error: () => {
        this.uploadingAvatar = false;
      },
    });
  }

  ngOnInit(): void {
    this.checkScreenSize();
    this.loadUserData();
    this.loadNotifications();
    this.loadPendingInvoices();

    this.resizeListener = this.checkScreenSize.bind(this);
    window.addEventListener('resize', this.resizeListener);

    // Suscribirse al servicio de refresh
    this.refreshSubscription = this.invoiceRefreshService.refresh$.subscribe(() => {
      this.loadPendingInvoices();
    });
  }

  ngOnDestroy(): void {
    window.removeEventListener('resize', this.resizeListener);
    this.refreshSubscription.unsubscribe();
  }

  checkScreenSize() {
    this.isMobile = window.innerWidth < 768; // o el breakpoint que prefieras
    if (!this.isMobile) {
      this.dropdownOpen = false; // cerrar dropdown si no es móvil
    }  
  }

  get mobileNotifications() {
    return this.notifications.filter(n => n.container === 0);
  }

  toggleDropdown() {
    this.dropdownOpen = !this.dropdownOpen;
  }

  toggleUserDropdown(event: Event) {
    event.preventDefault();
    this.userDropdownOpen = !this.userDropdownOpen;
  }
  

  
  loadPendingInvoices(): void {
    this.factonetService.getInvoices().subscribe({
      next: (facturas) => {
        this.pendingInvoices = facturas.filter(f => f.estado === 'Pendiente').length;
      },
      error: (error) => {

        this.pendingInvoices = 0;
      }
    });
  }

  // Método público para refrescar desde otros componentes
  refreshPendingInvoices(): void {
    this.loadPendingInvoices();
  }
  // <-- PÉGALO AQUÍ
  @HostListener('document:click', ['$event'])
  onClickOutside(event: Event) {
    const target = event.target as HTMLElement;

    if (
      !target.closest('.notification-bell') &&
      !target.closest('.notifications-menu')
    ) {
      this.dropdownOpen = false;
    }

    if (
      !target.closest('.profile-toggle') &&
      !target.closest('.dropdown-menu')
    ) {
      this.userDropdownOpen = false;
    }
  }

  
  logout() { 
    this.authService.logout();
  }

  /**
   * El avatar de sessionStorage viene del login y no se entera si la foto se
   * cambió en otra app: se consulta la vigente en Authoriza al cargar y al
   * volver a la pestaña.
   */
  @HostListener('window:focus')
  refreshAvatar(): void {
    if (typeof window === 'undefined' || !sessionStorage.getItem('user_email')) return;
    const base = environment.BASE_URL_AUTHORIZA.replace(/\/auth\/?$/, '');
    this.http.get<{ url: string | null }>(`${base}/users/me/avatar`).subscribe({
      next: (res) => {
        if (!res?.url || res.url === this.userImage) return;
        this.userImage = res.url;
        sessionStorage.setItem('user_image', res.url);
        const current = this.userDataService.getCurrentUser();
        if (current) this.userDataService.updateUserData({ ...current, image: res.url });
      },
      error: () => { /* se conserva el avatar del login */ },
    });
  }

  removeNotification(index: number) {
    this.notifications.splice(index, 1);
  }

  loadUserData(): void {
    // Cargar datos inmediatamente desde sessionStorage
    this.loadUserFromSession();
    this.refreshAvatar();
    
    // Suscribirse a cambios futuros
    this.userDataService.userData$.subscribe((userData: UserData | null) => {
      if (userData) {
        this.userName = userData.name;
        this.userEmail = userData.email;
        this.userRolDescription = userData.rolDescription;
        this.userRole = userData.rol;
        this.userImage = userData.image;
      } else {
        this.loadUserFromSession();
      }
    });
  }

  private loadUserFromSession(): void {
    if (typeof window !== 'undefined') {
      // Construir el nombre igual que en Authoriza
      const firstName = sessionStorage.getItem('user_firstName');
      const secondName = sessionStorage.getItem('user_secondName');
      const lastName = sessionStorage.getItem('user_lastName');
      const businessName = sessionStorage.getItem('user_businessName');
      const userName = sessionStorage.getItem('user_name');
      const userEmail = sessionStorage.getItem('user_email');
      
      // Si user_name es igual al email o contiene @, no lo usamos
      const fallbackName = (userName && userName !== userEmail && !userName.includes('@')) ? userName : 'Usuario';
      
      // Concatenar nombre y apellido si llegan
      const fullName = [firstName, secondName, lastName].filter(Boolean).join(' ');
      
      this.userName = businessName
        ? businessName
        : fullName || fallbackName;
      
      this.userEmail = userEmail || '';
      this.userRolDescription = sessionStorage.getItem('user_rolDescription') || sessionStorage.getItem('user_rol') || 'Usuario';
      this.userRole = sessionStorage.getItem('user_rol') || 'Usuario';
      this.userImage = sessionStorage.getItem('user_image') || undefined;
      
      // Nombre del cliente/tenant seleccionado (diferente del usuario logueado)
      this.selectedClientName = sessionStorage.getItem('selected_client_name') || '';
      this.packageName = sessionStorage.getItem('selected_package_name') || '';

      // Obligar el cambio de contraseña temporal (asignada en registro/creación
      // de usuario) antes de dejar usar el resto de la aplicación.
      if (sessionStorage.getItem('must_change_password') === 'true' && !this.forcedPasswordChange) {
        this.forcedPasswordChange = true;
        setTimeout(() => this.openChangePasswordModal(true), 0);
      }
    }
  }

  loadNotifications(): void {
    this.dashboardService.getDashboardMetrics().subscribe({
      next: (metrics: DashboardMetrics) => {
        this.notifications = [];
        if (metrics.pendingInvoices > 0) {
          this.notifications.push({ container: 0, title: `${metrics.pendingInvoices} factura(s) pendiente(s)`, type: 'warning', visible: true });
        }
        if (metrics.paidInvoices > 0) {
          this.notifications.push({ container: 0, title: `${metrics.paidInvoices} factura(s) pagada(s)`, type: 'success', visible: true });
        }
      },
      error: (error) => {
        this.notifications = [];
      }
    });

    // Check contracts pending admin signature (only for adminFactonet)
    const userRol = sessionStorage.getItem('user_rol');
    if (userRol === 'adminFactonet') {
      this.factonetService.getContracts().subscribe({
        next: (contracts) => {
          const pendingSignature = contracts.filter(
            (c: any) => c.clientSignedAt && !c.adminSignedAt && c.status !== 'ACTIVE'
          );
          if (pendingSignature.length > 0) {
            this.notifications.push({
              container: 0,
              title: `${pendingSignature.length} contrato${pendingSignature.length > 1 ? 's' : ''} pendiente${pendingSignature.length > 1 ? 's' : ''} de tu firma`,
              type: 'primary',
              visible: true
            });
          }
        },
        error: () => {}
      });
    }
  }

  toggleToolbox(event: Event) {
    event.preventDefault();

    // Solo en mobile controlamos con click
    if (this.isMobile) {
      this.showToolbox = !this.showToolbox;
    }

    // En desktop NO hacemos nada porque funciona con hover
  }

  // Métodos de herramientas del desplegable
  openCalculator() {
    // Funcionalidad de calculadora
  }
  
  openSettings() {
    // Funcionalidad de configuración
  }

  async openChangePasswordModal(forced: boolean = false): Promise<void> {
    // Cerrar el dropdown de usuario antes de abrir el modal
    this.userDropdownOpen = false;

    if (typeof window !== 'undefined') {
      const modalElement = document.getElementById('changePasswordModal');
      if (modalElement) {
        const bootstrap = await import('bootstrap');
        const modal = bootstrap.Modal.getOrCreateInstance(
          modalElement,
          forced ? { backdrop: 'static', keyboard: false } : {}
        );

        // Limpiar estado cuando se cierre el modal (solo si no es forzado;
        // si es forzado el usuario no puede cerrarlo hasta cambiar la clave)
        modalElement.addEventListener('hidden.bs.modal', () => {
          document.body.classList.remove('modal-open');
          const backdrop = document.querySelector('.modal-backdrop');
          if (backdrop) {
            backdrop.remove();
          }
        }, { once: true });

        modal.show();
      }
    }
  }

  /** Se dispara cuando el usuario cambia su contraseña exitosamente. */
  async onPasswordChanged(): Promise<void> {
    if (typeof window === 'undefined') return;
    const modalElement = document.getElementById('changePasswordModal');
    if (modalElement) {
      const bootstrap = await import('bootstrap');
      const instance = bootstrap.Modal.getInstance(modalElement);
      instance?.hide();
      // Sin esto, la instancia queda "pegada" con backdrop estatico y sin
      // teclado (config forzada) para futuras aperturas voluntarias.
      instance?.dispose();
    }
    this.forcedPasswordChange = false;
  }

  trackByOptionId(index: number, option: OptionMenu): string {
    return option.id || index.toString();
  }
  
  getSelectedMenuDescription(): string {
    // Sin ?parámetros ni #: Configuración usa ?tab=... y el título quedaba vacío
    const currentUrl = this.router.url.split(/[?#]/)[0];
    const selectedOption = this.optionsMenu.find(option => option.url === currentUrl);
    return selectedOption?.description || selectedOption?.name || '';
  }
}
