import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, inject, OnInit, signal } from '@angular/core';
import { finalize } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { Session } from "./session";

interface Publicacion {
  id: number;
  titulo: string;
  descripcion: string;
  categoria: string;
  modalidad: 'DONACION' | 'INTERCAMBIO';
  estado: 'DISPONIBLE' | 'RESERVADA' | 'ENTREGADA' | 'CANCELADA';
  propietario: string;
}

@Component({
  selector: 'app-root',
  imports: [Session, FormsModule],
  templateUrl: './app.html',
})
export class App implements OnInit {
  private readonly http = inject(HttpClient);
  protected readonly publicaciones = signal<Publicacion[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal(false);
  protected readonly token = signal<string | null>(null);
  protected readonly publicando = signal(false);
  protected readonly errorPublicacion = signal('');
  protected readonly avisoPublicacion = signal('');
  protected borrador = { titulo: '', descripcion: '', categoria: '', modalidad: 'DONACION' };

  protected cambiarSesion(token: string | null) {
    this.token.set(token);
    if (!token) {
      this.borrador = { titulo: '', descripcion: '', categoria: '', modalidad: 'DONACION' };
      this.errorPublicacion.set('');
      this.avisoPublicacion.set('');
    }
  }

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
        this.cargar();
      },
      error: (error: HttpErrorResponse) => {
        if (this.token() === token) {
          this.errorPublicacion.set(error.error?.error || 'No se pudo publicar el artículo.');
        }
      },
    });
  }

  ngOnInit() {
    this.cargar();
  }

  protected cargar() {
    if (this.cargando()) return;
    this.cargando.set(true);
    this.error.set(false);
    this.http.get<Publicacion[]>('/api/publicaciones').pipe(
      finalize(() => this.cargando.set(false)),
    ).subscribe({
      next: publicaciones => this.publicaciones.set(publicaciones),
      error: () => this.error.set(true),
    });
  }
}
