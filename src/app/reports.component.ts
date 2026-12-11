import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { ApiError, InventoryReport, OperationsService } from './productos.service';

@Component({
  selector: 'app-reports',
  imports: [CommonModule, MatButtonModule, MatProgressBarModule],
  template: `
    <div class="page-heading"><div><span class="eyebrow">VISIBILIDAD DEL NEGOCIO</span><h1>Resumen financiero</h1><p>Valoración del inventario activo a partir de las existencias actuales.</p></div><button mat-stroked-button (click)="load()">Actualizar resumen</button></div>
    @if (loading) { <mat-progress-bar mode="indeterminate" aria-label="Cargando resumen financiero" /> }
    @if (error) { <div class="alert error" role="alert">{{ error }}</div> }
    @if (report; as r) {
      <div class="metric-grid"><article class="metric"><span class="metric-icon blue" aria-hidden="true">▦</span><div><span>Productos activos</span><strong>{{ r.productos }}</strong></div></article><article class="metric"><span class="metric-icon amber" aria-hidden="true">!</span><div><span>Stock crítico</span><strong>{{ r.criticos }} <small>productos</small></strong></div></article><article class="metric"><span class="metric-icon teal" aria-hidden="true">▤</span><div><span>Existencias totales</span><strong>{{ r.unidades }} <small>unidades</small></strong></div></article></div>
      <section class="surface padded"><span class="eyebrow">VALOR DEL INVENTARIO</span><h2>Resumen de valoración</h2><div class="valuation"><div><span>Inversión a costo de compra</span><strong>{{ r.valorCosto | currency:'PEN':'S/ ':'1.2-2' }}</strong></div><div><span>Valor potencial de venta</span><strong>{{ r.valorVenta | currency:'PEN':'S/ ':'1.2-2' }}</strong></div><div class="margin"><span>Margen potencial bruto</span><strong>{{ r.valorVenta - r.valorCosto | currency:'PEN':'S/ ':'1.2-2' }}</strong></div></div><p class="footnote">El margen potencial es una estimación del inventario disponible; no representa ventas realizadas ni utilidad neta.</p></section>
    }`
})
export class ReportsComponent {
  private readonly api = inject(OperationsService);
  private readonly destroyRef = inject(DestroyRef);
  report: InventoryReport | null = null;
  loading = false;
  error = '';
  constructor() { this.load(); }
  load(): void { this.loading = true; this.error = ''; this.api.report().pipe(finalize(() => this.loading = false), takeUntilDestroyed(this.destroyRef)).subscribe({ next: data => this.report = data, error: (error: ApiError) => this.error = error.message }); }
}
