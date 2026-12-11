import { bootstrapApplication } from '@angular/platform-browser';
import { provideAnimationsAsync } from '@angular/platform-browser/animations/async';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { MatPaginatorIntl } from '@angular/material/paginator';
import { AppComponent } from './app/app.component';
import { CatalogComponent } from './app/catalog.component';
import { OperationsComponent } from './app/operations.component';
import { SuppliersComponent } from './app/suppliers.component';
import { ReportsComponent } from './app/reports.component';
import { authInterceptor } from './app/auth.service';

const paginator = new MatPaginatorIntl();
paginator.itemsPerPageLabel = 'Productos por página:';
paginator.nextPageLabel = 'Página siguiente';
paginator.previousPageLabel = 'Página anterior';
paginator.firstPageLabel = 'Primera página';
paginator.lastPageLabel = 'Última página';
paginator.getRangeLabel = (page, size, length) => length ? `${page * size + 1}–${Math.min((page + 1) * size, length)} de ${length}` : '0 de 0';

bootstrapApplication(AppComponent, {
  providers: [provideAnimationsAsync(), provideHttpClient(withInterceptors([authInterceptor])), { provide: MatPaginatorIntl, useValue: paginator }, provideRouter([
    { path: 'catalogo', component: CatalogComponent },
    { path: 'kardex', component: OperationsComponent },
    { path: 'proveedores', component: SuppliersComponent },
    { path: 'reportes', component: ReportsComponent },
    { path: '', redirectTo: 'catalogo', pathMatch: 'full' },
    { path: '**', redirectTo: 'catalogo' }
  ])]
}).catch(error => console.error(error));
