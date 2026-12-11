import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormControl, FormGroup } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { ProductDialogComponent, priceValidator, uniqueSkuValidator } from './product-dialog.component';
import { Product, ProductosService } from './productos.service';

describe('Product dialog validation and lifecycle', () => {
  const product: Product = { id: 'p-1', sku: 'MED-0001', codigoBarras: '7751234567890', nombre: 'Paracetamol', categoria: 'Medicamentos', costoCompra: 2, precioVenta: 3, stockMinimo: 5, esPerecedero: true, fechaVencimiento: '2099-12-31', activo: true, stockActual: 7 };

  it('rejects a sale price equal to purchase cost', () => {
    const group = new FormGroup({ costoCompra: new FormControl(5), precioVenta: new FormControl(5) }, { validators: priceValidator });
    expect(group.hasError('priceOrder')).toBeTrue();
    group.controls.precioVenta.setValue(6);
    expect(group.valid).toBeTrue();
  });

  it('debounces SKU checking, emits availability and completes', fakeAsync(() => {
    const service = jasmine.createSpyObj<ProductosService>('ProductosService', ['verificarSku']);
    service.verificarSku.and.returnValue(of(false));
    const control = new FormControl('MED-0002');
    let value: unknown = undefined;
    let complete = false;
    const result = uniqueSkuValidator(service)(control);
    if (!('subscribe' in result)) throw new Error('Expected observable validator');
    result.subscribe({ next: result => value = result, complete: () => complete = true });
    tick(349);
    expect(service.verificarSku).not.toHaveBeenCalled();
    tick(1);
    expect(service.verificarSku).toHaveBeenCalledOnceWith('MED-0002');
    expect(value).toBeNull();
    expect(complete).toBeTrue();
  }));

  it('blocks an SKU when the uniqueness service fails', fakeAsync(() => {
    const service = jasmine.createSpyObj<ProductosService>('ProductosService', ['verificarSku']);
    service.verificarSku.and.returnValue(throwError(() => new Error('Offline')));
    const control = new FormControl('MED-0002', { asyncValidators: [uniqueSkuValidator(service)] });
    tick(350);
    expect(control.hasError('skuUnverified')).toBeTrue();
    expect(control.pending).toBeFalse();
  }));

  function createDialog() {
    const service = jasmine.createSpyObj<ProductosService>('ProductosService', ['verificarSku', 'actualizarProducto', 'crearProducto']);
    service.verificarSku.and.returnValue(of(false));
    const dialog = { close: jasmine.createSpy('close'), backdropClick: () => new Subject<MouseEvent>(), keydownEvents: () => new Subject<KeyboardEvent>() };
    TestBed.configureTestingModule({ providers: [{ provide: MAT_DIALOG_DATA, useValue: product }, { provide: MatDialogRef, useValue: dialog }, { provide: ProductosService, useValue: service }] });
    const component = TestBed.runInInjectionContext(() => new ProductDialogComponent());
    return { component, service, dialog };
  }

  it('prefills edit fields, locks SKU and resets disabled expiry when nonperishable', () => {
    const { component } = createDialog();
    expect(component.form.controls.nombre.value).toBe('Paracetamol');
    expect(component.form.controls.sku.disabled).toBeTrue();
    expect(component.form.controls.fechaVencimiento.enabled).toBeTrue();
    component.form.controls.esPerecedero.setValue(false);
    expect(component.form.controls.fechaVencimiento.disabled).toBeTrue();
    expect(component.form.controls.fechaVencimiento.value).toBe('');
    component.form.controls.esPerecedero.setValue(true);
    expect(component.form.controls.fechaVencimiento.hasError('required')).toBeTrue();
  });

  it('preserves dirty changes when the discard confirmation is refused', () => {
    const { component, dialog } = createDialog();
    component.form.markAsDirty();
    spyOn(window, 'confirm').and.returnValue(false);
    component.cancel();
    expect(window.confirm).toHaveBeenCalled();
    expect(dialog.close).not.toHaveBeenCalled();
  });

  it('updates only writable product fields and closes after confirmed success', () => {
    const { component, service, dialog } = createDialog();
    service.actualizarProducto.and.returnValue(of(product));
    component.save();
    const [id, payload] = service.actualizarProducto.calls.mostRecent().args;
    expect(id).toBe(product.id);
    expect(payload.sku).toBe(product.sku);
    expect('stockActual' in payload).toBeFalse();
    expect('activo' in payload).toBeFalse();
    expect('id' in payload).toBeFalse();
    expect(dialog.close).toHaveBeenCalledOnceWith(true);
  });
});
