import { escopo, perfilValido } from '../../lib/campos.js'
import { rota } from '../../lib/auth.js'
import { uuid } from '../../lib/fotos.js'
import { janela } from '../../lib/prioridade.js'
import { agendarReserva } from '../../lib/leitura.js'
export const config = { maxDuration: 300, api: { bodyParser: { sizeLimit: '4mb' } } }

export default rota(async (req, res, db, user) => {
  if (req.method === 'GET') {
    const id = req.query?.id
    const foto =
      uuid(id) &&
      (
        await db.query('SELECT imagem,mime FROM fotos WHERE id=$1 AND ($2::text IS NULL OR perfil=$2)', [
          id,
          escopo(user)
        ])
      ).rows[0]
    if (!foto) return res.status(404).json({ erro: 'Foto não encontrada.' })
    res.setHeader('Content-Type', foto.mime)
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    return res.send(Buffer.from(foto.imagem))
  }
  const perfil = escopo(user, req.body?.perfil) ?? 'nb'
  if (!perfilValido(perfil)) return res.status(400).json({ erro: 'Operação inválida.' })
  const { id, foto } = req.body ?? {}
  if (!uuid(id) || typeof foto !== 'string' || !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/.test(foto))
    return res.status(400).json({ erro: 'Foto inválida. Envie um JPEG.' })
  const segundos = janela()
  const { rows } = await db.query(
    `INSERT INTO fotos(id,usuario_id,imagem,perfil,individual,muza_ate)
    VALUES($1,$2,$3,$4,$5,CASE WHEN $6::int>0 THEN now()+$6*interval '1 second' END)
    ON CONFLICT(id) DO UPDATE SET id=excluded.id WHERE fotos.usuario_id=excluded.usuario_id AND fotos.perfil=excluded.perfil
    RETURNING id,status,dia::text,muza_ate IS NOT NULL AS muza`,
    [id, user.id, Buffer.from(foto.split(',')[1], 'base64'), perfil, req.body.individual === true, segundos]
  )
  if (!rows.length) return res.status(409).json({ erro: 'Identificador de foto em uso.' })
  if (rows[0].muza) agendarReserva(db, id, perfil, segundos)
  return res.status(201).json(rows[0])
})
