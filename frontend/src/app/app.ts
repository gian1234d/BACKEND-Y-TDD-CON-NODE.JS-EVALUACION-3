import { Component, signal } from '@angular/core';
import { Catalogo } from './catalogo/catalogo';
import { PublicacionFormulario } from './publicacion-formulario/publicacion-formulario';
import { Session, type Sesion } from './sesion/session';

@Component({
  selector: 'app-root',
  imports: [Session, PublicacionFormulario, Catalogo],
  templateUrl: './app.html',
})
export class App {
  protected readonly sesion = signal<Sesion | null>(null);
}
