import { transaccion } from './transaccion.js';

export function installEntregas(app, db, authenticate) {
  const buscar = db.prepare(`
    SELECT e.*, p.estado AS estado_publicacion
    FROM entregas e JOIN publicaciones p ON p.id = e.publicacion_id
    WHERE e.id = ?
  `);
  const listar = db.prepare(`
    SELECT e.*, p.titulo FROM entregas e JOIN publicaciones p ON p.id = e.publicacion_id
    WHERE e.propietario_id = ? OR e.receptor_id = ? ORDER BY e.id DESC
  `);
  const confirmar = db.prepare(`
    UPDATE entregas SET estado = 'COMPLETADA', fecha_entrega = CURRENT_TIMESTAMP
    WHERE id = ? RETURNING *
  `);
  const cerrar = db.prepare("UPDATE publicaciones SET estado = 'ENTREGADA' WHERE id = ?");

  app.get('/api/entregas', authenticate, (req, res) => {
    res.json(listar.all(req.usuario.id, req.usuario.id));
  });

  app.patch('/api/entregas/:id/confirmacion', authenticate, (req, res) => {
    const [status, resultado] = transaccion(db, () => {
      const entrega = buscar.get(req.params.id);
      if (!entrega) return [404, { error: 'Entrega inexistente' }];
      if (entrega.propietario_id !== req.usuario.id) {
        return [403, { error: 'Solo el propietario puede confirmar la entrega' }];
      }
      if (entrega.estado !== 'PENDIENTE' || entrega.estado_publicacion !== 'RESERVADA') {
        return [409, { error: 'La entrega ya no está pendiente' }];
      }
      const actualizada = confirmar.get(entrega.id);
      cerrar.run(entrega.publicacion_id);
      return [200, actualizada];
    });
    res.status(status).json(resultado);
  });
}
