import { useEffect, useRef, useState } from 'react'
import { Camera, Upload, Check, PenLine, X } from 'lucide-react'
import { acompanhar, api, arquivo } from '../lib/cliente'
import { transportadoras } from '../lib/campos'

export function Seletor({ receber, desativado }) {
  const camera = useRef(),
    upload = useRef()
  function escolher(e) {
    const file = e.target.files[0]
    e.target.value = ''
    if (file) receber(file)
  }
  return (
    <div className="acoes">
      <input hidden type="file" accept="image/*" capture="environment" ref={camera} onChange={escolher} />
      <input hidden type="file" accept="image/*" ref={upload} onChange={escolher} />
      <button
        disabled={desativado}
        type="button"
        className="principal"
        onClick={() => camera.current.click()}
      >
        <Camera />
        Fotografar
      </button>
      <button disabled={desativado} type="button" onClick={() => upload.current.click()}>
        <Upload size={18} />
        Enviar foto
      </button>
    </div>
  )
}

export function Foto({ src }) {
  const modal = useRef()
  const [zoom, ampliar] = useState(false)
  return (
    <>
      <button type="button" className="foto" onClick={() => modal.current.showModal()}>
        <img src={src} alt="Etiqueta" />
        Toque para ampliar
      </button>
      <dialog ref={modal}>
        <button type="button" onClick={() => modal.current.close()}>
          <X />
          Fechar
        </button>
        <button
          type="button"
          className={zoom ? 'zoom' : ''}
          aria-label="Alternar ampliação"
          onClick={() => ampliar(!zoom)}
        >
          <img src={src} alt="Etiqueta ampliada" />
        </button>
      </dialog>
    </>
  )
}

