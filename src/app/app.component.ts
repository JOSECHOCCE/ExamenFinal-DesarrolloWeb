import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { AuthService } from './auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, FormsModule, MatButtonModule, MatFormFieldModule, MatInputModule],
  template: `
    <a href="#main-content" class="skip-link">Saltar al contenido</a>
    <aside class="sidebar"><a class="brand" routerLink="/catalogo" aria-label="FarmaStock inicio"><span class="brand-mark" aria-hidden="true">✚</span><span>Farma<span class="brand-light">Stock</span><small>GESTIÓN DE INVENTARIO</small></span></a><span class="nav-heading">ESPACIO DE TRABAJO</span><nav aria-label="Navegación principal"><a routerLink="/catalogo" routerLinkActive="active"><span aria-hidden="true">▦</span> Catálogo de productos</a><a routerLink="/kardex" routerLinkActive="active"><span aria-hidden="true">⇄</span> Kárdex de movimientos</a><a routerLink="/proveedores" routerLinkActive="active"><span aria-hidden="true">♧</span> Proveedores</a><a routerLink="/reportes" routerLinkActive="active"><span aria-hidden="true">▥</span> Resumen financiero</a></nav><div class="sidebar-note"><span class="small-cross" aria-hidden="true">✚</span><strong>Un inventario saludable</strong><p>Más control para cuidar mejor.</p></div><div class="workspace-tag"><span class="online-dot"></span> Laboratorio 14 <span>v1.0</span></div></aside>
    <div class="workspace"><header class="topbar"><div class="breadcrumb">Mi farmacia <span>/</span> Inventario</div><button mat-button (click)="settings = !settings" [attr.aria-expanded]="settings" class="account"><span class="avatar">{{ auth.isAdmin ? 'AD' : 'OP' }}</span><span>{{ auth.isAdmin ? 'Administrador' : 'Operador' }}<small>Sesión de laboratorio</small></span><span aria-hidden="true">⌄</span></button></header>
    @if (settings) { <section class="session-panel"><div><strong>Acceso de demostración local</strong><p>Tokens predeterminados: lab-admin-local y lab-operator-local. Se guardan solo durante esta sesión del navegador. Configure los tokens en el servidor para otro entorno.</p></div><mat-form-field appearance="outline"><mat-label>Token de acceso</mat-label><input matInput type="password" [(ngModel)]="token" autocomplete="off"></mat-form-field><button mat-flat-button (click)="applySession()" [disabled]="!token.trim()">Aplicar sesión</button></section> }
    <main id="main-content" tabindex="-1"><router-outlet /></main><footer>FarmaStock <span>Control claro. Decisiones informadas.</span><span>Laboratorio académico · 2026</span></footer></div>`
})
export class AppComponent {
  readonly auth = inject(AuthService);
  settings = false;
  token = this.auth.token;
  applySession(): void { this.auth.setToken(this.token); window.location.reload(); }
}
