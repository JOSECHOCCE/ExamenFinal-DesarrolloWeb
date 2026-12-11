import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, forkJoin } from 'rxjs';
import { ApiError, Movement, OperationsService, Product, ProductosService } from './productos.service';
import { AuthService } from './auth.service';
import { integerValidator } from './product-dialog.component';

@Component({
  selector: 'app-operations',
  imports: [CommonModule, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatProgressBarModule],
  template: `
    <div class="page-heading"><div><span class="eyebrow">REGISTRO AUDITABLE</span><h1>Kárdex de movimientos</h1><p>Cada entrada y salida conserva su trazabilidad.</p></div><button mat-stroked-button (click)="load()">Actualizar</button></div>
    @if (error) { <div class="alert error" role="alert">{{ error }}</div> }
    @if (success) { <div class="alert success" role="status">{{ success }}</div> }
    <section class="surface padded"><h2>Registrar movimiento</h2><p>El servidor impide salidas sin existencias. Los movimientos se corrigen mediante un ajuste inverso.</p>
    <form class="movement-form" [formGroup]="form" (ngSubmit)="save()">
      <mat-form-field appearance="outline"><mat-label>Producto</mat-label><mat-select formControlName="productId">@for (p of products; track p.id) { <mat-option [value]="p.id">{{ p.nombre }} · {{ p.stockActual }} u.</mat-option> }</mat-select><mat-error>Seleccione un producto.</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Tipo</mat-label><mat-select formControlName="tipo"><mat-option value="entrada">Entrada</mat-option><mat-option value="salida">Salida</mat-option></mat-select></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Cantidad</mat-label><input matInput type="number" min="1" step="1" formControlName="cantidad"><mat-error>Ingrese un entero positivo.</mat-error></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Lote</mat-label><input matInput formControlName="lote"></mat-form-field>
      <mat-form-field appearance="outline"><mat-label>Motivo</mat-label><input matInput formControlName="motivo"><mat-error>Indique el motivo del movimiento.</mat-error></mat-form-field>
      <button mat-flat-button [disabled]="form.invalid || busy">{{ busy ? 'Registrando…' : 'Registrar movimiento' }}</button>
    </form></section>
    <section class="surface"><div class="section-top"><div><h2>Historial inmutable</h2><p>Los ajustes conservan el movimiento original.</p></div><span class="count-chip">{{ movements.length }} registros</span></div>
    @if (loading || busy) { <mat-progress-bar mode="indeterminate" aria-label="Procesando movimientos" /> }
    <div class="table-scroll"><table class="plain-table"><thead><tr><th>FECHA</th><th>PRODUCTO</th><th>TIPO</th><th>CANTIDAD</th><th>LOTE / MOTIVO</th><th>TRAZABILIDAD</th></tr></thead><tbody>
      @for (m of movements; track m.id) { <tr><td>{{ m.createdAt | date:'dd/MM/yyyy HH:mm' }}</td><td><strong>{{ productName(m.productId) }}</strong><span class="cell-sub">{{ m.id.slice(0, 8) }}</span></td><td><span class="stock-badge" [class.critical]="m.tipo === 'salida'">{{ m.tipo === 'entrada' ? 'Entrada' : 'Salida' }}</span></td><td>{{ m.tipo === 'entrada' ? '+' : '−' }}{{ m.cantidad }}</td><td>{{ m.lote || 'Sin lote' }}<span class="cell-sub">{{ m.motivo }}</span></td><td>@if (m.reversaDe) { <span class="cell-sub">Ajuste de {{ m.reversaDe.slice(0, 8) }}</span> } @else if (isReversed(m.id)) { <span class="cell-sub">Con ajuste inverso</span> } @else { <button mat-button (click)="reverse(m)" [disabled]="!auth.isAdmin || busy">Revertir</button> }</td></tr> }
      @empty { <tr><td colspan="6" class="empty-state">{{ loading ? 'Cargando historial…' : 'Todavía no hay movimientos.' }}</td></tr> }
    </tbody></table></div></section>`
})
export class OperationsComponent {
  private readonly api = inject(OperationsService);
  private readonly catalog = inject(ProductosService);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthService);
  private readonly fb = inject(FormBuilder);
  readonly form = this.fb.nonNullable.group({ productId: ['', Validators.required], tipo: ['entrada'], cantidad: [1, [Validators.required, Validators.min(1), integerValidator]], lote: [''], motivo: ['', Validators.required] });
  products: Product[] = [];
  movements: Movement[] = [];
  loading = false;
  busy = false;
  error = '';
  success = '';
  constructor() { this.load(); }
  load(): void {
    this.loading = true;
    this.error = '';
    forkJoin({ products: this.catalog.buscarProductos('', '', false), movements: this.api.movements() }).pipe(finalize(() => this.loading = false), takeUntilDestroyed(this.destroyRef)).subscribe({ next: data => { this.products = data.products; this.movements = [...data.movements].sort((a, b) => b.createdAt.localeCompare(a.createdAt)); }, error: (error: ApiError) => this.error = error.message });
  }
  productName(id: string): string { return this.products.find(product => product.id === id)?.nombre || `Producto ${id.slice(0, 8)}`; }
  isReversed(id: string): boolean { return this.movements.some(movement => movement.reversaDe === id); }
  save(): void {
    if (this.form.invalid || this.busy) return;
    this.busy = true;
    this.error = '';
    this.api.move({ ...this.form.getRawValue(), operationId: crypto.randomUUID() }).pipe(finalize(() => this.busy = false), takeUntilDestroyed(this.destroyRef)).subscribe({ next: () => { this.success = 'Movimiento registrado. Existencias actualizadas.'; this.form.controls.cantidad.setValue(1); this.form.controls.motivo.reset(''); this.load(); }, error: (error: ApiError) => this.error = error.message });
  }
  reverse(movement: Movement): void {
    if (!window.confirm('¿Registrar un ajuste inverso? El movimiento original se conservará.')) return;
    this.busy = true;
    this.error = '';
    this.api.reverse(movement.id).pipe(finalize(() => this.busy = false), takeUntilDestroyed(this.destroyRef)).subscribe({ next: () => { this.success = 'Ajuste inverso registrado.'; this.load(); }, error: (error: ApiError) => this.error = error.message });
  }
}
