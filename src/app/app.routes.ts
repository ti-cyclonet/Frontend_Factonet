import { isAccountingRole, isCollectionsRole } from './shared/utils/roles';
import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { provideRouter } from '@angular/router';

// Asegúrate de que ROOT_INVOICES y ROOT_CONTRACTS estén definidos en './config/config'
import { ROOT_CONFIGURATION, ROOT_LOGIN, ROOT_REGISTER, ROOT_HOME, ROOT_INVOICES, ROOT_CONTRACTS, ROOT_PARAMETROS, ROOT_PARAMETROS_FACTURAS, ROOT_REPORTES, ROOT_CONTABILIDAD, ROOT_COBRANZA, ROOT_MIS_COMISIONES } from './config/config';
import { AuthGuard } from './shared/guards/auth.guard';
import { ActivePeriodGuard } from './shared/guards/active-period.guard';

import LayoutComponent from './shared/components/layout/layout.component';

import { HomeComponent } from './feature/home/home.component';
import { FacturasComponent } from './feature/facturas/facturas.component'; 
import { ContratosComponent } from './feature/contratos/contratos.component';
import { ReportesComponent } from './feature/reportes/reportes.component';
import { ContabilidadComponent } from './feature/contabilidad/contabilidad.component';
import { CobranzaComponent } from './feature/cobranza/cobranza.component';
import { SetupComponent } from './feature/setup/setup.component';
import { MisComisionesComponent } from './feature/mis-comisiones/mis-comisiones.component';
import { PARTNER_ROLE } from './shared/utils/roles';
import { LoginComponent } from './shared/components/login/login.component';
import { ResetPasswordComponent } from './shared/components/reset-password/reset-password.component';
import { RegisterComponent } from './shared/components/register/register.component';

export const routes: Routes = [
    { path: ROOT_LOGIN, component: LoginComponent },
    // Enlace del correo de "¿Olvidaste tu contraseña?" (Authoriza)
    { path: 'reset-password', component: ResetPasswordComponent },
    { path: ROOT_REGISTER, component: RegisterComponent },
    {
        path: '',
        component: LayoutComponent,
        canActivate: [AuthGuard],
        children: [
    // RUTAS DE FUNCIONALIDAD PRINCIPAL
    { path: ROOT_HOME, component: HomeComponent },
    { path: ROOT_CONTRACTS, component: ContratosComponent, canActivate: [ActivePeriodGuard] },
    { path: ROOT_INVOICES, component: FacturasComponent, canActivate: [ActivePeriodGuard] },
    { path: ROOT_REPORTES, component: ReportesComponent },
    { path: ROOT_CONTABILIDAD, component: ContabilidadComponent, canActivate: [() => isAccountingRole(sessionStorage.getItem('user_rol')) || inject(Router).createUrlTree(['/' + ROOT_HOME])] },
    { path: ROOT_COBRANZA, component: CobranzaComponent, canActivate: [() => isCollectionsRole(sessionStorage.getItem('user_rol')) || inject(Router).createUrlTree(['/' + ROOT_HOME])] },
    // Portal del socio comercial: sus clientes y sus comisiones
    { path: ROOT_MIS_COMISIONES, component: MisComisionesComponent, canActivate: [() => sessionStorage.getItem('user_rol') === PARTNER_ROLE || inject(Router).createUrlTree(['/' + ROOT_HOME])] },
    
    // RUTAS DE CONFIGURACIÓN
    // Configuración de FactoNet (numeración de facturas): solo el administrador
    { path: ROOT_CONFIGURATION, component: SetupComponent, canActivate: [() => sessionStorage.getItem('user_rol') === 'adminFactonet' || inject(Router).createUrlTree(['/' + ROOT_HOME])] },
    // Periodos y Parámetros viven ahora en Configuración; las rutas viejas llevan a su pestaña
    { path: ROOT_PARAMETROS, redirectTo: '/' + ROOT_CONFIGURATION + '?tab=periodos', pathMatch: 'full' },
    { path: ROOT_PARAMETROS_FACTURAS, redirectTo: '/' + ROOT_CONFIGURATION + '?tab=parametros', pathMatch: 'full' },
    
    // REDIRECCIÓN POR DEFECTO: Apunta a Home
    { path: '', redirectTo: ROOT_HOME, pathMatch: 'full' }
]

    },
    {
        path: '**',
        redirectTo: ROOT_HOME // Redirige cualquier cosa desconocida a Home
    }
];

export const appRouting = provideRouter(routes);
