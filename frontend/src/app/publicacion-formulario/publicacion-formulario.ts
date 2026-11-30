import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { Component, inject, input, output, signal } from '@angular/core';

@Component({
  selector: 'app-publicacion-formulario',
  imports: [FormsModule],
  templateUrl: './publicacion-formulario.html',
})
export class PublicacionFormulario {
  private readonly http = inject(HttpClient);
  readonly token = input.required<string>();
  readonly publicado = output<void>();
  protected readonly publicando = signal(false);
  protected readonly errorPublicacion = signal('');
  protected readonly avisoPublicacion = signal('');
  protected borrador = { titulo: '', descripcion: '', categoria: '', modalidad: 'DONACION' };

  protected publicar() {
    const token = this.token();
    if (!token || this.publicando()) return;
    this.publicando.set(true);
    this.errorPublicacion.set('');
    this.avisoPublicacion.set('');
    this.http.post('/api/publicaciones', this.borrador, {
      headers: { Authorization: 'Bearer ' + token },
    }).pipe(finalize(() => this.publicando.set(false))).subscribe({
      next: () => {
        if (this.token() === token) {
          this.borrador = { titulo: '', descripcion: '', categoria: '', modalidad: 'DONACION' };
          this.avisoPublicacion.set('Artículo publicado.');
        }
        this.publicado.emit();
      },
      error: (error: HttpErrorResponse) => {
        if (this.token() === token) {
          this.errorPublicacion.set(error.error?.error || 'No se pudo publicar el artículo.');
        }
      },
    });
  }
}
