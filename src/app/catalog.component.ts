import { Component, DestroyRef, inject, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatDialog } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BehaviorSubject, catchError, combineLatest, debounceTime, defer, distinctUntilChanged, finalize, of, startWith, switchMap } from 'rxjs';
import { ApiError, Product, ProductosService } from './productos.service';
import { AuthService } from './auth.service';
import { ProductDialogComponent } from './product-dialog.component';

@Component({
  selector: 'app-catalog',
  imports: [CommonModule, ReactiveFormsModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatSlideToggleModule, MatTableModule, MatPaginatorModule, MatProgressBarModule],
  templateUrl: './catalog.component.html'
})
export class CatalogComponent {
  private readonly service = inject(ProductosService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  readonly auth = inject(AuthService);
  readonly search = new FormControl('', { nonNullable: true });
  readonly category = new FormControl('', { nonNullable: true });
  readonly critical = new FormControl(false, { nonNullable: true });
  readonly data = new MatTableDataSource<Product>([]);
  readonly columns = ['producto', 'categoria', 'precio', 'stock', 'estado', 'acciones'];
  readonly categories = ['Medicamentos', 'Vitaminas', 'Insumos', 'Higiene', 'Equipos', 'Dermocosmética'];
  readonly refresh = new BehaviorSubject(0);
  loading = true;
  error = '';
  success = '';
  @ViewChild(MatPaginator) set paginator(value: MatPaginator) { this.data.paginator = value; }
  get criticalCount(): number { return this.data.data.filter(product => product.stockActual <= product.stockMinimo).length; }
  get unitCount(): number { return this.data.data.reduce((sum, product) => sum + product.stockActual, 0); }

  constructor() {
    combineLatest([
      this.search.valueChanges.pipe(startWith(''), debounceTime(350), distinctUntilChanged()),
      this.category.valueChanges.pipe(startWith(''), distinctUntilChanged()),
      this.critical.valueChanges.pipe(startWith(false), distinctUntilChanged()),
      this.refresh
    ]).pipe(
      switchMap(([term, category, critical]) => defer(() => {
        this.loading = true;
        this.error = '';
        return this.service.buscarProductos(term.trim(), category, critical).pipe(
          catchError((error: ApiError) => { this.error = error.message; return of([]); }),
          finalize(() => this.loading = false)
        );
      })),
      takeUntilDestroyed(this.destroyRef)
    ).subscribe(products => { this.data.data = products; this.data.paginator?.firstPage(); });
  }

  open(product: Product | null = null): void {
    this.dialog.open(ProductDialogComponent, { data: product, disableClose: true, width: '680px', maxWidth: '95vw', ariaLabel: product ? 'Editar Producto' : 'Nuevo producto', autoFocus: 'first-tabbable' }).afterClosed().pipe(takeUntilDestroyed(this.destroyRef)).subscribe(saved => {
      if (saved) { this.success = product ? 'Producto actualizado correctamente.' : 'Producto registrado correctamente.'; this.refresh.next(this.refresh.value + 1); }
    });
  }
  deactivate(product: Product): void {
    if (!window.confirm(`¿Desea desactivar ${product.nombre}? Sus movimientos se conservarán.`)) return;
    this.service.desactivarProducto(product.id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({ next: () => { this.success = 'Producto desactivado. Se conserva su historial.'; this.refresh.next(this.refresh.value + 1); }, error: (error: ApiError) => this.error = error.message });
  }
}
