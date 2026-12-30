import Folha from './Folha'
import { useEffect, useRef, useState } from 'react'
import { Camera, Zap, ZapOff } from 'lucide-react'
import { arquivo, fila, reduzir } from '../lib/cliente'
import { flashAutomatico, iluminar, suportaLanterna } from '../lib/flash'
import { Seletor } from './Conferir'

export default function Lote({ bloquear, registros, perfil, login, podeExcluir }) {
  const video = useRef()
  const [trilha, definirTrilha] = useState(null)
  const [flash, definirFlash] = useState('Desligado')
  const [ajustando, ajustar] = useState(false)
  const [filaLote] = useState(() => fila(undefined, perfil))
  useEffect(() => () => filaLote.parar(), [filaLote])
  const [itens, listar] = useState([])
  const [fim, encerrar] = useState(false)
  const [fallback, alternar] = useState(false)
  const [erro, avisar] = useState('')
  const [miniatura, mostrar] = useState(null)
  const [abrindo, aguardar] = useState(false)
  const pendentes = itens.filter((i) => i.status === 'pendente' || i.status === 'processando')
  const enviando = itens.filter((i) => !i.salva)
  const ocupado = abrindo || !!enviando.length || itens.some((i) => !i.final)
  useEffect(() => {
    bloquear(ocupado)
    if (!ocupado) return
    function proteger(e) {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', proteger)
    return () => window.removeEventListener('beforeunload', proteger)
  }, [ocupado, bloquear])
  useEffect(() => {
    if (fim || fallback) return
    let camera,
      fechada = false
    const parar = () => {
      camera?.getTracks().forEach((track) => {
        if (suportaLanterna(track)) void iluminar(track, false)
        track.stop()
      })
    }
    async function abrir() {
      try {
        camera = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } }
        })
        if (fechada) return parar()
        video.current.srcObject = camera
        await video.current.play()
        const track = camera.getVideoTracks?.()[0]
        if (!fechada && suportaLanterna(track)) definirTrilha(track)
      } catch {
        if (!fechada) alternar(true)
      }
    }
    abrir()
    return () => {
      fechada = true
      parar()
    }
  }, [fim, fallback])

  async function alternarFlash() {
    if (flash === 'Desligado') {
      definirFlash('Automático')
      return
    }
    ajustar(true)
    const ligar = flash === 'Automático'
    const aplicado = await iluminar(trilha, ligar)
    if (ligar && !aplicado) await iluminar(trilha, false)
    definirFlash(ligar && aplicado ? 'Lanterna' : 'Desligado')
    ajustar(false)
  }

  function enviar({ id, foto }) {
    filaLote.enviar(id, foto, (patch) => {
      if (patch.indisponivel) {
        mostrar((ultima) => (ultima?.id === id ? null : ultima))
        listar((lista) => lista.filter((i) => i.id !== id))
        avisar(patch.motivo)
        return
      }
      listar((lista) =>
        lista.map((i) =>
          i.id === id
            ? {
                ...i,
                ...patch.campos,
                ...patch,
                id: i.id,
                ...(patch.salva ? { foto: null } : {}),
                final: !!(
                  patch.emSegundoPlano ||
                  patch.analisada ||
                  patch.motivo ||
                  patch.status === 'registrado'
                )
              }
            : i
        )
      )
    })
  }
  async function capturar(file) {
    avisar('')
    try {
      aguardar(true)
      let foto
      if (file) foto = await arquivo(file)
      else if (flash === 'Automático') foto = await flashAutomatico(trilha, video.current, reduzir)
      else foto = reduzir(video.current)
      const item = { id: crypto.randomUUID(), foto, hora: new Date(), perfil, autor: login }
      mostrar(item)
      listar((lista) => [item, ...lista])
      enviar(item)
    } catch (e) {
      avisar(e.message)
    } finally {
      aguardar(false)
    }
  }
  return (
    <section className="inicio">
      <header>
        <h2>{fim ? 'Resumo do lote' : 'Processar em lote'}</h2>
        <strong>{itens.length} capturadas</strong>
      </header>
      {!fim && (
        <>
          {!fallback ? (
            <>
              <video muted autoPlay playsInline ref={video} />
              {trilha && (
                <button disabled={abrindo || ajustando} onClick={alternarFlash}>
                  {flash === 'Desligado' ? <ZapOff /> : <Zap />}
                  Flash: {flash}
                </button>
              )}
              <button className="principal grande" disabled={abrindo || ajustando} onClick={() => capturar()}>
                <Camera />
                Capturar
              </button>
              <button disabled={abrindo} onClick={() => alternar(true)}>
                Usar seletor de fotos
              </button>
            </>
          ) : (
            <>
              <p>
                Câmera contínua indisponível ou desativada. Use a câmera do aparelho ou escolha uma imagem.
              </p>
              <Seletor receber={capturar} desativado={abrindo} />
            </>
          )}
          <button disabled={abrindo} onClick={() => encerrar(true)}>
            Encerrar lote
          </button>
        </>
      )}
      {erro && <p role="alert">{erro}</p>}
      {!!itens.length && (
        <header>
          <img
            className="mini"
            src={miniatura?.foto || itens[0].foto || '/api/fotos?id=' + itens[0].id}
            alt="Última captura"
          />
          <strong>{itens.length - enviando.length} salvas no banco</strong>
        </header>
      )}
      <div role="status">
        {itens.filter((i) => i.status === 'registrado').length} registradas · {pendentes.length} pendentes ·{' '}
        {itens.filter((i) => i.status === 'revisao').length} para revisão ·{' '}
        {itens.filter((i) => i.status === 'erro').length} com erro
      </div>
      {itens.some((i) => i.salva) && (
        <Folha
          podeExcluir={podeExcluir}
          aoExcluir={(ids) => {
            mostrar((ultima) => (ids.has(ultima?.id) ? null : ultima))
            listar((lista) => lista.filter((i) => !ids.has(i.id)))
          }}
          lista={itens.filter((i) => i.salva).map((i) => ({ ...i, foto_id: i.id }))}
        />
      )}
      {ocupado && <p>Mantenha esta página aberta até concluir os envios e as leituras.</p>}
      {enviando.some((i) => i.status === 'erro') && (
        <button onClick={() => enviando.filter((i) => i.status === 'erro').forEach(enviar)}>
          Reenviar fotos não salvas
        </button>
      )}
      {[...new Set(itens.map((i) => i.motivo).filter(Boolean))].map((m) => (
        <small key={m}>
          {m}{' '}
          {m.includes('Sessão expirada') && (
            <a href="/login" target="_blank" rel="noopener">
              Entrar
            </a>
          )}
        </small>
      ))}
      {fim && (
        <button className="principal" disabled={ocupado} onClick={registros}>
          Ver registros do dia
        </button>
      )}
    </section>
  )
}
