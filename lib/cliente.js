export const fuso = 'America/Fortaleza'
export const hoje = (data = new Date()) => data.toLocaleDateString('sv-SE', { timeZone: fuso })

export async function api(rota, dados) {
  let resposta
  try {
    resposta = await fetch('/api/' + rota, {
      signal: AbortSignal.timeout(45000),
      ...(dados && {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dados)
      })
    })
  } catch {
    throw new Error('Sem resposta. Verifique a conexão e tente novamente.')
  }
  const corpo = await resposta.json().catch(() => null)
  if (!resposta.ok || !corpo)
    throw Object.assign(new Error(corpo?.erro || 'Falha no servidor. Tente novamente.'), {
      code: resposta.status,
      corpo
    })
  return corpo
}

export function reduzir(imagem) {
  const w = imagem.videoWidth || imagem.naturalWidth,
    h = imagem.videoHeight || imagem.naturalHeight
  if (!w || !h) throw Error('Aguarde a câmera e tente novamente.')
  const canvas = document.createElement('canvas')
  const escala = Math.min(1, 1600 / Math.max(w, h))
  canvas.width = Math.round(w * escala)
  canvas.height = Math.round(h * escala)
  canvas.getContext('2d').drawImage(imagem, 0, 0, canvas.width, canvas.height)
  for (const qualidade of [0.8, 0.65]) {
    const foto = canvas.toDataURL('image/jpeg', qualidade)
    if (foto.length < 3900000 && foto.startsWith('data:image/jpeg')) return foto
  }
  throw Error('Imagem muito grande. Tente outra foto.')
}

export async function arquivo(file) {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return reduzir(img)
  } catch {
    throw Error('Não foi possível abrir a imagem. Tente JPEG ou PNG.')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export const elegivel = (f) =>
  f.foto_id &&
  f.status !== 'processando' &&
  (!f.envio_id ||
    !f.pedido ||
    !f.nf ||
    f.cliente === null ||
    f.volume === null ||
    f.status === 'revisao' ||
    f.status === 'erro')
// Acompanhar uma reserva não ocupa a fila serial de leituras da Groq.
export async function acompanhar(id, chamar = api, ativo = () => true) {
  // O banco controla os prazos, inclusive quando há uma segunda reserva.
  while (ativo()) {
    const r = await chamar('ler', { id, acompanhar: true })
    if (!r.aguardando) return r
    await new Promise((resolve) => setTimeout(resolve, 2500))
  }
  return { ignorada: true }
}

export function fila(chamar = api, perfil) {
  const acompanhando = new Set()
  async function monitorar(id, mudar) {
    acompanhando.add(id)
    try {
      const r = await acompanhar(id, chamar, () => acompanhando.has(id))
      if (!acompanhando.has(id)) return
      mudar(
        r.ignorada
          ? { status: 'pendente', motivo: 'Confira nos registros do dia.' }
          : { ...r, analisada: true }
      )
    } catch (e) {
      if (acompanhando.has(id)) mudar({ status: e.corpo?.status || 'pendente', motivo: e.message })
    } finally {
      acompanhando.delete(id)
    }
  }
  let uploads = Promise.resolve(),
    leituras = Promise.resolve(),
    pausa = ''
  function ler(id, mudar) {
    leituras = leituras.then(async () => {
      if (pausa) return mudar({ status: 'pendente', motivo: pausa })
      mudar({ status: 'processando' })
      try {
        const r = await chamar('ler', { id, automatico: true })
        mudar(
          r.ignorada
            ? { status: 'pendente', motivo: 'Foto já tratada ou em processamento.' }
            : { ...r, analisada: true }
        )
      } catch (e) {
        if (e.code === 429) pausa = 'Fila pausada pelo limite da Groq.'
        if (e.code === 503 && e.corpo?.status === 'pendente')
          pausa = 'Fila pausada por falta de acesso à Groq.'
        mudar({ status: e.corpo?.status || 'erro', analisada: !!e.corpo?.status, motivo: e.message })
      }
    })
    return leituras
  }
  function enviar(id, foto, mudar) {
    mudar({ status: 'enviando', motivo: '' })
    uploads = uploads.then(async () => {
      try {
        const salva = await chamar('fotos', { id, foto, perfil })
        mudar({ status: 'pendente', salva: true, emSegundoPlano: !!salva?.muza })
        if (salva?.muza) void monitorar(id, mudar)
        else ler(id, mudar)
      } catch (e) {
        mudar({ status: 'erro', motivo: e.message, salva: false })
      }
    })
    return uploads
  }
  return { enviar, ler, parar: () => acompanhando.clear() }
}
