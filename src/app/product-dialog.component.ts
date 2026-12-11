import { Component, DestroyRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, AsyncValidatorFn, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, concat, debounceTime, filter, finalize, map, merge, NEVER, of, switchMap, take } from 'rxjs';
import { ApiError, Product, ProductInput, ProductosService } from './productos.service';
import { validarProducto } from '../../packages/shared/index.js';

export const priceValidator = (control: AbstractControl): ValidationErrors | null => {
  const purchase = Number(control.get('costoCompra')?.value);
  const sale = Number(control.get('precioVenta')?.value);
  return sale > purchase ? null : { priceOrder: true };
};
export const integerValidator = (control: AbstractControl): ValidationErrors | null => Number.isInteger(Number(control.value)) ? null : { integer: true };
export const sharedProductValidator = (control: AbstractControl): ValidationErrors | null => {
  const value = control.getRawValue();
  const errors = validarProducto({ ...value, fechaVencimiento: value.esPerecedero ? value.fechaVencimiento : null });
  return Object.keys(errors).length ? { productRules: errors } : null;
};
export const uniqueSkuValidator = (service: ProductosService): AsyncValidatorFn => control =>
  concat(of(String(control.value)), NEVER).pipe(
    debounceTime(350),
    switchMap(sku => service.verificarSku(sku)),
    map(exists => exists ? { skuExists: true } : null),
    catchError(() => of({ skuUnverified: true })),
    take(1)
  );

@Component({
  selector: 'app-product-dialog',
  imports: [CommonModule, ReactiveFormsModule, MatDialogModule, MatButtonModule, MatFormFieldModule, MatInputModule, MatSelectModule, MatCheckboxModule, MatProgressBarModule],
  templateUrl: './product-dialog.component.html'
})
export class ProductDialogComponent {
  readonly product = inject<Product | null>(MAT_DIALOG_DATA);
  readonly dialog = inject(MatDialogRef<ProductDialogComponent>);
  private readonly service = inject(ProductosService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  readonly categories = ['Medicamentos', 'Vitaminas', 'Insumos', 'Higiene', 'Equipos', 'Dermocosmética'];
  readonly today = new Date().toISOString().slice(0, 10);
  busy = false;
  error = '';
  readonly form = this.fb.nonNullable.group({
    sku: ['', { validators: [Validators.required, Validators.pattern(/^[A-Z]{3}-\d{4}$/)], asyncValidators: [uniqueSkuValidator(this.service)] }],
    codigoBarras: ['', [Validators.required, Validators.pattern(/^\d{6,20}$/)]],
    nombre: ['', [Validators.required, Validators.minLength(4), Validators.maxLength(80)]],
    categoria: ['Medicamentos', Validators.required],
    costoCompra: [0, [Validators.required, Validators.min(0.01)]],
    precioVenta: [0, [Validators.required, Validators.min(0.01)]],
    stockMinimo: [1, [Validators.required, Validators.min(1), integerValidator]],
    esPerecedero: [false],
    fechaVencimiento: [{ value: '', disabled: true }]
  }, { validators: [priceValidator, sharedProductValidator] });

  constructor() {
    if (this.product) {
      this.form.patchValue({ ...this.product, fechaVencimiento: this.product.fechaVencimiento || '' });
      this.form.controls.sku.clearAsyncValidators();
      this.form.controls.sku.disable();
    }
    this.setExpiry(this.form.controls.esPerecedero.value);
    this.form.controls.esPerecedero.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(value => this.setExpiry(value));
    merge(this.dialog.backdropClick(), this.dialog.keydownEvents().pipe(filter(event => event.key === 'Escape'))).pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cancel());
  }

  private setExpiry(required: boolean): void {
    const expiry = this.form.controls.fechaVencimiento;
    if (required) { expiry.enable({ emitEvent: false }); expiry.setValidators(Validators.required); }
    else { expiry.clearValidators(); expiry.reset('', { emitEvent: false }); expiry.disable({ emitEvent: false }); }
    expiry.updateValueAndValidity({ emitEvent: false });
  }

  invalid(name: string): boolean { const control = this.form.get(name); return !!control && control.invalid && (control.touched || control.dirty); }
  cancel(): void {
    if (!this.busy && (!this.form.dirty || window.confirm('Hay cambios sin guardar. ¿Desea descartarlos?'))) this.dialog.close(false);
  }
  save(): void {
    this.form.markAllAsTouched();
    if (this.busy || this.form.invalid || this.form.pending) return;
    this.error = '';
    this.busy = true;
    const raw = this.form.getRawValue();
    const data: ProductInput = { ...raw, nombre: raw.nombre.trim(), codigoBarras: raw.codigoBarras.trim(), fechaVencimiento: raw.esPerecedero ? raw.fechaVencimiento : null };
    const request = this.product ? this.service.actualizarProducto(this.product.id, data) : this.service.crearProducto(data);
    request.pipe(finalize(() => this.busy = false), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => this.dialog.close(true),
      error: (error: ApiError) => {
        this.error = error.message;
        for (const key of Object.keys(error.errors)) this.form.get(key)?.setErrors({ server: error.errors[key] });
      }
    });
  }
}
