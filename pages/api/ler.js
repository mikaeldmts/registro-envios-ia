import { escopo } from '../../lib/campos.js'
import { rota } from '../../lib/auth.js'
import { uuid } from '../../lib/fotos.js'
import { chamarGroq } from '../../lib/leitura.js'

export default rota(async (req, res, db, user) => {
  const { id, automatico, acompanhar } = req.body ?? {}
  if (req.method !== 'POST' || !uuid(id)) return res.status(400).json({ erro: 'Escolha uma foto salva.' })
  const perfil = escopo(user)
  const leitura = await chamarGroq(db, id, perfil, automatico === true, acompanhar === true)
  if (leitura) {
    if (perfil && leitura.perfil && leitura.perfil !== perfil)
      return res.json({ indisponivel: true, motivo: 'Foto encaminhada para outra operação.' })
    const { http, ...resultado } = leitura
    return res.status(http || 200).json(resultado)
  }
  const { rows } = await db.query(
    `SELECT perfil,status,muza_ate,origem,campos,revisao,ultimo_erro,inicio>now()-interval '2 minutes' AS recente
     FROM fotos WHERE id=$1 AND ($2::text IS NULL OR perfil=$2)`,
    [id, perfil]
  )
  const foto = rows[0]
  if (foto?.muza_ate || (acompanhar && foto?.status === 'processando' && foto.recente))
    return res.status(202).json({ aguardando: true, status: 'pendente' })
  if (acompanhar && foto)
    return res.json({
      status: foto.revisao ? 'revisao' : foto.status === 'processando' ? 'erro' : foto.status,
      perfil: foto.perfil,
      campos: foto.campos,
      motivo: foto.ultimo_erro,
      origem: foto.origem
    })
  if (acompanhar) return res.json({ indisponivel: true, motivo: 'Foto fora desta operação ou excluída.' })
  return res.json({ ignorada: true })
})
