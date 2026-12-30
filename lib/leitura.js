import { classificar } from './classificacao.js'
import { operacao } from './campos.js'
import { registrar } from './fotos.js'
export async function concluir(db, id, foto, leitura, automatico) {
  const atual = await classificar(db, id, foto.perfil, leitura.campos, foto.origem, foto.tentativas)
  if (!atual) return { ignorada: true }
  const resultado = await finalizar(db, id, { ...foto, ...atual }, leitura, automatico)
  return { ...resultado, perfil: atual.perfil }
}

async function finalizar(db, id, foto, { campos, erro, status }, automatico) {
  const reconhecida = operacao(campos?.transportadora)
  const faltam = campos && Object.keys(campos).filter((k) => !campos[k])
  if (automatico === true && reconhecida && !foto.conflito && campos?.codigo_rastreio) {
    const registro = await registrar(db, { perfil: foto.perfil }, id, campos, foto.tentativas)
    if (registro) return { ...registro, campos }
  }
  const motivo =
    erro ||
    (!reconhecida
      ? 'Confira a transportadora da etiqueta.'
      : faltam.length
        ? 'Confira os campos ilegíveis — ' +
          faltam.map((k) => ({ codigo_rastreio: 'rastreio', nf: 'NF' })[k] || k).join(', ')
        : foto.envio_id || automatico
          ? 'Rastreio divergente. Confira manualmente.'
          : 'Aguardando conferência')
  const estado = erro && ![429, 503].includes(status) ? 'erro' : 'pendente'
  const revisao = !!campos || status === 422
  const resultado = await db.query(
    `UPDATE fotos SET status=$2,concluida_em=now(),revisao=$6,ultimo_erro=$3,campos=coalesce($4::jsonb,campos)
    WHERE id=$1 AND tentativas=$5 AND status='processando' RETURNING status`,
    [id, estado, motivo, campos ? JSON.stringify(campos) : null, foto.tentativas, revisao]
  )
  if (!resultado.rows.length) return { ignorada: true }
  return { campos: campos || foto.campos, erro, http: status, status: revisao ? 'revisao' : estado, motivo }
}
