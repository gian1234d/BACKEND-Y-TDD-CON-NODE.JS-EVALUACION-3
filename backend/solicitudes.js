import { transaccion } from './transaccion.js';

function leerMensaje(body) {
  const mensaje = typeof body?.mensaje === 'string' ? body.mensaje.trim() : '';
  return mensaje && mensaje.length <= 1000 ? mensaje : null;
}

export function installSolicitudes(app, db, authenticate) {
  const buscar = db.prepare('SELECT propietario_id, estado FROM publicaciones WHERE id = ?');
  const insertar = db.prepare(`
    INSERT INTO solicitudes(publicacion_id, solicitante_id, mensaje)
    VALUES (?, ?, ?)
    ON CONFLICT(publicacion_id, solicitante_id) WHERE estado = 'PENDIENTE' DO NOTHING
    RETURNING *
  `);
  const listar = db.prepare(`
    SELECT s.*, p.titulo
    FROM solicitudes s JOIN publicaciones p ON p.id = s.publicacion_id
    WHERE s.solicitante_id = ? OR p.propietario_id = ?
    ORDER BY s.id DESC
  `);

  app.get('/api/solicitudes', authenticate, (req, res) => {
    res.json(listar.all(req.usuario.id, req.usuario.id));
  });

  app.post('/api/publicaciones/:id/solicitudes', authenticate, (req, res) => {
    const mensaje = leerMensaje(req.body);
    if (!mensaje) {
      return res.status(400).json({ error: 'Ingresa un mensaje de hasta 1000 caracteres' });
    }
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1) {
      return res.status(404).json({ error: 'Publicación inexistente' });
    }
    db.exec('BEGIN IMMEDIATE');
    let result;
    try {
      const publicacion = buscar.get(id);
      if (!publicacion) result = [404, { error: 'Publicación inexistente' }];
      else if (publicacion.propietario_id === req.usuario.id) {
        result = [403, { error: 'No puedes solicitar tu propia publicación' }];
      } else if (publicacion.estado !== 'DISPONIBLE') {
        result = [409, { error: 'La publicación ya no está disponible' }];
      } else {
        const solicitud = insertar.get(id, req.usuario.id, mensaje);
        result = solicitud ? [201, solicitud] : [409, { error: 'Ya tienes una solicitud pendiente' }];
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    res.status(result[0]).json(result[1]);
  });
  const buscarSolicitud = db.prepare(`
    SELECT s.*, p.propietario_id, p.estado AS estado_publicacion
    FROM solicitudes s JOIN publicaciones p ON p.id = s.publicacion_id
    WHERE s.id = ?
  `);
  const cambiarMensaje = db.prepare('UPDATE solicitudes SET mensaje = ? WHERE id = ? RETURNING *');
  const cambiarEstado = db.prepare('UPDATE solicitudes SET estado = ? WHERE id = ? RETURNING *');
  const rechazarRestantes = db.prepare(`
    UPDATE solicitudes SET estado = 'RECHAZADA'
    WHERE publicacion_id = ? AND estado = 'PENDIENTE'
  `);
  const reservar = db.prepare("UPDATE publicaciones SET estado = 'RESERVADA' WHERE id = ?");
  const crearEntrega = db.prepare(`
    INSERT INTO entregas(publicacion_id, solicitud_id, propietario_id, receptor_id)
    VALUES (?, ?, ?, ?)
  `);
  const estados = new Map([
    ['aceptar', 'ACEPTADA'], ['rechazar', 'RECHAZADA'], ['cancelar', 'CANCELADA'],
  ]);

  app.patch('/api/solicitudes/:id', authenticate, (req, res) => {
    const accion = req.body?.accion;
    const editaMensaje = accion === 'editar';
    const estado = estados.get(accion);
    if (!editaMensaje && !estado) return res.status(400).json({ error: 'Acción inválida' });
    const [status, resultado] = transaccion(db, () => {
      const solicitud = buscarSolicitud.get(req.params.id);
      if (!solicitud) return [404, { error: 'Solicitud inexistente' }];
      const autorizado = editaMensaje || estado === 'CANCELADA'
        ? solicitud.solicitante_id
        : solicitud.propietario_id;
      if (autorizado !== req.usuario.id) return [403, { error: 'Operación no autorizada' }];
      if (solicitud.estado !== 'PENDIENTE' || solicitud.estado_publicacion !== 'DISPONIBLE') {
        return [409, { error: 'La solicitud ya no está pendiente o la publicación no está disponible' }];
      }

      if (editaMensaje) {
        const mensaje = leerMensaje(req.body);
        if (!mensaje) return [400, { error: 'Ingresa un mensaje de hasta 1000 caracteres' }];
        return [200, cambiarMensaje.get(mensaje, solicitud.id)];
      }

      const actualizada = cambiarEstado.get(estado, solicitud.id);
      if (estado === 'ACEPTADA') {
        rechazarRestantes.run(solicitud.publicacion_id);
        reservar.run(solicitud.publicacion_id);
        crearEntrega.run(
          solicitud.publicacion_id, solicitud.id, solicitud.propietario_id, solicitud.solicitante_id,
        );
      }
      return [200, actualizada];
    });
    res.status(status).json(resultado);
  });

}
