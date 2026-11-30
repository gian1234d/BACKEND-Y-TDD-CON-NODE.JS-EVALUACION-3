import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs';
import { Component, computed, inject, input, OnChanges, OnInit, signal } from '@angular/core';
import type { Sesion } from '../sesion/session';

interface Publicacion {
  id: number;
  titulo: string;
  descripcion: string;
  categoria: string;
  modalidad: 'DONACION' | 'INTERCAMBIO';
  estado: 'DISPONIBLE' | 'RESERVADA' | 'ENTREGADA' | 'CANCELADA';
  propietario: string;
  propietario_id: number;
}

@Component({
  selector: 'app-catalogo',
  imports: [FormsModule],
  templateUrl: './catalogo.html',
})
export class Catalogo implements OnInit, OnChanges {
  private readonly http = inject(HttpClient);
  readonly sesion = input.required<Sesion | null>();
  private readonly token = computed(() => this.sesion()?.token);
  protected readonly publicaciones = signal<Publicacion[]>([]);
  protected readonly cargando = signal(false);
  protected readonly error = signal(false);
  protected readonly solicitudActiva = signal<number | null>(null);
  protected readonly enviandoSolicitud = signal(false);
  protected readonly errorSolicitud = signal('');
  protected readonly avisoSolicitud = signal('');
  protected mensajeSolicitud = '';

  ngOnChanges() {
    this.abrirSolicitud(null);
  }

  protected abrirSolicitud(id: number | null) {
    this.solicitudActiva.set(id);
    this.mensajeSolicitud = '';
    this.errorSolicitud.set('');
    this.avisoSolicitud.set('');
  }

  protected solicitar(id: number) {
    const token = this.token();
    if (!token || this.enviandoSolicitud() || this.solicitudActiva() !== id) return;
    this.enviandoSolicitud.set(true);
    this.errorSolicitud.set('');
    this.http.post('/api/publicaciones/' + id + '/solicitudes', {
      mensaje: this.mensajeSolicitud,
    }, {
      headers: { Authorization: 'Bearer ' + token },
    }).pipe(finalize(() => this.enviandoSolicitud.set(false))).subscribe({
      next: () => {
        if (this.token() !== token) return;
        this.abrirSolicitud(null);
        this.avisoSolicitud.set('Solicitud enviada.');
      },
      error: (error: HttpErrorResponse) => {
        if (this.token() !== token) return;
        this.errorSolicitud.set(error.error?.error || 'No se pudo enviar la solicitud.');
      },
    });
  }

  ngOnInit() {
    this.cargar();
  }

  cargar() {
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