export default function Conferir({ item, bloquear, voltar, perfil }) {
  const [dados, definir] = useState(item?.envio_id ? item : item?.campos || {})
  const [id, vincular] = useState(item?.foto_id)
  const [rascunho, guardar] = useState(null)
  const [revisao, revisar] = useState(!!item)
  const [erro, avisar] = useState(item?.motivo || '')
  const [ocupado, aguardar] = useState('')
  const [sucesso, confirmar] = useState('')
  const [aguardando, acompanharFoto] = useState(null)
  function preencher(r) {
    if (r.indisponivel) {
      limpar()
      confirmar(r.motivo)
      return
    }
    definir((prev) => ({
      ...prev,
      ...Object.fromEntries(Object.entries(r.campos || {}).map(([k, v]) => [k, prev[k] || v]))
    }))
    if (r.ignorada || !r.campos || Object.values(r.campos).includes(null))
      avisar(r.motivo || 'Confira a foto nos registros do dia.')
  }
  useEffect(() => {
    if (!aguardando) return
    let ativo = true
    acompanhar(aguardando, api, () => ativo)
      .then((r) => {
        if (ativo) preencher(r)
      })
      .catch((e) => {
        if (ativo) avisar(e.message)
      })
      .finally(() => {
        if (ativo) acompanharFoto(null)
      })
    return () => {
      ativo = false
    }
  }, [aguardando])
  function esperar(msg) {
    aguardar(msg)
    bloquear(!!msg)
  }
  function campo(k) {
    return { value: dados[k] || '', onChange: (e) => definir({ ...dados, [k]: e.target.value }) }
  }
  async function enviar(file) {
    let pendente = !!rascunho
    avisar('')
    confirmar('')
    acompanharFoto(null)
    esperar('Salvando foto…')
    try {
      const nova = file ? { id: crypto.randomUUID(), perfil, foto: await arquivo(file) } : rascunho
      guardar(nova)
      pendente = true
      const salva = await api('fotos', { ...nova, individual: true })
      pendente = false
      vincular(nova.id)
      guardar(null)
      revisar(true)
      if (salva.muza) return acompanharFoto(nova.id)
      esperar('Foto salva. Lendo etiqueta…')
      const r = await api('ler', { id: nova.id })
      preencher(r)
    } catch (e) {
      avisar(e.message)
    } finally {
      aguardar('')
      bloquear(pendente)
    }
  }
  function limpar() {
    acompanharFoto(null)
    definir({})
    vincular(null)
    avisar('')
    revisar(false)
  }
  async function salvar(e) {
    e.preventDefault()
    esperar('Gravando…')
    avisar('')
    try {
      const { codigo_rastreio, pedido, nf, transportadora, cliente, volume } = dados
      const salvo = await api('envios', {
        id,
        perfil,
        codigo_rastreio,
        pedido,
        nf,
        transportadora,
        cliente,
        volume
      })
      limpar()
      confirmar(
        salvo.encaminhada
          ? 'Foto encaminhada para outra operação.'
          : salvo.status === 'revisao'
            ? 'Foto salva para revisão.'
            : 'Envio registrado. Um rastreio repetido usa o envio existente.'
      )
      voltar?.()
    } catch (e) {
      avisar(e.message)
    } finally {
      esperar('')
    }
  }
  return (
    <section>
      <h2>{revisao ? 'Confira a etiqueta' : 'Processar um'}</h2>
      <form onSubmit={salvar}>
        <fieldset disabled={!!ocupado}>
          {sucesso && (
            <p className="ok" role="status">
              {sucesso}
            </p>
          )}
          {erro && (
            <p role="alert">
              {erro}{' '}
              {erro.includes('Sessão expirada') && (
                <a href="/login" target="_blank" rel="noopener">
                  Entrar
                </a>
              )}
            </p>
          )}
          {aguardando && (
            <p role="status">Foto salva. Leitura em andamento. Você já pode conferir os campos.</p>
          )}
          {ocupado && <p role="status">{ocupado}</p>}
          {rascunho && (
            <>
              <Foto src={rascunho.foto} />
              <button type="button" onClick={() => enviar()}>
                Tentar salvar foto novamente
              </button>
            </>
          )}
          {!rascunho && id && <Foto src={'/api/fotos?id=' + id} />}
          {!item && !rascunho && (
            <>
              <p>
                {id
                  ? 'Outra foto completa apenas os campos vazios. A anterior continua no dia.'
                  : 'Enquadre a etiqueta inteira. A foto será salva antes da leitura.'}
              </p>
              <Seletor receber={enviar} />
              {!revisao && (
                <button
                  type="button"
                  onClick={() => {
                    revisar(true)
                    confirmar('')
                  }}
                >
                  <PenLine />
                  Preencher manualmente
                </button>
              )}
            </>
          )}
          {revisao && (
            <>
              <div className="par">
                <label className="pedido">
                  Pedido · confira a escrita
                  <input maxLength={80} readOnly={!!(item?.envio_id && item.pedido)} {...campo('pedido')} />
                </label>
                <label>
                  Nota fiscal (NF)
                  <input maxLength={80} readOnly={!!(item?.envio_id && item.nf)} {...campo('nf')} />
                </label>
              </div>
              <div className="par">
                <label>
                  Cliente · somente o nome
                  <input
                    maxLength={150}
                    readOnly={!!(item?.envio_id && item.cliente)}
                    {...campo('cliente')}
                  />
                </label>
                <label>
                  Volume
                  <input
                    placeholder="Ex. 1/2"
                    maxLength={16}
                    readOnly={!!(item?.envio_id && item.volume)}
                    {...campo('volume')}
                  />
                </label>
              </div>
              <label>
                Código de rastreio
                <input required readOnly={!!item?.envio_id} maxLength={80} {...campo('codigo_rastreio')} />
              </label>
              <label>
                Transportadora
                <select required={!id} {...campo('transportadora')}>
                  <option value="">Selecione</option>
                  {transportadoras.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
              <p>Campos em branco podem ser completados depois. Não informe endereço, telefone ou documento.</p>
              <div className="acoes">
                <button type="button" onClick={voltar || limpar}>
                  {item ? 'Voltar' : 'Cancelar'}
                </button>
                <button className="principal" disabled={!!rascunho}>
                  <Check />
                  Confirmar
                </button>
              </div>
            </>
          )}
        </fieldset>
      </form>
    </section>
  )
}
