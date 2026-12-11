import { Component, DestroyRef, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { ApiError, OperationsService, Supplier } from './productos.service';
import { AuthService } from './auth.service';

@Component({
  selector: 'app-suppliers',
  imports: [ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatProgressBarModule],
  template: `
    <div class="page-heading"><div><span class="eyebrow">RED DE ABASTECIMIENTO</span><h1>Proveedores</h1><p>Mantenga los contactos de su farmacia organizados.</p></div></div>
    @if (error) { <div class="alert error" role="alert">{{ error }}</div> }
    @if (success) { <div class="alert success" role="status">{{ success }}</div> }
    @if (auth.isAdmin) { <section class="surface padded"><h2>Nuevo proveedor</h2><form [formGroup]="form" (ngSubmit)="save()" class="supplier-form"><mat-form-field appearance="outline"><mat-label>Nombre o razón social</mat-label><input matInput formControlName="nombre"><mat-error>Ingrese el nombre del proveedor.</mat-error></mat-form-field><mat-form-field appearance="outline"><mat-label>Contacto</mat-label><input matInput formControlName="contacto" placeholder="Teléfono o correo"><mat-error>Ingrese un contacto.</mat-error></mat-form-field><button mat-flat-button [disabled]="form.invalid || busy">Guardar proveedor</button></form></section> }
    <section class="surface"><div class="section-top"><div><h2>Directorio de proveedores</h2><p>{{ suppliers.length }} contactos registrados</p></div><button mat-button (click)="load()">Actualizar</button></div>
    @if (busy || loading) { <mat-progress-bar mode="indeterminate" aria-label="Cargando proveedores" /> }
    <div class="table-scroll"><table class="plain-table"><thead><tr><th>PROVEEDOR</th><th>CONTACTO</th><th>IDENTIFICADOR</th></tr></thead><tbody>@for (supplier of suppliers; track supplier.id) { <tr><td><strong>{{ supplier.nombre }}</strong></td><td>{{ supplier.contacto }}</td><td>{{ supplier.id.slice(0, 8) }}</td></tr> } @empty { <tr><td colspan="3" class="empty-state">{{ loading ? 'Cargando proveedores…' : 'Todavía no hay proveedores.' }}</td></tr> }</tbody></table></div></section>`
})
export class SuppliersComponent {
  private readonly api = inject(OperationsService);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthService);
  readonly form = inject(FormBuilder).nonNullable.group({ nombre: ['', Validators.required], contacto: ['', Validators.required] });
  suppliers: Supplier[] = [];
  loading = false;
  busy = false;
  error = '';
  success = '';
  constructor() { this.load(); }
  load(): void { this.loading = true; this.api.suppliers().pipe(finalize(() => this.loading = false), takeUntilDestroyed(this.destroyRef)).subscribe({ next: data => this.suppliers = data, error: (error: ApiError) => this.error = error.message }); }
  save(): void {
    if (this.form.invalid || this.busy) return;
    this.busy = true;
    this.error = '';
    this.api.createSupplier(this.form.getRawValue()).pipe(finalize(() => this.busy = false), takeUntilDestroyed(this.destroyRef)).subscribe({ next: () => { this.success = 'Proveedor registrado correctamente.'; this.form.reset(); this.load(); }, error: (error: ApiError) => this.error = error.message });
  }
}
