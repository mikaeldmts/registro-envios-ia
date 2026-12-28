import { rota } from '../../lib/auth.js'
import { registrar, uuid } from '../../lib/fotos.js'
import { ler } from '../../lib/groq.js'

export default rota(async (req, res, db, user) => {
  const { id, automatico } = req.body ?? {}
  if (req.method !== 'POST' || !uuid(id)) return res.status(400).json({ erro: 'Escolha uma foto salva.' })
  const { rows } = await db.query(
    `UPDATE fotos f SET status='processando',inicio=now(),tentativas=tentativas+1
    WHERE f.id=$1 AND (status!='processando' OR inicio<now()-interval '2 minutes')
    AND (envio_id IS NULL OR EXISTS(SELECT FROM envios WHERE id=f.envio_id AND (pedido IS NULL OR nf IS NULL)))
    RETURNING imagem,tentativas,envio_id,campos`,
    [id]
  )
  if (!rows.length) return res.json({ ignorada: true })
  const foto = rows[0]
  const { campos, erro, status } = await ler(
    'data:image/jpeg;base64,' + Buffer.from(foto.imagem).toString('base64')
  )
  const faltam = campos && Object.keys(campos).filter((k) => !campos[k])
  // Uma leitura parcial pode identificar um envio que já tem todos os dados.
  if (automatico === true && campos?.codigo_rastreio && faltam.length && !foto.envio_id) {
    const vinculo = await db.query(
      `UPDATE fotos f SET envio_id=e.id,status='registrado',ultimo_erro=NULL,campos=$4::jsonb
      FROM envios e WHERE f.id=$1 AND f.tentativas=$2 AND f.status='processando'
      AND e.codigo_rastreio=$3 AND e.pedido IS NOT NULL AND e.nf IS NOT NULL RETURNING e.id,f.status`,
      [id, foto.tentativas, campos.codigo_rastreio, JSON.stringify(campos)]
    )
    if (vinculo.rows.length) return res.json({ ...vinculo.rows[0], campos })
  }
  if (automatico === true && campos && !faltam.length) {
    const registro = await registrar(db, user, id, campos, foto.tentativas)
    if (registro) return res.json({ ...registro, campos })
  }
  const motivo =
    erro ||
    (faltam.length
      ? 'Confira os campos ilegíveis — ' +
        faltam.map((k) => ({ codigo_rastreio: 'rastreio', nf: 'NF' })[k] || k).join(', ')
      : foto.envio_id
        ? 'Rastreio divergente. Confira manualmente.'
        : 'Aguardando conferência')
  const estado = erro && status !== 429 ? 'erro' : 'pendente'
  const resultado = await db.query(
    `UPDATE fotos SET status=$2,ultimo_erro=$3,campos=coalesce($4::jsonb,campos)
    WHERE id=$1 AND tentativas=$5 AND status='processando' RETURNING status`,
    [id, estado, motivo, campos ? JSON.stringify(campos) : null, foto.tentativas]
  )
  if (!resultado.rows.length) return res.json({ ignorada: true })
  return res.status(status || 200).json({ campos: campos || foto.campos, erro, status: estado, motivo })
})
